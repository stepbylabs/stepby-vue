<template>
  <div class="app-container notice-center-container">
    <!-- 顶部统计卡片 -->
    <el-row :gutter="16" class="mb-4">
      <el-col v-motion="staggerChildren(0)" :xs="24" :sm="12" :md="8">
        <el-card
          shadow="hover"
          class="summary-card summary-unread flex items-center p-5 rounded-lg transition-all duration-200 hover:-translate-y-1"
        >
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4 text-[28px] text-white">
            <svg-icon icon-class="message" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-[13px] mb-1.5 text-text-secondary">{{ t('noticeCenter.unread') }}</div>
            <div class="summary-value text-[26px] font-semibold leading-[1.2] text-text-primary">{{ unreadCount }}</div>
            <div class="summary-sub text-xs mt-1">{{ t('noticeCenter.unreadTip') }}</div>
          </div>
        </el-card>
      </el-col>
      <el-col v-motion="staggerChildren(1)" :xs="24" :sm="12" :md="8">
        <el-card
          shadow="hover"
          class="summary-card summary-total flex items-center p-5 rounded-lg transition-all duration-200 hover:-translate-y-1"
        >
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4 text-[28px] text-white">
            <svg-icon icon-class="list" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-[13px] mb-1.5 text-text-secondary">{{ t('noticeCenter.total') }}</div>
            <div class="summary-value text-[26px] font-semibold leading-[1.2] text-text-primary">{{ totalCount }}</div>
            <div class="summary-sub text-xs mt-1">{{ t('noticeCenter.totalTip') }}</div>
          </div>
        </el-card>
      </el-col>
      <el-col v-motion="staggerChildren(2)" :xs="24" :sm="12" :md="8">
        <el-card
          shadow="hover"
          class="summary-card summary-read flex items-center p-5 rounded-lg transition-all duration-200 hover:-translate-y-1"
        >
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4 text-[28px] text-white">
            <svg-icon icon-class="checkbox" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-[13px] mb-1.5 text-text-secondary">{{ t('noticeCenter.read') }}</div>
            <div class="summary-value text-[26px] font-semibold leading-[1.2] text-text-primary">
              {{ readCount }}
            </div>
            <div class="summary-sub text-xs mt-1">{{ t('noticeCenter.readTip') }}</div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 操作工具栏 -->
    <el-card shadow="never" class="toolbar-card mb-4">
      <div class="toolbar flex justify-between items-center flex-wrap gap-3">
        <div class="toolbar-left flex items-center">
          <el-radio-group :model-value="filterType" @update:model-value="setFilterType" @change="handleFilterChange">
            <el-radio-button value="all">{{ t('noticeCenter.filterAll') }}</el-radio-button>
            <el-radio-button value="unread">
              {{ t('noticeCenter.filterUnread') }}
              <Transition name="fade">
                <el-badge v-if="unreadCount > 0" :value="unreadCount" class="filter-badge ml-1" />
              </Transition>
            </el-radio-button>
            <el-radio-button value="notice">{{ t('noticeCenter.filterNotice') }}</el-radio-button>
            <el-radio-button value="announcement">{{ t('noticeCenter.filterAnnouncement') }}</el-radio-button>
          </el-radio-group>
        </div>
        <div class="toolbar-right flex items-center gap-2 flex-wrap">
          <el-input
            v-model="queryParams.noticeTitle"
            :placeholder="t('noticeCenter.searchPlaceholder')"
            :aria-label="t('noticeCenter.searchPlaceholder')"
            :maxlength="50"
            clearable
            class="w-[220px]"
            @keyup.enter="handleQuery"
            @clear="handleQuery"
          >
            <template #prefix>
              <svg-icon icon-class="search" />
            </template>
          </el-input>
          <el-button v-hasPermi="['system:notice:center:query', 'system:notice:list']" @click="handleQuery">
            <svg-icon icon-class="search" />
            {{ t('common.search') }}
          </el-button>
          <el-button @click="resetQuery">
            <svg-icon icon-class="refresh" />
            {{ t('common.reset') }}
          </el-button>
          <el-button
            v-hasPermi="['system:notice:center:markAllRead']"
            type="primary"
            :disabled="unreadCount === 0"
            :loading="markAllLoading"
            @click="handleMarkAllRead"
          >
            <svg-icon icon-class="checkbox" />
            {{ t('noticeCenter.markAllRead') }}
          </el-button>
          <el-button
            v-hasPermi="['system:notice:center:markBatchRead']"
            type="success"
            :disabled="selectedIds.length === 0"
            :loading="batchReadLoading"
            @click="handleBatchRead"
          >
            <svg-icon icon-class="checkbox" />
            {{ t('noticeCenter.batchRead') }} ({{ selectedIds.length }})
          </el-button>
        </div>
      </div>
    </el-card>

    <!-- 未读筛选提示（仅未读筛选模式下显示） -->
    <el-alert
      v-if="filterType === 'unread' && noticeList.length === 0 && !loading"
      v-motion="slideInRight"
      :title="t('noticeCenter.noUnreadTip')"
      type="success"
      show-icon
      :closable="false"
      class="mb-3"
    />

    <!-- 通知列表 -->
    <el-card shadow="never" class="list-card" v-loading="loading">
      <el-table
        :data="noticeList"
        :row-key="(row: SysNotice) => String(row.noticeId)"
        @selection-change="handleSelectionChange"
        @row-click="handleRowClick"
      >
        <el-table-column type="selection" width="48" :selectable="canSelect" />
        <el-table-column :label="t('noticeCenter.colStatus')" width="90">
          <template #default="{ row }">
            <Transition name="fade">
              <el-tag v-if="!isRead(row)" key="unread" type="danger" size="small" effect="dark">
                {{ t('noticeCenter.unreadTag') }}
              </el-tag>
              <el-tag v-else key="read" type="info" size="small">
                {{ t('noticeCenter.readTag') }}
              </el-tag>
            </Transition>
          </template>
        </el-table-column>
        <el-table-column :label="t('noticeCenter.colType')" width="100">
          <template #default="{ row }">
            <el-tag :type="row.noticeType === '1' ? 'warning' : 'success'" size="small">
              {{ selectDictLabel(sys_notice_type, row.noticeType) || '-' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="noticeTitle" :label="t('noticeCenter.colTitle')" min-width="280" show-overflow-tooltip>
          <template #default="{ row }">
            <span :class="{ 'font-semibold text-text-primary': !isRead(row) }">{{ row.noticeTitle }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="createBy" :label="t('noticeCenter.colCreateBy')" width="120" />
        <el-table-column prop="createTime" :label="t('noticeCenter.colCreateTime')" width="170">
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="160" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="!isRead(row)"
              v-hasPermi="['system:notice:center:markRead']"
              type="primary"
              link
              size="small"
              @click.stop="handleMarkRead(row)"
            >
              {{ t('noticeCenter.markRead') }}
            </el-button>
            <el-button
              v-hasPermi="['system:notice:center:query', 'system:notice:list']"
              type="info"
              link
              size="small"
              @click.stop="handleViewDetail(row)"
            >
              {{ t('common.detail') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <!-- 失败/空态分形（ListEmpty 单一实现）：加载失败显示「重试」，成功无数据保留原文案 -->
          <list-empty :load-error="loadError" @retry="retryLoad">
            <el-empty :description="filterType === 'unread' ? t('noticeCenter.noUnreadTip') : t('common.empty')" />
          </list-empty>
        </template>
      </el-table>

      <pagination
        v-show="total > 0"
        :total="total"
        v-model:page="queryParams.pageNum"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </el-card>

    <!-- 详情对话框 -->
    <el-dialog
      v-model="detailVisible"
      :title="t('noticeCenter.detailTitle')"
      width="min(80%, 720px)"
      append-to-body
      destroy-on-close
    >
      <Transition mode="out-in" name="fade-slide">
        <div v-if="currentNotice" :key="currentNotice?.noticeId" class="notice-detail">
          <h2 class="notice-detail-title m-0 mb-4 text-xl text-text-primary">{{ currentNotice.noticeTitle }}</h2>
          <div class="notice-detail-meta flex items-center gap-4 text-[13px] text-text-secondary">
            <el-tag :type="currentNotice.noticeType === '1' ? 'warning' : 'success'" size="small">
              {{ selectDictLabel(sys_notice_type, currentNotice.noticeType) || '-' }}
            </el-tag>
            <span class="meta-item inline-flex">{{ t('noticeCenter.colCreateBy') }}: {{ currentNotice.createBy }}</span>
            <span class="meta-item inline-flex">
              {{ t('noticeCenter.colCreateTime') }}: {{ parseTime(currentNotice.createTime) }}
            </span>
          </div>
          <el-divider />
          <div
            class="notice-detail-content leading-[1.8] text-text-regular min-h-[120px]"
            v-html="sanitizeHtml(currentNotice.noticeContent || t('noticeCenter.noContent'))"
          ></div>
        </div>
      </Transition>
      <template #footer>
        <el-button @click="detailVisible = false">{{ t('common.close') }}</el-button>
        <el-button
          v-if="currentNotice && !isRead(currentNotice)"
          type="primary"
          @click="handleDialogMarkRead(currentNotice)"
        >
          {{ t('noticeCenter.markRead') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import modal from '@/plugins/modal'
import { listNotice, getNotice } from '@/api/system/notice'
import useNoticeStore from '@/store/modules/notice'
import { useMotionPresets } from '@/composables/useMotion'
import { useCrudTable } from '@/composables/useCrudTable'
import { useDict } from '@/utils/dict'
import { selectDictLabel } from '@/utils/stepby'
import { createLatestGuard } from '@/composables/latestRequest'
import { sanitizeHtml } from '@/utils/index'
import { toPositiveInt } from '@/utils/validate'
import { writeIf } from '@/utils/epModel'
import type { SysNotice } from '@/types'
import type { NoticeQueryParams } from '@/types/api/system/notice'
import type { FormInstance } from 'element-plus'

const { t } = useI18n()
// b440：公告类型与全站同尺——取 `sys_notice_type` 字典（1 通知 / 2 公告）
const { sys_notice_type } = useDict('sys_notice_type')
const { staggerChildren, slideInRight } = useMotionPresets()

// P1 修复: 使用共享 notice store，readIds / unreadCount 与 HeaderNotice 联动
const noticeStore = useNoticeStore()

const queryParams = ref<NoticeQueryParams>({
  pageNum: 1,
  pageSize: 10,
  noticeTitle: undefined,
  noticeType: undefined,
  createBy: undefined,
  // 通知中心是**用户面**：只应看到正常态公告（关闭态属管理面，公告管理页仍可全量查看）。
  // 改造前不带 status ⇒ 列表里出现已停用公告，而铃铛角标与"全部已读"都不认它，
  // 那些行会永远显示"未读"且点不掉（b80 P-B）。
  status: '0',
  // 'unread' 档由服务端过滤（undefined = 不过滤）
  isRead: undefined
})

// 纯展示页（无删除/表单流程）：仅迁移 list/query 可迁部分。
// listNotice 返回后需把每条记录的 isRead 合并进共享 store（跨组件已读联动），
// 通过 listApi 包装在返回链上等价表达。
const {
  dataList: noticeList,
  loading,
  total,
  getList,
  loadError,
  retryLoad,
  handleQuery
} = useCrudTable<SysNotice, NoticeQueryParams>({
  listApi: (params) =>
    listNotice(params).then((res) => {
      // P1 修复: 同步 noticeStore 的 readIds（包含当前页可见的已读状态）
      // listNotice 返回的每条记录带 isRead 字段，将其合并到 store
      const newReadIds = new Set(noticeStore.readIds)
      for (const item of res.rows || []) {
        if (item.isRead && item.noticeId != null) {
          newReadIds.add(item.noticeId)
        }
      }
      noticeStore.readIds = newReadIds
      return res
    }),
  idField: 'noticeId',
  defaultForm: () => ({}) as SysNotice,
  titleKey: 'noticeCenter.title',
  queryParams,
  form: ref<SysNotice>({} as SysNotice),
  formRef: ref<FormInstance | null>(null),
  queryRef: ref<FormInstance | null>(null),
  // 迁移等价性：原页面无 URL 查询同步，关闭以保持行为零变化
  syncQueryToUrl: false
})

// 订阅 store 的 unreadCount（跨组件同步）
const unreadCount = computed(() => noticeStore.unreadCount)
// 卡片"全部/已读"的分母取 store.totalCount（listTop 同一次往返下发的可见总数），
// 不取列表 total：列表 total 随筛选变化，'unread' 档下它就是未读数，减出来的"已读"是假数字
const totalCount = computed(() => noticeStore.totalCount)
// "已读"由 store 的 getter 做减法（两个计数同源同次往返），页面不再自行拿列表 total 去减
const readCount = computed(() => noticeStore.readCount)
// 订阅 store 的 readIds（跨组件同步已读状态）
const readIds = computed(() => noticeStore.readIds)
const filterType = ref<'all' | 'unread' | 'notice' | 'announcement'>('all')
// EP radio-group 写回是宽联合：四档筛选即全部值域，越界值丢弃
const setFilterType = writeIf(
  filterType,
  (v): v is 'all' | 'unread' | 'notice' | 'announcement' =>
    v === 'all' || v === 'unread' || v === 'notice' || v === 'announcement'
)
const selectedIds = ref<number[]>([])
const detailVisible = ref(false)
const currentNotice = ref<SysNotice | null>(null)
// b184：详情取数竞态守卫（b181/b183 同族）——handleViewDetail 异步 getNotice 后写
// currentNotice + 打开弹窗，连点两行/深链快速切换时先发后到会把 A 的正文显示成 B 的。
// 与列表时间线分离，只判"详情落地"这一条链（行点击 / 深链 watcher 都汇入 handleViewDetail）。
const detailGuard = createLatestGuard()
// P1 修复: 加载状态绑定到按钮，防止重复点击
const markAllLoading = ref(false)
const batchReadLoading = ref(false)

// 'unread' 档改由服务端过滤（b80 P-B）。改造前这里是
// `noticeList.filter(n => !isRead(n))`——**只过滤当前页**，而分页 total 仍是全量，
// 于是"未读 3 条 / 共 20 条 / 第 2 页空页"三个结论同时成立且互相矛盾。
// 现在 queryParams.isRead 进 SQL（与铃铛角标同一谓词），列表数据即筛选结果。

// 判断通知是否已读：**服务端逐行下发的 row.isRead** 为主（b79 P3 起该字段真实存在），
// store.readIds 作补集——用于"在铃铛里刚标记过、本页尚未重查"的行。
// 两个来源都只会把"真已读"标成已读（readIds 失败会回滚，见 store.markRead 的 catch），
// 所以并集不会把未读说成已读；反过来只取一个来源都会漏（只取 row 会漏铃铛侧刚标记的，
// 只取 store 会在刷新后把服务端已读的行退回未读——那正是 b79 P3 的原始缺陷）。
function isRead(notice: SysNotice): boolean {
  return notice.isRead === true || readIds.value.has(notice.noticeId as number)
}

// 可选择行（已读行不可选，避免重复标记）
function canSelect(row: SysNotice): boolean {
  return !isRead(row)
}

// 重置
function resetQuery() {
  queryParams.value.noticeTitle = undefined
  queryParams.value.noticeType = undefined
  queryParams.value.createBy = undefined
  queryParams.value.isRead = undefined
  filterType.value = 'all'
  handleQuery()
}

// 筛选档位 ⇒ 查询参数（noticeType 与 isRead 两个轴都由后端过滤）
function handleFilterChange() {
  queryParams.value.noticeType =
    filterType.value === 'notice' ? '1' : filterType.value === 'announcement' ? '2' : undefined
  queryParams.value.isRead = filterType.value === 'unread' ? '0' : undefined
  // 换档即回到第 1 页：筛选后的 total 变了，停在原页码会落进空页
  queryParams.value.pageNum = 1
  getList()
}

// 选择行变化
function handleSelectionChange(selection: SysNotice[]) {
  selectedIds.value = selection.map((n) => n.noticeId as number)
}

/** b218：标记已读完成后同步清选中集——批量已读与全部已读共用一把尺，避免两处漂移。
 *  noticeList 整体替换（map 生成新对象）会让 el-table 依 row-key 重新渲染、清掉勾选态，
 *  但 selectedIds 是独立的 ref，必须显式清空，否则"批量已读 (N)"按钮计数残留、可再点。 */
function clearSelectionAfterRead(): void {
  selectedIds.value = []
}

// 标记单条已读
async function handleMarkRead(row: SysNotice): Promise<boolean> {
  if (!row.noticeId) return false
  try {
    // P1 修复: 通过 store 标记已读（自动更新 readIds + unreadCount + topNotices）
    await noticeStore.markRead(row.noticeId)
    // 同步更新当前页列表项的 isRead 字段（影响 canSelect / 模板渲染）
    const idx = noticeList.value.findIndex((n: SysNotice) => n.noticeId === row.noticeId)
    if (idx !== -1) {
      noticeList.value[idx] = { ...noticeList.value[idx], isRead: true }
    }
    modal.msgSuccess(t('common.success'))
    return true
  } catch (e) {
    // b331：markRead 走 request 层，失败已由 errorHub 统一弹窗（带后端理由/traceId）；
    // 此处再弹一条笼统「操作失败」= 同一次失败两条提示（b325 双 toast 纪律）。
    if (import.meta.env.DEV) console.error('[noticeCenter] markRead 失败', e)
    return false
  }
}

// 对话框内标记已读：只有真正成功才关窗。
// b345：此前无条件 `await handleMarkRead(row); detailVisible=false`，而 handleMarkRead
// 的 catch 吞掉失败 ⇒ API 失败（errorHub 已弹）时对话框照样消失，用户看不到仍为未读
// 的那一行，误以为已处理完，怀疑弹窗/列表状态不一致。
async function handleDialogMarkRead(row: SysNotice) {
  const ok = await handleMarkRead(row)
  if (ok) detailVisible.value = false
}

// 批量标记已读
async function handleBatchRead() {
  if (batchReadLoading.value) return
  if (selectedIds.value.length === 0) return
  batchReadLoading.value = true
  try {
    await modal.confirm(t('noticeCenter.batchReadConfirm', { count: selectedIds.value.length }))
    // P1 修复: 通过 store 批量标记已读（自动更新 readIds + unreadCount + topNotices）
    await noticeStore.markBatchRead(selectedIds.value)
    // 同步更新当前页列表项的 isRead 字段
    const idSet = new Set(selectedIds.value)
    noticeList.value = noticeList.value.map((n: SysNotice) =>
      idSet.has(n.noticeId as number) ? { ...n, isRead: true } : n
    )
    clearSelectionAfterRead()
    modal.msgSuccess(t('common.success'))
  } catch (e) {
    // b331：取消是正常分支；API 失败已由 request 层 errorHub 提示，此处不再重复弹窗
    if (e !== 'cancel' && import.meta.env.DEV) console.error('[noticeCenter] batchRead 失败', e)
  } finally {
    batchReadLoading.value = false
  }
}

// 全部标记已读
async function handleMarkAllRead() {
  if (markAllLoading.value) return
  if (unreadCount.value === 0) return
  markAllLoading.value = true
  try {
    await modal.confirm(t('noticeCenter.markAllReadConfirm'))
    // P1 修复: 使用服务端 markAllUnreadRead 接口，跨页未读也会被标记
    // 原 markNoticeReadAll(ids) 仅能标记当前页 IDs，跨页未读会遗漏
    const count = await noticeStore.markAllUnreadRead()
    // 同步更新当前页列表项的 isRead 字段
    noticeList.value = noticeList.value.map((n: SysNotice) => ({ ...n, isRead: true }))
    clearSelectionAfterRead()
    modal.msgSuccess(
      count > 0 ? t('noticeCenter.markAllReadSuccessCount', { count }) : t('noticeCenter.markAllReadSuccess')
    )
  } catch (e) {
    // b331：同上——确认取消正常返回；API 失败由 request 层统一提示
    if (e !== 'cancel' && import.meta.env.DEV) console.error('[noticeCenter] markAllRead 失败', e)
  } finally {
    markAllLoading.value = false
  }
}

// 查看详情
async function handleViewDetail(row: SysNotice) {
  // b184：每次进入详情都是一次新身份切换——作废在飞详情并取票；落地处判票，
  // 旧响应后到直接丢弃，不会把弹窗正文写成另一条公告（行点击/深链共用这条链）。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  try {
    const res = await getNotice(row.noticeId!)
    if (!detailGuard.isCurrent(ticket)) return
    if (!res.data) {
      // 200 无载荷：没有可展示的正文，不打开空详情（也不把该条标成已读）
      //
      // b474：**必须给出可读提示**。原实现直接 `return`——用户点"详情"/点行、
      // 或深链 `?id=` 进入时界面毫无反应（且 `clearDeepLinkQuery` 已把 id 清掉，
      // 连重试入口都没有），与"按钮坏了"同形。
      modal.msgWarning(t('noticeCenter.notFound'))
      return
    }
    currentNotice.value = res.data
    detailVisible.value = true
    // 如果未读，自动标记为已读
    if (!isRead(row)) {
      await handleMarkRead(row)
    }
  } catch (e) {
    // b331：getNotice / handleMarkRead 均走 request 层，失败已统一提示，不再重复弹窗
    if (import.meta.env.DEV) console.error('[noticeCenter] viewDetail 失败', e)
  }
}

// 点击行查看详情（排除 checkbox 列点击，避免与选择冲突）
function handleRowClick(row: SysNotice, column: { property?: string; label?: string } | null) {
  // 点击选择列（property 为 undefined）或操作列时不触发详情查看
  if (!column || column.property === undefined) return
  handleViewDetail(row)
}

/**
 * 深链打开指定公告（b131）：工作台「查看公告」跳转的是
 * `/system/notice-center?id={noticeId}`，而本页此前**从未消费 `route.query.id`**
 * （全仓 `query.id` 读点实测 0 处）⇒ 点击后只停在列表，用户还得自己去找那一条。
 * 本页身份不含 query（页签/组件 key 均按 path），因此必须用 watcher 跟随 `id` 变化，
 * 不能只在 setup 里读一次。
 */
const route = useRoute()
const router = useRouter()

/**
 * b354 同族（b172 recording 页确立的模式）：深链落地后清掉 `?id`——否则刷新/分享
 * 链接会反复自动开窗、重复发起 getNotice（公告已删时每次进入还重复弹"公告不存在"）。
 * replace 不产生历史记录；清参触发 query watcher 空转一次（无 id 早退），无副作用。
 */
function clearDeepLinkQuery(): void {
  const { id: _drop, ...rest } = route.query
  router.replace({ query: rest }).catch(() => null)
}

async function openNoticeFromQuery(): Promise<void> {
  const noticeId = toPositiveInt(route.query.id)
  if (!noticeId) return
  clearDeepLinkQuery()
  // 列表里已有该行时直接复用（含 isRead 状态）；否则按 id 取详情。
  const inList = noticeList.value.find((n: SysNotice) => n.noticeId === noticeId)
  await handleViewDetail(inList || ({ noticeId } as SysNotice))
}

watch(
  () => route.query.id,
  () => {
    void openNoticeFromQuery()
  }
)

onMounted(() => {
  getList()
  void openNoticeFromQuery()
})
</script>

<style lang="scss" scoped>
/* 覆盖 .app-container 的 padding: 20px（需 scoped 优先级） */
.notice-center-container {
  padding: 16px;
}

.summary-card {
  transition: all 0.3s ease;

  .summary-sub {
    color: var(--el-text-color-placeholder);
  }

  &.summary-unread .summary-icon {
    background: linear-gradient(135deg, #f56c6c, #f78989);
  }

  &.summary-total .summary-icon {
    background: linear-gradient(135deg, #409eff, #66b1ff);
  }

  &.summary-read .summary-icon {
    background: linear-gradient(135deg, #67c23a, #85ce61);
  }
}

/* 通知列表表格行 hover/状态切换过渡（标记已读时渐隐效果） */
:deep(.el-table__row) {
  transition:
    background-color 0.3s ease,
    opacity 0.3s ease,
    transform 0.2s ease;
}

/* 状态标签切换过渡 */
:deep(.el-tag) {
  transition: all 0.2s ease;
}

.filter-badge {
  :deep(.el-badge__content) {
    /* a11y：正文最小 12px（原 11px 低于全站可读性基线） */
    font-size: 12px;
  }
}

.notice-detail {
  .notice-detail-content {
    :deep(p) {
      margin: 8px 0;
    }
  }
}

// 响应式适配
@media screen and (max-width: 768px) {
  .toolbar {
    flex-direction: column;
    align-items: stretch !important;

    .toolbar-left,
    .toolbar-right {
      justify-content: center;
    }
  }
}

// 暗色模式适配：summary-sub 在暗色模式下使用 secondary 色而非 placeholder 色
html.dark .summary-sub {
  color: var(--el-text-color-secondary);
}
</style>
