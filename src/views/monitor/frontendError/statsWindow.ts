/**
 * 前端错误页的统计窗口（b338）——纯函数，单一实现。
 *
 * 立案：`statsDays` 曾是常量 7，页面筛了 30 天，统计卡仍只统计 7 天；而同一张卡里的
 * "来源分布"更早时还是**全量**（建库以来），三个数字讲三个窗口，值班无法判断该信哪个。
 *
 * 口径：
 * - 未选日期 ⇒ 最近 `defaultDays` 天（保持原默认）；
 * - 选了区间 ⇒ 起止**原样**传给后端（后端按闭区间统计），`days` 只用于文案；
 * - 日期取前 10 位（picker 的 `value-format` 带 `HH:mm:ss`，起点 00:00:00 / 终点 23:59:59）。
 *
 * 不做"超过 366 天自动截断"：静默改窗口比报错更坏（用户以为看的是自己选的区间）。
 * 超限由后端 400 拒绝，卡片按失败态展示并给重试。
 */
export interface StatsWindow {
  /** 趋势轴天数（未选日期时为 defaultDays） */
  days: number
  /** 区间起点（原样传给后端；未选日期时缺省） */
  beginTime?: string
  /** 区间终点（原样传给后端；未选日期时缺省） */
  endTime?: string
  /** 文案用的 `YYYY-MM-DD ~ YYYY-MM-DD`（未选日期时为空串） */
  label: string
}

const DAY_MS = 86_400_000

export function statsWindowOf(range: readonly string[], defaultDays = 7): StatsWindow {
  const [begin, end] = range
  if (!begin || !end) return { days: defaultDays, label: '' }
  const b = begin.slice(0, 10)
  const e = end.slice(0, 10)
  const from = new Date(`${b}T00:00:00`).getTime()
  const to = new Date(`${e}T00:00:00`).getTime()
  // 解析失败（非法字符串）⇒ 退回默认窗口，不把 NaN 传给后端
  if (!Number.isFinite(from) || !Number.isFinite(to)) return { days: defaultDays, label: '' }
  const days = Math.max(1, Math.round(Math.abs(to - from) / DAY_MS) + 1)
  return { days, beginTime: begin, endTime: end, label: `${b} ~ ${e}` }
}
