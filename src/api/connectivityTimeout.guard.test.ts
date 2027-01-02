/**
 * 静态守卫：管理端连通性测试 / 手动诊断 / 非流式问数的前端等待上限必须与后端内部预算对齐（b704）。
 *
 * 立的案：
 * - S3 连通测试后端客户端 `timeout(30s)`，前端旧值 15000ms；
 * - WebHook 手动测试 / 在线 HTTP 调试后端单次出站上限 30s，前端走全局 30s 贴边；
 * - AI 连通测试后端 probe 10s + SSRF DNS（b704 上限 5s）+ DB，旧值 15000ms 余量过窄；
 * - 非流式 `/ai/chat` 后端已纳入长任务档（默认最坏 2 次 LLM + 1 次 SQL = 120s+余量），
 *   前端旧值 60000ms 会在正常慢查询收尾前先撤连接。
 *
 * 判据分两层：
 * 1) 源码口径：四处测试 API 必须用 `CONNECTIVITY_TEST_TIMEOUT`，`aiChat` 必须用
 *    `LONG_TASK_TIMEOUT` 并透传 `AbortSignal`；
 * 2) 跨仓对账：解析 Rust 后端真实预算，断言 `CONNECTIVITY_TEST_TIMEOUT` 严格大于最大出站
 *    预算且留至少 30s 余量；解析不到任一判据源必须响亮失败，不得静默放行。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { muteNonCode } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = resolve(VUE_ROOT, '..')
const AXUM_ROOT = resolve(REPO_ROOT, 'stepby-axum')

const TIMEOUTS_TS = resolve(VUE_ROOT, 'src/utils/timeouts.ts')

interface ApiSite {
  file: string
  fn: string
  constant: 'CONNECTIVITY_TEST_TIMEOUT' | 'LONG_TASK_TIMEOUT'
}

const API_SITES: ApiSite[] = [
  { file: 'src/api/system/aiConfig.ts', fn: 'testAiConfig', constant: 'CONNECTIVITY_TEST_TIMEOUT' },
  { file: 'src/api/system/uploadConfig.ts', fn: 'testUploadConfig', constant: 'CONNECTIVITY_TEST_TIMEOUT' },
  { file: 'src/api/system/webHook.ts', fn: 'testWebHook', constant: 'CONNECTIVITY_TEST_TIMEOUT' },
  { file: 'src/api/tool/httpDebug.ts', fn: 'executeHttpDebug', constant: 'CONNECTIVITY_TEST_TIMEOUT' },
  { file: 'src/api/ai/chat.ts', fn: 'aiChat', constant: 'LONG_TASK_TIMEOUT' }
]

export function timeoutDeclarationViolations(code: string, sites: ApiSite[]): string[] {
  const comments = muteNonCode(code)
  const violations: string[] = []
  for (const site of sites) {
    const start = comments.search(new RegExp(`export\\s+function\\s+${site.fn}\\s*\\(`))
    if (start < 0) {
      violations.push(`${site.fn}: 找不到导出函数声明`)
      continue
    }
    const next = comments.indexOf('\nexport ', start + 1)
    const body = comments.slice(start, next < 0 ? undefined : next)
    const expected = new RegExp(`timeout\\s*:\\s*${site.constant}\\b`)
    if (!expected.test(body)) {
      violations.push(`${site.fn}: 必须声明 timeout: ${site.constant}`)
    }
    if (/\btimeout\s*:\s*\d/.test(body)) {
      violations.push(`${site.fn}: 不得写死字面量超时`)
    }
  }
  return violations
}

function parseConstMs(file: string, name: string): number {
  const code = muteNonCode(readFileSync(file, 'utf8'))
  const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*([\\d_]+)`).exec(code)
  if (!m) throw new Error(`解析不到常量 ${name}（${file}）`)
  return Number(m[1].replace(/_/g, ''))
}

function parseRustSecs(relPath: string, pattern: RegExp, label: string): number {
  const src = readFileSync(resolve(AXUM_ROOT, relPath), 'utf8')
  const m = pattern.exec(src)
  if (!m) throw new Error(`解析不到后端预算 ${label}（${relPath}）；判据源缺失不得静默放行`)
  return Number(m[1])
}

describe('连通性测试 / 问数等待上限对齐（b704）', () => {
  it('常量表导出两个口径且数值有限', () => {
    const connectivity = parseConstMs(TIMEOUTS_TS, 'CONNECTIVITY_TEST_TIMEOUT')
    const longTask = parseConstMs(TIMEOUTS_TS, 'LONG_TASK_TIMEOUT')
    expect(connectivity).toBe(60_000)
    expect(longTask).toBe(390_000)
  })

  it('四处手动诊断 API 使用 CONNECTIVITY_TEST_TIMEOUT，aiChat 使用 LONG_TASK_TIMEOUT', () => {
    for (const site of API_SITES) {
      const raw = readFileSync(resolve(VUE_ROOT, site.file), 'utf8')
      const masked = muteNonCode(raw)
      expect(masked, `${site.file} 不得回退到裸超时数字`).not.toMatch(/\btimeout\s*:\s*(?:15000|30000)\b/)
      const found = timeoutDeclarationViolations(raw, [site])
      expect(found, `${site.file} ${site.fn}: ${found.join('; ')}`).toEqual([])
    }
  })

  it('aiChat 透传 AbortSignal（卸载/取消路径可中断在途请求）', () => {
    const code = muteNonCode(readFileSync(resolve(VUE_ROOT, 'src/api/ai/chat.ts'), 'utf8'))
    const start = code.indexOf('export function aiChat(')
    const end = code.indexOf('\nexport ', start + 1)
    const body = code.slice(start, end)
    expect(body).toMatch(/signal\??\s*:\s*AbortSignal/)
    expect(body).toContain('signal')
    expect(body).not.toContain('60000')
  })

  it('跨仓对账：CONNECTIVITY_TEST_TIMEOUT 必须覆盖后端最大出站预算并留 ≥30s 余量', () => {
    const connectivity = parseConstMs(TIMEOUTS_TS, 'CONNECTIVITY_TEST_TIMEOUT')
    const s3Secs = parseRustSecs(
      'src/storage/s3.rs',
      /b\.timeout\(std::time::Duration::from_secs\((\d+)\)\)/,
      'S3 client timeout'
    )
    const webhookSecs = parseRustSecs(
      'src/service/sys_web_hook_service.rs',
      /const MAX_TIMEOUT_SECS: u64 = (\d+);/,
      'WebHook MAX_TIMEOUT_SECS'
    )
    const httpDebugSecs = parseRustSecs(
      'src/service/sys_http_debug_service.rs',
      /const MAX_TIMEOUT_SECS: u64 = (\d+);/,
      'HTTP debug MAX_TIMEOUT_SECS'
    )
    const aiProbeSecs = parseRustSecs(
      'src/ai/config_service.rs',
      /b\.timeout\(std::time::Duration::from_secs\((\d+)\)\)/,
      'AI probe timeout'
    )
    const dnsSecs = parseRustSecs(
      'src/common/ssrf.rs',
      /const DNS_LOOKUP_TIMEOUT: Duration = Duration::from_secs\((\d+)\);/,
      'SSRF DNS timeout'
    )
    const maxBackendMs = Math.max(s3Secs, webhookSecs, httpDebugSecs, aiProbeSecs + dnsSecs) * 1000
    expect(
      connectivity,
      `前端连接测试上限 ${connectivity}ms 必须 ≥ 后端最大预算 ${maxBackendMs}ms + 30s 余量`
    ).toBeGreaterThanOrEqual(maxBackendMs + 30_000)
  })

  it('刀口自证：缺声明/字面量必须命中，合规声明不误报', () => {
    const sites: ApiSite[] = [{ file: 'x.ts', fn: 'testX', constant: 'CONNECTIVITY_TEST_TIMEOUT' }]
    const missing = timeoutDeclarationViolations(
      `export function testX() {\n  return request({ url: '/x', method: 'post' })\n}\n`,
      sites
    )
    expect(missing).toHaveLength(1)
    const literal = timeoutDeclarationViolations(
      `export function testX() {\n  return request({ url: '/x', method: 'post', timeout: 15000 })\n}\n`,
      sites
    )
    expect(literal.join('; ')).toContain('不得写死字面量超时')
    const ok = timeoutDeclarationViolations(
      `export function testX() {\n  return request({ url: '/x', method: 'post', timeout: CONNECTIVITY_TEST_TIMEOUT })\n}\n`,
      sites
    )
    expect(ok).toEqual([])
  })
})
