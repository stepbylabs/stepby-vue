import type { PageDomain } from '../common'

/** 回调配置分页查询参数 */
export interface WebHookQueryParams extends PageDomain {
  /** 回调名称 */
  hookName?: string
  /** 事件类型（逗号分隔 / 多选） */
  eventTypes?: string
  /** 状态（0启用 1停用） */
  status?: string
}

/** 推送记录分页查询参数 */
export interface WebHookLogQueryParams extends PageDomain {
  /** 关联回调 id */
  hookId?: number
  /** 事件类型 */
  eventType?: string
  /** 状态（0成功 1失败） */
  status?: string
  /** 是否仅看死信（true=仅死信 false=排除死信 缺省=不过滤） */
  deadLetter?: boolean
}

/** 死信批量重放请求（与列表筛选同口径，limit 硬上限 200） */
export interface WebHookDeadLetterReplayParams {
  hookId?: number
  eventType?: string
  beginTime?: string
  endTime?: string
  limit?: number
}

/** 死信批量重放结果（selected = succeeded + failed + skipped） */
export interface WebHookDeadLetterReplayResult {
  selected: number
  succeeded: number
  failed: number
  skipped: number
}

/**
 * 回调配置（后端生成类型 + 表单专用输入字段）
 *
 * 后端出参已**脱敏**：不返回签名密钥原文，仅返回 `hasSecret` 标注是否已配置。
 * `secret` 为前端表单专用字段（仅新增/修改时提交）：
 * - 新增：非空则设置密钥，留空则未配置；
 * - 修改：非空则覆盖，**留空保持原值**（与后端 edit 语义一致）。
 */
export type SysWebHook = Omit<import('@/types/api/generated/WebHookVo').WebHookVo, 'subscribedEvents'> & {
  /** 仅表单输入用：签名密钥明文；后端永不回传 */
  secret?: string | null
  /**
   * 订阅事件键。
   *
   * 出参是 JSON 数组字符串（`WebHookVo.subscribed_events: Option<String>`），
   * 而**入参**后端接受三种形态（JSON 数组 / JSON 数组字符串 / 逗号分隔串，见
   * `SysWebHookSaveDto::subscribed_events: SubscribedEventsInput`）⇒ 提交时可以直接给数组。
   * 旧类型把它与出参的 `string | null` 交叉，结果把"提交数组"这条正当路径标成了类型错。
   */
  subscribedEvents?: string | null | string[]
}

/** 推送记录（后端生成类型） */
export type SysWebHookLog = import('@/types/api/generated/SysWebHookLog').SysWebHookLog

/** 事件目录出参（后端生成类型） */
export type WebhookEventVo = import('@/types/api/generated/WebhookEventVo').WebhookEventVo

/** 事件目录分页查询参数（对应后端 WebhookEventQueryDto） */
export interface WebhookEventQueryParams extends PageDomain {
  /** 事件键（模糊） */
  eventKey?: string
  /** 事件名称（模糊） */
  name?: string
  /** 状态（'1' 启用 / '0' 停用） */
  enabled?: string
}

/** 手动测试推送结果 */
export interface DeliveryResult {
  /** 是否投递成功 */
  ok: boolean
  /** HTTP 状态码 */
  statusCode: number
  /** 响应体 */
  response: string
  /** 错误信息 */
  error?: string
  /** 耗时（毫秒） */
  costMs: number
  /** 落库的推送记录 id */
  logId: number
}
