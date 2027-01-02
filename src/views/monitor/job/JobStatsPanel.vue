<template>
  <el-card shadow="never" class="mb-3">
    <template #header>
      <div class="flex items-center justify-between font-medium">
        <span>{{ t('jobLog.stats.title') }}</span>
        <div class="flex items-center gap-2">
          <el-select v-model="days" size="small" class="w-[120px]" @change="load">
            <el-option :label="t('jobLog.stats.days7')" :value="7" />
            <el-option :label="t('jobLog.stats.days14')" :value="14" />
            <el-option :label="t('jobLog.stats.days30')" :value="30" />
          </el-select>
          <el-button
            size="small"
            icon="Refresh"
            circle
            :loading="loading"
            :aria-label="t('common.refresh')"
            @click="load"
          />
          <el-button
            size="small"
            icon="ArrowUp"
            circle
            :aria-label="collapsed ? t('common.expand') : t('common.collapse')"
            :aria-expanded="!collapsed"
            aria-controls="job-stats-trend"
            @click="collapsed = !collapsed"
          />
        </div>
      </div>
    </template>

    <!-- b140：三态必须分开。此前只有 `v-if="stats"` + `<SkeletonTable v-else>`，
         于是首次取数失败（网络抖动 / 5xx / 后端 200 但无载荷）后 `stats` 恒为 null，
         屏幕上留下的是一条**永远转不完的骨架屏**——它同时在骗两个人：运维以为"还在加载"，
         而这一刻其实永远不会再来数据（生产构建连 console 都不写）。
         失败态必须在界面上可见且可重试（AGENTS ㊷①：失败与没有是两种界面，不是两种文案）。 -->
    <el-alert v-if="loadError" type="error" :closable="false" show-icon class="mb-3">
      <template #title>
        <span class="mr-2">
          {{
            stats && lastSuccessAt !== null
              ? t('common.staleDataHintAt', { time: formatClockTime(lastSuccessAt) })
              : t('common.loadFailed')
          }}
        </span>
      </template>
      <template #default>
        <el-button size="small" type="primary" plain icon="Refresh" @click="load">
          {{ t('common.retry') }}
        </el-button>
      </template>
    </el-alert>

    <template v-if="stats">
      <!-- 汇总指标卡 -->
      <el-row :gutter="12" class="mb-3">
        <el-col :xs="12" :sm="6">
          <div class="stat-card">
            <div class="stat-label">{{ t('jobLog.stats.total') }}</div>
            <div class="stat-value">{{ stats.total }}</div>
          </div>
        </el-col>
        <el-col :xs="12" :sm="6">
          <div class="stat-card">
            <div class="stat-label">{{ t('jobLog.stats.successRate') }}</div>
            <div
              class="stat-value"
              :class="stats.successRate >= 95 ? 'text-[var(--el-color-success)]' : 'text-[var(--el-color-danger)]'"
            >
              {{ stats.successRate }}%
            </div>
          </div>
        </el-col>
        <el-col :xs="12" :sm="6">
          <div class="stat-card">
            <div class="stat-label">{{ t('jobLog.stats.avgMs') }}</div>
            <div class="stat-value">{{ formatMs(stats.avgMs) }}</div>
          </div>
        </el-col>
        <el-col :xs="12" :sm="6">
          <div class="stat-card">
            <div class="stat-label">{{ t('jobLog.stats.maxMs') }}</div>
            <div class="stat-value">{{ formatMs(stats.maxMs) }}</div>
          </div>
        </el-col>
      </el-row>

      <el-alert
        v-if="stats.truncated"
        :title="t('jobLog.stats.truncated')"
        type="warning"
        :closable="false"
        class="mb-3"
      />

      <!-- 折叠区：v-show 常驻 DOM，故 id 与表头按钮的 aria-controls 关联可用 -->
      <div v-show="!collapsed" id="job-stats-trend" class="flex flex-wrap gap-3">
        <!-- 成功率趋势 -->
        <div class="flex-1 min-w-[280px] h-[260px]">
          <div class="text-xs text-text-secondary mb-1">{{ t('jobLog.stats.trend') }}</div>
          <div ref="trendRef" class="h-[230px]" />
        </div>
        <!-- 失败 TOP -->
        <div class="flex-1 min-w-[240px] h-[260px]">
          <div class="text-xs text-text-secondary mb-1">{{ t('jobLog.stats.topFailures') }}</div>
          <el-empty
            v-if="stats.topFailures.length === 0"
            :description="t('jobLog.stats.noFailures')"
            :image-size="60"
            class="h-[230px]"
          />
          <el-table v-else :data="stats.topFailures" size="small" max-height="230">
            <el-table-column prop="jobName" :label="t('jobLog.stats.jobName')" show-overflow-tooltip />
            <el-table-column prop="failedCount" :label="t('jobLog.stats.failedCount')" width="110" align="center" />
          </el-table>
        </div>
      </div>
    </template>
    <!-- b708：骨架屏只在"确实在加载且没有数据"时显示。原 `v-else` 在首次取数失败
         （loading=false、stats=null、loadError=true）时仍挂骨架屏，失败条下方永远
         转着假加载；换窗口后新请求失败也已清空 stats，这里同样不得回落骨架屏。 -->
    <SkeletonTable v-else-if="loading" :rows="2" :columns="2" />
  </el-card>
