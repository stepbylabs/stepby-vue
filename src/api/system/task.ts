import request from '@/utils/request'
import type { AjaxResult, TableDataInfo } from '@/types'
import type {
  SysTask,
  TaskQueryParams,
  TaskReplayRef,
  AsyncTaskActionVo,
  CreateDownloadShareParams,
  CreateDownloadShareVo,
  DownloadShareVo
} from '@/types'

// 类型重新导出，保持现有 import 路径 '@/api/system/task' 可用
export type {
  SysTask,
  TaskQueryParams,
  TaskReplayRef,
  AsyncTaskActionVo,
  CreateDownloadShareParams,
  CreateDownloadShareVo,
  DownloadShareStatus,
  DownloadShareVo
} from '@/types'

// 查询任务列表
export function listTask(query: TaskQueryParams): Promise<TableDataInfo<SysTask>> {
  return request({
    url: '/system/task/list',
    method: 'get',
    params: query
  })
}

// 删除任务（b474：签名与宽签名 delete API 对齐）
export function delTask(taskId: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/system/task/' + taskId,
    method: 'delete'
  })
}

/**
 * 回放任务的来源引用（b172：任务页「查看录制」跨链）
 *
 * 404 = 该任务没有关联的回放记录（或引用对当前租户不可见）；拦截器会统一提示。
 */
export function getTaskReplayRef(taskId: number): Promise<AjaxResult<TaskReplayRef>> {
  return request({
    url: `/system/task/${taskId}/replay-ref`,
    method: 'get'
  })
}

/**
 * 取消仍在排队中的异步导入/导出任务（b640）。
 *
 * 仅 pending 可取消；running 返回 409，已取消幂等返回 cancelled。归属/模块由后端校验。
 */
export function cancelTask(taskId: number): Promise<AjaxResult<AsyncTaskActionVo>> {
  return request({
    url: `/system/task/${taskId}/cancel`,
    method: 'post'
  })
}

/**
 * 重试失败/已取消的异步导入/导出任务（b640）。
 *
 * 新建一条任务并返回其 taskId；重复请求幂等返回同一子任务。
 */
export function retryTask(taskId: number): Promise<AjaxResult<AsyncTaskActionVo>> {
  return request({
    url: `/system/task/${taskId}/retry`,
    method: 'post'
  })
}

/**
 * 列出当前登录用户签发的公开下载分享链接（b645）。
 *
 * 只返回元数据（含使用次数/状态），不含令牌明文——明文只在创建响应出现一次。
 */
export function listDownloadShares(taskId?: number): Promise<AjaxResult<DownloadShareVo[]>> {
  return request({
    url: '/system/profile/download-shares',
    method: 'get',
    params: taskId !== undefined ? { taskId } : {}
  })
}

/**
 * 为已完成异步导出/导入任务创建公开下载分享链接（b645）。
 *
 * 响应里的 `token` / `sharePath` 仅本次返回；归属/任务状态/有效期由后端复核。
 */
export function createDownloadShare(data: CreateDownloadShareParams): Promise<AjaxResult<CreateDownloadShareVo>> {
  return request({
    url: '/system/profile/download-shares',
    method: 'post',
    data
  })
}

/** 撤销本人签发的公开下载分享链接（b645，幂等）；返回撤销后的本人链接列表 */
export function revokeDownloadShare(shareId: string): Promise<AjaxResult<DownloadShareVo[]>> {
  return request({
    url: `/system/profile/download-shares/${shareId}`,
    method: 'delete'
  })
}
