/**
 * 日志清理「时间范围」接线守卫（b419）。
 *
 * 立的案：
 * - 后端三个清理入口（operlog / logininfor / frontendError）都支持按时间区间清理；
 * - 前端三页都有「创建时间」筛选（`dateRange`），但**都只调无参 clean**：
 *   用户筛了最近 7 天、点"清空"，实际清的是全部历史。登录日志页尤其危险——
 *   后端无参分支是整表清空（operlog 保留 30 天、frontendError 保留 7 天）。
 * - 同时，空白日期被 `addDateRange` 写成 `params[beginTime]=&params[endTime]=` 时，
 *   后端旧判据（`is_some()`）会走 `delete_by_time_range(None, None)` ⇒ 整表删除。
 *
 * 本守卫钉两件事：
 * 1. 页面**必须**用共享判据 `cleanupRangeParams(dateRange.value)` 生成清理参数，
 *    且把结果传给对应的 clean API（不允许"有 dateRange 但清理不带范围"）；
 * 2. API 封装**必须**接收可选 params（否则页面想传也传不进去）。
 *
 * 判据可证伪：合成夹具里"只调无参 clean"必须判红；接好范围参数的合规形状不得误报。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

interface CleanPage {
  file: string
  cleanCall: string
  apiFile: string
}

/** 采集面由事实派生：扫全部 .vue，谁调用了三个 clean API 之一就纳入。 */
function collectCleanPages(): CleanPage[] {
  const pages: CleanPage[] = []
  const walk = (dir: string): void => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) walk(full)
      else if (ent.name.endsWith('.vue')) {
        const code = fs.readFileSync(full, 'utf8')
        for (const call of ['cleanOperlog', 'cleanLogininfor', 'cleanFrontendError']) {
          if (new RegExp(`\\b${call}\\s*\\(`).test(code)) {
            pages.push({
              file: full,
              cleanCall: call,
              apiFile: path.join(
                SRC,
                'api',
                'monitor',
                call === 'cleanOperlog'
                  ? 'operlog.ts'
                  : call === 'cleanLogininfor'
                    ? 'logininfor.ts'
                    : 'frontendError.ts'
              )
            })
          }
        }
      }
    }
  }
  walk(path.join(SRC, 'views'))
  return pages
}

/** 纯函数：页面源码是否把 `cleanupRangeParams(dateRange.value)` 的结果传给 clean API。 */
export function pageWiresCleanRange(code: string, cleanCall: string): boolean {
  const passesParams = new RegExp(`\\b${cleanCall}\\s*\\(\\s*params\\b`).test(code)
  const buildsParams = code.includes('cleanupRangeParams(dateRange.value)')
  return passesParams && buildsParams
}

/** 纯函数：API 封装的签名必须接收可选 params 并透传给 request。 */
export function apiAcceptsParams(code: string, cleanCall: string): boolean {
  const at = code.indexOf(`export function ${cleanCall}`)
  if (at < 0) return false
  const rest = code.slice(at)
  // 只取本函数体：同文件其它 `request({ params: query })`（如 list）不得替 clean 作证
  const end = rest.indexOf('\nexport ', 1)
  const body = end > 0 ? rest.slice(0, end) : rest
  const sig = new RegExp(`export function ${cleanCall}\\s*\\(\\s*params\\??:`)
  return sig.test(body) && /request\(\{[\s\S]*?\bparams\b[\s\S]*?\}\)/.test(body)
}

describe('cleanRangeWiring（b419）', () => {
  const pages = collectCleanPages()

  it('采集面完整：三个清理页都必须被扫到', () => {
    expect(pages.map((p) => p.cleanCall).sort()).toEqual(['cleanFrontendError', 'cleanLogininfor', 'cleanOperlog'])
  })

  it('每个清理页都把 dateRange 经共享判据传给 clean API', () => {
    for (const page of pages) {
      const code = fs.readFileSync(page.file, 'utf8')
      expect(
        pageWiresCleanRange(code, page.cleanCall),
        `${page.file} 配置了 dateRange 却未把 cleanupRangeParams(dateRange.value) 传给 ${page.cleanCall}`
      ).toBe(true)
    }
  })

  it('三个 clean API 封装都接收可选 params', () => {
    for (const page of pages) {
      const code = fs.readFileSync(page.apiFile, 'utf8')
      expect(
        apiAcceptsParams(code, page.cleanCall),
        `${page.apiFile} 的 ${page.cleanCall} 必须接收可选 params 并透传给 request`
      ).toBe(true)
    }
  })

  it('合成双向：只调无参 clean 必须判红，合规形状不得误报', () => {
    const bad = `async () => { await cleanOperlog() }`
    expect(pageWiresCleanRange(bad, 'cleanOperlog')).toBe(false)

    const good = `
      const params = cleanupRangeParams(dateRange.value)
      await cleanOperlog(params)
    `
    expect(pageWiresCleanRange(good, 'cleanOperlog')).toBe(true)

    const apiBad = `export function cleanOperlog(): Promise<AjaxResult> { return request({}) }`
    expect(apiAcceptsParams(apiBad, 'cleanOperlog')).toBe(false)

    // 同文件其它函数的 `params` 不得替 clean 作证（list 的 params 很常见）
    const apiDecoy = `export function list(query: Record<string, unknown>) {
      return request({ url: '/x', method: 'get', params: query })
    }
    export function cleanOperlog(params?: Record<string, unknown>): Promise<AjaxResult> {
      return request({ url: '/x', method: 'delete' })
    }`
    expect(apiAcceptsParams(apiDecoy, 'cleanOperlog')).toBe(false)

    const apiGood = `export function cleanOperlog(params?: Record<string, unknown>): Promise<AjaxResult> {
      return request({ url: '/x', method: 'delete', params })
    }`
    expect(apiAcceptsParams(apiGood, 'cleanOperlog')).toBe(true)
  })
})
