import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/request', () => ({ default: vi.fn(), notifySessionExpired: vi.fn(() => Promise.resolve()) }))
vi.mock('@/utils/auth', () => ({ getToken: () => 'test-token' }))
vi.mock('@/i18n', () => ({ getLanguage: () => 'zh-CN' }))

import { aiChatStream, type AiChatResult } from './chat'
import { notifySessionExpired } from '@/utils/request'

function makeSseResponse(
  payload: string,
  options: { status?: number; contentType?: string; chunkSize?: number } = {}
): Response {
  const encoder = new TextEncoder()
  const bytes = encoder.encode(payload)
  const chunkSize = options.chunkSize ?? 7
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        controller.enqueue(bytes.slice(i, i + chunkSize))
      }
      controller.close()
    }
  })
  return new Response(stream, {
    status: options.status ?? 200,
    headers: { 'content-type': options.contentType ?? 'text/event-stream' }
  })
}

describe('aiChatStream（b702 R6-X2）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('读取被任意字节切开的 SSE 流：回调进度/增量并返回终态结果', async () => {
    const finalResult: AiChatResult = {
      answer: '共 2 个用户',
      sql: 'SELECT COUNT(*) AS c FROM sys_user',
      tables: ['sys_user'],
      columns: ['c'],
      rows: [{ c: 2 }],
      rowCount: 1,
      conversationId: 'conv_abc'
    }
    const sse =
      `event: stage\ndata: {"stage":"generating"}\n\n` +
      `event: delta\ndata: {"attempt":1,"text":"SELECT "}\n\n` +
      `event: delta\ndata: {"attempt":1,"text":"COUNT(*) AS c"}\n\n` +
      `event: result\ndata: ${JSON.stringify(finalResult)}\n\n`
    const fetchMock = vi.fn().mockResolvedValue(makeSseResponse(sse, { chunkSize: 5 }))
    vi.stubGlobal('fetch', fetchMock)

    const onStage = vi.fn()
    const onDelta = vi.fn()
    const controller = new AbortController()
    const result = await aiChatStream(
      { question: '有多少用户', conversationId: 'conv_abc' },
      { onStage, onDelta },
      controller.signal
    )

    expect(result).toEqual(finalResult)
    expect(onStage).toHaveBeenCalledWith('generating')
    expect(onDelta.mock.calls).toEqual([
      ['SELECT ', 1],
      ['COUNT(*) AS c', 1]
    ])
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url.endsWith('/ai/chat/stream')).toBe(true)
    expect(init.method).toBe('POST')
    expect(init.signal).toBe(controller.signal)
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-token')
    expect(headers.Accept).toBe('text/event-stream')
    expect(JSON.parse(String(init.body))).toEqual({
      question: '有多少用户',
      conversationId: 'conv_abc'
    })
  })

  it('error 事件作为终态失败抛出（保留服务端脱敏消息）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(makeSseResponse('event: error\ndata: {"message":"AI 查询失败: 模型不可用"}\n\n'))
    )
    await expect(aiChatStream({ question: 'x' })).rejects.toMatchObject({
      message: 'AI 查询失败: 模型不可用',
      code: 'stream'
    })
  })

  it('非 2xx 统一错误体被解析为带 HTTP 状态的错误', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 429, msg: '请求太频繁' }), {
          status: 429,
          headers: { 'content-type': 'application/json' }
        })
      )
    )
    await expect(aiChatStream({ question: 'x' })).rejects.toMatchObject({
      message: '请求太频繁',
      code: 'http',
      httpStatus: 429
    })
    expect(notifySessionExpired).not.toHaveBeenCalled()
  })

  it('401 走统一会话失效链路（与 blobRequest 直连通道同口径）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 401, msg: '登录状态已过期' }), {
          status: 401,
          headers: { 'content-type': 'application/json' }
        })
      )
    )
    await expect(aiChatStream({ question: 'x' })).rejects.toMatchObject({
      message: '登录状态已过期',
      code: 'http',
      httpStatus: 401
    })
    expect(notifySessionExpired).toHaveBeenCalledTimes(1)
  })

  it('未见 result 就正常结束：按流式中断报错而不是返回空结果', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(makeSseResponse('event: delta\ndata: {"attempt":1,"text":"半截"}\n\n'))
    )
    await expect(aiChatStream({ question: 'x' })).rejects.toMatchObject({
      code: 'incomplete'
    })
  })

  it('AbortSignal 取消：中止信号透传给 fetch，调用方收到 AbortError', async () => {
    const controller = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const error = new Error('The operation was aborted')
              error.name = 'AbortError'
              reject(error)
            })
          })
      )
    )
    const pending = aiChatStream({ question: 'x' }, {}, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
