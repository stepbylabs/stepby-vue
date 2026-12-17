<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('job.search.jobName')" prop="jobName">
          <el-input
            v-model="queryParams.jobName"
            :placeholder="t('job.search.phJobName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('job.search.phJobName')"
          />
        </el-form-item>
        <el-form-item :label="t('job.search.jobGroup')" prop="jobGroup">
          <el-select
            :aria-label="t('job.search.jobGroup')"
            v-model="queryParams.jobGroup"
            :placeholder="t('job.search.phJobGroup')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_job_group" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('job.search.status')" prop="status">
          <el-select
            :aria-label="t('job.search.status')"
            v-model="queryParams.status"
            :placeholder="t('job.search.phStatus')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_job_status" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('job.column.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :aria-label="t('job.column.createTime')"
          ></el-date-picker>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['monitor:job:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate"
          v-hasPermi="['monitor:job:edit']"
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
          @click="handleDelete"
          v-hasPermi="['monitor:job:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['monitor:job:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="info" plain icon="Operation" @click="handleJobLog()" v-hasPermi="['monitor:job:list']">
          {{ t('job.btn.log') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysJob) => String(row.jobId)"
      @selection-change="handleSelectionChange"
      @sort-change="handleSortChange"
      :default-sort="sortArrow"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('job.column.id')"
        width="100"
        align="center"
        prop="jobId"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('job.column.name')"
        align="center"
        prop="jobName"
        show-overflow-tooltip
        min-width="140"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-button link type="primary" @click="handleView(scope.row)">
            {{ scope.row.jobName }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('job.column.group')"
        align="center"
        prop="jobGroup"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="sys_job_group" :value="scope.row.jobGroup" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('job.column.target')"
        align="center"
        prop="invokeTarget"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('job.column.cron')"
        align="center"
        prop="cronExpression"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('job.column.status')"
        align="center"
        prop="status"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-switch
            v-hasPermi="['monitor:job:changeStatus']"
            v-model="scope.row.status"
            :aria-label="`${scope.row.jobName} ${t('job.column.status')}`"
            :loading="statusLoadingIds.includes(scope.row.jobId!)"
            active-value="0"
            inactive-value="1"
            @change="handleStatusChange(scope.row)"
          ></el-switch>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('job.column.createTime')"
        align="center"
        prop="createTime"
        width="170"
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
        width="200"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-tooltip :content="t('common.edit')" placement="top">
            <el-button
              link
              type="primary"
              icon="Edit"
              :aria-label="t('common.edit')"
              @click="handleUpdate(scope.row)"
              v-hasPermi="['monitor:job:edit']"
            ></el-button>
          </el-tooltip>
          <el-tooltip :content="t('common.delete')" placement="top">
            <el-button
              link
              type="primary"
              icon="Delete"
              :aria-label="t('common.delete')"
              @click="handleDelete(scope.row)"
              v-hasPermi="['monitor:job:remove']"
            ></el-button>
          </el-tooltip>
          <el-tooltip :content="t('job.tip.executeOnce')" placement="top">
            <el-button
              link
              type="primary"
              icon="CaretRight"
              :aria-label="t('job.tip.executeOnce')"
              @click="handleRun(scope.row)"
              v-hasPermi="['monitor:job:changeStatus']"
            ></el-button>
          </el-tooltip>
          <el-tooltip :content="t('jobLog.title')" placement="top">
            <el-button
              link
              type="primary"
              icon="Operation"
              :aria-label="t('job.jobLog')"
              @click="handleJobLog(scope.row)"
              v-hasPermi="['monitor:job:list']"
            ></el-button>
          </el-tooltip>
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

    <!-- 添加或修改定时任务对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(80%, 820px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="jobRef" :model="form" :rules="rules" label-width="120px">
        <el-row>
          <el-col :span="12">
            <el-form-item :label="t('job.form.jobName')" prop="jobName">
              <el-input
                v-model="form.jobName"
                :placeholder="t('job.form.phJobName')"
                :maxlength="64"
                show-word-limit
                :aria-label="t('job.form.phJobName')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('job.form.jobGroup')" prop="jobGroup">
              <el-select
                :aria-label="t('job.form.jobGroup')"
                v-model="form.jobGroup"
                :placeholder="t('common.form.selectPlaceholder')"
              >
                <el-option
                  v-for="dict in sys_job_group"
                  :key="dict.value"
                  :label="dict.label"
                  :value="dict.value"
                ></el-option>
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item prop="invokeTarget">
              <template #label>
                <span>
                  {{ t('job.form.invokeTargetLabel') }}
                  <el-tooltip placement="top">
                    <template #content>
                      <!-- 安全护栏（b71）：当前值来自本地打包语言包（zh-CN/monitor.ts invokeTargetTip，含 <br />），
                           非用户输入、XSS 风险可控；若未来 i18n 改为服务端下发，必须先过 sanitizeHtml 再绑定 v-html -->
                      <div v-html="t('job.form.invokeTargetTip')"></div>
                    </template>
                    <el-icon><question-filled /></el-icon>
                  </el-tooltip>
                </span>
              </template>
              <el-input
                v-model="form.invokeTarget"
                :maxlength="500"
                :placeholder="t('job.form.phInvokeTarget')"
                :aria-label="t('job.form.phInvokeTarget')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('job.form.cronExpressionLabel')" prop="cronExpression">
              <el-input
                v-model="form.cronExpression"
                :maxlength="64"
                :placeholder="t('job.form.phCronExpression')"
                :aria-label="t('job.form.phCronExpression')"
              >
                <template #append>
                  <el-button type="primary" @click="handleShowCron">
                    {{ t('job.form.genExpression') }}
                    <el-icon class="el-icon--right"><Clock /></el-icon>
                  </el-button>
                </template>
              </el-input>
              <!-- Cron 预览：合法表达式 debounce 后展示未来 5 次触发时间（辅助提示，不阻塞提交） -->
              <div v-if="cronPreviewInvalid" class="cron-preview cron-preview-invalid">
                <el-icon><WarningFilled /></el-icon>
                <span>{{ t('job.cronPreview.invalid') }}</span>
              </div>
              <div v-else-if="cronPreviewNone" class="cron-preview cron-preview-invalid">
                <el-icon><WarningFilled /></el-icon>
                <span>{{ t('job.cronPreview.none') }}</span>
              </div>
              <div v-else-if="cronPreviewTimes.length" class="cron-preview">
                <div class="cron-preview-title">
                  {{ t('job.cronPreview.title') }}
                  <!-- b473：必须标注时区名——只改数字不标时区，用户仍以为是本地时间 -->
                  <span v-if="schedulerTimezone" class="cron-preview-tz">({{ schedulerTimezone }})</span>
                </div>
                <div v-for="(time, idx) in cronPreviewTimes" :key="time" class="cron-preview-row">
                  <span class="cron-preview-idx">{{ Number(idx) + 1 }}</span>
                  <span>{{ time }}</span>
                </div>
              </div>
            </el-form-item>
          </el-col>
          <Transition name="expand-fade">
            <el-col :span="24" v-if="form.jobId !== undefined">
              <el-form-item :label="t('job.form.status')">
                <el-radio-group :model-value="form.status" @change="handleJobStatusChangeRaw">
                  <el-radio v-for="dict in sys_job_status" :key="dict.value" :value="dict.value">
                    {{ dict.label }}
                  </el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
          </Transition>
          <el-col :span="12">
            <el-form-item :label="t('job.form.misfirePolicy')" prop="misfirePolicy">
              <el-radio-group :model-value="form.misfirePolicy" @change="handleMisfirePolicyChangeRaw">
                <el-radio-button value="1">{{ t('job.tip.executeImmediate') }}</el-radio-button>
                <el-radio-button value="2">{{ t('job.tip.executeOnce') }}</el-radio-button>
                <el-radio-button value="3">{{ t('job.tip.abandon') }}</el-radio-button>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('job.form.concurrent')" prop="concurrent">
              <el-radio-group :model-value="form.concurrent" @change="handleConcurrentChangeRaw">
                <el-radio-button value="0">{{ t('job.tip.allowConcurrent') }}</el-radio-button>
                <el-radio-button value="1">{{ t('job.tip.forbidConcurrent') }}</el-radio-button>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog :title="t('job.cronTitle')" v-model="openCron" append-to-body destroy-on-close>
      <crontab ref="crontabRef" @hide="openCron = false" @fill="crontabFill" :expression="expression"></crontab>
    </el-dialog>

    <!-- 任务日志详细 -->
    <job-detail v-model:visible="openView" :row="form" type="job" />
  </div>
</template>

<script setup lang="ts" name="Job">
import type { FormInstance } from 'element-plus'
import JobDetail from './detail.vue'
import Crontab from '@/components/Crontab/index.vue'
import { Clock, WarningFilled } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import { nextFireTimes } from '@/utils/cronPreview'
import { listJob, getJob, delJob, addJob, updateJob, runJob, changeJobStatus } from '@/api/monitor/job'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { createLatestGuard } from '@/composables/latestRequest'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'
import type { JobQueryParams, SysJob } from '@/types/api/monitor/job'
import { addDateRange } from '@/utils/stepby'

const { t } = useI18n()
const router = useRouter()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const jobRef = useTemplateRef<FormInstance>('jobRef')
const { sys_job_group, sys_job_status } = useDict('sys_job_group', 'sys_job_status')

const openView = ref<boolean>(false)
const openCron = ref<boolean>(false)
const expression = ref<string>('')
const dateRange = ref<string[]>([])

const data = reactive({
  form: {} as SysJob,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    jobName: undefined,
    jobGroup: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as JobQueryParams,
  rules: {
    jobName: [{ required: true, message: () => t('job.validate.jobNameRequired'), trigger: 'blur' }],
    invokeTarget: [{ required: true, message: () => t('job.validate.invokeTargetRequired'), trigger: 'blur' }],
    cronExpression: [{ required: true, message: () => t('job.validate.cronExpressionRequired'), trigger: 'change' }]
  }
})

const { queryParams, form, rules } = toRefs(data)

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  ids,
  single,
  multiple,
  total,
  title,
  loadError,
  retryLoad,
  getList,
  beforeDialogClose,
  cancel,
  reset,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  handleExport
} = useCrudTable<SysJob, JobQueryParams>({
  listApi: (params) => listJob(addDateRange(params as Record<string, unknown>, dateRange.value) as JobQueryParams),
  getApi: getJob,
  addApi: addJob,
  updateApi: updateJob,
  deleteApi: delJob,
  idField: 'jobId',
  exportUrl: '/monitor/job/export',
  exportParams: () => addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value),
  supportsSort: true,
  onReset: () => {
    dateRange.value = []
  },
  defaultForm: () => ({
    jobId: undefined,
    jobName: undefined,
    jobGroup: undefined,
    invokeTarget: undefined,
    cronExpression: undefined,
    misfirePolicy: '1',
    concurrent: '1',
    status: '0'
  }),
  titleKey: 'job.title',
  deleteTipKey: 'job.tip.confirmDelete',
  queryParams,
  form,
  formRef: jobRef,
  queryRef: queryRef
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// b181：详情取数（handleUpdate）与列表是两条独立时间线，连点两行「修改」时
// 先发的响应后到会把 A 任务（含 jobId/invokeTarget）填进 B 的表单，保存/执行即错对象。
const detailGuard = createLatestGuard()

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// 任务状态修改
/**
 * 启停切换（**行级**互斥 + 在途态，b106）
 *
 * `el-switch` 是先改 `v-model` 再触发 `@change` 的乐观更新，因此"动作没落地"的
 * 三条出口都必须把开关翻回去：① 同行在飞被同步闸挡掉；② 用户取消确认；③ 接口失败。
 * 没有闸时连点会叠两个确认框、发两次状态请求，且两次请求的返回顺序不定 ⇒
 * 界面终态与服务端终态可能相反（b106 立项取证）。
 */
const { runningIds: statusLoadingIds, guarded } = useRowActionGuard<number>()

/**
 * 表单里的三组单选：EP 的 change 回调值域是 `string|number|boolean|undefined`，而
 * `SysJob` 的这三个字段是字面量联合。回调里窄化，字段本身保持窄 —— 放宽字段会让
 * `status === '0'` 这类消费点与提交给后端的载荷一起失去约束。
 */
function handleJobStatusChangeRaw(value: string | number | boolean | undefined): void {
  if (value === '0' || value === '1') form.value.status = value
}

function handleMisfirePolicyChangeRaw(value: string | number | boolean | undefined): void {
  if (value === '1' || value === '2' || value === '3') form.value.misfirePolicy = value
}

function handleConcurrentChangeRaw(value: string | number | boolean | undefined): void {
  if (value === '0' || value === '1') form.value.concurrent = value
}

async function handleStatusChange(row: SysJob): Promise<void> {
  const oldVal = row.status === '0' ? '1' : '0'
  const text = row.status === '0' ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    row.jobId!,
    () => modal.confirm(t('job.tip.confirmChange', { text: text, name: row.jobName })),
    async () => {
      try {
        await changeJobStatus(row.jobId!, row.status!)
        modal.msgSuccess(t('common.statusChangeSuccess', { action: text }))
      } catch (e) {
        row.status = oldVal
        throw e
      }
    }
  )
  if (!executed) row.status = oldVal
}

/**
 * 立即执行 / 删除的同步互斥（b157 项 8）
 *
 * 改造前这两个处理器是 `modal\n  .confirm(...).then(() => runJob(...))` —— 闸位**一个都没有**
 * （确认之前没有任何在途标志），连点两次会弹两个确认框、各做一遍：`runJob` 会真的并发跑两次
 * 同一个任务，`delJob` 第二次的结局是服务端 4xx（用户在一件已经成功的事情后面看到一条错误）。
 * `:loading` 挡不住第一次点击之后的那一次，因为那时行级标志还没置起来。
 * 键按"动作 + 目标"命名，因此同一行的执行与删除互不影响，不同行也互不阻塞。
 */
const { guarded: guardOneOffAction } = useRowActionGuard<string>()

/* 立即执行一次 */
function handleRun(row: SysJob) {
  void guardOneOffAction(
    `run:${row.jobId}`,
    () => modal.confirm(t('job.tip.confirmRunOnce', { name: row.jobName })),
    async () => {
      // b415：后端现在回传**执行结局**（JobRunReportVo）。completed=false 表示任务体
      // 在等待窗口内没跑完——不是失败，但也不能弹绿色成功，改以警告级提示，
      // 让用户知道结果要以任务日志为准；completed=true 时直接展示与服务端
      // job_log 同源的真实说明（含耗时），替代笼统的「操作成功」。
      // 失败结局由后端以 4xx 返回，request 层统一弹错，走不到这里。
      const res = await runJob(row.jobId!, row.jobGroup!)
      const report = res.data
      if (report && !report.completed) {
        modal.msgWarning(report.message)
      } else if (report?.message) {
        modal.msgSuccess(report.message)
      } else {
        modal.msgSuccess(t('job.tip.runOnceSuccess'))
      }
    }
  )
}

/** 任务详细信息
 *  b197：与 handleUpdate 同为详情取数，必须共用 detailGuard 的时间线——此前 handleView
 *  是全流程唯一未接守卫的详情入口：慢网下先点 A 行名称、再点 B 行，A 的迟到响应会把
 *  form 写成 A 并以详情框展示 A（用户最后点的是 B）；连「新增」「修改」都会 invalidate
 *  同一 ticket，若 A 响应在之后到达还会污染新增/修改表单。取票后仅在仍是最新一票时落地。
 *  另：getJob 可能 200 + data:null（并发删除），此时不得打开详情——job-detail 的
 *  jobForm 直接用 props.row 渲染 jobId 等字段，null 会让模板抛错被 ErrorBoundary 接管成整页兜底。
 */
function handleView(row: SysJob) {
  const jobId = row.jobId
  if (!jobId) return
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  getJob(jobId)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      const data = response.data
      if (!data || typeof data !== 'object') return
      form.value = data
      openView.value = true
    })
    .catch(() => {})
}

/** cron表达式按钮操作 */
function handleShowCron() {
  expression.value = form.value.cronExpression || ''
  openCron.value = true
}

/** 确定后回传值 */
function crontabFill(value: string) {
  form.value.cronExpression = value
}

// ---- Cron 预览（未来 5 次触发时间，debounce 400ms，纯提示不阻塞提交） ----
const cronPreviewTimes = ref<string[]>([])
const cronPreviewInvalid = ref(false)
const cronPreviewNone = ref(false)
let cronPreviewTimer: ReturnType<typeof setTimeout> | null = null

// b473：预览必须按**调度时区**推演并标注时区名，不能用浏览器本地时区。
// 立案：`nextFireTimes` 基于 `new Date(y, mo-1, ...)`（本地墙钟）推演，而后端 croner
// 按 `[scheduler].timezone` 触发。调度时区 Asia/Shanghai、浏览器 UTC 时，预览与真实
// 触发时刻差 8 小时，且数字看起来完全正常（与 b458 的 nextValidTime 同源缺陷）。
const schedulerTimezone = computed<string | undefined>(
  () => form.value.schedulerTimezone || dataList.value.find((r) => r.schedulerTimezone)?.schedulerTimezone
)

/**
 * 取"调度时区当前的墙钟"：返回一个本地 Date，其**本地分量**等于调度时区的墙钟分量。
 * `nextFireTimes` 只读本地分量，因此以它为起点推演出的结果天然就是调度时区的墙钟串。
 * 时区名缺失/非法 ⇒ 退回浏览器本地（行为与改造前一致，不伪造时区）。
 */
function schedulerWallClockNow(tzName?: string): Date {
  if (!tzName) return new Date()
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tzName,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    const parts = dtf.formatToParts(new Date())
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
    // 部分引擎 hour12:false 在午夜输出 24 ⇒ 取模归一到 0..23
    return new Date(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'))
  } catch {
    return new Date()
  }
}

function refreshCronPreview(expr: string): void {
  const from = schedulerWallClockNow(schedulerTimezone.value)
  const times = nextFireTimes(expr, 5, from)
  cronPreviewInvalid.value = times === null
  cronPreviewNone.value = times !== null && times.length === 0
  cronPreviewTimes.value = (times ?? []).map((d) => dayjs(d).format('YYYY-MM-DD HH:mm:ss'))
}

watch(
  () => form.value.cronExpression,
  (expr?: string) => {
    if (cronPreviewTimer) clearTimeout(cronPreviewTimer)
    const val = (expr || '').trim()
    if (!val) {
      cronPreviewTimes.value = []
      cronPreviewInvalid.value = false
      cronPreviewNone.value = false
      return
    }
    cronPreviewTimer = setTimeout(() => refreshCronPreview(val), 400)
  },
  { immediate: true }
)

// 时区来源变化（列表首个响应到达 / 切换到另一任务）时重算，避免沿用旧时区的预览。
watch(schedulerTimezone, (tz) => {
  const val = (form.value.cronExpression || '').trim()
  if (val) refreshCronPreview(val)
  void tz
})

onBeforeUnmount(() => {
  if (cronPreviewTimer) {
    clearTimeout(cronPreviewTimer)
    cronPreviewTimer = null
  }
})

/** 任务日志列表查询 */
function handleJobLog(row?: SysJob) {
  const jobId = row?.jobId || 0
  router.push('/monitor/job-log/index/' + jobId)
}

/** 新增按钮操作 - 覆盖以使用 job.titleAdd */
function handleAdd() {
  // b185：作废在飞的「修改」详情——handleUpdate(A) 的 getJob(A) 若在途，点「新增」后 A 的
  // 响应后到会把 form 写成 A 并以「修改」标题打开，保存/执行即改错任务。
  detailGuard.invalidate()
  reset()
  open.value = true
  title.value = t('job.titleAdd')
}

/** 修改按钮操作 - 覆盖以使用 job.titleEdit */
function handleUpdate(row?: SysJob) {
  reset()
  const jobId = row?.jobId || ids.value[0]
  if (!jobId) {
    modal.msgWarning(t('common.selectToEdit'))
    return
  }
  // b181：连点两行「修改」时先发的响应后到会把 A 任务（含 jobId）填进 B 的表单，
  // 保存/执行即错对象。取票后仅在仍是最新一票时落地。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  getJob(jobId)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      // b372：200 + `data: null`（并发删除 / 授权变化）不得直接赋给 form——
      // `form.value = null` 后面板一读 `form.jobId` 就抛错，整页被 ErrorBoundary 接管。
      const data = response.data
      if (!data || typeof data !== 'object') {
        modal.msgError(t('common.loadDetailFailed'))
        return
      }
      form.value = data
      open.value = true
      title.value = t('job.titleEdit')
    })
    .catch(() => {})
}

