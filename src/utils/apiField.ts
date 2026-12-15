/**
 * 「后端说这一项没取到」与「这一项本来就是空的」是两种事实（b156）。
 *
 * 看板与用户统计的响应体逐字段可空：后端 `dashboard_service` 把每个聚合读点收进
 * `resolve_read` 通道，单点读失败只让那一个字段变成 `null`，其余字段照常返回。
 * 前端此前用 `|| 0` / `|| []` 把这些 `null` 又折回数字与空表——后端刚把两种事实分开，
 * 界面立刻把它们合成同一个数，于是修复在 UI 上被撤销（同一件事在 b90/b107/b118/b133
 * 各成立过一次，这一次的断面在"后端已经交对了"之后）。
 *
 * 这里只提供一条通道：**字段缺席就抛错**，让组件的失败态（`useWidgetLoad` 的 `loadError`、
 * `useEchartsWidget` 的 `error`）成为唯一的"取不到"出口。
 * `0`、空串、空数组都是**读到了的事实**，一律照常返回——把空集合也抛出去，
 * 就是拿"永远报错"冒充"诚实归因"，而真正的空数据反而再也没人看得见。
 */

/** 字段缺席（`null` / `undefined`）时抛错；错误串点名是哪个字段，便于日志归因。 */
export function requireField<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`字段 ${label} 未返回（后端该聚合读取失败）`)
  }
  return value
}

/**
 * 逐字段可空的展示值：`null` ⇔ 取不到，**不得**折成 `0`。
 *
 * 只给"数字指标"这一族用（看板的统计卡与监控页的指标格——消费点由 `grep formatMetric` 给，
 * 这里不抄条数：抄一次就漂一次）。它不做默认值兜底——兜底正是本文件要消除的形状；
 * 它只是把"取不到"送进界面可见的 `unknown` 标记，与组件顶部的"有 N 项没取到"告警成对出现。
 */
export const UNKNOWN_METRIC = '-'

/** 数字指标的可空渲染：取不到（null/undefined）给 UNKNOWN_METRIC，取到了给原值（`0` 也是取到了）。 */
export function formatMetric(value: number | null | undefined): string {
  return value === null || value === undefined ? UNKNOWN_METRIC : String(value)
}
