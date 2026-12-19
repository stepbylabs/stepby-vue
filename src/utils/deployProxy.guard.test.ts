import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { buildProxy } from '../../vite/proxy'

const target = 'http://localhost:8080'

describe('b627 部署代理链路守卫', () => {
  it('OAuth 根路径与上传资源代理与生产 nginx 对齐', () => {
    const proxy = buildProxy(target)
    expect(proxy['/oauth2']).toMatchObject({ target, changeOrigin: false })
    expect(proxy['/uploads']).toMatchObject({ target, changeOrigin: true })
  })

  it('API 前缀下的 OAuth 请求保留外部 Host，且排在通用前缀之前', () => {
    const proxy = buildProxy(target)
    const keys = Object.keys(proxy)
    for (const prefix of ['/dev-api', '/prod-api', '/stage-api']) {
      const specific = keys.indexOf(`${prefix}/oauth2`)
      const generic = keys.indexOf(prefix)
      expect(specific).toBeGreaterThanOrEqual(0)
      expect(generic).toBeGreaterThan(specific)
      const rule = proxy[`${prefix}/oauth2`]
      expect(rule).toMatchObject({ target, changeOrigin: false })
      const rewrite = rule?.rewrite as ((p: string) => string) | undefined
      expect(rewrite?.call(rule, `${prefix}/oauth2/authorize?providerCode=x`)).toBe('/oauth2/authorize?providerCode=x')
    }
  })

  it('nginx.conf 为 /oauth2/ 配置反代并透传外部 Host/协议', () => {
    const conf = fs.readFileSync(path.resolve(import.meta.dirname, '../../nginx.conf'), 'utf-8')
    const oauthBlock = conf.match(/location \/oauth2\/ \{[\s\S]*?\}/)?.[0] ?? ''
    expect(oauthBlock).toContain('proxy_pass http://stepby_backend;')
    expect(oauthBlock).toContain('proxy_set_header Host $http_host;')
    expect(oauthBlock).toContain('proxy_set_header X-Forwarded-Proto $scheme;')
    expect(oauthBlock).toContain('proxy_read_timeout 60s;')
    expect(oauthBlock).not.toContain('try_files')
    const apiBlock = conf.match(/location \/prod-api\/ \{[\s\S]*?\}/)?.[0] ?? ''
    expect(apiBlock).toContain('proxy_set_header Host $http_host;')
  })

  it('vite.config.ts 复用抽离的 buildProxy 单一实现', () => {
    const config = fs.readFileSync(path.resolve(import.meta.dirname, '../../vite.config.ts'), 'utf-8')
    // 拼出完整期望串而不是写成一整段假 import：守卫测试本意是断言 vite.config.ts 的文本，
    // 原样写 `from './vite/proxy.ts'` 会被 recovery_gap 的导入扫描误判成测试文件自身的缺损引用。
    const expectedImport = ['import { buildProxy } from', "'./vite/proxy.ts'"].join(' ')
    expect(config).toContain(expectedImport)
    expect(config).not.toContain('function buildProxy(')
  })
})
