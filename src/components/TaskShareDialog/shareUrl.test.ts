import { describe, expect, it } from 'vitest'
import { buildPublicShareUrl } from './shareUrl'

describe('buildPublicShareUrl (b645)', () => {
  const path = '/public/async-download/sbdl.7.dl_0123456789abcdef.secret'

  it('embedded 空基址拼当前 Origin 根路径', () => {
    expect(buildPublicShareUrl(path, 'https://stepby.example.com', '')).toBe(`https://stepby.example.com${path}`)
  })

  it('同源相对基址拼 /prod-api 前缀并去除多余斜杠', () => {
    expect(buildPublicShareUrl(path, 'https://stepby.example.com/', '/prod-api/')).toBe(
      `https://stepby.example.com/prod-api${path}`
    )
    expect(buildPublicShareUrl('public/async-download/x', 'https://a.example', 'stage-api')).toBe(
      'https://a.example/stage-api/public/async-download/x'
    )
  })

  it('跨域绝对基址跟随 API 主机而非页面 Origin', () => {
    expect(buildPublicShareUrl(path, 'https://web.example.com', 'https://api.example.com/prod-api/')).toBe(
      `https://api.example.com/prod-api${path}`
    )
  })

  it('后端已返回绝对地址或空路径时原样/空串处理', () => {
    expect(buildPublicShareUrl('https://cdn.example.com/share/x', 'https://a', '/prod-api')).toBe(
      'https://cdn.example.com/share/x'
    )
    expect(buildPublicShareUrl('', 'https://a', '/prod-api')).toBe('')
  })
})
