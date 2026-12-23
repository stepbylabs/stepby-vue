<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('msg.log.search.toAddr')" prop="toAddr">
          <el-input
            v-model="queryParams.toAddr"
            :placeholder="t('msg.log.search.phToAddr')"
            :aria-label="t('msg.log.search.toAddr')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('msg.log.search.templateCode')" prop="templateCode">
          <el-input
            v-model="queryParams.templateCode"
            :placeholder="t('msg.log.search.phTemplateCode')"
            :aria-label="t('msg.log.search.templateCode')"
            clearable
            class="w-[160px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('msg.log.search.channelCode')" prop="channelCode">
          <el-input
            v-model="queryParams.channelCode"
            :placeholder="t('msg.log.search.phChannelCode')"
            :aria-label="t('msg.log.search.channelCode')"
            clearable
            class="w-[140px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('common.column.status')" prop="status">
          <el-select
            :aria-label="t('common.column.status')"
            v-model="queryParams.status"
            :placeholder="t('msg.log.search.phStatus')"
            clearable
            class="w-[140px]"
          >
            <el-option v-for="opt in logStatusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('msg.log.search.sendTime')" class="w-[308px]">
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
          @click="handleDelete"
          v-hasPermi="['system:msg:log:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- 标记待重试：把选中的**失败终态**记录交回重试队列（成功记录由后端跳过，
             不会被重复投递）；与单条「重试」同权限键 system:msg:log:retry -->
        <el-button
          type="warning"
          plain
          icon="RefreshRight"
          :disabled="multiple"
          @click="handleMarkPending"
          v-hasPermi="['system:msg:log:retry']"
        >
          {{ t('msg.log.btn.markPending') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Delete" @click="handleClean" v-hasPermi="['system:msg:log:clean']">
          {{ t('msg.log.btn.clean') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- 导出：与列表同筛选（含 status='1' 失败终态/死信筛选）与同权限键 -->
        <el-button
          type="warning"
          plain
          icon="Download"
          :loading="exportLoading"
          @click="handleExport"
          v-hasPermi="['system:msg:log:list']"
        >
          {{ t('msg.log.btn.export') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      ref="tableRef"
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysMsgSendLog) => String(row.logId)"
      @selection-change="handleSelectionChange"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('msg.log.column.templateCode')"
        align="center"
        prop="templateCode"
        width="120"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.log.column.channelCode')"
        align="center"
        prop="channelCode"
        width="100"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <!-- b447：与 `message/template` 同因——`channelCode` 是渠道标识不是类型枚举。
               本页数据源 `SysMsgSendLogModel` 同样只有 `channelCode`（无 `channelType`），
               用枚举字典渲染自定义编码（如 `dbg_sms`）只会回落成裸码。 -->
          <el-tag v-if="scope.row.channelCode" type="info" effect="plain">{{ scope.row.channelCode }}</el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('msg.log.column.toAddr')"
        align="center"
        prop="toAddr"
        min-width="150"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.log.column.subject')"
        align="center"
        prop="subject"
        min-width="180"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('msg.log.column.status')"
        align="center"
        prop="status"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="logStatusOptions" :value="scope.row.status" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('msg.log.column.retry')"
        align="center"
        prop="retryCount"
        width="110"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span v-if="scope.row.status !== '0'">
            {{ scope.row.retryCount ?? 0 }} / {{ scope.row.maxRetryCount ?? '∞' }}
          </span>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('msg.log.column.lastError')"
        align="center"
        prop="lastError"
        min-width="180"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('msg.log.column.sendTime')"
        align="center"
        prop="sendTime"
        width="170"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span>{{ parseTime(scope.row.sendTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('common.column.operation')"
        align="center"
        width="100"
        class-name="small-padding fixed-width"
        fixed="right"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="RefreshRight"
            :disabled="scope.row.status === '0'"
            @click="handleRetry(scope.row)"
            v-hasPermi="['system:msg:log:retry']"
          >
            {{ t('msg.log.btn.retry') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />
  </div>
</template>

<script setup lang="ts" name="MsgLog">
import { applySortChange, type SortEffect } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { listSendLog, delSendLog, cleanSendLog, retrySendLog, markPendingSendLog } from '@/api/system/msg'
import { useExport } from '@/composables/useExport'
import type { SysMsgSendLog, SendLogQueryParams } from '@/types/api/system/msg'
import type { FormInstance } from 'element-plus'
import modal from '@/plugins/modal'
import { addDateRange } from '@/utils/stepby'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useRowActionGuard } from '@/composables/useRowActionGuard'

const { t } = useI18n()
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const tableRef = useTemplateRef('tableRef')

const dateRange = ref<string[]>([])
const defaultSort = ref<SortEffect>({ prop: 'sendTime', order: 'descending' })

const queryParams = ref<SendLogQueryParams>({
  pageNum: 1,
  pageSize: 10,
  toAddr: undefined,
  templateCode: undefined,
  channelCode: undefined,
  status: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})

// 只读接入（仅 listApi + deleteApi）：列表/查询/多选/删除走 useCrudTable，
// 清空/重试/排序/时间范围过滤保留手写；form 相关为契约占位（只读模式不暴露表单流程）
const {
  dataList,
  loading,
  showSearch,
  multiple,
  single,
  ids,
  total,
  getList,
  loadError,
  retryLoad,
  handleQuery,
  handleDelete,
  handleSelectionChange
} = useCrudTable<SysMsgSendLog, SendLogQueryParams>({
  listApi: (params) =>
    listSendLog(addDateRange({ ...params } as Record<string, unknown>, dateRange.value) as SendLogQueryParams),
  deleteApi: delSendLog,
  idField: 'logId',
  defaultForm: () => ({}) as SysMsgSendLog,
  titleKey: 'msg.log.title',
  deleteTipKey: 'msg.log.tip.confirmDelete',
  queryParams,
  form: ref<SysMsgSendLog>({} as SysMsgSendLog),
  formRef: ref<FormInstance | null>(null),
  queryRef: queryRefRef,
  // 迁移等价性：原页面无 URL 查询同步，关闭以保持行为零变化
  syncQueryToUrl: false
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// b447：删掉本页的 `channelTypeOptions`（后端 `CHANNEL_TYPES` 的第三份手写副本，
// 且只抄了首三项、漏了 wecom_robot/dingtalk_robot）。本页数据源 `SysMsgSendLogModel`
// 不含 `channelType`，这组选项从未被正确使用（此前被误用于渲染 `channelCode`）。

// 发送状态选项
const logStatusOptions = computed(() => [
  { value: '0', label: t('msg.log.status.success'), type: 'success' },
  { value: '1', label: t('msg.log.status.fail'), type: 'danger' },
  { value: '2', label: t('msg.log.status.pending'), type: 'warning' }
])

/**
 * b604：`table.sort()` 必 emit `sort-change`。重置时先落默认排序并忽略该事件，
 * 避免「handleQuery 一次 + sort-change 再取一次」双请求及排序方向漂移。
 */
let suppressSortChange = false

/** 重置（含时间范围与排序状态，保留手写：需恢复表格默认排序） */
function resetQuery(): void {
  dateRange.value = []
  queryRefRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  queryParams.value.pageNum = 1
  queryParams.value.orderByColumn = defaultSort.value.prop
  queryParams.value.isAsc = defaultSort.value.order
  suppressSortChange = true
  tableRef.value?.sort(defaultSort.value.prop, defaultSort.value.order)
  suppressSortChange = false
  getList()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams, () => defaultSort.value)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，保留手写以维持既有参数语义） */
function handleSortChange(column: { prop: string | null; order: string | null }): void {
  if (suppressSortChange) return
  applySortChange(queryParams.value, column)
  getList()
}

/**
 * 清空 / 单条重试 / 批量标记待重试的同步互斥（b157 项 8）
 *
 * 立项取证：三个处理器原先都写成 `modal\n  .confirm(...).then(() => 出网)`，确认框在途时
 * 页面**一个在途标志都没有** ⇒ 连点两次弹两个框、各做一遍。这里的代价比"第二次报 4xx"更重：
 * **重试会把同一条消息真的再投递一次**（收件人收到两封），批量标记第二次的 `data`
 * 会变成 0 而弹一句"已交回 0 条"。键取"动作 + 目标"，不同行互不阻塞。
 */
const { guarded: guardMsgLogAction } = useRowActionGuard<string>((key, e) => {
  if (import.meta.env.DEV) console.error('[MsgLog] 动作失败:', key, e)
})

/** 清空 */
function handleClean(): void {
  void guardMsgLogAction(
    'clean',
    () => modal.confirm(t('msg.log.tip.confirmClean')),
    async () => {
      await cleanSendLog()
      getList()
      modal.msgSuccess(t('msg.log.cleanSuccess'))
    }
  )
}

/** 单条重试（仅状态 待重试/失败） */
function handleRetry(row: SysMsgSendLog): void {
  if (row.status === '0' || !row.logId) return
  void guardMsgLogAction(
    `retry:${row.logId}`,
    () => modal.confirm(t('msg.log.tip.confirmRetry', { logId: row.logId })),
    async () => {
      await retrySendLog(row.logId as number)
      modal.msgSuccess(t('msg.log.retrySuccess'))
      getList()
    }
  )
}

/** 导出按钮操作（由 useExport 提供同步重入闸与成功提示；筛选含失败终态/死信） */
const { downloadLoading: exportLoading, handleExport: rawHandleExport } = useExport(
  '/system/msg/log/export',
  'msg_send_log',
  {
    successKey: 'common.exportSuccess'
  }
)
function handleExport() {
  rawHandleExport(addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value))
}

/** 批量标记待重试：把选中记录交回重试队列（后端仅改判 status='1' 的失败终态行） */
function handleMarkPending(): void {
  const selected: Array<string | number> = ids.value.filter(
    (x: string | number) => x !== '' && x !== null && x !== undefined
  )
  if (!selected.length) return
  void guardMsgLogAction(
    `pending:${selected.join(',')}`,
    () => modal.confirm(t('msg.log.tip.confirmMarkPending', { count: selected.length })),
    async () => {
      const res = await markPendingSendLog(selected.join(','))
      // data = 真正交回队列的条数：混选成功记录时该值小于选中数，必须如实提示
      //
      // b474：`data` 缺失时不得回落成 0——"批量标记实际成功"与"一条都没交回"必须可区分。
      const count = res?.data == null ? null : Number(res.data)
      modal.msgSuccess(
        count === null ? t('msg.log.markPendingDoneUnknown') : t('msg.log.markPendingSuccess', { count })
      )
      // b474：**成功后清空选择集**（与 `useCrudTable.handleDelete` 同口径）。
      // 原实现只 getList() 不清 ids：`multiple` 仍为 false、按钮保持可用，
      // 若表格重渲染未回传空的 selection-change，再点"删除"会删掉用户已看不见勾选的那批记录。
      ids.value = []
      multiple.value = true
      single.value = true
      getList()
    }
  )
}

getList()
</script>
