import request, { download } from '@/utils/request'
import { CONNECTIVITY_TEST_TIMEOUT } from '@/utils/timeouts'
import type {
  WebHookQueryParams,
  WebHookLogQueryParams,
  WebHookDeadLetterReplayParams,
  WebHookDeadLetterReplayResult,
  SysWebHook,
  SysWebHookLog,
  DeliveryResult,
  AjaxResult,
  TableDataInfo,
  WebhookEventVo,
  WebhookEventQueryParams
} from '@/types'

/**
 * 回调查配置保存载荷（b474）：SysWebHook（脱敏 VO）去掉 hasSecret 展示列后全列可选——
 * 与后端 WebHookAddDto/WebHookEditDto 的 Option 字段族逐列对齐（hookName/targetUrl 由
 * 后端 garde 非空校验兜底）。secret 仅写入用；subscribedEvents 三形态均可提交。
 */
export type WebHookSavePayload = Partial<Omit<SysWebHook, 'hasSecret'>>

// 分页查询回调配置
export function listWebHook(query: WebHookQueryParams): Promise<TableDataInfo<SysWebHook>> {
  return request({
    url: '/monitor/webHook/list',
    method: 'get',
    params: query
  })
}

// 查询回调配置详细
export function getWebHook(id: number | string): Promise<AjaxResult<SysWebHook>> {
  return request({
    url: '/monitor/webHook/' + id,
    method: 'get'
  })
}

// 新增回调配置（b474：载荷是保存 DTO——除 id 外全可选，与后端 WebHookAddDto 的 Option 字段族一致）
export function addWebHook(data: WebHookSavePayload): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook',
    method: 'post',
    data: data
  })
}

// 修改回调配置（b474：载荷同保存 DTO；id 由 submitForm 判定编辑态后必然带值）
export function updateWebHook(data: WebHookSavePayload): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook',
    method: 'put',
    data: data
  })
}

// 批量删除回调配置
export function delWebHook(ids: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook/' + ids,
    method: 'delete'
  })
}

// 回调启停
export function changeWebHookStatus(id: number | string, status: string): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook/' + id + '/status',
    method: 'put',
    data: { status: status }
  })
}

// 手动测试推送
export function testWebHook(
  id: number | string,
  data: { eventType?: string; payload?: unknown }
): Promise<AjaxResult<DeliveryResult>> {
  return request({
    url: '/monitor/webHook/' + id + '/test',
    method: 'post',
    data: data,
    // b704：后端按回调自身 timeout_secs（上限 30s）+ 落库回填等待，默认 30s 会与其最大预算贴边。
    timeout: CONNECTIVITY_TEST_TIMEOUT
  })
}

// ==================== 事件目录 ====================

// 分页查询事件目录（event_key/name/description/payload_example/enabled）
export function listWebhookEvents(query: WebhookEventQueryParams): Promise<TableDataInfo<WebhookEventVo>> {
  return request({
    url: '/system/webhook/event/list',
    method: 'get',
    params: query
  })
}

// 按事件目录键构造真实测试发送（以该事件的 payload_example 投递，含 HMAC 签名）
export function testSendByEvent(id: number | string, eventKey: string): Promise<AjaxResult<DeliveryResult>> {
  return request({
    url: '/system/webhook/' + id + '/test-send',
    method: 'post',
    data: { eventKey: eventKey }
  })
}

// 事件目录停用/启用（停用 = 目录下架展示并拒绝新订阅与测试发送；存量 hook 投递不中断）
export function changeWebhookEventEnabled(id: number | string, enabled: string): Promise<AjaxResult<null>> {
  return request({
    url: '/system/webhook/event/' + id + '/enabled',
    method: 'put',
    data: { enabled: enabled }
  })
}

// ==================== 推送记录 ====================

// 分页查询推送记录
export function listWebHookLog(query: WebHookLogQueryParams): Promise<TableDataInfo<SysWebHookLog>> {
  return request({
    url: '/monitor/webHook/log/list',
    method: 'get',
    params: query
  })
}

// 删除推送记录（单条或批量）
export function delWebHookLog(ids: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook/log/' + ids,
    method: 'delete'
  })
}

// 清空推送记录
export function cleanWebHookLog(): Promise<AjaxResult> {
  return request({
    url: '/monitor/webHook/log/clean',
    method: 'delete'
  })
}

// 重试推送记录（单条或批量）
export function retryWebHookLog(ids: number | string | Array<number | string>): Promise<AjaxResult<{ count: number }>> {
  return request({
    url: '/monitor/webHook/log/' + ids + '/retry',
    method: 'post'
  })
}

// 批量重放当前筛选条件下的待处理死信（b661；单批硬上限 200，默认 50）
export function replayWebHookDeadLetters(
  data: WebHookDeadLetterReplayParams
): Promise<AjaxResult<WebHookDeadLetterReplayResult>> {
  return request({
    url: '/monitor/webHook/log/dead-letter/retry',
    method: 'post',
    data
  })
}

// 导出推送记录
export function exportWebHookLog(query: WebHookLogQueryParams): Promise<boolean> {
  // b334：透传 download 的 Promise<boolean>（b146 返回值口径），让调用页能精确持有导出闸；
  // 此前返回 void 使页面只能靠 nextTick 猜释放时机。
  return download('/monitor/webHook/log/export', { ...query }, `web_hook_log_${new Date().getTime()}.xlsx`)
}
