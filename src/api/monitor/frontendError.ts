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

// 删除前端异常
export function delFrontendError(id: number | number[]): Promise<AjaxResult> {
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
}
export function getFrontendErrorStats(params: FrontendErrorStatsParams): Promise<AjaxResult<FrontendErrorStats>> {
  return request({
    url: '/monitor/frontendError/stats',
    method: 'get',
    params
  })
}
