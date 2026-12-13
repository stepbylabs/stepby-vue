<template>
  <!-- 事件目录对话框：展示可订阅事件清单（event_key/名称/说明/负载样例/状态） -->
  <el-dialog
    :title="t('webHook.eventCatalog.title')"
    v-model="open"
    width="min(92%, 860px)"
    append-to-body
    destroy-on-close
    @open="loadEventCatalog(true)"
  >
    <el-table
      v-loading="eventCatalogLoading"
      :data="eventCatalog"
      :row-key="(row: WebhookEventVo) => String(row.id)"
      @sort-change="handleEventCatalogSortChange"
      :default-sort="sortArrow"
    >
      <el-table-column
        :label="t('webHook.eventCatalog.eventKey')"
        prop="eventKey"
        min-width="160"
        show-overflow-tooltip
        sortable="custom"
      />
      <el-table-column
        :label="t('webHook.eventCatalog.name')"
        prop="name"
        min-width="140"
        show-overflow-tooltip
        sortable="custom"
      />
      <el-table-column :label="t('webHook.eventCatalog.description')" min-width="200" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ scope.row.description || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('webHook.eventCatalog.payloadExample')" min-width="220">
        <template #default="scope">
          <pre class="result-pre">{{ scope.row.payloadExample || '-' }}</pre>
        </template>
      </el-table-column>
      <el-table-column :label="t('webHook.column.status')" align="center" width="120" prop="enabled" sortable="custom">
        <template #default="scope">
          <!-- 停用 = 目录下架展示并拒绝新订阅与测试发送；存量 hook 投递不中断 -->
          <el-switch
            v-if="checkPermi(['system:webhook:event:edit'])"
            :model-value="scope.row.enabled === '1'"
            :aria-label="`${scope.row.name ?? scope.row.eventKey} ${t('webHook.column.status')}`"
            :loading="eventEnabledLoadingIds.includes(scope.row.id)"
            @change="(val: string | number | boolean) => handleEventEnabledChange(scope.row as WebhookEventVo, val)"
          />
          <el-tag v-else :type="scope.row.enabled === '1' ? 'success' : 'info'" size="small">
            {{ scope.row.enabled === '1' ? t('common.enabled') : t('common.disabled') }}
          </el-tag>
        </template>
      </el-table-column>
      <template #empty>
        <ListEmpty :load-error="eventCatalogLoadError" @retry="loadEventCatalog(true)">
          <el-empty :description="t('common.empty')" />
        </ListEmpty>
      </template>
    </el-table>
    <pagination
      v-show="eventCatalogTotal > 0"
      :total="eventCatalogTotal"
      v-model:page="eventCatalogQuery.pageNum"
      v-model:limit="eventCatalogQuery.pageSize"
      @pagination="loadEventCatalog(true)"
    />
    <template #footer>
      <el-button @click="open = false">{{ t('common.close') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts" name="EventCatalogSection">
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { createLatestGuard } from '@/composables/latestRequest'
import { listWebhookEvents, changeWebhookEventEnabled } from '@/api/system/webHook'
import type { WebhookEventVo, WebhookEventQueryParams } from '@/types/api/system/webHook'
import { checkPermi } from '@/utils/permission'
import { fetchAllPages } from '@/utils/paging'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'

const { t } = useI18n()

interface EventCatalogOption {
  value: string
  label: string
  disabled: boolean
}

// 对话框开关由父组件控制（工具栏按钮打开）；全量下拉选项由本组件加载并回传父组件复用
const open = defineModel<boolean>('open', { required: true })
const options = defineModel<EventCatalogOption[]>('options', { required: true })

// ==================== 事件目录（GET /system/webhook/event/list） ====================
const eventCatalogLoading = ref(false)
// b102：失败态与"事件目录为空"必须可分（原实现 catch 静默，且 loaded 不置位，
// 表现为"目录一直空着、每次打开都静默重试一次"）
const eventCatalogLoadError = ref(false)
const eventCatalog = ref<WebhookEventVo[]>([])
const eventCatalogTotal = ref(0)
// 目录是否已加载过（多选下拉/测试发送复用，避免重复请求）
const eventCatalogLoaded = ref(false)
const eventCatalogQuery = reactive<WebhookEventQueryParams>({ pageNum: 1, pageSize: 10 })
// b228 F3：翻页/排序/改 pageSize 都是 force 拉取，快速连续操作时旧响应后到会覆盖新页
// （显示停在上一种筛选）。用单调请求号保证只有最新一次有权落地。
//
// b481：裸计数器换成 `createLatestGuard()` 单一原语（原实现是全仓**最后一处**裸计数器，
// `latestRequest.ts` 的形状锁 C 之所以没抓到它，是因为该锁的采集面是 `let xxxSeq = 0`
// / `++xxxSeq` / `listRequestId` 三种形状，而这里叫 `eventCatalogReqId`——
// 名字对得上、形态对不上）。
// 换原语补的是**第三条义务**：本组件 `@open` 每次打开都重拉（换查询身份），
// 裸计数器没有 `invalidate()` ⇒ 上一次关闭前在飞的响应在对话框重开后仍可落地，
// 把旧页内容画进新开的对话框。原语把"作废"与"开始新请求"分开，正是为这种
// "此刻没有新请求可发，但旧响应必须立刻失去写权"的时刻准备的。
const eventCatalogGuard = createLatestGuard()

/** 加载事件目录（force=true 时重新拉取，如目录对话框分页/排序） */
async function loadEventCatalog(force = false): Promise<void> {
  // force（翻页/排序）不得被 loading 闸挡掉——否则快速连翻时后一次请求被丢弃、
  // 屏上停在旧页；并发由下面的守卫保证只有最新响应落地。
  if (!force && (eventCatalogLoading.value || eventCatalogLoaded.value)) return
  const ticket = eventCatalogGuard.begin()
  eventCatalogLoading.value = true
  eventCatalogLoadError.value = false
  try {
    const res = await listWebhookEvents({ ...eventCatalogQuery })
    if (!eventCatalogGuard.isCurrent(ticket)) return // 旧响应作废，不得覆盖新页结果
    eventCatalog.value = res.rows || []
    eventCatalogTotal.value = res.total || 0
    eventCatalogLoaded.value = true
  } catch {
    if (!eventCatalogGuard.isCurrent(ticket)) return
    // 失败不置 loaded：下次打开/分页会重试；页面本次渲染失败态 + 手动重试
    eventCatalogLoadError.value = true
  } finally {
    if (eventCatalogGuard.isCurrent(ticket)) eventCatalogLoading.value = false
  }
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(eventCatalogQuery)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，仅白名单列可触发） */
function handleEventCatalogSortChange(column: { prop: string | null; order: string | null }): void {
  applySortChange(eventCatalogQuery, column)
  loadEventCatalog(true)
}

// 缺陷修复：下拉数据源与目录对话框脱钩——此前订阅/测试发送下拉复用第一页
// 分页数据（pageSize=10），事件目录超过一页时下拉选项缺失。b134 起按 total 逐页拉齐
// （后端把 pageSize 钳到 100，此前写 500 只会拿到 100，且 `>=500` 的截断检查永不成立）。
const eventOptionsFull = ref<WebhookEventVo[]>([])
const eventOptionsLoading = ref(false)
const eventOptionsTotal = ref(0)
const eventOptionsTruncated = ref(false)
// 下拉数据源失败必须可见（b110）：原实现 catch 静默，订阅下拉会一直是空的，
// 用户看到的是"没有可订阅事件"而不是"目录加载失败"
const eventOptionsError = ref(false)

/** 全量加载事件目录（供订阅/测试发送下拉；防重入） */
function loadEventOptionsFull(): void {
  if (eventOptionsLoading.value) return
  eventOptionsLoading.value = true
  eventOptionsError.value = false
  fetchAllPages((pageNum, pageSize) => listWebhookEvents({ pageNum, pageSize }))
    .then((res) => {
      eventOptionsFull.value = res.rows
      eventOptionsTotal.value = res.total
      eventOptionsTruncated.value = res.truncated
    })
    .catch(() => {
      eventOptionsFull.value = []
      eventOptionsTotal.value = 0
      eventOptionsTruncated.value = false
      eventOptionsError.value = true
    })
    .finally(() => {
      eventOptionsLoading.value = false
    })
}

// 目录下拉选项（停用事件在测试发送中禁用；名称与 event_key 一并展示）
const eventCatalogOptions = computed(() =>
  eventOptionsFull.value.map((e: WebhookEventVo) => ({
    value: e.eventKey,
    label: e.name ? `${e.name} (${e.eventKey})` : e.eventKey,
    disabled: e.enabled !== '1'
  }))
)

// 回传父组件（订阅下拉/测试发送下拉/行内测试发送下拉共用）
watchEffect(() => {
  options.value = eventCatalogOptions.value
})

// 组件创建即拉取一次（表格行内测试发送下拉直接可用）；对话框打开时再次调用
// 会因防重入跳过，若首次因瞬时失败为空则重拉兜底
loadEventOptionsFull()

// ==================== 事件目录停用/启用（system:webhook:event:edit） ====================
// 语义：停用 = 目录下架展示并拒绝新订阅与测试发送；存量 hook 投递不中断
// b188：改用行级互斥组合子。旧实现用单个 eventEnabledLoadingId：① 同行在途时开关未真正
// 禁止连点（:loading 只显示，不挡第二次 change）⇒ 可双投；② 另一行的 finally 无条件清
// null ⇒ 抹掉本行在途标志、本行开关被提前放开。busy Set 同步占位 + runningIds 按行在途，
// 行与行互不影响。因本页用 :model-value（成功后才写 row.enabled，无乐观状态可回滚），
// confirmed 恒 resolve、action 内失败只留痕不写行，故仍登记为状态开关通用判据的豁免页。
const { runningIds: eventEnabledLoadingIds, guarded: guardEventEnabled } = useRowActionGuard<number | string>()

async function handleEventEnabledChange(row: WebhookEventVo, val: string | number | boolean): Promise<void> {
  const target = val === true || val === '1' ? '1' : '0'
  await guardEventEnabled(
    row.id,
    () => Promise.resolve(), // 无确认框：直接进动作；busy Set 已在同步段占位挡连点
    async () => {
      await changeWebhookEventEnabled(row.id, target)
      row.enabled = target
      // 目录状态变化影响测试发送下拉的可用项，重新拉取
      await loadEventOptionsFull()
      modal.msgSuccess(t('common.success'))
    }
  )
}

defineExpose({
  /** 供父组件在打开表单/测试对话框时兜底重拉全量下拉（防重入逻辑在本组件内） */
  reloadOptions: loadEventOptionsFull,
  /** 下拉数据源的加载态/失败态（父组件的订阅多选与测试发送下拉据此显示进度与重试） */
  optionsLoading: eventOptionsLoading,
  optionsError: eventOptionsError,
  /** 下拉候选的总数与截断标记（超过全量硬上限时父组件显示可见提示） */
  optionsTotal: eventOptionsTotal,
  optionsTruncated: eventOptionsTruncated
})
</script>

<style lang="scss" scoped>
.result-pre {
  margin: 0;
  padding: 8px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow: auto;
}
</style>
