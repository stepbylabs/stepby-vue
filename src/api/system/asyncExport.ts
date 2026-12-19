import request from '@/utils/request'
import type { AjaxResult } from '@/types'

/** 异步大导出支持的模块编码（与后端 AsyncExportModule serde rename 逐字一致；b634 增补 4 模块） */
export type AsyncExportModule =
  'operlog' | 'logininfor' | 'audit_change' | 'user' | 'job_log' | 'web_hook_log' | 'flow_doc'

/** 提交异步导出请求体（filters 为对应列表页当前查询参数，日期嵌套由后端归一） */
export interface AsyncExportSubmitParams {
  module: AsyncExportModule
  filters?: Record<string, unknown>
  fields?: string[]
}

/** 提交结果：只返回后台任务 ID */
export interface AsyncExportSubmitResult {
  taskId: number
}

/**
 * 提交通用异步大导出任务（b632）。
 *
 * 返回 taskId 后由任务中心（`/system/task`）轮询进度并下载产物（`download.asyncExport`）。
 * 模块导出权限（如 `monitor:operlog:export`）由后端 service 二次判定，前端按钮仍按
 * 原同步导出权限点挂 `v-hasPermi` 做入口收敛。
 */
export function submitAsyncExport(data: AsyncExportSubmitParams): Promise<AjaxResult<AsyncExportSubmitResult>> {
  return request({
    url: '/system/async-task/submit',
    method: 'post',
    data
  })
}
