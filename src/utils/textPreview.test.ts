import { describe, expect, it } from 'vitest'
import { buildTextPreview, TEXT_PREVIEW_MAX_CHARS } from './textPreview'

describe('buildTextPreview', () => {
  it('短文本原样返回且不标记截断', () => {
    expect(buildTextPreview('hello 世界')).toEqual({ text: 'hello 世界', truncated: false })
    expect(buildTextPreview('')).toEqual({ text: '', truncated: false })
  })

  it('达到阈值仍完整返回（边界不误报截断）', () => {
    const exact = 'a'.repeat(10)
    expect(buildTextPreview(exact, 10)).toEqual({ text: exact, truncated: false })
    expect(TEXT_PREVIEW_MAX_CHARS).toBe(200_000)
  })

  it('超过阈值按字符数截断并标记 truncated', () => {
    expect(buildTextPreview('abcdef', 3)).toEqual({ text: 'abc', truncated: true })
  })

  it('代理对 emoji 不会被从中间切开', () => {
    const emoji = '😀'
    const result = buildTextPreview(`${emoji}${emoji}${emoji}`, 2)
    expect(result).toEqual({ text: emoji + emoji, truncated: true })
    expect(result.text).toBe('😀😀')
    expect(result.text.length).toBe(4)
  })

  it('maxChars<=0 返回空文本并如实标记是否截断', () => {
    expect(buildTextPreview('abc', 0)).toEqual({ text: '', truncated: true })
    expect(buildTextPreview('', 0)).toEqual({ text: '', truncated: false })
  })
})
