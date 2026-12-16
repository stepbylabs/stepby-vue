<template>
  <el-card shadow="never" class="chart-card">
    <template #header>
      <div class="flex items-center justify-between">
        <span class="font-medium">{{ chart.title || chart.chartType }}</span>
        <slot name="tools" />
      </div>
    </template>

    <!-- 成功过再失败：旧值继续展示，横幅写明"几点的数据"（b109） -->
    <el-alert v-if="loadError && loaded" class="mb-2" type="warning" :closable="false" show-icon :title="staleHint">
      <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- stat：大数字自渲染。
         b449：加载中必须显示加载态——原实现 `statValue ?? '—'` 在加载期画一个破折号，
         与"这个指标真的没有值"逐像素同形（同文件失败态注释里立的正是这条规矩，
         加载态漏了）。`v-loading` 与全站其它 widget 同口径。 -->
    <div v-if="chart.chartType === 'stat'" v-loading="loading" class="flex items-center justify-center py-8">
      <span class="text-4xl font-semibold text-[var(--el-color-primary)]">
        {{ loading ? '' : (statValue ?? '—') }}
      </span>
    </div>

    <!-- table：自渲染表格 -->
    <el-table v-else-if="chart.chartType === 'table'" v-loading="loading" :data="rows" size="small" max-height="320">
      <el-table-column v-for="col in columns" :key="col" :prop="col" :label="col" show-overflow-tooltip />
    </el-table>

    <!-- echarts 四种。b449：加载期原为 300px 纯空白（既非骨架也非加载圈），
         用户无法区分"在加载"与"坏了"。v-loading 与 dashboard/widgets/* 同口径。 -->
    <div v-else ref="chartRef" v-loading="loading" class="h-[300px] w-full" />

    <!-- 从未成功过就失败：失败态 + 重试（不得伪装成"没有数据"） -->
    <div
      v-if="!loading && loadError && !loaded"
      class="flex flex-col items-center justify-center gap-2 py-10 text-sm text-[var(--el-text-color-secondary)]"
    >
      <span>{{ t('rp.chartLoadFail') }}</span>
      <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
    </div>

    <!-- 空态：缺字段绑定 / 无数据 -->
    <div
      v-if="!loading && !loadError && !hasRenderable"
      class="flex items-center justify-center py-10 text-sm text-[var(--el-text-color-secondary)]"
    >
      {{ t('rp.chartEmptyHint') }}
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { previewDataset, type DashboardChart } from '@/api/report'
import { buildChartOption, buildStatValue } from '../designer/chartOption'
import { useChart, withDarkOption } from '@/composables/useChart'
import { createLatestGuard } from '@/composables/latestRequest'
import useSettingsStore from '@/store/modules/settings'
import { formatClockTime } from '@/utils'

const props = defineProps<{ chart: DashboardChart }>()
const { t } = useI18n()
const settingsStore = useSettingsStore()

const rows = ref<Record<string, unknown>[]>([])
const columns = ref<string[]>([])
const loading = ref(true)
const loadError = ref('')
/** 是否至少成功取过一次数（决定失败时"留旧值"还是"显示失败态"） */
const loaded = ref(false)
const lastSuccessAt = ref<number | null>(null)
const chartRef = ref<HTMLElement>()
/** 上一次渲染 ECharts 的容器：分支切换（echarts→table/stat）时旧容器已卸载，
 *  用它定位并就地释放实例/observer（b339） */
let lastChartEl: HTMLElement | null = null
const { getChart, resize, dispose } = useChart()
/** 当前屏上数据来自哪个数据集（换数据集 = 换了问题，旧值不得冒充新结果） */
/** 上次成功取数时的"查询身份"（数据集 + 参数签名）：身份变了就必须先丢旧值 */
let loadedIdentity: string | null = null
/** 刷新守卫：属性面板 deep 快改时只让最后一次请求的结局生效（b119 单一实现） */
const guard = createLatestGuard()
/** 重绘守卫：容器就绪等待跨 await，旧 option 晚到不得覆盖新 option（b546） */
const renderGuard = createLatestGuard()

const statValue = computed(() => buildStatValue(props.chart, rows.value))
const staleHint = computed(() => t('common.staleDataHintAt', { time: formatClockTime(lastSuccessAt.value) }))
/** echarts 类图表且有可用 option 才算可渲染 */
const hasRenderable = computed(() => {
  if (props.chart.chartType === 'stat') return statValue.value !== null
  if (props.chart.chartType === 'table') return rows.value.length > 0
  return buildChartOption(props.chart, rows.value) !== null
})

/** 丢快照（换数据集时调用；序号前移让在飞的旧请求作废） */
function resetSnapshot(): void {
  guard.invalidate()
  rows.value = []
  columns.value = []
  loaded.value = false
  lastSuccessAt.value = null
  loadedIdentity = null
}

