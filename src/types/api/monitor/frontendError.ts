import type { PageDomain, BaseEntity } from '../common'

/** 前端异常分页查询参数 */
export interface FrontendErrorQueryParams extends PageDomain {
  /** 严重级别 */
  level?: string
  /** 来源 */
  source?: string
  /**
   * 来源**排除**列表（逗号分隔，如 `vital`）。
   *
   * 本表是"异常 + 性能埋点"统一表，实测 99.93% 是 Web Vitals 采样（`source=vital`）。
   * `source` 只能等值命中 ⇒ 首屏全是 `LCP=…`，想只看异常得逐个来源查。
   * 页面默认传 `vital`（"包含性能采样"开关打开时清空）。
   *
   * b457：与 `source` **同时给**时后端按「包含优先」裁决（显式选择胜过默认排除），
   * 不会相与成空集；页面在选中 `vital` 时也会主动清掉本字段，让两个控件显示一致。
   */
  excludeSource?: string
  /** 错误名/指标名（模糊） */
  name?: string
  /** 设备类型分桶（FCP-011）：mobile / tablet / desktop */
  deviceType?: string
  /** 时间范围 */
  params?: {
    beginTime?: string
    endTime?: string
  }
  /**
   * 按租户筛选（`[ui].tenant_filter` 决定前端是否给出入口）
   *
   * 仅用于**收窄**：后端与行级 `tenant_scope` 相与（AND），传他租户 id 只会得到空集。
   */
  tenantId?: number
}

/** 前端异常/性能记录 */
export interface SysFrontendError extends BaseEntity {
  /** 记录 ID */
  id?: number
  /** 严重级别：error / warning / info */
  level?: string
  /** 来源：vue / global / unhandledrejection / resource / api / download / vital / other */
  source?: string
  /** 错误名 / 指标名 */
  name?: string
  /** 错误信息 / 指标摘要 */
  message?: string
  /** 堆栈 */
  stack?: string
  /** 发生页面 URL */
  pageUrl?: string
  /** User-Agent */
  userAgent?: string
  /** 设备类型分桶（FCP-011）：mobile / tablet / desktop */
  deviceType?: string
  /** 视口宽 */
  viewWidth?: number
  /** 视口高 */
  viewHeight?: number
  /** 性能指标数值（errors 为空） */
  value?: number
  /** 上报用户名 */
  userName?: string
  /** 创建时间 */
  createTime?: string
}

/** 来源分布统计项 */
export interface FrontendErrorSourceCount {
  source: string
  count: number
}

/** 每日 error 统计项 */
export interface FrontendErrorDailyCount {
  date: string
  count: number
}

/** 概览统计响应 */
export interface FrontendErrorStats {
  bySource: FrontendErrorSourceCount[]
  daily: FrontendErrorDailyCount[]
}
