<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="90px">
        <el-form-item :label="t('webHook.log.search.eventType')" prop="eventType">
          <el-input
            v-model="queryParams.eventType"
            :placeholder="t('webHook.log.search.phEventType')"
            :aria-label="t('webHook.log.search.eventType')"
            clearable
            class="w-[220px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('webHook.log.search.status')" prop="status">
          <el-select
            :aria-label="t('webHook.log.search.status')"
            v-model="queryParams.status"
            :placeholder="t('webHook.log.search.phStatus')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_common_status" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('webHook.log.search.deadLetter')" prop="deadLetter">
          <el-select
            :aria-label="t('webHook.log.search.deadLetter')"
            v-model="queryParams.deadLetter"
            :placeholder="t('webHook.log.search.phDeadLetter')"
            clearable
            class="w-[160px]"
          >
            <el-option :label="t('webHook.log.search.deadLetterOnly')" :value="true" />
            <el-option :label="t('webHook.log.search.deadLetterExclude')" :value="false" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('webHook.log.search.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD HH:mm:ss"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete()"
          v-hasPermi="['system:webHook:log:remove']"
        >
          {{ t('webHook.log.btn.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :loading="cleanLoading"
          @click="handleClean"
          v-hasPermi="['system:webHook:log:clean']"
        >
          {{ t('webHook.log.btn.clean') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="RefreshRight"
          :disabled="multiple"
          @click="handleRetry"
          v-hasPermi="['system:webHook:log:retry']"
        >
          {{ t('webHook.log.btn.retry') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Refresh"
          :loading="replayLoading"
          @click="handleReplayDeadLetters"
          v-hasPermi="['system:webHook:log:retry']"
        >
          {{ t('webHook.log.btn.replayDeadLetters') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Download"
          :loading="exportLoading"
          @click="handleExport"
          v-hasPermi="['system:webHook:log:query']"
        >
          {{ t('webHook.log.btn.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Timer"
          :loading="asyncExportLoading"
          @click="handleAsyncExport"
          v-hasPermi="['system:webHook:log:query']"
        >
          {{ t('common.asyncExport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Close" @click="handleClose">{{ t('common.close') }}</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="11" :rows="8" />
      <el-table
        v-else
        ref="logTableRef"
        v-loading="loading"
        :data="logList"
        :row-key="(row: SysWebHookLog) => String(row.id)"
        @selection-change="handleSelectionChange"
        :default-sort="sortArrow"
        @sort-change="handleSortChange"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('webHook.log.column.id')"
          width="90"
          align="center"
          prop="id"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('webHook.log.column.hookName')"
          align="center"
          prop="hookName"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('webHook.log.column.eventType')"
          align="center"
          prop="eventType"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="{ row }">{{ formatEventType(row.eventType) }}</template>
        </el-table-column>
        <el-table-column
          :label="t('webHook.log.column.targetUrl')"
          align="center"
          prop="targetUrl"
          min-width="220"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('webHook.log.column.statusCode')"
          align="center"
          prop="statusCode"
          width="90"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('webHook.log.column.costMs')"
          align="center"
          prop="costMs"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('webHook.log.column.status')"
          align="center"
          prop="status"
          width="90"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="statusTagType(scope.row.status)" size="small">
              {{ statusLabel(scope.row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('webHook.log.column.retryCount')"
          align="center"
          prop="retryCount"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ scope.row.retryCount ?? 0 }}/{{ scope.row.maxRetryCount ?? 0 }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('webHook.log.column.retryState')" align="center" prop="deadLetter" width="120">
          <template #default="scope">
            <el-tag
              v-if="retryStateOf(scope.row as SysWebHookLog)"
              :type="retryStateTagType(scope.row as SysWebHookLog)"
              size="small"
            >
              {{ t(`webHook.log.retryState.${retryStateOf(scope.row as SysWebHookLog)}`) }}
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('webHook.log.column.nextRetryTime')"
          align="center"
          prop="nextRetryTime"
          width="170"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ parseTime(scope.row.nextRetryTime) || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('webHook.log.column.createTime')"
          align="center"
          prop="createTime"
          width="180"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" align="center" class-name="small-padding fixed-width">
          <template #default="scope">
            <el-button link type="primary" icon="View" @click="handleView(scope.row as SysWebHookLog)">
              {{ t('webHook.log.btn.view') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <list-empty :load-error="loadError" @retry="retryLoad" />
        </template>
      </el-table>
    </Transition>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 推送记录详情对话框 -->
    <el-dialog
      :title="t('webHook.log.detail.title')"
      v-model="detailOpen"
      width="min(90%, 720px)"
      append-to-body
      destroy-on-close
    >
      <el-descriptions :column="2" border class="mb15">
        <el-descriptions-item :label="t('webHook.log.column.id')">{{ currentLog?.id }}</el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.hookName')">
          {{ currentLog?.hookName || '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.eventType')">
          {{ currentLog ? formatEventType(currentLog.eventType) : '' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.status')">
          <el-tag :type="statusTagType(currentLog?.status)" size="small">
            {{ statusLabel(currentLog?.status || '1') }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.targetUrl')" :span="2">
          {{ currentLog?.targetUrl }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.statusCode')">
          {{ currentLog?.statusCode ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.costMs')">{{ currentLog?.costMs }}</el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.detail.retryCount')">
          {{ currentLog?.retryCount ?? 0 }}/{{ currentLog?.maxRetryCount ?? 0 }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.detail.retryState')">
          <el-tag v-if="currentLog && retryStateOf(currentLog)" :type="retryStateTagType(currentLog)" size="small">
            {{ t(`webHook.log.retryState.${retryStateOf(currentLog)}`) }}
          </el-tag>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.detail.nextRetryTime')">
          {{ parseTime(currentLog?.nextRetryTime) || '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.detail.payloadTruncated')">
          {{ currentLog?.payloadTruncated ? t('common.yes') : t('common.no') }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.column.createTime')" :span="2">
          {{ parseTime(currentLog?.createTime) || '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.log.detail.payload')" :span="2">
          <pre
            class="m-0 max-h-[260px] overflow-auto rounded-md bg-[var(--el-fill-color-light)] p-2.5 text-xs leading-[1.6] whitespace-pre-wrap break-all"
            >{{ formatPayload(currentLog?.payload) }}</pre>
        </el-descriptions-item>
        <el-descriptions-item v-if="currentLog?.response" :label="t('webHook.log.detail.response')" :span="2">
          <pre
            class="m-0 max-h-[260px] overflow-auto rounded-md bg-[var(--el-fill-color-light)] p-2.5 text-xs leading-[1.6] whitespace-pre-wrap break-all"
            >{{ currentLog.response }}</pre>
        </el-descriptions-item>
        <el-descriptions-item v-if="currentLog?.errorMsg" :label="t('webHook.log.detail.errorMsg')" :span="2">
          <pre
            class="m-0 max-h-[260px] overflow-auto rounded-md bg-[var(--el-fill-color-light)] p-2.5 text-xs leading-[1.6] whitespace-pre-wrap break-all text-[var(--el-color-danger)]"
            >{{ currentLog.errorMsg }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" @click="detailOpen = false">{{ t('common.confirm') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="SysWebHookLog">
import { applySortChange, type SortEffect } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import {
  listWebHookLog,
  delWebHookLog,
  cleanWebHookLog,
  retryWebHookLog,
  replayWebHookDeadLetters,
  exportWebHookLog
} from '@/api/system/webHook'
import { submitAsyncExport } from '@/api/system/asyncExport'
import type { SysWebHookLog } from '@/types/api/system/webHook'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import { addDateRange, selectDictLabel, selectDictTagType, type ElTagType } from '@/utils/stepby'
import type { WebHookLogQueryParams } from '@/types/api/system/webHook'
import type { FormInstance } from 'element-plus'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useRowActionGuard } from '@/composables/useRowActionGuard'

const { t, te } = useI18n()

/**
 * 事件键显示翻译（批次十九收尾：collect-warnings 实证 eventType 原始值如
 * `login.success` 形如 i18n 键被误判泄漏——本质是展示层未翻译）。
 * 约定：目录键 `a.b` → i18n `webHook.eventType.a_b`（点转下划线）；
 * te() 不存在的键（自定义事件名）如实显示原值，符合"目录外事件原样"语义。
 */
function formatEventType(key: string | null | undefined): string {
  if (!key) return ''
  const i18nKey = `webHook.eventType.${key.replaceAll('.', '_')}`
  return te(i18nKey) ? t(i18nKey) : key
}
const queryRef = useTemplateRef<FormInstance>('queryRef')
const logTableRef = useTemplateRef('logTableRef')
const { sys_common_status } = useDict('sys_common_status')

const dateRange = ref<string[]>([])
const defaultSort = ref<SortEffect>({ prop: 'createTime', order: 'descending' })

const queryParams = ref<WebHookLogQueryParams & { pageNum: number; pageSize: number }>({
  pageNum: 1,
  pageSize: 10,
  eventType: undefined,
  status: undefined,
  deadLetter: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})

// 只读接入（仅 listApi + deleteApi）：列表/查询/多选/删除走 useCrudTable，
// 清空/重试/导出/关闭/详情保留手写；form 相关为契约占位（只读模式不暴露表单流程）
const {
  dataList: logList,
  loading,
  showSearch,
  ids,
  multiple,
  total,
  getList,
  loadError,
  retryLoad,
  handleQuery,
  handleDelete,
  handleSelectionChange
} = useCrudTable<SysWebHookLog, WebHookLogQueryParams & { pageNum: number; pageSize: number }>({
  listApi: (params) =>
    listWebHookLog(addDateRange({ ...params } as Record<string, unknown>, dateRange.value) as WebHookLogQueryParams),
  deleteApi: delWebHookLog,
  idField: 'id',
  defaultForm: () => ({}) as SysWebHookLog,
  titleKey: 'webHook.log.title',
  deleteTipKey: 'webHook.log.tip.confirmDelete',
  queryParams,
  form: ref<SysWebHookLog>({} as SysWebHookLog),
  formRef: ref<FormInstance | null>(null),
  queryRef,
  // 迁移等价性：原页面无 URL 查询同步，关闭以保持行为零变化
  syncQueryToUrl: false
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

const cleanLoading = ref(false)
const detailOpen = ref(false)
const currentLog = ref<SysWebHookLog | null>(null)

// b444：状态文案必须取 `sys_common_status` 字典，不能手写二元分支。
//
// 缺陷本体与 b439 的 `MyLoginPanel` 逐字同形：**同一页**里筛选下拉（第 23 行）
// 用 `<el-option v-for="dict in sys_common_status">`，而列渲染（第 173 行）与
// 详情（第 228 行）走这个手写函数 `status === '0' ? 成功 : 失败`——
// ① 二元分支把**未知值**都说成「失败」（字典版未命中显示原 code，至少可诊断）；
// ② 管理员在字典页把词改成语境更贴切的（如「投递成功/投递失败」）后，
//    下拉变了、表格列与详情不变 —— 同一字段在同一屏内出现两套措辞。
//
// 用 `selectDictLabel`：未命中时返回**原值**（不是空串），与
// `common::excel::dict_label_or_code` 的服务端语义逐字一致。
function statusLabel(status?: string): string {
  if (status === undefined || status === '') return ''
  return selectDictLabel(sys_common_status.value, status)
}

/**
 * b444：标签颜色也走字典的 `elTagType`，不再写 `status === '0' ? 'success' : 'danger'`。
 *
 * 与 `statusLabel` 同一理由：字典是唯一事实源，`sys_common_status` 的每一档都带
 * `elTagType`（`DictTag` 组件即按它取色）。手写二元分支在管理员加第三档
 * （如「超时」）后会把它渲染成 danger，而字典里那一档可能标的是 warning。
 * 未命中（`elTagType` 缺失）返回 undefined ⇒ EP 用默认样式，与 `DictTag` 一致。
 *
 * b445：取色逻辑收敛到 `selectDictTagType`（`utils/stepby.ts`），与 `DictTag` 共用
 * 同一份档位表。b444 当时在本页手写了一份 find + 五个字面量比较，而全站另有 6 处
 * 同类页仍在手写二元色档 —— 一份实现才能"改一处等于改一类"。
 */
function statusTagType(status?: string): ElTagType | undefined {
  return selectDictTagType(sys_common_status.value, status)
}

type RetryState = 'scheduled' | 'dead' | 'unretryable' | 'stopped'

/**
 * b658：推送记录自动重试状态派生（与服务端 dead_letter/next_retry_time/payload_truncated 同口径）。
 * - 成功行不显示重试状态；
 * - 载荷截断：不可重试（后端 fail-closed，禁止发出损坏原文）；
 * - deadLetter：自动重试耗尽或不可投递（死信，保留人工重试）；
 * - nextRetryTime 存在：已排队等待下次自动重试；
 * - 其余失败（测试发送/历史存量/已由人工接管）：未自动排队。
 */
function retryStateOf(
  row: Pick<SysWebHookLog, 'status' | 'deadLetter' | 'nextRetryTime' | 'payloadTruncated'>
): RetryState | '' {
  if (row.status === '0') return ''
  if (row.payloadTruncated) return 'unretryable'
  if (row.deadLetter) return 'dead'
  if (row.nextRetryTime) return 'scheduled'
  return 'stopped'
}

function retryStateTagType(
  row: Pick<SysWebHookLog, 'status' | 'deadLetter' | 'nextRetryTime' | 'payloadTruncated'>
): ElTagType | undefined {
  switch (retryStateOf(row)) {
    case 'scheduled':
      return 'warning'
    case 'dead':
    case 'unretryable':
      return 'danger'
    case 'stopped':
      return 'info'
    default:
      return undefined
  }
}

function formatPayload(payload: string | null | undefined): string {
  if (!payload) return '-'
  try {
    return JSON.stringify(JSON.parse(payload), null, 2)
  } catch {
    return payload
  }
}

// 返回按钮
function handleClose() {
  tab.closeOpenPage({ path: '/system/webHook' })
}

/**
 * b604：`table.sort()` 必 emit `sort-change`。重置时先落默认排序并忽略该事件，
 * 避免「handleQuery 一次 + sort-change 再取一次」双请求及排序方向漂移。
 */
let suppressSortChange = false

/** 重置按钮操作（含时间范围与排序状态，保留手写：需恢复表格默认排序） */
function resetQuery() {
  dateRange.value = []
  queryRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  queryParams.value.pageNum = 1
  queryParams.value.orderByColumn = defaultSort.value.prop
  queryParams.value.isAsc = defaultSort.value.order
  suppressSortChange = true
  logTableRef.value?.sort(defaultSort.value.prop, defaultSort.value.order)
  suppressSortChange = false
  getList()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams, () => defaultSort.value)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，保留手写以维持既有参数语义） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  if (suppressSortChange) return
  applySortChange(queryParams.value, column)
  getList()
}

/** 详情按钮操作 */
function handleView(row: SysWebHookLog) {
  currentLog.value = { ...row }
  detailOpen.value = true
}

/** 清空按钮操作 */
function handleClean() {
  if (cleanLoading.value) return
  cleanLoading.value = true
  modal
    .confirm(t('webHook.log.tip.confirmClean'))
    .then(() => cleanWebHookLog())
    .then(() => {
      getList()
      modal.msgSuccess(t('webHook.log.cleanSuccess'))
    })
    .catch(() => {})
    .finally(() => {
      cleanLoading.value = false
    })
}

/**
 * 重试按钮操作
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：`modal\n  .confirm(...)` 之后才出网，
 * 确认框在途时页面没有闸（同页「清空」有 `cleanLoading`，这一支一个都没有）。
 * 重试是**向第三方真实投递**的动作，连点两次就是同一个事件投两遍 —— 对端收到两条回调，
 * 而我们这边第二次通常只落在 `data.failed`，用户完全看不出已经重复投递过。
 */
const { guarded: guardRetry } = useRowActionGuard<string>()

function handleRetry() {
  void guardRetry(
    `retry:${ids.value}`,
    () => modal.confirm(t('webHook.log.tip.confirmRetry', { ids: ids.value })),
    async () => {
      await retryWebHookLog(ids.value)
      modal.msgSuccess(t('webHook.log.retrySuccess'))
      getList()
    }
  )
}

/** b661：默认单批死信重放上限（与后端硬上限 200 配合；超出分多次点击推进） */
const DEAD_LETTER_REPLAY_LIMIT = 50
const replayLoading = ref(false)
const { guarded: guardReplayDeadLetters } = useRowActionGuard<string>()

/**
 * b661：一键重放当前筛选条件下的待处理死信。
 *
 * 复用 useRowActionGuard：确认框在途时同步闸已占位，避免连点弹出多个确认框；
 * 请求真正结束后才释放按钮 loading，刷新列表让父行死信标记/子行结果可见。
 */
function handleReplayDeadLetters() {
  if (replayLoading.value) return
  void guardReplayDeadLetters(
    'replay-dead-letters',
    () => modal.confirm(t('webHook.log.tip.confirmReplayDeadLetters', { limit: DEAD_LETTER_REPLAY_LIMIT })),
    async () => {
      replayLoading.value = true
      try {
        const res = await replayWebHookDeadLetters({
          hookId: queryParams.value.hookId,
          eventType: queryParams.value.eventType?.trim() || undefined,
          beginTime: dateRange.value?.[0]?.trim() || undefined,
          endTime: dateRange.value?.[1]?.trim() || undefined,
          limit: DEAD_LETTER_REPLAY_LIMIT
        })
        const result = res.data ?? { selected: 0, succeeded: 0, failed: 0, skipped: 0 }
        modal.msgSuccess(
          t('webHook.log.replaySuccess', {
            selected: result.selected,
            succeeded: result.succeeded,
            failed: result.failed,
            skipped: result.skipped
          })
        )
        getList()
      } catch {
        // 错误提示由请求拦截器统一处理；仅复位 loading 闸
      } finally {
        replayLoading.value = false
      }
    }
  )
}

/** 导出按钮操作 */
// b334：同步重入闸（b261/b272 同族；本页此前连 :loading 都没有，连点并发多份导出）。
// API 已透传 download 的 Promise<boolean>（b146 口径），此处用 finally 在请求真正结束时复位。
const exportLoading = ref(false)
function handleExport() {
  if (exportLoading.value) return
  exportLoading.value = true
  exportWebHookLog(
    addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value) as WebHookLogQueryParams
  ).finally(() => {
    exportLoading.value = false
  })
}

/** b634：异步导出——当前筛选条件提交后台任务，任务中心查看进度并下载 */
const asyncExportLoading = ref(false)
function handleAsyncExport() {
  if (asyncExportLoading.value) return
  asyncExportLoading.value = true
  const filters: Record<string, unknown> = {
    ...addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value)
  }
  delete filters.pageNum
  delete filters.pageSize
  submitAsyncExport({ module: 'web_hook_log', filters })
    .then(() => {
      modal.msgSuccess(t('common.asyncExportSubmitted'))
    })
    .catch(() => {})
    .finally(() => {
      asyncExportLoading.value = false
    })
}

getList()
</script>