async function load() {
  // 换数据集：必须先丢旧值，否则新数据集失败时屏上是另一个数据集的结果
  const identity = fetchIdentity()
  // b224：参数也是查询身份——改了参数（7 天 → 30 天）却取数失败时，屏上保留"7 天的数"配
  // "30 天的配置"就是错的；与换数据集同一条规则（b109）：身份变了先丢旧值
  if (loadedIdentity !== null && loadedIdentity !== identity) resetSnapshot()
  const my = guard.begin()
  loading.value = true
  loadError.value = ''
  try {
    // 数据集执行走 preview 通道（LIMIT 100 硬顶 + Semaphore fail-closed，A2 铁律复用）。
    // b224：参数必须按图表配置传齐——恒传 `{}` 时参数化数据集一律 400「缺少必填参数」，
    // 大屏上永远是错误横幅（设计器侧连字段都探不出来，链路半边通）。
    const res = await previewDataset({
      datasetId: props.chart.datasetId,
      params: props.chart.params ?? {}
    })
    if (!guard.isCurrent(my)) return
    columns.value = res.data?.columns ?? []
    rows.value = res.data?.rows ?? []
    loaded.value = true
    loadedIdentity = identity
    lastSuccessAt.value = Date.now()
    await renderEcharts()
  } catch (e) {
    if (!guard.isCurrent(my)) return
    loadError.value = String(e)
    // 失败保留上一次的行/列 ⇒ 图表/表格/统计值继续展示旧结论（横幅说明时效）；
    // 只有从未成功过时才清空，避免把"取数失败"显示成一堆空行
    if (!loaded.value) {
      rows.value = []
      columns.value = []
    }
  } finally {
    if (guard.isCurrent(my)) loading.value = false
  }
}

async function renderEcharts() {
  const my = renderGuard.begin()
  // b339：容器是 `v-else` 分支的临时 DOM。从 echarts 切到 table/stat 再切回来时
  // `chartRef` 指向一个**新的 div**，旧实例/ResizeObserver 仍被 useChart 的 Map 持有
  // （只在组件卸载时全量释放）⇒ 设计器里反复切图型会持续创建实例与游离 DOM，
  // 窗口 resize 还会对 0×0 的旧容器调用 resize。容器换了就地释放旧的。
  if (lastChartEl && lastChartEl !== chartRef.value) {
    dispose(lastChartEl)
    lastChartEl = null
  }
  const el = chartRef.value
  const option = buildChartOption(props.chart, rows.value)
  if (!option || !el) return
  const inst = await getChart(el)
  // b546：等待容器就绪期间可能已有更新的字段改动/图型切换（或组件已卸载）。
  // 迟到的旧 option 不得覆盖新图，也不得把已离开分支配到的旧容器记回来。
  if (!inst || !renderGuard.isCurrent(my) || chartRef.value !== el) return
  lastChartEl = el
  // b215：buildChartOption 是纯函数、不读 CSS 变量，暗色文字/背景必须渲染期注入。
  // 此前解构了 useChart 却漏了 withDark，切暗黑主题后坐标轴/图例保持深色不可读。
  inst.setOption(withDarkOption(option), true)
  resize()
}

// 属性面板是按字段原地改的（不整体替换 chart 对象），所以监听必须落到**字段**上；
// 但不能再用一个 deep 监听全量重拉：此前改标题/栅格宽度（纯展示字段）也会重新执行
// 数据集查询，属性面板每敲一个字就发一次 preview 请求（b110）。
//
// 取数身份：只有"取哪份数据"变化才重新请求。
// b224：参数值也是取数身份的一部分（同一个数据集换参数 = 另一个问题），
// 但属性面板是在原对象上逐键改的 ⇒ 用序列化签名做身份，deep 监听会把纯展示字段也算进来。
function fetchIdentity(): string {
  return `${props.chart.datasetId}|${JSON.stringify(props.chart.params ?? {})}`
}
watch(fetchIdentity, load)
// 展示身份：换图型/换字段只改变"怎么用已有行画"，本地重画即可，不打接口。
// nextTick 必须等：从 table/stat 切到 echarts 时容器在 v-else 分支，
// 本轮渲染前 chartRef 还是空的（renderEcharts 会静默 return，屏幕上什么都不画）。
watch(
  // b215：isDark 纳入同一条重绘通道——切主题时纯函数 buildChartOption 的输出不含暗色配置，
  // 必须重跑 renderEcharts 让 withDarkOption 按当前主题重算（与 server/index.vue 同口径）。
  () => [
    props.chart.chartType,
    props.chart.xField,
    props.chart.yField,
    props.chart.nameField,
    props.chart.valueField,
    settingsStore?.isDark
  ],
  async () => {
    await nextTick()
    await renderEcharts()
  }
)
onMounted(load)
onBeforeUnmount(() => {
  renderGuard.invalidate()
  dispose()
})

defineExpose({ reload: load })
</script>

<script lang="ts">
import { onBeforeUnmount } from 'vue'
export default { name: 'ReportChartCard' }
</script>