</template>

<script setup lang="ts" name="JobStatsPanel">
import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { getJobLogStats } from '@/api/monitor/jobLog'
import type { JobLogStats, JobStatsDaily } from '@/types'
import { createLatestGuard } from '@/composables/latestRequest'
import { useChart, withDarkOption } from '@/composables/useChart'
import useSettingsStore from '@/store/modules/settings'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import { formatClockTime } from '@/utils'
import { type EChartsOption } from '@/utils/echarts'

const { t, locale } = useI18n()
const settingsStore = useSettingsStore()
const loading = ref(false)
/** 取数失败标记：驱动面板顶部的失败条（含重试），并使骨架屏不再冒充"还在加载" */
const loadError = ref(false)
const collapsed = ref(false)
const days = ref(7)
const stats = ref<JobLogStats | null>(null)
/** 屏上统计属于哪个窗口；null = 当前没有可展示统计。b708：换窗口失败时不得留旧窗口数据 */
const loadedDays = ref<number | null>(null)
/** 当前屏上统计最近一次成功取数的时刻（同窗口刷新失败时说明这是几点的数据） */
const lastSuccessAt = ref<number | null>(null)
const trendRef = useTemplateRef<HTMLDivElement>('trendRef')
// b354：趋势图接回 useChart 单源通道——此前裸 echarts.init 绕过了 ResizeObserver/
// useWindowResize 的尺寸通道（全仓 8 处图表页唯一漏网），窗口缩放/侧栏折叠后画布
// 不自适应。getChart 的实例与 observer 归 useChart 的卸载钩子统一 dispose。
const { getChart, dispose } = useChart()
/** 取数守卫（b195）：切换 days / 手动刷新会并发触发 load，只让最后一次的结局落地 */
const loadGuard = createLatestGuard()
/** 图表绘制守卫（b708）：换窗口清图/卸载/再次重绘时，迟到的 getChart 不得把旧图画回去 */
const renderGuard = createLatestGuard()

function formatMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`
  return `${ms}ms`
}

function resetWindowView(): void {
  // b708：换窗口 = 换问题，先作废旧图表的在途绘制（renderGuard 由 renderTrend 取票判票）
  // 并释放旧实例、清空统计；`load` 自身的取数结局由 loadGuard 在 await 后判票。
  renderGuard.invalidate()
  dispose()
  stats.value = null
  loadedDays.value = null
  lastSuccessAt.value = null
  loadError.value = false
}

async function load() {
  // b195：票据在第一个 await 之前同步取（点击/切换序），每个落地处都判票——
  // 先发（旧 days）的响应后到时不得覆盖新 day 的统计、错误态与 loading。
  const ticket = loadGuard.begin()
  const requestedDays = days.value
  // b708：换统计窗口 = 换了要回答的问题。旧窗口的统计/图表不得留在新窗口标题下；
  // 先清空并释放旧图表。同窗口刷新失败才保留旧值（失败条会标注成功时刻）。
  if (loadedDays.value !== null && loadedDays.value !== requestedDays) {
    resetWindowView()
  }
  loading.value = true
  try {
    const res = await getJobLogStats(requestedDays)
    if (!loadGuard.isCurrent(ticket)) return
    // 后端 200 但载荷为空同样算"没读到"——把 null 直接交给 `v-if="stats"` 就是那条
    // 无限骨架屏的第二条入口（b133 规则②：默认值/空值不得冒充用户的真实状态）
    if (!res.data) {
      loadError.value = true
      return
    }
    stats.value = res.data
    loadedDays.value = requestedDays
    lastSuccessAt.value = Date.now()
    loadError.value = false
  } catch (e) {
    if (!loadGuard.isCurrent(ticket)) return
    if (import.meta.env.DEV) console.error('[jobStats] load failed:', e)
    // 同窗口刷新失败时保留旧统计（失败条说明它是几点的数据）；换窗口已在请求前清空。
    loadError.value = true
  } finally {
    if (loadGuard.isCurrent(ticket)) loading.value = false
  }
}

async function renderTrend() {
  const el = trendRef.value
  const current = stats.value
  if (!el || !current) return
  const ticket = renderGuard.begin()
  const chart = await getChart(el)
  if (!chart || !renderGuard.isCurrent(ticket) || stats.value !== current) return
  const daily: JobStatsDaily[] = current.daily
  const option: EChartsOption = {
    tooltip: { trigger: 'axis' },
    legend: { data: [t('jobLog.stats.legend.exec'), t('jobLog.stats.legend.failed')] },
    grid: { left: 48, right: 16, top: 32, bottom: 48 },
    xAxis: { type: 'category', data: daily.map((d) => d.date.slice(5)) },
    yAxis: [
      { type: 'value', name: t('jobLog.stats.legend.exec') },
      { type: 'value', name: '%', max: 100, position: 'right' }
    ],
    series: [
      {
        name: t('jobLog.stats.legend.exec'),
        type: 'bar',
        data: daily.map((d) => d.total),
        itemStyle: { color: '#409EFF' }
      },
      {
        name: t('jobLog.stats.legend.failed'),
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        data: daily.map((d) => (d.total > 0 ? Math.round((d.failed / d.total) * 100 * 10) / 10 : 0)),
        itemStyle: { color: '#F56C6C' }
      }
    ]
  }
  // b215：withDarkOption 是顶层纯函数（不依赖 useChart 实例、不依赖 pinia）。
  // 此前 option 用固定深色文字、切暗黑主题后不可读且不重绘；统一走单一源注入暗色配置。
  chart.setOption(withDarkOption(option), true)
}

watchEffect(() => {
  // b211：option 内 t() 是渲染期快照；显式读 locale.value 让切语言重新触发 renderTrend。
  // b215：isDark 纳入同一条重绘通道——切暗黑主题后颜色常量与文字必须重算。
  // 可选链：测试桩/边界场景下 useI18n() 可能只提供 t，缺 locale 不得让 watchEffect 抛错。
  void locale?.value
  void settingsStore?.isDark
  if (stats.value && trendRef.value && !collapsed.value) void renderTrend()
})

onMounted(load)

onBeforeUnmount(() => {
  // 卸载后迟到响应/迟到的 getChart 都不得再写状态或画回已卸载的图
  loadGuard.invalidate()
  renderGuard.invalidate()
})

defineExpose({ load })
</script>

<style scoped>
.stat-card {
  padding: 10px 14px;
  border-radius: 6px;
  background-color: var(--el-fill-color-light);
}
.stat-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.stat-value {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
