<template>
  <div v-if="chartOption" ref="chartEl" class="h-[360px] w-full min-w-[280px]" />
  <el-empty v-else :image-size="60" :description="t('aiPanel.chartUnavailable')" />
</template>

<script setup lang="ts" name="AiResultChart">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { type EChartsOption } from '@/utils/echarts'
import { useChart } from '@/composables/useChart'
import useSettingsStore from '@/store/modules/settings'
import { buildAiChartOption, type AiChartType } from '@/utils/aiChart'

const props = defineProps<{
  columns: string[]
  rows: Array<Record<string, unknown>>
  type: AiChartType
}>()

const { t } = useI18n()
const settingsStore = useSettingsStore()
const chartEl = ref<HTMLDivElement | null>(null)
const { getChart, withDark, resize, dispose } = useChart()
let renderVersion = 0

const chartOption = computed<EChartsOption | null>(() => buildAiChartOption(props.columns, props.rows, props.type))

/** 图表 option 由 props 纯函数派生；只保留最后一次异步渲染结果，避免竞态覆盖。 */
async function renderChart(): Promise<void> {
  const version = ++renderVersion
  if (!chartOption.value) {
    // 例如切到饼图但全部值非正：释放旧图表实例，模板显示空态
    dispose()
    return
  }
  await nextTick()
  if (version !== renderVersion || !chartOption.value) return
  const chart = await getChart(chartEl.value)
  if (!chart || version !== renderVersion || !chartOption.value) return
  chart.setOption(withDark(chart, chartOption.value), true)
  resize()
}

watch([chartOption, () => settingsStore.isDark], () => {
  void renderChart()
})

onMounted(() => {
  void renderChart()
})

onBeforeUnmount(() => {
  renderVersion += 1
  dispose()
})
</script>
