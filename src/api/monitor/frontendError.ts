import request from '@/utils/request'
import type { FrontendErrorQueryParams, SysFrontendError, FrontendErrorStats, AjaxResult, TableDataInfo } from '@/types'

// 查询前端异常列表
export function listFrontendError(query: FrontendErrorQueryParams): Promise<TableDataInfo<SysFrontendError>> {
  return request({
    url: '/monitor/frontendError/list',
    method: 'get',
    params: query
  })
}

// 删除前端异常（b474：签名与 delAlert 等宽签名对齐，消掉页面侧 `as unknown as` 断言）
export function delFrontendError(id: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/monitor/frontendError/' + id,
    method: 'delete'
  })
}

// 清空前端异常（可选时间范围，否则按保留期清理）
export function cleanFrontendError(params?: Record<string, unknown>): Promise<AjaxResult> {
  return request({
    url: '/monitor/frontendError/clean',
    method: 'delete',
    params
  })
}

/**
 * 概览统计（来源分布 + 每日 error 趋势）。
 *
 * b338：`days` 与 `beginTime/endTime` 二选一——页面给了日期区间就用区间（统计必须跟随
 * 列表筛选），否则退回最近 N 天。两端必须成对传，只给一端后端会 400（不静默换窗口）。
 */
export interface FrontendErrorStatsParams {
  days?: number
  beginTime?: string
  endTime?: string
  /**
   * 来源排除列表（逗号分隔，如 `vital`）——与列表 `FrontendErrorQueryParams.excludeSource`
   * 同一字段、同一白名单。
   *
   * b450：不传它时统计的是**全表**（含 99.93% 的 Web Vitals 采样），而列表默认已排除采样
   * ⇒ 同一屏上「来源分布」只有 vital 一柱、列表却是 0 条异常。统计必须跟随列表口径。
   */
  excludeSource?: string
  /**
   * 来源**包含**筛选（单值）——与列表 `FrontendErrorQueryParams.source` 同一字段、同一白名单。
   *
   * b457：b450 只转了 `excludeSource`，漏了 `source` ⇒ 选了来源之后列表被收窄、
   * 分布图仍画全量（同屏两套口径）。两者同时给时后端按**包含优先**裁决
   * （显式选择胜过默认排除），因此不会相与成空集。
   */
  source?: string
  /**
   * 级别筛选（与列表 `FrontendErrorQueryParams.level` 同字段）。
   *
   * b707：统计此前只转发时间 + 来源，页面按级别/设备/错误名/租户筛选时只有列表收窄，
   * 同屏统计卡片仍是全量口径。所有列表筛选维度都必须原样转发到统计端点。
   */
  level?: string
  /** 错误名模糊筛选（与列表 `name` 同字段、同一 LIKE 转义口径） */
  name?: string
  /** 设备类型筛选（mobile / tablet / desktop，与列表 `deviceType` 同字段） */
  deviceType?: string
  /** 显式按租户筛选（与列表 `tenantId` 同字段；后端与行级租户范围相与，只能收窄） */
  tenantId?: number
}
export function getFrontendErrorStats(params: FrontendErrorStatsParams): Promise<AjaxResult<FrontendErrorStats>> {
  return request({
    url: '/monitor/frontendError/stats',
    method: 'get',
    params
  })
}
