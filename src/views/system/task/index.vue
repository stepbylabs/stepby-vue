<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('task.search.taskType')" prop="taskType">
          <el-select
            :aria-label="t('task.search.taskType')"
            v-model="queryParams.taskType"
            :placeholder="t('task.search.phTaskType')"
            clearable
            class="w-[160px]"
          >
            <el-option :label="t('task.form.taskTypeOperLog')" value="operlog_export" />
            <el-option :label="t('task.form.taskTypeAsyncExport')" value="async_export" />
            <el-option :label="t('task.form.taskTypeAsyncImport')" value="async_import" />
            <el-option :label="t('task.form.taskTypeReplay')" value="replay" />
            <el-option :label="t('task.form.taskTypeOther')" value="other" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('task.search.status')" prop="status">
          <el-select
            :aria-label="t('task.search.status')"
            v-model="queryParams.status"
            :placeholder="t('task.search.phStatus')"
            clearable
            class="w-[140px]"
          >
            <el-option :label="t('task.form.statusWaiting')" value="pending" />
            <el-option :label="t('task.form.statusRunning')" value="running" />
            <el-option :label="t('task.form.statusCompleted')" value="success" />
            <el-option :label="t('task.form.statusFailed')" value="failed" />
            <el-option :label="t('task.form.statusCancelled')" value="cancelled" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('task.search.operator')" prop="operator">
          <el-input
            v-model="queryParams.operator"
            :placeholder="t('task.search.phOperator')"
            :aria-label="t('task.search.operator')"
            :maxlength="30"
            clearable
            class="w-[160px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('task.search.createTime')" prop="createTime">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            class="w-[240px]"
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
        <el-button type="primary" plain icon="Download" @click="presetDialogVisible = true">
          {{ t('exportPreset.manage') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete()"
          v-hasPermi="['system:task:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" :columns="columns" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="9" :rows="8" />
      <el-table
        v-else
        ref="taskTableRef"
        v-loading="loading"
        :data="taskList"
        :row-key="(row: SysTask) => String(row.taskId)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          v-if="columns.taskId.visible"
          :label="t('task.column.id')"
          align="center"
          prop="taskId"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          v-if="columns.taskName.visible"
          :label="t('task.column.name')"
          align="center"
          prop="taskName"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          v-if="columns.taskType.visible"
          :label="t('task.column.type')"
          align="center"
          prop="taskType"
          width="140"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag size="small">{{ taskTypeLabel(scope.row.taskType) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="columns.status.visible"
          :label="t('task.column.status')"
          align="center"
          prop="status"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="statusTagType(scope.row.status)" size="small">
              {{ statusText(scope.row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="columns.progress.visible"
          :label="t('task.column.progress')"
          align="center"
          prop="progress"
          width="180"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-progress
              :percentage="scope.row.progress"
              :status="progressStatus(scope.row.status)"
              :stroke-width="8"
            />
          </template>
        </el-table-column>
        <el-table-column
          v-if="columns.currentTotal.visible"
          :label="t('task.column.currentTotal')"
          align="center"
          width="120"
        >
          <template #default="scope">
            <span>{{ scope.row.current }} / {{ scope.row.total }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="columns.operator.visible"
          :label="t('task.column.operator')"
          align="center"
          prop="operator"
          width="120"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          v-if="columns.resultMsg.visible"
          :label="t('task.column.resultMsg')"
          align="center"
          prop="resultMsg"
          show-overflow-tooltip
        >
          <template #default="scope">
            <!-- b172：失败结论是页面最重要的红字——resultMsg 在 failed 行是错误本身，
                 与状态列的 danger 标签同色，扫一眼就能把失败行和它的原因连起来 -->
            <span :class="scope.row.status === 'failed' ? 'text-red-500' : ''">
              {{ scope.row.resultMsg }}
            </span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="columns.createTime.visible"
          :label="t('task.column.createTime')"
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
        <el-table-column
          :label="t('common.column.operation')"
          align="center"
          width="280"
          class-name="small-padding fixed-width"
        >
          <template #default="scope">
            <el-button
              v-if="scope.row.taskType === 'backup'"
              link
              type="primary"
              icon="Coin"
              @click="handleViewBackups"
              v-hasPermi="['system:backup:list']"
            >
              {{ t('task.btn.viewBackups') }}
            </el-button>
            <!-- b172：回放任务 → 录制的跨链。引用经专用端点解析（任务名里的
                 「回放：X」是文案不是数据，不能拿来当查询键）；跳转目标是
                 /tool/recording?recordingId=N，录制页据此自动开详情抽屉 -->
            <el-button
              v-if="scope.row.taskType === 'replay'"
              link
              type="primary"
              icon="VideoCamera"
              :loading="refLoadingId === scope.row.taskId"
              @click="handleViewRecording(scope.row as SysTask)"
              v-hasPermi="['tool:recording:list']"
            >
              {{ t('task.btn.viewRecording') }}
            </el-button>
            <el-button
              v-if="
                scope.row.taskType === 'async_export' &&
                scope.row.status === 'success' &&
                canOperateTask(scope.row as SysTask)
              "
              link
              type="primary"
              icon="Download"
              :loading="exportDownloadingId === scope.row.taskId"
              @click="handleDownloadExport(scope.row as SysTask)"
              v-hasPermi="['system:task:list']"
            >
              {{ t('task.btn.downloadExport') }}
            </el-button>
            <!-- b636：异步导入任务成功后下载失败行报告（全成功时仅含表头）；归属/超管由后端校验，b653 前端先按归属隐藏 -->
            <el-button
              v-if="
                scope.row.taskType === 'async_import' &&
                scope.row.status === 'success' &&
                canOperateTask(scope.row as SysTask)
              "
              link
              type="primary"
              icon="Download"
              :loading="importReportDownloadingId === scope.row.taskId"
              @click="handleDownloadImportReport(scope.row as SysTask)"
              v-hasPermi="[
                'system:user:import',
                'system:post:add',
                'system:dict:add',
                'system:dept:add',
                'system:role:add',
                'system:config:add'
              ]"
            >
              {{ t('task.btn.downloadImportReport') }}
            </el-button>
            <!-- b645：已完成异步任务可签发公开下载分享链接（随机票据、有效期、次数、可撤销；归属/超管由后端复核） -->
            <el-button
              v-if="
                isAsyncTask(scope.row as SysTask) &&
                scope.row.status === 'success' &&
                canOperateTask(scope.row as SysTask)
              "
              link
              type="primary"
              icon="Share"
              @click="handleOpenShare(scope.row as SysTask)"
              v-hasPermi="['system:task:list']"
            >
              {{ t('task.btn.share') }}
            </el-button>
            <!-- b640：排队中的异步任务可取消（仅 pending；running 后端返回 409） -->
            <el-button
              v-if="
                isAsyncTask(scope.row as SysTask) &&
                scope.row.status === 'pending' &&
                canOperateTask(scope.row as SysTask)
              "
              link
              type="warning"
              icon="CircleClose"
              :loading="taskActionId === scope.row.taskId"
              @click="handleCancelTask(scope.row as SysTask)"
              v-hasPermi="['system:task:remove']"
            >
              {{ t('task.btn.cancel') }}
            </el-button>
            <!-- b640：失败/已取消的异步任务可重试（新建一条任务，权限/归属由后端校验） -->
            <el-button
              v-if="
                isAsyncTask(scope.row as SysTask) &&
                (scope.row.status === 'failed' || scope.row.status === 'cancelled') &&
                canOperateTask(scope.row as SysTask)
              "
              link
              type="primary"
              icon="RefreshRight"
              :loading="taskActionId === scope.row.taskId"
              @click="handleRetryTask(scope.row as SysTask)"
              v-hasPermi="['system:task:remove']"
            >
              {{ t('task.btn.retry') }}
            </el-button>
            <el-button
              link
              type="danger"
              icon="Delete"
              @click="handleDelete(scope.row as SysTask)"
              v-hasPermi="['system:task:remove']"
            >
              {{ t('common.delete') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <!-- 失败/空态分形（ListEmpty 单一实现）：加载失败显示「重试」，成功无数据保留原 CTA 空态 -->
          <list-empty :load-error="loadError" @retry="retryLoad">
            <EmptyState
              :description="t('common.noData')"
              :action-text="hasQueryFilter ? t('common.emptyActionReset') : undefined"
              :action-icon="hasQueryFilter ? 'RefreshLeft' : undefined"
              :show-reset="hasQueryFilter"
              :reset-text="hasQueryFilter ? t('common.emptyActionReset') : undefined"
              @action="resetQuery"
              @reset="resetQuery"
            />
          </list-empty>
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

    <!-- b642：导出模板与定时导出订阅管理（保存筛选/字段组合、按 cron 自动提交异步导出） -->
    <ExportPresetDialog v-model="presetDialogVisible" @submitted="handlePresetSubmitted" />
    <!-- b645：异步任务产物公开下载分享链接（一次性明文令牌 + 有效期/次数 + 撤销） -->
    <TaskShareDialog v-model="shareDialogVisible" :task="shareTask" />
  </div>
</template>

<script setup lang="ts" name="Task">
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { listTask, delTask, getTaskReplayRef, cancelTask, retryTask } from '@/api/system/task'
import type { SysTask, TaskQueryParams } from '@/api/system/task'
import { addDateRange } from '@/utils/stepby'
import { checkPermi } from '@/utils/permission'
import { ALL_PERMISSION } from '@/constants/identity'
import useUserStore from '@/store/modules/user'
import { canOperateTask as canOperateTaskRow } from './taskActionPermission'
import modal from '@/plugins/modal'
import download from '@/plugins/download'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import EmptyState from '@/components/EmptyState/index.vue'
import ExportPresetDialog from '@/components/ExportPresetDialog/index.vue'
import TaskShareDialog from '@/components/TaskShareDialog/index.vue'
import useSettingsStore from '@/store/modules/settings'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { useAliveGuard } from '@/composables/useAliveGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import { useTableColumns } from '@/composables/useTableColumns'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import type { TableColumnDef } from '@/utils/userPrefs'
import type { TableShowColumns } from '@/types/api/common'
import type { FormInstance } from 'element-plus'

const { t } = useI18n()
const router = useRouter()
const userStore = useUserStore()
// 与后端 is_platform_superadmin 对齐：权限含通配 `*:*:*` 才放行所有任务行操作
const isPlatformSuperadmin = computed(() => checkPermi([ALL_PERMISSION]))
function canOperateTask(row: SysTask): boolean {
  return canOperateTaskRow(row, userStore.id, isPlatformSuperadmin.value)
}
const queryRef = useTemplateRef<FormInstance>('queryRef')
const taskTableRef = useTemplateRef('taskTableRef')
const presetDialogVisible = ref(false)
// b645：公开下载分享链接弹窗（只针对当前行任务；弹窗内部自管加载/创建/撤销）
const shareDialogVisible = ref(false)
const shareTask = ref<SysTask | null>(null)

// UX-7：列显隐偏好持久化 —— 接入 useTableColumns（用户偏好持久化单一数据源）：
// 偏好恢复 → columns ref；RightToolbar 直改 visible → 回写偏好（刷新/换设备保持一致）
const settingsStore = useSettingsStore()
const TASK_TABLE_KEY = 'monitor:task'
// 列定义顺序即设置面板展示顺序；多选列/操作列不参与显隐偏好（常驻）
const TASK_COLUMN_DEFS: TableColumnDef[] = [
  { key: 'taskId' },
  { key: 'taskName' },
  { key: 'taskType' },
  { key: 'status' },
  { key: 'progress' },
  { key: 'currentTotal' },
  { key: 'operator' },
  { key: 'resultMsg' },
  { key: 'createTime' }
]
// P2a：label 工厂——locale 切换时由 composable 重建 columns label（visible 偏好保留）
const TASK_COLUMN_LABELS = () => ({
  taskId: t('task.column.id'),
  taskName: t('task.column.name'),
  taskType: t('task.column.type'),
  status: t('task.column.status'),
  progress: t('task.column.progress'),
  currentTotal: t('task.column.currentTotal'),
  operator: t('task.column.operator'),
  resultMsg: t('task.column.resultMsg'),
  createTime: t('task.column.createTime')
})
const {
  visibleKeys: taskVisibleKeys,
  toggle: toggleTaskColumn,
  bindLabels: bindTaskLabels
} = useTableColumns({
  pageKey: TASK_TABLE_KEY,
  columns: TASK_COLUMN_DEFS,
  labels: TASK_COLUMN_LABELS,
  getSaved: () => settingsStore.userPrefs.tableColumns?.[TASK_TABLE_KEY],
  save: (visible) =>
    settingsStore.updateUserPrefs({
      tableColumns: { ...settingsStore.userPrefs.tableColumns, [TASK_TABLE_KEY]: visible }
    })
})

// M1: columns 保持 ref（非 computed），因为 RightToolbar 通过 props 直接 mutate visible 属性来切换列显隐；
// 若改 computed，语言切换时 computed 重新求值会返回新对象，丢失用户已切换的 visible 状态。
const columns = ref<Record<string, TableShowColumns>>({
  taskId: { label: t('task.column.id'), visible: true },
  taskName: { label: t('task.column.name'), visible: true },
  taskType: { label: t('task.column.type'), visible: true },
  status: { label: t('task.column.status'), visible: true },
  progress: { label: t('task.column.progress'), visible: true },
  currentTotal: { label: t('task.column.currentTotal'), visible: true },
  operator: { label: t('task.column.operator'), visible: true },
  resultMsg: { label: t('task.column.resultMsg'), visible: true },
  createTime: { label: t('task.column.createTime'), visible: true }
})
// P2a：locale 切换 → columns label 自动更新（labelMap immediate 应用 + watch 跟随）
bindTaskLabels(columns)

// 偏好 → columns ref（immediate：setup 内同步应用，先于深 watch 注册避免回写回环）
watch(
  taskVisibleKeys,
  (keys: string[]) => {
    for (const key of Object.keys(columns.value)) {
      columns.value[key].visible = keys.includes(key)
    }
  },
  { immediate: true }
)
// RightToolbar 直改 columns.visible → 回写 useTableColumns（内部仅在真正变化时持久化）
// columns 为原地逐键修改（非整体替换），浅监听不触发；改用 computed 签名仅跟踪 visible 位，
// label 更新（bindLabels）不再触发 deep 全量遍历。
const columnsVisibleSig = computed(() =>
  (Object.values(columns.value) as TableShowColumns[]).map((c) => (c.visible ? 1 : 0)).join('')
)
watch(columnsVisibleSig, () => {
  const v = columns.value
  for (const key of Object.keys(v)) {
    if (taskVisibleKeys.value.includes(key) !== v[key].visible) {
      toggleTaskColumn(key, v[key].visible)
    }
  }
})

const dateRange = ref<string[]>([])

const queryParams = ref<TaskQueryParams>({
  pageNum: 1,
  pageSize: 10,
  taskType: undefined,
  status: undefined,
  operator: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})

// 只读接入（仅 listApi + deleteApi）：列表/查询/多选/删除走 useCrudTable；
// 轮询/启停/排序/时间范围过滤保留手写。删除确认文案为 {count} 契约，经 deleteTipParams 等价表达，
// delTask 后端接受逗号串，经 deleteApi 包装等价表达。
const {
  dataList: taskList,
  loading,
  showSearch,
  multiple,
  total,
  getList,
  loadError,
  retryLoad,
  listGuard,
  handleQuery,
  handleDelete,
  handleSelectionChange
} = useCrudTable<SysTask, TaskQueryParams>({
  listApi: (params) =>
    listTask(addDateRange({ ...params } as Record<string, unknown>, dateRange.value) as TaskQueryParams),
  deleteApi: delTask,
  deleteTipParams: (targetIds) => ({ count: targetIds.length }),
  idField: 'taskId',
  defaultForm: () => ({}) as SysTask,
  titleKey: 'task.title',
  deleteTipKey: 'task.tip.confirmDelete',
  queryParams,
  form: ref<SysTask>({} as SysTask),
  formRef: ref<FormInstance | null>(null),
  queryRef,
  // 迁移等价性：原页面无 URL 查询同步，关闭以保持行为零变化
  syncQueryToUrl: false
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
useMobileFilter(showSearch)

const hasQueryFilter = computed(() => {
  const q = queryParams.value
  // b474：必须把独立的 `dateRange` 算进来。原实现只看 taskType/status/operator，
  // 于是"只按创建时间筛选且结果为空"时，空态给出的是"新建"CTA 而非"重置筛选"，
  // 用户在筛选状态下被引导去建新任务。
  return !!(q.taskType || q.status || q.operator) || dateRange.value.length > 0
})

/** 任务类型 → 人话（后端 `TASK_TYPES` 白名单的镜像；未知值原样显示，不假装认识它） */
function taskTypeLabel(s: string): string {
  switch (s) {
    case 'operlog_export':
      return t('task.form.taskTypeOperLog')
    case 'async_export':
      return t('task.form.taskTypeAsyncExport')
    case 'async_import':
      return t('task.form.taskTypeAsyncImport')
    case 'replay':
      return t('task.form.taskTypeReplay')
    case 'other':
      return t('task.form.taskTypeOther')
    // 历史数据里可能还有 backup（当前没有生产者，筛选也不提供它）
    case 'backup':
      return t('task.form.taskTypeBackup')
    default:
      return s
  }
}

function statusText(s: string): string {
  switch (s) {
    case 'pending':
      return t('task.form.statusWaiting')
    case 'running':
      return t('task.form.statusRunning')
    case 'success':
      return t('task.form.statusCompleted')
    case 'failed':
      return t('task.form.statusFailed')
    case 'cancelled':
      return t('task.form.statusCancelled')
    default:
      return s
  }
}

function statusTagType(s: string): 'info' | 'warning' | 'success' | 'danger' {
  switch (s) {
    case 'pending':
      return 'info'
    case 'running':
      return 'warning'
    case 'success':
      return 'success'
    case 'failed':
      return 'danger'
    case 'cancelled':
      return 'info'
    default:
      return 'info'
  }
}

function progressStatus(s: string): '' | 'success' | 'exception' | 'warning' {
  switch (s) {
    case 'success':
      return 'success'
    case 'failed':
      return 'exception'
    case 'pending':
      return 'warning'
    case 'cancelled':
      return ''
    default:
      return ''
  }
}

/** 重置（含排序状态清除，保留手写：需 clearSort 恢复后端默认排序） */
function resetQuery() {
  dateRange.value = []
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  queryRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQuery()
  taskTableRef.value?.clearSort()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，仅白名单列可触发；保留手写以维持既有参数语义） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  applySortChange(queryParams.value, column)
  getList()
}

/** P2-1: 备份类型任务跳转到备份管理页面
 *  路由为 /monitor/backup（getRouters 动态注册，组件 system/backup/index）
 */
function handleViewBackups() {
  router.push('/monitor/backup')
}

// ==================== b172：回放任务 → 录制跨链 ====================
/** 正在解析引用的任务行（按钮转圈；引用解析是单次 GET，逐行锁定即可） */
const refLoadingId = ref<number | null>(null)
// b609：同步单飞闸 + 最新票据 + 存活/失活守卫——连点只发一次；离页/被 KeepAlive 失活后迟到的响应不得把用户拽走
const refNavGuard = createLatestGuard()
const isAlive = useAliveGuard()
// ==================== b632：异步导出产物下载 ====================
/** 正在下载产物的任务行（按钮转圈 + 单飞闸；下载通道自带全屏 loading/错误上报） */
const exportDownloadingId = ref<number | null>(null)

/**
 * 下载异步导出任务产物：仅 `async_export` + `success` 行显示按钮；归属/租户由后端二次校验
 * （非创建者 403、文件不存在 404 均由 download 原语统一上报），按钮闸防同拍双击。
 */
async function handleDownloadExport(row: SysTask): Promise<void> {
  if (exportDownloadingId.value !== null) return
  exportDownloadingId.value = row.taskId
  try {
    await download.asyncExport(row.taskId, `${row.taskName || 'export'}_${row.taskId}`)
  } finally {
    if (exportDownloadingId.value === row.taskId) exportDownloadingId.value = null
  }
}

// ==================== b636：异步导入失败行报告下载 ====================
/** 正在下载失败行报告的任务行（按钮转圈 + 单飞闸） */
const importReportDownloadingId = ref<number | null>(null)

async function handleDownloadImportReport(row: SysTask): Promise<void> {
  if (importReportDownloadingId.value !== null) return
  importReportDownloadingId.value = row.taskId
  try {
    await download.asyncImportReport(row.taskId, `${row.taskName || 'import'}_${row.taskId}_report.xlsx`)
  } finally {
    if (importReportDownloadingId.value === row.taskId) importReportDownloadingId.value = null
  }
}

function handleOpenShare(row: SysTask): void {
  shareTask.value = row
  shareDialogVisible.value = true
}

// ==================== b640：异步任务取消 / 重试 ====================
function isAsyncTask(row: SysTask): boolean {
  return row.taskType === 'async_import' || row.taskType === 'async_export'
}

/** 正在提交取消/重试的任务行与动作（按钮转圈 + 单飞闸，防同拍双击重复建任务） */
const taskActionId = ref<number | null>(null)
const taskActionKind = ref<'cancel' | 'retry' | null>(null)

async function handleCancelTask(row: SysTask): Promise<void> {
  if (taskActionId.value !== null) return
  taskActionId.value = row.taskId
  taskActionKind.value = 'cancel'
  try {
    await modal.confirm(t('task.tip.confirmCancel', { name: row.taskName || String(row.taskId) }))
  } catch {
    if (taskActionId.value === row.taskId) {
      taskActionId.value = null
      taskActionKind.value = null
    }
    return
  }
  try {
    await cancelTask(row.taskId)
    modal.msgSuccess(t('task.tip.cancelSuccess'))
    await getList()
  } catch {
    // 错误提示由请求拦截器统一处理（403/409 等）；仅复位闸
  } finally {
    if (taskActionId.value === row.taskId) {
      taskActionId.value = null
      taskActionKind.value = null
    }
  }
}

async function handleRetryTask(row: SysTask): Promise<void> {
  if (taskActionId.value !== null) return
  taskActionId.value = row.taskId
  taskActionKind.value = 'retry'
  try {
    const res = await retryTask(row.taskId)
    modal.msgSuccess(t('task.tip.retrySuccess', { taskId: res?.data?.taskId ?? '' }))
    await getList()
  } catch {
    // 错误提示由请求拦截器统一处理（403/409/503 等）；仅复位闸
  } finally {
    if (taskActionId.value === row.taskId) {
      taskActionId.value = null
      taskActionKind.value = null
    }
  }
}

onDeactivated(() => {
  refNavGuard.invalidate()
  refLoadingId.value = null
  exportDownloadingId.value = null
  importReportDownloadingId.value = null
  taskActionId.value = null
  taskActionKind.value = null
  shareDialogVisible.value = false
})

/**
 * 「查看录制」：解析任务行关联的回放引用并跳到录制页。
 *
 * 三种失败出口都是**该行数据自己的事实**，不是网络抖动，各自有话直说：
 * - 404「该任务没有关联的回放记录」——录制被删连带清了 run（purge_children），
 *   这行任务从此变成了指不了路的路标：拦截器会提示，按钮恢复可点；
 * - 租户不可见 / 录制已删——后端同样 404；
 * - 其余错误（网络等）——拦截器统一提示。
 * 不在这里 catch 后再弹一层：同一次失败不该响两声。
 */
async function handleViewRecording(row: SysTask): Promise<void> {
  if (refLoadingId.value !== null) return
  const ticket = refNavGuard.begin()
  refLoadingId.value = row.taskId
  try {
    const res = await getTaskReplayRef(row.taskId)
    if (!refNavGuard.isCurrent(ticket) || !isAlive()) return
    const refData = res?.data
    if (!refData?.recordingId) return
    router.push({ path: '/tool/recording', query: { recordingId: String(refData.recordingId) } })
  } catch {
    // 拦截器已提示（404 的三种来路见上）；这里只保证拒绝不逸出到全局边界
  } finally {
    if (refNavGuard.isCurrent(ticket)) refLoadingId.value = null
  }
}

// ==================== 未结束任务自动刷新 ====================
// 存在**未结束**任务（pending/running）时以 5s 间隔静默轮询（不闪 loading），任务结束自动停止。
// b113：改走 useVisiblePolling —— 隐藏即停、回到前台立即补一次（旧实现只是
// "tick 到了就跳过请求"，所以后台那段时间从没采到过进度，回来还要再等满 5s）。
// b418：判据从 `status === 'running'` 扩到 pending——任务创建后到首次上报进度之间有一小段
// `pending`，旧判据在这段窗口里**不轮询**，用户看到的"等待中"会一直停到手动刷新
// （导出类任务创建即开始，窗口短但真实存在；页面顶部还画着进度条，静止不动像是卡死）。
const RUNNING_POLL_INTERVAL = 5000
const OPEN_TASK_STATUSES = ['pending', 'running'] as const

const hasRunningTask = computed(() =>
  taskList.value.some((t: SysTask) => (OPEN_TASK_STATUSES as readonly string[]).includes(t.status))
)

const runningPoller = useVisiblePolling(
  () => silentRefresh(),
  () => (hasRunningTask.value ? RUNNING_POLL_INTERVAL : 0)
)

// 列表更新（含 useCrudTable 的 getList/删除刷新）后同步轮询启停
watch(taskList, () => syncRunningPoll())

/**
 * 静默刷新的防骚扰失败提示（b474）：轮询每 5s 一次、刻意不闪 loading——连续失败若
 * 不提示，用户看到的是"进度条永远不动"（与卡死同形）。连续 3 次（约 15s）才弹一次
 * warning，之后不再重复；任何一次成功即复位计数（网络抖动一两次不打扰用户）。
 */
const SILENT_REFRESH_FAIL_ALERT_THRESHOLD = 3
let silentRefreshFailCount = 0

/** 静默刷新：仅更新数据，不触发全页 loading（避免轮询闪烁）。返回 Promise 让轮询器的在途闸真正生效 */
function silentRefresh(): Promise<void> {
  // 与列表**共用同一枚守卫**（b144）：这一条链绕过 getList 自己取数，若另拿一枚，
  // 轮询的旧响应就会覆盖刚点的手动刷新——同一个"屏上该是哪一批行"的问题不能有两条
  // 独立的时间线（b119 的"最后一次"在这里是同一个查询身份）。
  const ticket = listGuard.begin()
  const params = addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value) as TaskQueryParams
  return listTask(params)
    .then((res) => {
      if (!listGuard.isCurrent(ticket)) return
      taskList.value = res.rows
      total.value = res.total
      syncRunningPoll()
      // 成功即复位：连续失败序列中断，下次失败重新计数
      silentRefreshFailCount = 0
    })
    .catch((e) => {
      // 后台静默刷新失败保留屏上旧数据，但不得把拒绝吞成"什么都没发生"
      if (import.meta.env.DEV) console.error('[TaskList] silent refresh failed:', e)
      silentRefreshFailCount += 1
      if (silentRefreshFailCount === SILENT_REFRESH_FAIL_ALERT_THRESHOLD) {
        // 只在第 3 次整（阈值时刻）弹一次；之后递增但不等于阈值，不再重复打扰。
        // 手动刷新走 getList（全页 loading），失败由全局拦截器提示，与本计数无关。
        modal.msgWarning(t('task.tip.autoRefreshFailed'))
      }
    })
}

/** 按列表中是否存在 running 任务启停轮询（start 会按当前 interval 重新排期） */
function syncRunningPoll(): void {
  if (hasRunningTask.value) runningPoller.start()
  else runningPoller.stop()
}

/** b642：模板/订阅提交了新导出任务后刷新任务列表（忽略事件携带的 taskId 参数） */
function handlePresetSubmitted() {
  void getList()
}

onBeforeUnmount(() => {
  runningPoller.stop()
})

getList()
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}

:deep(.el-tag) {
  transition: all 0.2s ease;
}

:deep(.el-progress-bar__outer) {
  transition: width 0.3s ease;
}
</style>
