import request from '@/utils/request'
import type { AjaxResult, TableDataInfo } from '@/types'
import type { SysTask, TaskQueryParams, TaskReplayRef } from '@/types'

// 类型重新导出，保持现有 import 路径 '@/api/system/task' 可用
export type { SysTask, TaskQueryParams, TaskReplayRef }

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
