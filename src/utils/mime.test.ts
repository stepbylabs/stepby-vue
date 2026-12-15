import { describe, expect, it } from 'vitest'
import { isJsonMime, isMarkupMime, mimeEssence } from './mime'

describe('mimeEssence', () => {
  it('取分号前的 essence，去空白并转小写', () => {
    expect(mimeEssence(' Application/Problem+JSON ; charset=UTF-8')).toBe('application/problem+json')
  })

  it('空 MIME 返回空串，不抛错', () => {
    expect(mimeEssence('')).toBe('')
    expect(mimeEssence('   ')).toBe('')
  })
})

describe('isJsonMime', () => {
  it('覆盖 application/json 及其参数/序列变体', () => {
    expect(isJsonMime('application/json')).toBe(true)
    expect(isJsonMime('application/json;charset=UTF-8')).toBe(true)
    expect(isJsonMime('application/json-seq')).toBe(true)
  })

  it('覆盖 +json 结构化后缀（RFC 7807 / JSON:API）', () => {
    expect(isJsonMime('application/problem+json')).toBe(true)
    expect(isJsonMime('application/vnd.api+json')).toBe(true)
    expect(isJsonMime('application/json-patch+json')).toBe(true)
    expect(isJsonMime('APPLICATION/PROBLEM+JSON; charset=utf-8')).toBe(true)
  })

  it('不误伤二进制/表格/文本/HTML', () => {
    expect(isJsonMime('application/octet-stream')).toBe(false)
    expect(isJsonMime('text/csv')).toBe(false)
    expect(isJsonMime('text/plain')).toBe(false)
    expect(isJsonMime('text/html')).toBe(false)
    expect(isJsonMime('')).toBe(false)
  })
})

describe('isMarkupMime', () => {
  it('覆盖 HTML/XHTML 及参数', () => {
    expect(isMarkupMime('text/html')).toBe(true)
    expect(isMarkupMime('text/html; charset=UTF-8')).toBe(true)
    expect(isMarkupMime('application/xhtml+xml')).toBe(true)
  })

  it('不误伤 JSON/CSV/二进制', () => {
    expect(isMarkupMime('application/problem+json')).toBe(false)
    expect(isMarkupMime('text/csv')).toBe(false)
    expect(isMarkupMime('application/octet-stream')).toBe(false)
  })
})
