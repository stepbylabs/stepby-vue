import request, { notifySessionExpired } from '@/utils/request'
import { CONTROL_REQUEST_TIMEOUT, LONG_TASK_TIMEOUT } from '@/utils/timeouts'
import { getToken } from '@/utils/auth'
import { getLanguage } from '@/i18n'
import { AiSseDecoder, type AiStreamError, type AiSseEvent } from '@/utils/aiStream'

/** AI 助手（NL2SQL）对话：返回 { code, msg, data: { answer, sql, tables, columns, rows, rowCount, tokenUsage, conversationId? } } */
export function aiChat(data: { question: string; conversationId?: string }, signal?: AbortSignal) {
  return request({
    url: '/ai/chat',
    method: 'post',
    data,
    // b704：后端 /ai/chat 已纳入长任务档（默认最坏 3×timeout_secs+30s=120s），
    // 客户端必须比 360s 服务端档更久；旧 60s 会先撤断连接，让正常慢查询失去终态/历史。
    timeout: LONG_TASK_TIMEOUT,
    ...(signal ? { signal } : {})
  })
}

export interface AiChatResult {
  answer: string
  sql: string
  tables: string[]
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  tokenUsage?: { promptTokens: number; completionTokens: number; totalTokens: number }
  conversationId?: string
}

export interface AiChatStreamCallbacks {
  onStage?: (stage: string) => void
  onDelta?: (text: string, attempt: number) => void
}

function makeStreamError(message: string, code: string, httpStatus?: number): AiStreamError {
  const error = new Error(message) as AiStreamError
  error.code = code
  if (httpStatus !== undefined) error.httpStatus = httpStatus
  return error
}

function parseStreamJson(data: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(data)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // fallthrough to protocol error
  }
  throw makeStreamError('AI 流式事件格式非法', 'protocol')
}

function generateStreamRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // ignore and use fallback
  }
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * b702（R6-X2）：SSE 流式问数（`POST /ai/chat/stream`）。
 *
 * 用 `fetch` + `ReadableStream` 读取（axios 浏览器适配器不支持流式响应体），复用
 * 现有鉴权/语言头；调用方传 `AbortSignal` 可随时停止——前端取消 fetch 后连接断开，
 * 后端响应流 Drop 立即归还推理并发许可并中止上游 LLM 请求。
 *
 * 终态：收到 `result` 返回与 `/ai/chat` 同构的 `AiChatResult`；收到 `error` 或未见终态
 * 即断开时抛出错误（`code = 'stream' | 'incomplete' | 'protocol' | 'http'`）。
 */
