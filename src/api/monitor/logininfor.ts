import request from '@/utils/request'
import type { LogininforQueryParams, SysLogininfor, AjaxResult, TableDataInfo } from '@/types'

// 查询登录日志列表
export function list(query: LogininforQueryParams): Promise<TableDataInfo<SysLogininfor>> {
  return request({
    url: '/monitor/logininfor/list',
    method: 'get',
    params: query
  })
}

// 删除登录日志
export function delLogininfor(infoId: number | number[]): Promise<AjaxResult> {
  return request({
    url: '/monitor/logininfor/' + infoId,
    method: 'delete'
  })
}

// 解锁用户登录状态（POST：写操作须用 POST，避免 CSRF 风险）
// 用户名是自由字符串，必须按路径段编码，否则含 # / 时请求会作用到错误目标
export function unlockLogininfor(userName: string): Promise<AjaxResult> {
  return request({
    url: '/monitor/logininfor/unlock/' + encodeURIComponent(userName),
    method: 'post'
  })
}

// 清空登录日志（可选按时间范围：同时传 beginTime/endTime 时只清该区间）
export function cleanLogininfor(params?: Record<string, unknown>): Promise<AjaxResult> {
  return request({
    url: '/monitor/logininfor/clean',
    method: 'delete',
    params
  })
}
