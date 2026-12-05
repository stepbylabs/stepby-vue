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

// 查询**本人**登录记录（自助入口，仅登录；属主恒由后端登录态决定）
//
// b426：此前「我的登录」面板复用上面的管理员接口 —— `sys_logininfor` 没有 user_id 列，
// 复用意味着**全租户日志先下发到浏览器**再由前端按 userName 筛（他人 IP、失败原因、
// 登录时刻都进了响应体）；且该接口要求 `monitor:logininfor:list`，无此权限的用户连
// 自己的记录都看不到。与 `/monitor/my-session/list` 对称，走独立端点。
// 传参里**不带 userName**：后端会忽略它，带上只会让人误以为前端在做隔离。
export function listMyLogin(query: LogininforQueryParams): Promise<TableDataInfo<SysLogininfor>> {
  return request({
    url: '/monitor/my-login/list',
    method: 'get',
    params: query
  })
}

// 删除登录日志（b474：签名与宽签名 delete API 对齐）
export function delLogininfor(infoId: number | string | Array<number | string>): Promise<AjaxResult> {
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
