<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('alert.search.name')" prop="name">
          <el-input
            v-model="queryParams.name"
            :aria-label="t('alert.search.name')"
            :placeholder="t('alert.search.phName')"
            :maxlength="64"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('alert.search.metric')" prop="metric">
          <el-select
            :aria-label="t('alert.search.metric')"
            v-model="queryParams.metric"
            :placeholder="t('alert.search.phMetric')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="opt in metricOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('alert.search.enabled')" prop="enabled">
          <el-select
            :aria-label="t('alert.search.enabled')"
            v-model="queryParams.enabled"
            :placeholder="t('alert.search.phEnabled')"
            clearable
            class="w-[140px]"
          >
            <el-option :label="t('common.enabled')" value="1" />
            <el-option :label="t('common.disabled')" value="0" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['monitor:alert:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate()"
          v-hasPermi="['monitor:alert:edit']"
        >
          {{ t('common.edit') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete()"
          v-hasPermi="['monitor:alert:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['monitor:alert:list']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <!-- b476：渠道名映射读失败时，通知渠道列会显示 `#id` 回退，必须给出可见提示与重试 -->
    <el-alert
      v-if="displayChannelsFailed"
      type="warning"
      :closable="false"
      show-icon
      class="mb-2"
      data-test="display-channels-failed"
      :title="t('alert.channelNameLoadFailed')"
    >
      <el-button link type="primary" size="small" :loading="displayChannelsLoading" @click="loadDisplayChannels">
        {{ t('common.retry') }}
      </el-button>
    </el-alert>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysAlertRule) => String(row.id)"
      @selection-change="handleSelectionChange"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
    >
      <!-- b474：el-table-column 作用域插槽的 row 是 EP 的 DefaultRow（库泛型 T 只能从 props
           推断，插槽形参位置推不出），模板内单跳窄化是该局限下的唯一形态；真正的双跳
           （SaveDto/VO 形状互斥）已由 useCrudTable 的 F 泛型 + toForm 收口。 -->
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('alert.column.id')"
        align="center"
        prop="id"
        width="80"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('alert.column.name')"
        align="center"
        prop="name"
        min-width="140"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('alert.column.metric')"
        align="center"
        prop="metric"
        min-width="150"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-tag size="small">{{ metricLabel(scope.row.metric) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('alert.column.trigger')" align="center" min-width="130">
        <template #default="scope">
          <span>{{ comparatorLabel(scope.row.comparator) }} {{ scope.row.threshold }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('alert.column.silentMinutes')" align="center" prop="silentMinutes" width="100">
        <template #default="scope">
          <span>{{ scope.row.silentMinutes }} {{ t('alert.unit.minutes') }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('alert.column.notifyChannel')" align="center" min-width="130" show-overflow-tooltip>
        <template #default="scope">
          <span v-if="channelName(scope.row.notifyChannelId)">{{ channelName(scope.row.notifyChannelId) }}</span>
          <el-tag v-else size="small" type="info">{{ t('alert.notifyNone') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('alert.column.enabled')"
        align="center"
        prop="enabled"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-switch
            :aria-label="`${scope.row.name} ${t('alert.column.enabled')}`"
            v-model="scope.row.enabled"
            active-value="1"
            inactive-value="0"
            :loading="switchLoadingIds.includes(scope.row.id)"
            @change="handleEnabledChange(scope.row as SysAlertRule)"
            v-hasPermi="['monitor:alert:edit']"
          ></el-switch>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('alert.column.lastFiredAt')"
        align="center"
        prop="lastFiredAt"
        width="170"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span v-if="scope.row.lastFiredAt">{{ parseTime(scope.row.lastFiredAt) }}</span>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('common.column.operation')"
        align="center"
        width="220"
        class-name="small-padding fixed-width"
        fixed="right"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="VideoPlay"
            :loading="evaluateLoadingIds.includes(scope.row.id)"
            @click="handleEvaluate(scope.row as SysAlertRule)"
            v-hasPermi="['monitor:alert:edit']"
          >
            {{ t('alert.btn.evaluate') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Edit"
            @click="handleUpdate(scope.row as SysAlertRule)"
            v-hasPermi="['monitor:alert:edit']"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row as SysAlertRule)"
            v-hasPermi="['monitor:alert:remove']"
          >
            {{ t('common.delete') }}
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

    <!-- 添加或修改告警规则对话框 -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 620px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeDialogClose"
    >
      <el-alert
        v-if="optionsLoadError"
        type="warning"
        :closable="false"
        show-icon
        class="mb-2"
        :title="t('alert.form.optionsLoadFailed')"
      >
        <el-button link type="primary" size="small" @click="retryLoadOptions">
          {{ t('common.retry') }}
        </el-button>
      </el-alert>
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item :label="t('alert.form.name')" prop="name">
          <el-input v-model.trim="form.name" :placeholder="t('alert.form.phName')" :maxlength="64" />
        </el-form-item>
        <el-form-item :label="t('alert.form.metric')" prop="metric">
          <el-select
            :aria-label="t('alert.form.metric')"
            v-model="form.metric"
            :placeholder="t('alert.form.phMetric')"
            class="w-full"
          >
            <el-option v-for="opt in metricOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('alert.form.comparator')" prop="comparator">
          <el-select :aria-label="t('alert.form.comparator')" v-model="form.comparator" class="w-[140px]">
            <el-option v-for="opt in comparatorOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('alert.form.threshold')" prop="threshold">
          <!-- b173：EP input-number 读要 number|null、清空发 undefined——两侧都归一到字段默认 -->
          <el-input-number
            :model-value="form.threshold ?? 0"
            :min="0"
            :precision="2"
            controls-position="right"
            @update:model-value="form.threshold = $event ?? 0"
          />
        </el-form-item>
        <el-form-item :label="t('alert.form.silentMinutes')" prop="silentMinutes">
          <el-input-number
            :model-value="form.silentMinutes ?? 30"
            :min="0"
            :max="14400"
            controls-position="right"
            @update:model-value="form.silentMinutes = $event ?? 30"
          />
          <span class="form-tip">{{ t('alert.form.silentMinutesTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('alert.form.notifyChannelId')" prop="notifyChannelId">
          <el-select
            :aria-label="t('alert.form.notifyChannelId')"
            v-model="form.notifyChannelId"
            :placeholder="t('alert.form.phNotifyChannel')"
            :loading="channelLoading"
            filterable
            remote
            :remote-method="searchChannelsDebounced"
            clearable
            class="w-full"
          >
            <el-option v-for="ch in channelList" :key="ch.channelId" :label="ch.channelName" :value="ch.channelId!" />
          </el-select>
          <!-- b134：截断按 total 判定并显示实际条数（失败态由对话框顶部的既有告警覆盖） -->
          <div v-if="channelTruncated" class="form-tip-block" data-test="channel-truncated">
            {{ t('common.optionsTruncated', { count: channelList.length, total: channelTotal }) }}
          </div>
          <div class="form-tip-block">{{ t('alert.form.notifyChannelTip') }}</div>
        </el-form-item>
        <el-form-item :label="t('alert.form.notifyTemplateId')" prop="notifyTemplateId">
          <el-select
            :aria-label="t('alert.form.notifyTemplateId')"
            v-model="form.notifyTemplateId"
            :placeholder="t('alert.form.phNotifyTemplate')"
            :loading="templateLoading"
            filterable
            remote
            :remote-method="searchTemplatesDebounced"
            clearable
            class="w-full"
          >
            <el-option
              v-for="tpl in templateList"
              :key="tpl.templateId"
              :label="tpl.templateName"
              :value="tpl.templateId!"
            />
          </el-select>
          <div v-if="templateTruncated" class="form-tip-block" data-test="template-truncated">
            {{ t('common.optionsTruncated', { count: templateList.length, total: templateTotal }) }}
          </div>
        </el-form-item>
        <el-form-item :label="t('alert.form.enabled')">
          <el-switch
            :model-value="form.enabled ?? undefined"
            active-value="1"
            inactive-value="0"
            @update:model-value="setEnabled"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 立即评估结果对话框 -->
    <el-dialog
      :title="t('alert.evaluate.title')"
      v-model="evaluateOpen"
      width="min(90%, 480px)"
      append-to-body
      destroy-on-close
    >
      <el-descriptions :column="1" border>
        <el-descriptions-item :label="t('alert.evaluate.metricValue')">
          <span class="font-semibold">{{ evaluateResult?.metricValue ?? '-' }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('alert.evaluate.fired')">
          <el-tag v-if="evaluateResult?.fired" type="danger">{{ t('alert.evaluate.firedYes') }}</el-tag>
          <el-tag v-else type="success">{{ t('alert.evaluate.firedNo') }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('alert.evaluate.reason')">
          {{ evaluateResult?.reason || '-' }}
        </el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button type="primary" @click="evaluateOpen = false">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="MonitorAlert">
import { useSortArrow } from '@/composables/useSortArrow'
import type { SortEffect } from '@/utils/sortDirection'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import {
  listAlert,
  getAlert,
  addAlert,
  updateAlert,
  delAlert,
  changeAlertEnabled,
  evaluateAlert
} from '@/api/monitor/alert'
import { listChannel, listTemplate } from '@/api/system/msg'
import type {
  SysAlertRule,
  AlertRuleQueryParams,
  AlertRuleSaveDto,
  AlertEvaluateResult
} from '@/types/api/monitor/alert'
import type { SysMsgChannel, SysMsgTemplate } from '@/types/api/system/msg'
import type { FormInstance, FormRules } from 'element-plus'
import modal from '@/plugins/modal'
import { useCrudTable } from '@/composables/useCrudTable'
import { useRemoteOptions } from '@/composables/useRemoteOptions'
import { writeRefWithin } from '@/utils/epModel'

const { t } = useI18n()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const formRef = useTemplateRef<FormInstance>('formRef')

// 指标下拉（与后端 AlertMetric::ALL 集合相等，由 backend 契约锁
// frontend_options_match_backend_allowlist 钉住——注释不再充当承诺）
const metricOptions = computed(() => [
  { value: 'login_failed_5m', label: t('alert.metric.login_failed_5m') },
  { value: 'http_5xx_5m', label: t('alert.metric.http_5xx_5m') },
  { value: 'job_failed_24h', label: t('alert.metric.job_failed_24h') },
  { value: 'online_users', label: t('alert.metric.online_users') },
  { value: 'cpu_usage', label: t('alert.metric.cpu_usage') },
  { value: 'mem_usage', label: t('alert.metric.mem_usage') },
  { value: 'disk_usage', label: t('alert.metric.disk_usage') },
  { value: 'backup_failed_24h', label: t('alert.metric.backup_failed_24h') },
  { value: 'https_rejected_5m', label: t('alert.metric.https_rejected_5m') },
  { value: 'otlp_export_errors_5m', label: t('alert.metric.otlp_export_errors_5m') },
  { value: 'otlp_export_dropped_5m', label: t('alert.metric.otlp_export_dropped_5m') },
  { value: 'notify_failed_5m', label: t('alert.metric.notify_failed_5m') },
  { value: 'notify_dead_letter_5m', label: t('alert.metric.notify_dead_letter_5m') },
  { value: 'notify_consecutive_failures', label: t('alert.metric.notify_consecutive_failures') },
  { value: 'mq_pending', label: t('alert.metric.mq_pending') },
  { value: 'mq_dead', label: t('alert.metric.mq_dead') },
  { value: 'mq_oldest_pending_age_seconds', label: t('alert.metric.mq_oldest_pending_age_seconds') }
])

// 比较器下拉（与后端 AlertComparator::ALL 集合相等，同一把契约锁覆盖）
const comparatorOptions = computed(() => [
  { value: 'gt', label: t('alert.comparator.gt') },
  { value: 'lt', label: t('alert.comparator.lt') },
  { value: 'ge', label: t('alert.comparator.ge') },
  { value: 'le', label: t('alert.comparator.le') }
])

function metricLabel(metric: string): string {
  const hit = metricOptions.value.find((o: { value: string; label: string }) => o.value === metric)
  return hit ? hit.label : metric
}

function comparatorLabel(comparator: string): string {
  const hit = comparatorOptions.value.find((o: { value: string; label: string }) => o.value === comparator)
  return hit ? hit.label : comparator
}

const defaultSort = ref<SortEffect>({ prop: 'lastFiredAt', order: 'descending' })

// 消息渠道/模板下拉数据（编辑弹窗与列表展示共用）
// b134：上限（不得超服务端 MAX_PAGE_SIZE）、截断（按 total 判）、失败可见、后发先回
// 四条义务统一由 useRemoteOptions 提供——此前两处各写一份，截断判据还写成"到达请求值"
const {
  options: channelList,
  loading: channelLoading,
  loadError: channelLoadError,
  total: channelTotal,
  truncated: channelTruncated,
  search: searchChannels,
  searchDebounced: searchChannelsDebounced,
  retry: retryChannels
} = useRemoteOptions<SysMsgChannel>((keyword, pageNum, pageSize) =>
  listChannel({ pageNum, pageSize, status: '0', channelName: keyword || undefined })
)
const {
  options: templateList,
  loading: templateLoading,
  loadError: templateLoadError,
  total: templateTotal,
  truncated: templateTruncated,
  search: searchTemplates,
  searchDebounced: searchTemplatesDebounced,
  retry: retryTemplates
} = useRemoteOptions<SysMsgTemplate>((keyword, pageNum, pageSize) =>
  listTemplate({ pageNum, pageSize, status: '0', templateName: keyword || undefined })
)
// 下拉失败必须在弹窗里看得见（b105）：空下拉 + 无提示会让用户以为"没有可选的渠道"，
// 把规则保存成"仅记录不通知"。两个下拉任一失败即提示，重试沿用各自最后一次关键字。
const optionsLoadError = computed(() => channelLoadError.value || templateLoadError.value)
function retryLoadOptions(): void {
  void retryChannels()
  void retryTemplates()
}

const queryParams = ref<AlertRuleQueryParams>({
  pageNum: 1,
  pageSize: 10,
  name: undefined,
  metric: undefined,
  enabled: undefined,
  // 排序键必须显式声明，否则 URL 同步引发的页面重建会把用户排序丢掉（operlog 同族缺陷，b73 轮 14）
  orderByColumn: undefined,
  isAsc: undefined
})

const defaultForm = (): AlertRuleSaveDto => ({
  id: undefined,
  name: '',
  metric: 'login_failed_5m',
  comparator: 'gt',
  threshold: 0,
  silentMinutes: 30,
  notifyChannelId: null,
  notifyTemplateId: null,
  enabled: '1'
})

// b474：表单用 SaveDto（id 可选 + enabled 必填非空），行类型是生成 VO（id 必填 +
// enabled: string|null + lastFiredAt 等展示列）——形状互斥，组合子以 F=AlertRuleSaveDto
// + toForm 逐字段转换收口，不再双向 `as unknown as`。
const form = ref<AlertRuleSaveDto>(defaultForm())
// EP switch 写回是宽联合（string|number|boolean），本字段是 '1'/'0'：越界值丢弃
const setEnabled = writeRefWithin(form, 'enabled', ['1', '0'] as const)

const rules = computed<FormRules>(() => ({
  name: [{ required: true, message: t('alert.rule.nameRequired'), trigger: 'blur' }],
  metric: [{ required: true, message: t('alert.rule.metricRequired'), trigger: 'change' }],
  comparator: [{ required: true, message: t('alert.rule.comparatorRequired'), trigger: 'change' }],
  threshold: [{ required: true, message: t('alert.rule.thresholdRequired'), trigger: 'blur' }]
}))

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  single,
  multiple,
  total,
  title,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  handleQuery,
  resetQuery,
  handleSelectionChange,
  handleAdd: crudHandleAdd,
  handleUpdate: crudHandleUpdate,
  submitForm,
  handleDelete,
  handleExport,
  handleSortChange
} = useCrudTable<SysAlertRule, AlertRuleQueryParams, AlertRuleSaveDto>({
  listApi: listAlert,
  getApi: getAlert,
  addApi: addAlert,
  updateApi: updateAlert,
  deleteApi: delAlert,
  idField: 'id',
  exportUrl: '/monitor/alert/export',
  defaultForm,
  toForm: (row) => ({
    // 编辑载荷只含保存通道字段；VO 独有的 lastFiredAt/createdAt/updatedAt 是展示列，不入表单
    id: row.id,
    name: row.name,
    metric: row.metric,
    comparator: row.comparator,
    threshold: row.threshold,
    silentMinutes: row.silentMinutes,
    notifyChannelId: row.notifyChannelId,
    notifyTemplateId: row.notifyTemplateId,
    // VO 允许 null（库列可空），保存契约要求 '1'/'0'——空值落停用侧
    enabled: row.enabled ?? '0'
  }),
  titleKey: 'alert.title',
  deleteTipKey: 'alert.tip.confirmDelete',
  queryParams,
  form,
  formRef,
  queryRef,
  supportsSort: true
})

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams, () => defaultSort.value)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
useMobileFilter(showSearch)

/** 加载消息渠道下拉（启用渠道；支持按名称远程搜索） */
function loadChannels(): void {
  void searchChannels('')
}

/** 加载消息模板下拉（支持按名称远程搜索） */
function loadTemplates(): void {
  void searchTemplates('')
}

/** 渠道 ID → 渠道名（列表展示）。
 *
 * b348：展示通道与弹窗表单候选**分离**——此前直接在 `channelList`（弹窗表单用的
 * 远程候选）里 find：弹窗内远程搜索会把候选收敛成匹配项，关闭弹窗后列表里不在
 * 收敛集内的渠道全部退化成裸数字 ID（同一列前一秒还是名称）。展示用全集独立加载
 * （keyword='' 一页；超出服务端单页上限的渠道由 `#id` 回退兜底，不再静默吞名）。
 */
const displayChannels = ref<SysMsgChannel[]>([])
// b476：渠道名映射读失败必须可见且可重试——原 catch 只在 DEV 留痕，生产环境里
// 有 notifyChannelId 的行会静默退化成裸 `#id`，用户无法区分"渠道已删除"与"查询故障"。
const displayChannelsFailed = ref(false)
// b612：首屏 watch 与失败提示条的重试按钮是同一支路加载器的两个入口。
// 同一拍连点/两入口重叠时，旧请求的迟到失败会在新请求已成功后把 failed 重新置 true
// （或反过来用旧列表覆盖新列表）；用同步单飞 + 票据判活收口。
const displayChannelsLoading = ref(false)
const displayChannelsGuard = createLatestGuard()
async function loadDisplayChannels(): Promise<void> {
  if (displayChannelsLoading.value) return
  const ticket = displayChannelsGuard.begin()
  displayChannelsLoading.value = true
  displayChannelsFailed.value = false
  try {
    const res = await listChannel({ pageNum: 1, pageSize: 100, status: '0' })
    if (!displayChannelsGuard.isCurrent(ticket)) return
    displayChannels.value = res.rows ?? []
  } catch (e) {
    if (!displayChannelsGuard.isCurrent(ticket)) return
    // request 层失败已统一 toast；此处只保底不重复弹错（DEV 留痕）
    displayChannelsFailed.value = true
    if (import.meta.env.DEV) console.error('加载展示用渠道列表失败:', e)
  } finally {
    if (displayChannelsGuard.isCurrent(ticket)) displayChannelsLoading.value = false
  }
}
// 首屏数据到达即加载；翻页/筛选后若出现映射里没有的渠道 id 再补一次（幂等 GET）
watch(
  dataList,
  (rows) => {
    if (!rows.length) return
    const known = new Set(displayChannels.value.map((ch) => ch.channelId))
    // b349：字段名对齐生成类型——SysAlertRule 的通知渠道字段是 notifyChannelId
    //（b348 引入此 watch 时误写 channelId ⇒ vuetsc 红）
    if (rows.some((r) => r.notifyChannelId != null && !known.has(r.notifyChannelId))) {
      void loadDisplayChannels()
    }
  },
  { immediate: true }
)

function channelName(channelId: number | null): string | null {
  if (channelId == null) return null
  const hit = displayChannels.value.find((ch: SysMsgChannel) => ch.channelId === channelId)
  return hit?.channelName ?? `#${channelId}`
}

/** 新增按钮操作（弹窗前加载渠道/模板下拉） */
function handleAdd(): void {
  crudHandleAdd()
  loadChannels()
  loadTemplates()
}

/** 修改按钮操作（可传行数据；弹窗前加载渠道/模板下拉） */
function handleUpdate(row?: SysAlertRule): void {
  loadChannels()
  loadTemplates()
  crudHandleUpdate(row)
}

/**
 * 启停切换（**行级**防连点，复用 `useRowActionGuard` 的单一实现）
 *
 * b105：原实现是一个全局 `switchLoading` —— 任一行请求在飞时，其它行的开关会被
 * 立即翻回去且没有任何提示（注释写的是"该行"，代码锁的是整张表）。改为按行互斥：
 * 只挡同一行的重复触发，行与行之间互不影响（组合子自带该语义的用例）。
 *
 * 开关是 `v-model` 乐观更新，所以三条"动作没落地"的出口都必须回滚：
 * ① 同键在飞被同步闸挡掉；② 用户取消确认；③ 接口失败（拦截器已弹错，勿重复弹）。
 */
const { runningIds: switchLoadingIds, guarded } = useRowActionGuard<number>()

async function handleEnabledChange(row: SysAlertRule): Promise<void> {
  const oldVal = row.enabled === '1' ? '0' : '1'
  const text = row.enabled === '1' ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    row.id,
    () => modal.confirm(t('alert.tip.confirmChange', { text, name: row.name })),
    async () => {
      try {
        await changeAlertEnabled(row.id, row.enabled ?? '0')
        modal.msgSuccess(t('common.statusChangeSuccess', { action: text }))
      } catch (e) {
        // 接口失败：拦截器已弹错（勿重复弹），但开关必须回到真实状态
        row.enabled = oldVal
        throw e
      }
    }
  )
  if (!executed) {
    // 被挡掉（同键在飞）或用户取消 ⇒ v-model 的翻转不成立，翻回去
    row.enabled = oldVal
  }
}

// ----- 立即评估 -----
const evaluateOpen = ref(false)
const evaluateResult = ref<AlertEvaluateResult | null>(null)
// b217 P2-1：立即评估是"行级异步取数 → 写 ref → 开结果弹窗"的 disclosure，
// 与 job/handleView / notice-center/handleViewDetail 同族。两条缺口一并收：
// ① 展示竞态——慢网下点 A 再点 B，A 的迟到响应后到会把结果写成 A ⇒ 用户点 B 看 A。
//    用独立 detailGuard 时间线（与列表/启停的闸分离），落地前 isCurrent(ticket) 判票。
// ② 重资源连点——evaluateAlert 是服务端 alert:evaluate 资源闸（permit 2）覆盖的重端点，
//    前端无行级闸时连点两次必吃 429。用独立 useRowActionGuard 按 row.id 挡同键在飞。
const evaluateDetailGuard = createLatestGuard()
const { runningIds: evaluateLoadingIds, guarded: guardedEvaluate } = useRowActionGuard<number>()

/** 立即评估：采集指标并按规则判定，弹结果 */
async function handleEvaluate(row: SysAlertRule): Promise<void> {
  // 取票必须在任何 await 之前（b144：await 让出后票序与点击序相反，旧响应会作废新票）。
  evaluateDetailGuard.invalidate()
  const ticket = evaluateDetailGuard.begin()
  await guardedEvaluate(
    row.id,
    () => Promise.resolve(true),
    async () => {
      try {
        const res = await evaluateAlert(row.id)
        if (!evaluateDetailGuard.isCurrent(ticket)) return // 迟到响应：另一个规则的评估已接管
        evaluateResult.value = res.data ?? null
        evaluateOpen.value = true
      } catch {
        // request 拦截器已弹错，此处不重复提示（与同文件其它 .catch(() => {}) 同口径）
      }
    }
  )
}

// 初始化：列表 + 渠道名展示所需的渠道列表
getList()
loadChannels()
</script>

<style lang="scss" scoped>
/* SCSS 豁免：表单行内提示间距微调，限定本页作用域 */
.form-tip {
  margin-left: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.form-tip-block {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}
</style>