/** 提交按钮 */
function submitForm() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，连点会双投定时任务）
  if (submitLoading.value) return
  submitLoading.value = true
  jobRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      if (form.value.jobId != undefined) {
        updateJob(form.value)
          .then(() => {
            modal.msgSuccess(t('common.editSuccess'))
            open.value = false
            getList()
          })
          .catch(() => {})
          .finally(() => {
            submitLoading.value = false
          })
      } else {
        addJob(form.value)
          .then(() => {
            modal.msgSuccess(t('common.addSuccess'))
            open.value = false
            getList()
          })
          .catch(() => {})
          .finally(() => {
            submitLoading.value = false
          })
      }
    }
  })
}

/** 删除按钮操作 */
function handleDelete(row?: SysJob) {
  const jobIds = row?.jobId || ids.value
  void guardOneOffAction(
    `del:${jobIds}`,
    () => modal.confirm(t('job.tip.confirmDelete', { ids: jobIds })),
    async () => {
      await delJob(jobIds)
      getList()
      // b475：删除后清选择集——单行删除时 `row?.jobId` 走的是行内 id，但批量删除走后
      // `ids`；不清会让「批量删除」按钮带着已删 ID 保持可用，再点即 404，且 single/multiple 态失真
      ids.value = []
      single.value = true
      multiple.value = true
      modal.msgSuccess(t('common.deleteSuccess'))
    }
  )
}

getList()
</script>

<style scoped lang="scss">
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}

/* Cron 预览块（跟随暗色模式：EP CSS 变量自动适配） */
.cron-preview {
  width: 100%;
  margin-top: 6px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;

  &.cron-preview-invalid {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--el-color-warning);
  }

  .cron-preview-title {
    margin-bottom: 4px;
    font-weight: 600;
    color: var(--el-text-color-secondary);
  }

  .cron-preview-tz {
    margin-left: 4px;
    font-weight: 400;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }

  .cron-preview-row {
    display: flex;
    gap: 8px;
    line-height: 20px;
  }

  .cron-preview-idx {
    color: var(--el-text-color-secondary);
  }
}
</style>
