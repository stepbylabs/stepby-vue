<template>
  <div class="app-container">
    <!-- G-09：定时任务运行统计报表（成功率趋势 / 耗时分布 / 失败 TOP） -->
    <JobStatsPanel class="mb-3" />
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('job.search.jobName')" prop="jobName">
          <el-input
            v-model="queryParams.jobName"
            :placeholder="t('jobLog.search.phJobName')"
            :maxlength="64"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('jobLog.search.phJobName')"
          />
        </el-form-item>
        <el-form-item :label="t('job.search.jobGroup')" prop="jobGroup">
          <el-select
            :aria-label="t('job.search.jobGroup')"
            v-model="queryParams.jobGroup"
            :placeholder="t('jobLog.search.phJobGroup')"
            clearable
            class="w-[240px]"
          >
            <el-option v-for="dict in sys_job_group" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('jobLog.search.execStatus')" prop="status">
          <el-select
            :aria-label="t('jobLog.search.execStatus')"
            v-model="queryParams.status"
            :placeholder="t('jobLog.search.phExecStatus')"
            clearable
            class="w-[240px]"
          >
            <el-option v-for="dict in sys_common_status" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('jobLog.search.execTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :aria-label="t('common.form.startDate')"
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
        <el-button
          type="danger"
          plain
          icon="Delete"
          :loading="cleanLoading"
          @click="handleClean"
          v-hasPermi="['monitor:job:remove']"
        >
          {{ t('common.clear') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport" v-hasPermi="['monitor:job:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Timer"
          :loading="asyncExportLoading"
          @click="handleAsyncExport"
          v-hasPermi="['monitor:job:export']"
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
      <SkeletonTable v-if="loading" :columns="9" :rows="8" />
      <el-table
        v-else
        ref="jobLogTableRef"
        v-loading="loading"
        :data="jobLogList"
        :row-key="(row: SysJobLog) => String(row.jobLogId)"
        @selection-change="handleSelectionChange"
        :default-sort="sortArrow"
        @sort-change="handleSortChange"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('jobLog.column.jobLogId')"
          width="80"
          align="center"
          prop="jobLogId"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('job.column.name')"
          align="center"
          prop="jobName"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('job.column.group')"
          align="center"
          prop="jobGroup"
          show-overflow-tooltip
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
          :label="t('jobLog.column.jobMessage')"
          align="center"
          prop="jobMessage"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('jobLog.column.status')"
          align="center"
          prop="status"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <dict-tag :options="sys_common_status" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('jobLog.column.createTime')"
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
            <el-button link type="primary" icon="View" @click="handleView(scope.row)" v-hasPermi="['monitor:job:list']">
              {{ t('common.detail') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <!-- 失败/空态分形（ListEmpty 单一实现）：本页手写 getList，用本地 loadError 接同一组件 -->
          <list-empty :load-error="loadError" @retry="initPage" />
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

    <!-- 调度日志详细 -->
    <job-detail v-model:visible="open" :row="form" type="log" />
  </div>
</template>

<script setup lang="ts" name="JobLog">
import type { FormInstance } from 'element-plus'
import { useMobileFilter } from '@/composables/useMobileFilter'
import JobDetail from './detail.vue'
import JobStatsPanel from './JobStatsPanel.vue'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import { getJob } from '@/api/monitor/job'
import { listJobLog, delJobLog, cleanJobLog } from '@/api/monitor/jobLog'
import modal from '@/plugins/modal'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import tab from '@/plugins/tab'
import { download } from '@/utils/request'
import { submitAsyncExport } from '@/api/system/asyncExport'
import { addDateRange } from '@/utils/stepby'
import { applySortChange, type SortEffect } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { toPositiveInt } from '@/utils/validate'
import type { SysJobLog, JobLogQueryParams } from '@/types/api/monitor/jobLog'

const { t } = useI18n()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const jobLogTableRef = useTemplateRef('jobLogTableRef')
const { sys_common_status, sys_job_group } = useDict('sys_common_status', 'sys_job_group')

const jobLogList = shallowRef<SysJobLog[]>([])
const open = ref<boolean>(false)
const loading = ref<boolean>(false)
/** 列表请求守卫：连点刷新/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
/** 深链初始化（取任务过滤条件）守卫：重试与首次加载共用，旧轮不得覆盖新轮结局（b611） */
const initGuard = createLatestGuard()
const showSearch = ref<boolean>(true)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter
const ids = ref<number[]>([])
const cleanLoading = ref(false)
const multiple = ref<boolean>(true)
const total = ref<number>(0)
// 列表失败态（与 useCrudTable.loadError 同语义，本页手写取数故为本地 ref）
const loadError = ref(false)
const dateRange = ref<string[]>([])
const route = useRoute()
const defaultSort = ref<SortEffect>({ prop: 'createTime', order: 'descending' })

const data = reactive({
  form: {} as SysJobLog,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    jobName: undefined,
    jobGroup: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as JobLogQueryParams
})

const { queryParams, form } = toRefs(data)

/** 查询调度日志列表 */
function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  listJobLog(addDateRange(queryParams.value, dateRange.value))
    .then((response) => {
      if (!listGuard.isCurrent(ticket)) return
      loadError.value = false
      const nextPage = pageAfterEmptyResult(queryParams.value.pageNum, response.rows.length, response.total)
      if (nextPage !== queryParams.value.pageNum) {
        queryParams.value.pageNum = nextPage
        getList()
        return
      }
      jobLogList.value = response.rows
      total.value = response.total
    })
    .catch((e) => {
      if (!listGuard.isCurrent(ticket)) return
      // 请求层失败已由 errorHub 弹（含追踪号），页面 catch 再弹就是同一次失败两条提示。
      // 用户可见的失败面由下方 loadError 空态承担，不靠第二条 toast。
      if (import.meta.env.DEV) console.error(e)
      // 失败不再静默吞成"暂无数据"：置位后空态显示「加载失败 + 重试」
      // b314 AN-1：同时清空列表与 total，否则旧 rows 让 #empty 槽不渲染、失败提示不可见
      loadError.value = true
      jobLogList.value = []
      total.value = 0
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

// 返回按钮
function handleClose() {
  const obj = { path: '/monitor/job' }
  tab.closeOpenPage(obj)
}

/** 搜索按钮操作 */
function handleQuery() {
  queryParams.value.pageNum = 1
  getList()
}

/**
 * b604：`table.sort()` 必 emit `sort-change`（EP 无条件 changeSortCondition）。重置时先落默认排序，
 * 同步表头箭头期间忽略该事件，避免「已 handleQuery 一次 + sort-change 再取一次」的双请求与方向漂移。
 */
let suppressSortChange = false

/** 重置按钮操作 */
function resetQuery() {
  dateRange.value = []
  queryRef.value?.resetFields()
  queryParams.value.pageNum = 1
  queryParams.value.orderByColumn = defaultSort.value.prop
  queryParams.value.isAsc = defaultSort.value.order
  suppressSortChange = true
  jobLogTableRef.value?.sort(defaultSort.value.prop, defaultSort.value.order)
  suppressSortChange = false
  getList()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams, () => defaultSort.value)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  if (suppressSortChange) return
  applySortChange(queryParams.value, column)
  getList()
}

// 多选框选中数据
function handleSelectionChange(selection: SysJobLog[]) {
  ids.value = selection.map((item) => item.jobLogId!)
  multiple.value = !selection.length
}

/** 详细按钮操作 */
function handleView(row: SysJobLog) {
  open.value = true
  form.value = { ...row }
}

/**
 * 批量删除的同步互斥（b157 项 8）
 *
 * 改造前是 `modal\n  .confirm(...).then(() => delJobLog(ids))`，确认之前界面上没有任何在途标志
 * （同页的「清空」有 `cleanLoading`，这一支却一个都没有），连点两次会弹两个框、各删一遍，
 * 第二次通常落在服务端 4xx —— 用户看到的是一条挂在已经成功的删除后面的错误。
 */
const { guarded: guardDelete } = useRowActionGuard<string>()

/** 删除按钮操作 */
function handleDelete() {
  void guardDelete(
    `del:${ids.value}`,
    () => modal.confirm(t('jobLog.tip.confirmDelete', { ids: ids.value })),
    async () => {
      await delJobLog(ids.value)
      getList()
      // b475：删除后必须清选择集——否则 `ids` 仍持已删行 id，「批量删除」保持可用
      // 且再点一次会拿已删 ID 再发一次 DELETE（404），`multiple` 也停在"有选中"态
      ids.value = []
      multiple.value = true
      modal.msgSuccess(t('common.deleteSuccess'))
    }
  )
}

/** 清空按钮操作 */
function handleClean() {
  if (cleanLoading.value) return
  cleanLoading.value = true
  modal
    .confirm(t('jobLog.tip.confirmClear'))
    .then(function () {
      return cleanJobLog()
    })
    .then(() => {
      // 清空后页码回到第一页：停在旧页会看到"暂无数据"而实际还有日志
      queryParams.value.pageNum = 1
      getList()
      modal.msgSuccess(t('common.clearSuccess'))
    })
    .catch(() => {})
    .finally(() => {
      cleanLoading.value = false
    })
}

/** 导出按钮操作 */
// b272：同步重入闸（b261 useExport 同族；此前本页直调 download 无闸，连点并发多请求）
const exportInFlight = ref(false)
function handleExport() {
  if (exportInFlight.value) return
  exportInFlight.value = true
  download(
    '/monitor/jobLog/export',
    addDateRange({ ...queryParams.value }, dateRange.value),
    `job_log_${new Date().getTime()}.xlsx`
  ).finally(() => {
    exportInFlight.value = false
  })
}

/** b634：异步导出——当前筛选条件提交后台任务，任务中心查看进度并下载 */
const asyncExportLoading = ref(false)
function handleAsyncExport() {
  if (asyncExportLoading.value) return
  asyncExportLoading.value = true
  const filters: Record<string, unknown> = { ...addDateRange({ ...queryParams.value }, dateRange.value) }
  delete filters.pageNum
  delete filters.pageSize
  submitAsyncExport({ module: 'job_log', filters })
    .then(() => {
      modal.msgSuccess(t('common.asyncExportSubmitted'))
    })
    .catch(() => {})
    .finally(() => {
      asyncExportLoading.value = false
    })
}

/** 页面初始化（重试入口同源）：深链带 jobId 时先取任务信息再查日志 */
async function initPage(): Promise<void> {
  // b611：同步单飞——重试连点/首屏未完成时再点重试，第二次必须直接被挡在请求之前
  if (loading.value) return
  // 深链参数必须过闸门：裸 Number() 会把 100 位数字串折成 1.11e+99 并照常出网（b73 轮 16 取证）
  const jobId = toPositiveInt(route.params?.jobId)
  if (jobId === 0) {
    getList()
    return
  }
  const ticket = initGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const response = await getJob(jobId)
    if (!initGuard.isCurrent(ticket)) return
    // b372：任务在深链打开期间被删 ⇒ 200 + `data: null`。旧实现在这里读 `.jobName`
    // 抛 TypeError，靠 catch 偶然落成"加载失败"——语义含糊且日志里只有一条类型错误。
    // 显式判空后走同一条失败态：不拿"无过滤的日志列表"冒充该任务的执行日志（b110）。
    const job = response.data
    if (!job || typeof job !== 'object') {
      loadError.value = true
      jobLogList.value = []
      total.value = 0
      loading.value = false
      return
    }
    queryParams.value.jobName = job.jobName
    queryParams.value.jobGroup = job.jobGroup
    // 移交列表加载：getList 会同步置 loading=true 并由它自己的票据在结束时复位
    getList()
  } catch {
    if (!initGuard.isCurrent(ticket)) return
    // 取不到任务信息时不能拿"无过滤的日志列表"冒充它的执行日志：
    // 落失败态 + 重试（重试会重跑本函数），页面上不再出现一份看起来正常的空表（b110）
    loadError.value = true
    jobLogList.value = []
    total.value = 0
    // b611：失败必须结束骨架态，否则 SkeletonTable v-if="loading" 会永远盖住失败空态
    loading.value = false
  }
}

initPage()
</script>
