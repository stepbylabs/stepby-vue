import { describe, it, expect } from 'vitest'
import { AiSseDecoder, parseAiSseBlock, isAbortError } from './aiStream'

describe('AI SSE 解码器（b702）', () => {
  it('解析事件名、单行/多行 data，并忽略注释与未知字段', () => {
    const event = parseAiSseBlock(
      ': keep-alive\nid: 1\nevent: delta\ndata: {"attempt":1,\ndata: "text":"第一行\\n第二行"}'
    )
    expect(event).toEqual({
      event: 'delta',
      data: '{"attempt":1,\n"text":"第一行\\n第二行"}'
    })
    expect(parseAiSseBlock(': only comment')).toBeNull()
  })

  it('跨 chunk 分帧（含 \\r\\n 被切开）仍能产出完整事件', () => {
    const decoder = new AiSseDecoder()
    const input =
      'event: stage\r\ndata: {"stage":"generating"}\r\n\r\n' +
      'event: delta\r\ndata: {"attempt":1,"text":"你好"}\r\n\r\n'
    // 逐字符喂入模拟最坏网络分片（含单独的 \r 与 \n）
    const events = []
    for (const ch of input) {
      events.push(...decoder.push(ch))
    }
    events.push(...decoder.flush())
    expect(events).toEqual([
      { event: 'stage', data: '{"stage":"generating"}' },
      { event: 'delta', data: '{"attempt":1,"text":"你好"}' }
    ])
  })

  it('flush 处理没有尾随空行的最后一帧', () => {
    const decoder = new AiSseDecoder()
    expect(decoder.push('event: result\ndata: {"answer":"ok"}')).toEqual([])
    expect(decoder.flush()).toEqual([{ event: 'result', data: '{"answer":"ok"}' }])
  })

  it('isAbortError 只认 AbortError', () => {
    const aborted = new Error('aborted')
    aborted.name = 'AbortError'
    expect(isAbortError(aborted)).toBe(true)
    expect(isAbortError(new Error('network'))).toBe(false)
    expect(isAbortError(null)).toBe(false)
  })
})
