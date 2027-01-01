/** AI SSE 流式协议解析器（纯函数，无 DOM 依赖，单测直接覆盖跨 chunk 分帧/CRLF/多行 data） */

export interface AiSseEvent {
  event: string
  data: string
}

/** 解析单个 SSE 事件块（2 个换行分隔）；注释行、空行、未知字段按 SSE 规范忽略 */
export function parseAiSseBlock(block: string): AiSseEvent | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine === '' || rawLine.startsWith(':')) continue
    const colon = rawLine.indexOf(':')
    const field = colon < 0 ? rawLine : rawLine.slice(0, colon)
    let value = colon < 0 ? '' : rawLine.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') dataLines.push(value)
  }
  if (dataLines.length === 0) return null
  return { event, data: dataLines.join('\n') }
}

/**
 * 增量 SSE 解码器：网络 chunk 可能在任意字节/换行中间切开，缓冲到完整事件块后再产出。
 * 兼容 `\n\n` 与 `\r\n\r\n` 两种分帧，且不会把跨 chunk 的 `\r` + `\n` 误判成两个换行。
 */
export class AiSseDecoder {
  private buffer = ''

  push(chunk: string): AiSseEvent[] {
    if (!chunk) return []
    this.buffer += chunk
    return this.drain(false)
  }

  flush(): AiSseEvent[] {
    const events = this.drain(true)
    this.buffer = ''
    return events
  }

  private drain(final: boolean): AiSseEvent[] {
    const events: AiSseEvent[] = []
    const delimiter = /\r?\n\r?\n/
    for (;;) {
      const match = delimiter.exec(this.buffer)
      if (!match) break
      const block = this.buffer.slice(0, match.index)
      this.buffer = this.buffer.slice(match.index + match[0].length)
      const event = parseAiSseBlock(block)
      if (event) events.push(event)
    }
    if (final && this.buffer.trim() !== '') {
      const event = parseAiSseBlock(this.buffer)
      if (event) events.push(event)
    }
    return events
  }
}

export type AiStreamError = Error & { code?: string; httpStatus?: number }

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: unknown }).name
  return name === 'AbortError'
}
