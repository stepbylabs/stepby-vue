/**
 * 图表 echarts option 前端合成 · 纯函数（G-01 M2）
 *
 * layout_json 只存增量绑定（chartType/datasetId/字段名），运行时由本模块
 * 把 preview 返回的 rows 合成为完整 echarts option —— 存增量不存全量，
 * 后端 schema 演进不破坏存量大屏。
 */
import type { DashboardChart } from '@/api/report'

/**
 * 把单元格转成有限数值；缺失/null/空串/布尔/对象一律返回 null（b556）。
 *
 * 不能用 `Number(raw)` 直转：`Number(null)`、`Number('')`、`Number(' ')` 都是 0，
 * `Number(true)` 是 1——会把缺失值画成真实零值/一值，属于静默造数。
 */
function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** 单元格 → 类目/名称字符串；空值或纯空白视为无标签 */
function toLabel(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  const text = String(raw)
  return text.trim() === '' ? '' : text
}

/**
 * 按行成对提取（b556）：标签与数值必须来自同一行，且逐行同步过滤无效值。
 *
 * 旧实现分别 `pickLabels` 与 `pickValues` 再按索引拼回：只要某行数值非有限或标签为空，
 * 两个数组就会错位——bar/line 把后一行数值挂到前一行类目上，pie 则因长度不等整图消失。
 */
function pickPairs(
  rows: Record<string, unknown>[],
  labelField: string,
  valueField: string
): { label: string; value: number }[] {
  const out: { label: string; value: number }[] = []
  for (const row of rows) {
    const label = toLabel(row[labelField])
    if (!label) continue
    const value = toFiniteNumber(row[valueField])
    if (value === null) continue
    out.push({ label, value })
  }
  return out
}

/** 从 rows 提取数值列（去重有序；缺失/null/空串/布尔不参与数值转换） */
export function pickValues(rows: Record<string, unknown>[], field: string | undefined): number[] {
  if (!field) return []
  const out: number[] = []
  for (const row of rows) {
    const value = toFiniteNumber(row[field])
    if (value !== null) out.push(value)
  }
  return out
}

/** 从 rows 提取类目/名称列（字符串化，去空） */
export function pickLabels(rows: Record<string, unknown>[], field: string | undefined): string[] {
  if (!field) return []
  const out: string[] = []
  for (const row of rows) {
    const label = toLabel(row[field])
    if (label) out.push(label)
  }
  return out
}

/**
 * 合成 echarts option（bar/line/pie/gauge 四种；stat/table 由组件自渲染，返回 null）
 * 缺字段绑定时返回 null（调用方渲染空态提示，而非半残图表）
 */
export function buildChartOption(
  chart: DashboardChart,
  rows: Record<string, unknown>[]
): Record<string, unknown> | null {
  switch (chart.chartType) {
    case 'bar':
    case 'line': {
      if (!chart.xField || !chart.yField) return null
      const pairs = pickPairs(rows, chart.xField, chart.yField)
      if (pairs.length === 0) return null
      return {
        tooltip: { trigger: 'axis' },
        grid: { left: 40, right: 16, top: 32, bottom: 28 },
        xAxis: { type: 'category', data: pairs.map((p) => p.label) },
        yAxis: { type: 'value' },
        series: [{ type: chart.chartType, data: pairs.map((p) => p.value), itemStyle: { borderRadius: 2 } }]
      }
    }
    case 'pie': {
      if (!chart.nameField || !chart.valueField) return null
      const pairs = pickPairs(rows, chart.nameField, chart.valueField)
      if (pairs.length === 0) return null
      return {
        tooltip: { trigger: 'item' },
        legend: { orient: 'horizontal', bottom: 0 },
        series: [
          {
            type: 'pie',
            radius: ['38%', '66%'],
            data: pairs.map((p) => ({ name: p.label, value: p.value })),
            avoidLabelOverlap: true
          }
        ]
      }
    }
    case 'gauge': {
      if (!chart.valueField) return null
      const value = toFiniteNumber(rows[0]?.[chart.valueField])
      if (value === null) return null
      return {
        series: [
          {
            type: 'gauge',
            min: 0,
            max: 100,
            progress: { show: true },
            axisLine: { lineStyle: { width: 10 } },
            detail: { formatter: '{value}' },
            data: [{ value }]
          }
        ]
      }
    }
    default:
      // stat / table 由组件自渲染，不产 echarts option
      return null
  }
}

/** stat 卡片的聚合值（rows 首行 valueField；缺绑定或首行值无效返回 null） */
export function buildStatValue(chart: DashboardChart, rows: Record<string, unknown>[]): number | null {
  if (!chart.valueField) return null
  return toFiniteNumber(rows[0]?.[chart.valueField])
}
