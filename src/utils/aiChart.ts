/**
 * b701（R6-X1）：NL2SQL 结果图表自动推荐与 ECharts 配置构造。
 *
 * 纯函数模块（不依赖 DOM），推荐规则可单测、可预测：
 * - 时间/日期维度 → 折线图（趋势）
 * - 单指标 + 占比类指标名 → 饼图（构成）
 * - 其它可画数据 → 柱状图（对比）
 * - 无「非数值维度 + 数值指标」组合或空结果 → null（调用方保持表格视图）
 *
 * 所有值转换都做容错：只接受有限数字或可解析为有限数字的字符串，布尔/null/对象不算数值；
 * 最多绘制前 200 行，避免大结果集把浏览器画布拖垮（完整数据仍在表格视图）。
 */
import type { EChartsOption } from '@/utils/echarts'

export type AiChartType = 'bar' | 'line' | 'pie'

export interface AiChartSuggestion {
  type: AiChartType
  categoryField: string
  valueFields: string[]
}

export interface AiChartTable {
  columns: string[]
  rows: Array<Record<string, unknown>>
}

const MAX_CHART_ROWS = 200
/** 原始表行数超过该值时提示调用方（图表只画前 200 行）；暂不显示文案，仅作为常量边界。 */
export const AI_CHART_MAX_ROWS = MAX_CHART_ROWS

/** 将单元格值转成有限数字；空值/布尔/对象/非数字字符串返回 null。 */
export function toChartNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function isTimeFieldName(field: string): boolean {
  return /(date|time|day|week|month|year|日期|时间|月份|年份|周)/i.test(field)
}

function isTimeLikeValue(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const text = value.trim()
  return /^\d{4}[-/年]\d{1,2}(?:[-/月]\d{1,2})?/.test(text) || /^\d{1,2}:\d{2}/.test(text)
}

function isNumericField(field: string, rows: Array<Record<string, unknown>>): boolean {
  let nonEmpty = 0
  let numeric = 0
  for (const row of rows.slice(0, MAX_CHART_ROWS)) {
    const raw = row?.[field]
    if (raw === null || raw === undefined) continue
    if (typeof raw === 'string' && raw.trim() === '') continue
    nonEmpty += 1
    if (toChartNumber(raw) !== null) numeric += 1
  }
  // 数值列判据：非空值里至少 80% 可解析为数字，且至少有一个数字。
  // 这样 "10" 这类全数字字符串列会识别为指标，而 "10abc" 混合列保持维度。
  return numeric > 0 && numeric >= Math.ceil(nonEmpty * 0.8)
}

function isShareMetric(field: string): boolean {
  return /(rate|ratio|percent|share|占比|比例|百分比)/i.test(field)
}

/**
 * 根据结果列与行自动推荐图表类型与字段。
 * 约束：至少 2 行、至少 1 个数值指标、至少 1 个非数值维度（时间字段名允许同时是数值，
 * 例如 year 列作为时间轴，但该列必须是真的维度列，不进入 valueFields）。
 */
export function inferAiChart(columns: string[], rows: Array<Record<string, unknown>>): AiChartSuggestion | null {
  if (!Array.isArray(columns) || !Array.isArray(rows)) return null
  const cleanColumns = columns.filter((c) => typeof c === 'string' && c.trim() !== '')
  if (cleanColumns.length < 2 || rows.length < 2) return null

  const sampleRows = rows.slice(0, MAX_CHART_ROWS)
  const numericFields = cleanColumns.filter((c) => isNumericField(c, sampleRows))
  if (numericFields.length === 0) return null

  const timeField = cleanColumns.find((c) => {
    if (!isTimeFieldName(c)) return false
    const sample = sampleRows.map((r) => r?.[c]).filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    return sample.length > 0 && (sample.every(isTimeLikeValue) || numericFields.includes(c))
  })

  const categoryField = timeField ?? cleanColumns.find((c) => !numericFields.includes(c)) ?? null
  if (!categoryField) return null

  const valueFields = numericFields.filter((c) => c !== categoryField).slice(0, 4)
  if (valueFields.length === 0) return null

  const timeLike = isTimeFieldName(categoryField) || sampleRows.some((r) => isTimeLikeValue(r?.[categoryField]))
  let type: AiChartType = 'bar'
  if (timeLike) {
    type = 'line'
  } else if (valueFields.length === 1 && rows.length <= 8 && isShareMetric(valueFields[0])) {
    type = 'pie'
  }
  return { type, categoryField, valueFields }
}

/** 维度值转图表轴标签（空值显示 '-'，对象/数组转 JSON 兜底）。 */
function categoryLabel(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'string') return value.trim() === '' ? '-' : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * 构造 ECharts option（含暗色适配由调用方 `withDarkOption` 处理）。
 * 返回 null 表示当前数据/类型无法绘制（调用方应回退表格空态）。
 */
export function buildAiChartOption(
  columns: string[],
  rows: Array<Record<string, unknown>>,
  type: AiChartType
): EChartsOption | null {
  const suggestion = inferAiChart(columns, rows)
  if (!suggestion) return null
  const { categoryField, valueFields } = suggestion
  const sample = rows.slice(0, MAX_CHART_ROWS)
  const categories = sample.map((row) => categoryLabel(row?.[categoryField]))

  if (type === 'pie') {
    const valueField = valueFields[0]
    const data = sample
      .map((row) => ({
        name: categoryLabel(row?.[categoryField]),
        value: toChartNumber(row?.[valueField])
      }))
      .filter((item): item is { name: string; value: number } => item.value !== null && item.value > 0)
    if (data.length === 0) return null
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { type: 'scroll', orient: 'horizontal', bottom: 0 },
      series: [
        {
          name: valueField,
          type: 'pie',
          radius: ['38%', '66%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          label: { show: true, formatter: '{b}: {d}%' },
          data
        }
      ]
    } as EChartsOption
  }

  const series = valueFields.map((field) => ({
    name: field,
    type,
    data: sample.map((row) => toChartNumber(row?.[field])),
    connectNulls: false,
    ...(type === 'bar' ? { barMaxWidth: 36 } : { symbolSize: 6 }),
    emphasis: { focus: 'series' }
  }))
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: type === 'bar' ? 'shadow' : 'line' } },
    legend: { show: valueFields.length > 1, type: 'scroll', top: 0 },
    grid: {
      left: 12,
      right: 16,
      top: valueFields.length > 1 ? 36 : 16,
      bottom: valueFields.length > 1 ? 40 : 24,
      containLabel: true
    },
    xAxis: {
      type: 'category',
      data: categories,
      axisLabel: {
        hideOverlap: true,
        rotate: categories.length > 8 ? 30 : 0
      }
    },
    yAxis: { type: 'value' },
    series
  } as EChartsOption
}