export async function aiChatStream(
  data: { question: string; conversationId?: string },
  callbacks: AiChatStreamCallbacks = {},
  signal?: AbortSignal
): Promise<AiChatResult> {
  const baseURL = (import.meta.env.VITE_APP_BASE_API || '').replace(/\/+$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'Accept-Language': getLanguage(),
    'X-Request-Id': generateStreamRequestId()
  }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  const resp = await fetch(`${baseURL}/ai/chat/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    signal
  })
  if (!resp.ok) {
    if (resp.status === 401) {
      // 与 blobRequest 直连通道同口径：会话过期走统一重新登录链路，而不是只弹一句错误
      void notifySessionExpired().catch(() => undefined)
    }
    const text = await resp.text().catch(() => '')
    let message = `HTTP ${resp.status}`
    try {
      const body = JSON.parse(text) as { msg?: unknown; message?: unknown }
      if (typeof body.msg === 'string' && body.msg) message = body.msg
      else if (typeof body.message === 'string' && body.message) message = body.message
    } catch {
      // non-JSON error body: keep HTTP status message
    }
    throw makeStreamError(message, 'http', resp.status)
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase()
  if (!contentType.includes('text/event-stream')) {
    // 网关/兼容层可能返回普通 JSON（例如统一错误体或退化响应）：显式识别，避免误报解析失败
    const text = await resp.text()
    try {
      const body = JSON.parse(text) as {
        code?: number
        msg?: string
        data?: unknown
      }
      if (typeof body.code === 'number' && body.code !== 200) {
        throw makeStreamError(body.msg || `AI 请求失败（code=${body.code}）`, 'http', resp.status)
      }
      if (body.data && typeof body.data === 'object' && 'answer' in body.data) {
        return body.data as AiChatResult
      }
    } catch (error) {
      if (error instanceof Error && (error as AiStreamError).code === 'http') throw error
    }
    throw makeStreamError('AI 流式响应格式非法（非 text/event-stream）', 'protocol')
  }
  if (!resp.body) {
    throw makeStreamError('AI 流式响应体为空', 'incomplete')
  }

  const reader = resp.body.getReader()
  const textDecoder = new TextDecoder('utf-8')
  const decoder = new AiSseDecoder()
  let result: AiChatResult | null = null
  let streamError = ''
  let streamDone = false

  const dispatch = (events: AiSseEvent[]) => {
    for (const sse of events) {
      if (sse.event === 'stage') {
        const payload = parseStreamJson(sse.data)
        if (typeof payload.stage === 'string') callbacks.onStage?.(payload.stage)
      } else if (sse.event === 'delta') {
        const payload = parseStreamJson(sse.data)
        if (typeof payload.text === 'string' && payload.text !== '') {
          const attempt = typeof payload.attempt === 'number' && Number.isFinite(payload.attempt) ? payload.attempt : 1
          callbacks.onDelta?.(payload.text, attempt)
        }
      } else if (sse.event === 'result') {
        const payload = parseStreamJson(sse.data)
        result = payload as unknown as AiChatResult
      } else if (sse.event === 'error') {
        const payload = parseStreamJson(sse.data)
        streamError = typeof payload.message === 'string' && payload.message ? payload.message : 'AI 流式请求失败'
      }
      if (result || streamError) break
    }
  }

  try {
    while (!result && !streamError) {
      const { done, value } = await reader.read()
      if (done) {
        streamDone = true
        dispatch(decoder.push(textDecoder.decode()))
        if (!result && !streamError) dispatch(decoder.flush())
        break
      }
      dispatch(decoder.push(textDecoder.decode(value, { stream: true })))
    }
    if (!streamDone && (result || streamError)) {
      await reader.cancel().catch(() => undefined)
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }

  if (streamError) throw makeStreamError(streamError, 'stream')
  if (!result) throw makeStreamError('AI 流式响应中断：未收到终态结果', 'incomplete')
  return result
}

/** b701（R6-X1）：本人 AI 常用问题收藏（落 sys_user_pref.extra，仅登录用户本人） */
export interface AiFavorite {
  id: string
  question: string
  createdAt: number
}

/** 查询当前用户 AI 常用问题收藏（按收藏时间倒序） */
export function listAiFavorites() {
  return request({
    url: '/system/profile/ai-favorites',
    method: 'get',
    timeout: CONTROL_REQUEST_TIMEOUT
  })
}

/** 收藏一条 AI 问题（幂等；同问题重复收藏不新增） */
export function saveAiFavorite(question: string) {
  return request({
    url: '/system/profile/ai-favorites',
    method: 'post',
    data: { question },
    timeout: CONTROL_REQUEST_TIMEOUT
  })
}

/** 删除一条 AI 常用问题收藏 */
export function deleteAiFavorite(favoriteId: string) {
  return request({
    url: `/system/profile/ai-favorites/${encodeURIComponent(favoriteId)}`,
    method: 'delete',
    timeout: CONTROL_REQUEST_TIMEOUT
  })
}

/** 可查询的白名单表 schema（供"查询范围"展示） */
export function aiTables() {
  return request({
    url: '/ai/tables',
    method: 'get',
    timeout: CONTROL_REQUEST_TIMEOUT
  })
}
