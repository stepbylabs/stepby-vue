import request from '@/utils/request'

/**
 * 可插拔 MQ outbox 管理面（b684 / 路线图 M5，平台专属）。
 *
 * 三个端点与后端 `monitor_mq_handler` 一一对应；权限键 `monitor:mq:list` /
 * `monitor:mq:replay` 由后端 `PERM_ROUTE_TABLE` 判定，前端只用 `v-hasPermi` 控制按钮
 * 可见性（可见性不是边界，边界在服务端）。列表与概览 DTO 均不含 payload。
 */

export interface MqOverview {
  enabled: boolean
  /** off | redis_stream | rabbitmq | kafka | nats */
  provider: string
  pending: number
  dead: number
  published: number
  oldestPendingAgeSeconds: number
}

export interface MqOutboxRow {
  id: number
  eventId: string
  tenantId: number
  eventType: string
  /** pending | published | dead */
  status: string
  attempts: number
  nextRetryAt: string | null
  leaseOwner: string | null
  leaseUntil: string | null
  lastError: string | null
  createdAt: string
  publishedAt: string | null
}

export interface MqOutboxListParams {
  status?: string
  eventType?: string
  tenantId?: number
  pageNum?: number
  pageSize?: number
}

export interface MqReplayItem {
  id: number
  /** replayed | skipped */
  outcome: string
  reason?: string
}

export interface MqReplayReport {
  requested: number
  replayed: number
  skipped: number
  items: MqReplayItem[]
}

/** MQ 概览（provider 状态 + outbox 计数，不读 payload） */
export function getMqOverview(): Promise<{ data: MqOverview }> {
  return request({ url: '/monitor/mq/overview', method: 'get' })
}

/** outbox 只读分页列表（响应不含 payload） */
export function listMqOutbox(params: MqOutboxListParams): Promise<{ rows: MqOutboxRow[]; total: number }> {
  return request({ url: '/monitor/mq/outbox/list', method: 'get', params })
}

/** 死信人工重放（仅 dead 行生效，幂等返回逐条结果） */
export function replayMqOutbox(ids: number[]): Promise<{ data: MqReplayReport }> {
  return request({ url: '/monitor/mq/outbox/replay', method: 'post', data: { ids } })
}
