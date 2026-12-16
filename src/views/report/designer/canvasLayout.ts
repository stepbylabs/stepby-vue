/**
 * 报表设计器画布布局 · 纯逻辑（无浏览器副作用，便于单测）
 *
 * 与首页 dashboardLayout.ts 同范式：24 列栅格 + 档位归一 + 持久化清洗合并。
 * layout_json 存「增量」——图表卡片只存 chartType/datasetId/字段绑定，
 * echarts option 由 chartOption.ts 运行时合成（升级不兼容风险最小化）。
 */
import type { ChartParamValue, DashboardChart, ChartType } from '@/api/report'
import { RESERVED_PARAM } from '../params'

/** 布局持久化结构（后端仅校验 schemaVersion ∈ 1..=10） */
export interface ReportLayout {
  schemaVersion: number
  charts: DashboardChart[]
}

export const LAYOUT_SCHEMA_VERSION = 2

/** 允许调整的宽度档位（升序，24 列制） */
export const CHART_SPAN_STEPS = [8, 12, 16, 24] as const
export type ChartSpan = (typeof CHART_SPAN_STEPS)[number]

/** 首版六种图表 */
export const CHART_TYPES: ChartType[] = ['bar', 'line', 'pie', 'gauge', 'stat', 'table']

/** 宽高/编号等数值输入归一（b556）：拒绝 null/空串/布尔/数组等被 `Number()` 静默转成 0/1 的脏值 */
function toFiniteNumericInput(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** 数据集 ID：正整数（与后端 `layout_json.charts[].datasetId` 的 `as_i64` 正数校验同口径） */
function toPositiveInt(raw: unknown): number | null {
  const n = toFiniteNumericInput(raw)
  return n !== null && Number.isInteger(n) && n > 0 ? n : null
}

/** 归一化宽度档位（非法值回退最近档位，超出上界取最大档，缺省 12） */
export function clampSpan(raw: unknown): ChartSpan {
  const num = toFiniteNumericInput(raw)
  if (num === null) return 12
  if (CHART_SPAN_STEPS.includes(num as ChartSpan)) return num as ChartSpan
  if (num <= 0) return 12
  const hit = CHART_SPAN_STEPS.find((s) => s >= num)
  return hit ?? CHART_SPAN_STEPS[CHART_SPAN_STEPS.length - 1]
}

/** 归一化图表类型（非法值回退 bar——fail-safe，宁可不显示也不崩） */
export function clampChartType(raw: unknown): ChartType {
  return CHART_TYPES.includes(raw as ChartType) ? (raw as ChartType) : 'bar'
}

/** 生成短 ID（画布内唯一即可；避免依赖 crypto.randomUUID 的环境差异） */
export function nextChartId(existing: DashboardChart[]): string {
  const used = new Set(existing.map((c) => c.chartId))
  for (let i = 1; ; i++) {
    const id = `chart_${i}`
    if (!used.has(id)) return id
  }
}

/** 单张图表最多带多少个查询参数（防脏数据把 layout_json 撑爆；正常报表远小于此） */
export const MAX_CHART_PARAMS = 32

/**
 * 清洗图表参数（未知来源 JSON → 可绑定标量）。
 *
 * 只收 `string | number | boolean`：SQL 模板的 `:name` 只能绑标量，对象/数组到后端会被
 * `bind_named_params` 拒成 400。键名与值的长度也设上限——`layout_json` 是用户可写字段，
 * 无上限等于把大屏变成存储放大面。
 */
export function sanitizeParams(raw: unknown): Record<string, ChartParamValue> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out: Record<string, ChartParamValue> = {}
  let count = 0
  for (const [rawKey, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_CHART_PARAMS) break
    const key = rawKey.trim()
    if (!key || key.length > 64 || key === RESERVED_PARAM) continue
    if (typeof v === 'string') {
      out[key] = v.slice(0, 512)
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v
    } else if (typeof v === 'boolean') {
      out[key] = v
    } else {
      continue
    }
    count++
  }
  return count > 0 ? out : undefined
}

/** 清洗单张图表卡片（未知来源 JSON → 合法卡片，缺省补齐；chartId 缺失或与已有重复则重新排号） */
export function sanitizeChart(raw: unknown, existing: DashboardChart[]): DashboardChart | null {
  if (typeof raw !== 'object' || raw === null) return null
  const v = raw as Record<string, unknown>
  const datasetId = toPositiveInt(v.datasetId)
  if (datasetId === null) return null // 无数据绑定的卡片无意义（布尔/浮点/空串不得被 Number 强转）
  const rawId = typeof v.chartId === 'string' ? v.chartId : ''
  const duplicated = rawId !== '' && existing.some((c) => c.chartId === rawId)
  return {
    chartId: rawId !== '' && !duplicated ? rawId : nextChartId(existing),
    chartType: clampChartType(v.chartType),
    datasetId,
    title: typeof v.title === 'string' ? v.title.slice(0, 64) : '',
    span: clampSpan(v.span),
    params: sanitizeParams(v.params),
    xField: typeof v.xField === 'string' ? v.xField : undefined,
    yField: typeof v.yField === 'string' ? v.yField : undefined,
    nameField: typeof v.nameField === 'string' ? v.nameField : undefined,
    valueField: typeof v.valueField === 'string' ? v.valueField : undefined
  }
}

/** 解析 layout_json（任意来源 → 合法布局；chartId 重复自动重排） */
export function parseLayout(raw: unknown): ReportLayout {
  const charts: DashboardChart[] = []
  if (typeof raw === 'object' && raw !== null && Array.isArray((raw as Record<string, unknown>).charts)) {
    for (const item of (raw as Record<string, unknown>).charts as unknown[]) {
      const c = sanitizeChart(item, charts)
      if (c) charts.push(c)
    }
  }
  return { schemaVersion: LAYOUT_SCHEMA_VERSION, charts }
}

/** 调整宽度（档位循环切换） */
export function cycleSpan(charts: DashboardChart[], chartId: string): DashboardChart[] {
  return charts.map((c) => {
    if (c.chartId !== chartId) return c
    const idx = CHART_SPAN_STEPS.indexOf(c.span)
    const next = CHART_SPAN_STEPS[(idx + 1) % CHART_SPAN_STEPS.length]
    return { ...c, span: next }
  })
}

/** 上移/下移（与相邻项交换；越界原样返回） */
export function moveChart(charts: DashboardChart[], chartId: string, dir: -1 | 1): DashboardChart[] {
  const idx = charts.findIndex((c) => c.chartId === chartId)
  const target = idx + dir
  if (idx < 0 || target < 0 || target >= charts.length) return charts
  const next = [...charts]
  ;[next[idx], next[target]] = [next[target], next[idx]]
  return next
}

/** 删除图表 */
export function removeChart(charts: DashboardChart[], chartId: string): DashboardChart[] {
  return charts.filter((c) => c.chartId !== chartId)
}

/** 追加图表（新增后返回新数组；chartId 自动排号） */
export function appendChart(charts: DashboardChart[], seed: Omit<DashboardChart, 'chartId'>): DashboardChart[] {
  return [...charts, { ...seed, chartId: nextChartId(charts) }]
}
