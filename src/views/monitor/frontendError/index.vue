<template>
  <div class="app-container">
    <!-- 概览统计（可折叠） -->
    <el-card class="mb8" shadow="never">
      <template #header>
        <!-- 折叠头：div 本身不可聚焦，故补 role/tabindex/键盘激活三件；aria-expanded 声明展开态，
             aria-controls 关联下方 stats-body（v-show 常驻 DOM，关联可用） -->
        <div
          class="stats-header"
          role="button"
          tabindex="0"
          :aria-expanded="statsExpanded"
          aria-controls="frontend-error-stats-body"
          @click="statsExpanded = !statsExpanded"
          @keydown.enter.prevent="statsExpanded = !statsExpanded"
          @keydown.space.prevent="statsExpanded = !statsExpanded"
        >
          <span class="stats-title">
            <el-icon><DataAnalysis /></el-icon>
            {{ t('frontendError.stats.title') }}
          </span>
          <el-icon class="stats-toggle" :class="{ 'is-expanded': statsExpanded }">
            <ArrowDown />
          </el-icon>
        </div>
      </template>
      <Transition name="expand-fade">
        <div v-show="statsExpanded" id="frontend-error-stats-body" class="stats-body">
          <el-row :gutter="16">
            <el-col :xs="24" :sm="10">
              <div class="stats-sub">{{ t('frontendError.stats.bySource') }}</div>
              <div v-if="statsLoading" class="stats-loading">
                <el-skeleton :rows="4" animated />
              </div>
              <!-- b337：失败态必须与"真的没有数据"可区分。原来 catch 把 stats 置 null，
                   模板落到 el-empty「暂无数据」——接口 500/超时与"这 7 天确实没有前端错误"
                   逐像素相同，值班同学会据此判断"线上没问题"。 -->
              <div v-else-if="statsError && !statsLoaded" class="stats-error" role="alert">
                <el-empty :image-size="60" :description="t('common.loadFailed')" />
                <el-button type="primary" link @click="loadStats">{{ t('common.retry') }}</el-button>
              </div>
              <div v-else-if="stats.bySource.length" class="source-list">
                <div v-for="s in stats.bySource" :key="s.source" class="source-row">
                  <span class="source-name">{{ sourceLabel(s.source) }}</span>
                  <el-progress
                    class="source-bar"
                    :percentage="sourcePercent(s.count)"
                    :stroke-width="12"
                    :show-text="false"
                  />
                  <span class="source-count">{{ s.count }}</span>
                </div>
              </div>
              <el-empty v-else :image-size="60" :description="t('common.empty')" />
            </el-col>
            <el-col :xs="24" :sm="14">
              <div class="stats-sub">
                {{ t('frontendError.stats.daily') }}
                <span class="stats-days">
                  {{
                    statsWindow.label
                      ? t('frontendError.stats.range', { range: statsWindow.label })
                      : t('frontendError.stats.days', { days: statsDays })
                  }}
                </span>
                <!-- 已成功过再失败：旧数据保留在图上，但必须说明它是几点几分的那一份 -->
                <span v-if="statsError && statsLoaded" class="stats-stale">
                  {{ t('frontendError.stats.staleAt', { time: statsTime }) }}
                </span>
              </div>
              <div ref="dailyRef" class="daily-chart"></div>
            </el-col>
          </el-row>
        </div>
      </Transition>
    </el-card>

    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('frontendError.search.level')" prop="level">
          <el-select
            :aria-label="t('frontendError.search.level')"
            v-model="queryParams.level"
            :placeholder="t('frontendError.search.phLevel')"
            clearable
            class="w-[180px]"
          >
            <el-option v-for="v in levelOptions" :key="v" :label="levelLabel(v)" :value="v" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('frontendError.search.source')" prop="source">
          <el-select
            :aria-label="t('frontendError.search.source')"
            v-model="queryParams.source"
            :placeholder="t('frontendError.search.phSource')"
            clearable
            class="w-[180px]"
            @change="handleSourceChange"
          >
            <el-option v-for="v in sourceOptions" :key="v" :label="sourceLabel(v)" :value="v" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('frontendError.search.name')" prop="name">
          <el-input
            v-model="queryParams.name"
            :aria-label="t('frontendError.search.name')"
            :placeholder="t('frontendError.search.phName')"
            :maxlength="50"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQueryAll"
          />
        </el-form-item>
        <el-form-item :label="t('frontendError.search.deviceType')" prop="deviceType">
          <el-select
            :aria-label="t('frontendError.search.deviceType')"
            v-model="queryParams.deviceType"
            :placeholder="t('frontendError.search.phDeviceType')"
            clearable
            class="w-[140px]"
          >
            <el-option v-for="v in deviceTypeOptions" :key="v" :label="deviceTypeLabel(v)" :value="v" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('frontendError.search.includeVital')" prop="includeVital">
          <el-switch
            :model-value="includeVital"
            :aria-label="t('frontendError.search.includeVital')"
            @update:model-value="setIncludeVital"
            @change="handleQueryAll"
          />
        </el-form-item>
        <el-form-item :label="t('frontendError.search.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD HH:mm:ss"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
            @update:model-value="handleQueryAll"
          />
        </el-form-item>
        <el-form-item>
          <TenantFilter v-model="queryParams.tenantId" @search="handleQueryAll" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQueryAll">{{ t('common.search') }}</el-button>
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
          v-hasPermi="['monitor:frontendError:remove']"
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
          v-hasPermi="['monitor:frontendError:remove']"
        >
          {{ t('common.clear') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="refreshAll"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="8" :rows="8" />
      <el-table
        v-else
        ref="tableRef"
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysFrontendError) => String(row.id)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="50" align="center" />
        <el-table-column
          :label="t('frontendError.column.id')"
          align="center"
          prop="id"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <TenantColumn />
        <el-table-column
          :label="t('frontendError.column.level')"
          align="center"
          prop="level"
          width="90"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="levelTagType(scope.row.level)" size="small">{{ levelLabel(scope.row.level) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('frontendError.column.source')"
          align="center"
          prop="source"
          width="120"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ sourceLabel(scope.row.source) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('frontendError.column.name')"
          align="center"
          prop="name"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('frontendError.column.message')"
          align="center"
          prop="message"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span class="msg-cell">{{ scope.row.message }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('frontendError.column.value')"
          align="center"
          prop="value"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ scope.row.value != null ? formatVital(scope.row) : '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('frontendError.column.userName')"
          align="center"
          prop="userName"
          width="120"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('frontendError.column.createTime')"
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
          :label="t('frontendError.column.operation')"
          align="center"
          width="90"
          class-name="small-padding fixed-width"
        >
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="View"
              @click="handleDetail(scope.row)"
              v-hasPermi="['monitor:frontendError:list']"
            >
              {{ t('frontendError.btn.detail') }}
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

    <frontend-error-detail v-model:visible="detailVisible" :row="detailRow" />
  </div>
</template>

<script setup lang="ts" name="FrontendError">
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import FrontendErrorDetail from './detail.vue'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import TenantColumn from '@/components/TenantColumn/index.vue'
import TenantFilter from '@/components/TenantFilter/index.vue'
import {
  listFrontendError,
  delFrontendError,
  cleanFrontendError,
  getFrontendErrorStats
} from '@/api/monitor/frontendError'
import type { FormInstance } from 'element-plus'
import modal from '@/plugins/modal'
import { addDateRange, cleanupRangeParams } from '@/utils/stepby'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useChart } from '@/composables/useChart'
import { useWidgetLoad } from '@/composables/useWidgetLoad'
import { statsWindowOf, type StatsWindow } from './statsWindow'
import useSettingsStore from '@/store/modules/settings'
import type { SysFrontendError, FrontendErrorQueryParams, FrontendErrorStats } from '@/types/api/monitor/frontendError'
import type { EChartsOption } from '@/utils/echarts'
import { writeBoolean } from '@/utils/epModel'

const { t, te, locale } = useI18n()
const settingsStore = useSettingsStore()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const tableRef = useTemplateRef('tableRef')
const dailyRef = useTemplateRef<HTMLElement>('dailyRef')
const { getChart, withDark } = useChart()

const detailVisible = ref<boolean>(false)
const detailRow = ref<SysFrontendError>({})
const cleanLoading = ref(false)
const dateRange = ref<string[]>([])

const levelOptions = ['error', 'warning', 'info']
const sourceOptions = ['vue', 'global', 'unhandledrejection', 'resource', 'api', 'download', 'vital', 'other']

function levelLabel(v?: string): string {
  if (!v) return '-'
  const key = `frontendError.level.${v}`
  return te(key) ? t(key) : v
}
function levelTagType(v?: string): 'danger' | 'warning' | 'info' {
  if (v === 'error') return 'danger'
  if (v === 'warning') return 'warning'
  return 'info'
}
function sourceLabel(v?: string): string {
  if (!v) return '-'
  const key = `frontendError.source.${v}`
  return te(key) ? t(key) : v
}
/** 设备类型分桶（FCP-011） */
const deviceTypeOptions = ['mobile', 'tablet', 'desktop']
function deviceTypeLabel(v?: string): string {
  if (!v) return '-'
  const key = `frontendError.deviceType.${v}`
  return te(key) ? t(key) : v
}
function formatVital(row: SysFrontendError): string {
  if (row.value == null) return '-'
  if (row.name === 'CLS') return String(Math.round(row.value * 1000) / 1000)
  return `${Math.round(row.value)} ms`
}

const data = reactive({
  form: {} as SysFrontendError,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    level: undefined,
    source: undefined,
    // 默认排除 Web Vitals 采样（source='vital'）。
    // 实测该表 101 342 行里 101 272 行（99.93%）是 `LCP=…` 这类性能采样，
    // 而 source 只能等值命中 ⇒ 不排除的话首屏全是采样，用户看不到任何"真异常"。
    // 想连采样一起看：打开搜索栏的「包含性能采样」开关（清空本字段）。
    excludeSource: 'vital',
    name: undefined,
    deviceType: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as FrontendErrorQueryParams
})
const { queryParams, form } = toRefs(data)

/**
 * 「包含性能采样」开关 ↔ `excludeSource` 的双向映射。
 *
 * 开关关（默认）= 排除 `vital`，列表只剩异常/资源类信号；
 * 开关开 = 清空 excludeSource，采样与异常一起看。
 * 单独存一个布尔而不是直接绑 `excludeSource`：后者是字符串，开关是布尔，
 * 直接绑会出现"undefined 既不是 true 也不是 false"的三态歧义。
 *
 * b457：**选中 `vital` 时本开关显示为「已开」**。
 *
 * 立案（真机取证）：页面默认 `excludeSource='vital'`，而来源下拉框里也有 `vital`。
 * 用户选中 `vital` 后请求变成 `source=vital&excludeSource=vital`，两个谓词相与
 * ⇒ 恒空集 ⇒ 界面"暂无数据"，而库里明明有 6920 条 vital。这是**两个控件打架
 * 且没人告诉用户**，不是"筛选生效了"。
 *
 * 后端已定为「包含优先」（`SourceScope::resolve`）：`source` 有值时忽略排除列表。
 * 前端这一侧要跟上两件事，否则界面会**说反话**：
 * 1. `includeVital` 的 getter 必须把"选了 vital"也算作"包含"——否则用户在
 *    「已排除采样」的开关态下看着 vital 的数据，读不出为什么开关显示关；
 * 2. 拨动开关时若当前正选中 `vital`，要么清掉来源选择、要么不改 excludeSource
 *    ——这里选**清掉来源选择**：用户拨的是"包含采样"，语义上等于"别再按来源收窄"。
 */
const includeVital = computed({
  get: () => !queryParams.value.excludeSource || queryParams.value.source === 'vital',
  set: (v: boolean) => {
    if (v) {
      // 打开 = 要看到采样。若当前正按 `vital` 收窄，同时清掉收窄（否则开关看着开了、
      // 列表仍只有 vital 一个来源，用户无法理解"为什么开了还是只有采样"）。
      queryParams.value.source = undefined
      queryParams.value.excludeSource = undefined
      return
    }
    // 关闭 = 排除采样。此时若正选中 vital，那个选择本身已无意义（会被排除列表压掉），
    // 一并清掉，避免留下一个"永远查不出数据"的隐藏筛选。
    if (queryParams.value.source === 'vital') {
      queryParams.value.source = undefined
    }
    queryParams.value.excludeSource = 'vital'
  }
})
// EP switch 的写回是宽域 string|number|boolean，收窄成 boolean（越界丢弃；实测 switch 会回弹）
const setIncludeVital = writeBoolean(includeVital)
const formRef = ref<FormInstance | null>(null)

const {
  dataList,
  loading,
  showSearch,
  multiple,
  total,
  getList,
  loadError,
  retryLoad,
  handleQuery,
  handleSelectionChange,
  handleDelete
} = useCrudTable<SysFrontendError, FrontendErrorQueryParams>({
  listApi: (params) =>
    listFrontendError(addDateRange(params as Record<string, unknown>, dateRange.value) as FrontendErrorQueryParams),
  deleteApi: delFrontendError,
  idField: 'id',
  defaultForm: () => ({}) as SysFrontendError,
  titleKey: 'frontendError.title',
  deleteTipKey: 'frontendError.tip.confirmDelete',
  queryParams,
  form,
  formRef,
  queryRef
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/**
 * 查询按钮 / 各筛选项（含「包含性能采样」开关）的统一下发口。
 *
 * b450：`handleQuery` 只刷列表，而统计卡片吃的是**同一份**筛选（b450 起
 * `loadStats` 也带 `excludeSource`）——只刷列表会让列表与统计各停在不同口径上：
 * 拨动开关后列表从 0 条变成 6920 条，上方「来源分布」却仍是上一次的那一份。
 * 模板里所有筛选触发点统一绑 `handleQueryAll`，不再有"只刷列表"的入口。
 */
function handleQueryAll() {
  handleQuery()
  loadStats()
}

/**
 * 来源下拉变化时的**联动清理**（b457）。
 *
 * 为什么必须在这里做，而不是只靠后端的"包含优先"：
 * 后端忽略排除列表是**兜底**，但界面状态会自相矛盾——下拉里选着 `vital`、
 * 「包含性能采样」开关却显示为关（因为 `excludeSource` 仍是 `'vital'`）。
 * 用户看到的是："我明明选了 vital，开关却说在排除 vital"。
 *
 * 所以选中 `vital` 时同步清掉 `excludeSource`，让两个控件的显示与请求一致。
 * 后端仍有兜底（老客户端/手写 URL 直接传两个参数时不会得到空集）。
 */
function handleSourceChange() {
  if (queryParams.value.source === 'vital') {
    queryParams.value.excludeSource = undefined
  }
  handleQueryAll()
}

function resetQuery() {
  dateRange.value = []
  queryParams.value.tenantId = undefined
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  queryRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQueryAll()
  tableRef.value?.clearSort()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，仅白名单列可触发） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  applySortChange(queryParams.value, column)
  getList()
}

function handleDetail(row: SysFrontendError) {
  detailRow.value = row
  detailVisible.value = true
}

function handleClean() {
  if (cleanLoading.value) return
  // b419：区间判据/参数与 operlog/logininfor 同源（两侧都有效才算区间）。
  const params = cleanupRangeParams(dateRange.value)
  const tip = params
    ? t('frontendError.tip.confirmClearRange', { begin: dateRange.value[0], end: dateRange.value[1] })
    : t('frontendError.tip.confirmClear')
  cleanLoading.value = true
  modal
    .confirm(tip)
    .then(() => cleanFrontendError(params))
    .then(() => {
      getList()
      loadStats()
      modal.msgSuccess(t('frontendError.tip.clearSuccess'))
    })
    .catch(() => {})
    .finally(() => {
      cleanLoading.value = false
    })
}

// ==================== 概览统计 ====================
const statsExpanded = ref(true)

/**
 * b338：统计窗口 = 列表的日期筛选（原先是常量 7 天，筛 30 天也只统计 7 天）。
 * 计算收在 `statsWindow.ts` 纯函数里（含非法输入回落），本组件只负责把它接到取数上。
 */
const statsWindow = computed<StatsWindow>(() => statsWindowOf(dateRange.value))
const statsDays = computed<number>(() => statsWindow.value.days)

/**
 * b337：统计取数改走 `useWidgetLoad`（与工作台/看板同一实现）。
 *
 * 原来的 catch 把 `stats` 置 null，模板落到「暂无数据」——接口 500/超时/403 与
 * "这 7 天确实没有前端错误"渲染结果逐像素相同；值班同学据此判断"线上没问题"，
 * 而这恰恰是最需要看到的时刻。组合子给出的三态（从未成功 / 失败但保留旧值 /
 * 成功）正是这里缺的那一层，`lastSuccessAt` 让"陈旧"能说出是几点的数据。
 */
const {
  data: stats,
  loading: statsLoading,
  loaded: statsLoaded,
  loadError: statsError,
  lastSuccessAt: statsLastSuccessAt,
  load: loadStats
} = useWidgetLoad<FrontendErrorStats>(
  async () => {
    const window = statsWindow.value
    // b450：统计必须与列表**同一来源口径**。页面默认 `excludeSource='vital'` 让列表
    // 只显示异常，但统计请求此前不带这个参数 ⇒ 「来源分布」只画出 vital 一柱、
    // 「每日异常趋势」全是 0，而同屏列表却是 0 条异常——两个数互相打脸。
    // 这里把列表的 `excludeSource` 原样转发（含「包含性能采样」开关清空的场景）。
    //
    // b457：b450 只转发了 `excludeSource`，**漏了 `source`**——于是"选了来源"之后
    // 列表被收窄、分布图仍画全量（同屏两套口径，与 b450 修的是同一族的另一半）。
    // 现在两个参数都转发，后端用同一份 `SourceScope` 裁决（包含优先）。
    const excludeSource = queryParams.value.excludeSource
    const source = queryParams.value.source
    // b707：统计必须跟随列表的**全部**筛选维度（级别/设备/错误名/显式租户）。
    // 此前只转发 source/excludeSource，选租户或级别后列表已收窄、统计卡片仍画全量。
    const filterScope = {
      level: queryParams.value.level,
      name: queryParams.value.name,
      deviceType: queryParams.value.deviceType,
      tenantId: queryParams.value.tenantId
    }
    const res = await getFrontendErrorStats(
      window.beginTime && window.endTime
        ? {
            days: window.days,
            beginTime: window.beginTime,
            endTime: window.endTime,
            excludeSource,
            source,
            ...filterScope
          }
        : { days: window.days, excludeSource, source, ...filterScope }
    )
    return (res.data || { bySource: [], daily: [] }) as FrontendErrorStats
  },
  { bySource: [], daily: [] },
  // b708：统计取数的同屏口径含日期窗口 + 全部筛选。scopeKey 变化后旧数据属于另一个
  // 问题——新请求失败时必须清空并显示失败态，不能让旧窗口/旧筛选的分布挂在新条件下。
  {
    scopeKey: () =>
      JSON.stringify({
        days: statsDays.value,
        beginTime: statsWindow.value.beginTime,
        endTime: statsWindow.value.endTime,
        excludeSource: queryParams.value.excludeSource,
        source: queryParams.value.source,
        level: queryParams.value.level,
        name: queryParams.value.name,
        deviceType: queryParams.value.deviceType,
        tenantId: queryParams.value.tenantId
      })
  }
)

/** 最近一次成功取数的墙钟时刻（本地时区，只取时分秒——同一天内的"新鲜度"判读足够） */
const statsTime = computed<string>(() => {
  const at = statsLastSuccessAt.value
  if (!at) return ''
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
})

const sourceTotal = computed<number>(() => {
  const arr: FrontendErrorStats['bySource'] = stats.value?.bySource || []
  return arr.reduce((s, x) => s + x.count, 0)
})
function sourcePercent(count: number): number {
  if (sourceTotal.value === 0) return 0
  return Math.round((count / sourceTotal.value) * 100)
}

async function renderDailyChart(): Promise<void> {
  const el = dailyRef.value
  if (!el) return
  // b337：绘图失败只影响图，不得反向把已取到的统计一起判成失败（原实现 setOption
  // 抛错会冒到 loadStats 的 catch，把刚拿到的 bySource 一并清成 null）
  try {
    const chart = await getChart(el)
    if (!chart) return
    const daily: FrontendErrorStats['daily'] = stats.value?.daily || []
    const option: EChartsOption = {
      tooltip: { trigger: 'axis' },
      grid: { left: 36, right: 16, top: 20, bottom: 30 },
      xAxis: { type: 'category', data: daily.map((d) => d.date.slice(5)) },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        {
          name: t('frontendError.level.error'),
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.15 },
          data: daily.map((d) => d.count)
        }
      ]
    }
    chart.setOption(withDark(chart, option), true)
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[frontendError] 趋势图渲染失败（统计卡片不受影响）:', e)
  }
}

function refreshAll() {
  getList()
  loadStats()
}

// stats 变化后重画（首次取数 / 失败后重试成功都走这一条）。flush: 'post' 保证
// dailyRef 已挂载——setup 期发起的取数可能在 mounted 之前就 resolve。
watch(stats, () => void renderDailyChart(), { flush: 'post' })

// b475：日期筛选的**唯一**触发点是模板上的 `@change="handleQueryAll"`（列表与统计同刷）。
// 原实现只靠监听 dateRange 变化去调 loadStats：用户改日期后**列表不刷新**（只有统计变了），
// 界面上下两半各停在不同口径。该监听现由 @change 取代并删除——若同时保留，
// 一次改日期会 loadStats 两次（@change 一次 + 监听一次）。
// 所有写 dateRange 的路径（用户选择 / resetQuery）都紧接调用 handleQueryAll，无旁路。

getList()
loadStats()
// b211：renderDailyChart 的 series.name 内 t() 是渲染期快照，切语言须复用 stats 重画（不重新请求）。
// b219：withDark 的暗色配置在 setOption 那一刻求值成快照，切主题同样须复用 stats 重画——
// 与 server/index.vue / views/index.vue 同口径的 [isDark, locale] 单一重绘通道。
watch([() => settingsStore.isDark, locale], () => {
  if (statsLoaded.value) void renderDailyChart()
})
// 自动刷新：跟随页面刷新回调，同时刷新统计
useAutoRefresh(() => refreshAll())
</script>

<style scoped>
.stats-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
}
.stats-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}
.stats-toggle {
  transition: transform 0.2s ease;
}
.stats-toggle.is-expanded {
  transform: rotate(180deg);
}
.stats-body {
  overflow: hidden;
}
.stats-sub {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 10px;
}
.stats-days {
  font-weight: 400;
  margin-left: 6px;
  color: var(--el-text-color-placeholder);
}
/* b337：失败态与"陈旧数据"提示——两者都必须可见，否则错误会被读成"没有数据" */
.stats-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.stats-stale {
  margin-left: 6px;
  font-weight: 400;
  color: var(--el-color-warning);
}
.source-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.source-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.source-name {
  width: 84px;
  flex-shrink: 0;
  font-size: 12px;
}
.source-bar {
  flex: 1;
}
.source-count {
  width: 40px;
  text-align: right;
  font-size: 12px;
}
.daily-chart {
  width: 100%;
  height: 200px;
}
.msg-cell {
  font-size: 12px;
}
</style>
