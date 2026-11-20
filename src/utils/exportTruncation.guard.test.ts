/**
 * 静态守卫：**直连二进制通道必须消费导出截断标记**（b226）。
 *
 * ## 立的案
 *
 * 后端 16 个 xlsx 导出端点在行数触及 `EXPORT_MAX_ROWS` 时置 `X-Export-Truncated: true`
 * （`common/excel.rs`；CSV 归档同理）。前端**三条**下载通道里只有两条消费了它：
 * - `utils/request.download()`：响应拦截器把标记挂到 Blob 的 `_truncated` 上，download 弹警告 ✅
 * - `api/system/auditChange.ts`：自取 Blob 后自己判 ✅
 * - `utils/blobRequest` 的直连调用点：**从未读过** ❌
 *
 * 后果不是"少一条提示"，而是**数据静默缺失**：AI 问数历史导出（直连 `blobRequest`）
 * 修好行数上限后会真的导出到 50000 行并置位标记，而页面只说"导出已开始"。
 * 与 b224 的"保存成功、渲染永远 400"同族：**后端说了，前端没听**。
 *
 * ## 判据
 *
 * 采集 `src/**`（排除测试）里出现 `blobRequest(` 的文件（`utils/blobRequest.ts` 是定义处，
 * 不算调用方）。每个调用方文件必须出现小写头名 `x-export-truncated` 的比较。
 * - **体量下限 2**：当前调用方恰为 `plugins/download.ts` 与 `views/monitor/aiHistory/index.vue`；
 *   采集面塌陷到 0/1 时判红——"扫不到"不能读成"没问题"（本仓扫描器同一条纪律）。
 * - 注释里提到头名**不算**：判据跑在 `muteNonCode` 之后（注释置空、字符串保留），
 *   否则一句"这里应该读 X-Export-Truncated"就能让锁变绿。
 * - 活性：两个已知调用方必须仍在采集面内；代码迁走而守卫照绿是另一种静默失效。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankOutsideVueScripts, muteNonCode } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')
const HEADER = 'x-export-truncated'

const rel = (p: string) => p.slice(VUE_ROOT.length + 1).replace(/\\/g, '/')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__snapshots__') continue
      out.push(...walk(fp))
    } else if (/\.(vue|ts)$/.test(e.name) && !/\.(test|spec)\.ts$/.test(e.name)) {
      out.push(fp)
    }
  }
  return out
}

/** 去掉注释（保留字符串）后的可判文本：注释里提到头名不得算"已消费" */
function codeOf(file: string, raw: string): string {
  return muteNonCode(file.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw, { keepStrings: true })
}

/** 采集面：直连 `blobRequest(` 的调用方文件 → 是否比较了截断头 */
function scanBlobCallSites(): { file: string; consumes: boolean }[] {
  const out: { file: string; consumes: boolean }[] = []
  for (const fp of walk(SRC_DIR)) {
    const r = rel(fp)
    if (r === 'src/utils/blobRequest.ts') continue
    const code = codeOf(fp, readFileSync(fp, 'utf8'))
    if (!/\bblobRequest\s*\(/.test(code)) continue
    out.push({ file: r, consumes: code.includes(HEADER) })
  }
  return out
}

/** 纯判据（便于自检）：缺消费的文件名列表 */
export function callSitesMissingTruncation(sites: { file: string; consumes: boolean }[]): string[] {
  return sites.filter((s) => !s.consumes).map((s) => s.file)
}

describe('导出截断标记的直连通道守卫', () => {
  const sites = scanBlobCallSites()

  it('体量下限：直连 blobRequest 的调用方至少 2 个（采集面塌陷不得读成通过）', () => {
    expect(sites.length).toBeGreaterThanOrEqual(2)
  })

  it('每个直连调用方都比较了 x-export-truncated', () => {
    expect(callSitesMissingTruncation(sites)).toEqual([])
  })

  it('已知调用方仍在采集面内（活性：代码迁走不得留下"已登记"的假绿）', () => {
    const files = sites.map((s) => s.file)
    expect(files).toContain('src/plugins/download.ts')
    expect(files).toContain('src/views/monitor/aiHistory/index.vue')
  })

  it('判据自检：注释里提到头名不算消费，真实比较才算', () => {
    // 负例：只有一句注释（muteNonCode 会把注释置空）⇒ 判为缺消费
    const commented = muteNonCode("// 这里应该读 X-Export-Truncated\nblobRequest({ url: '/x/export' })\n", {
      keepStrings: true
    })
    expect(commented.includes(HEADER)).toBe(false)
    // 正例：真实比较（字符串保留）⇒ 判为已消费
    const real = muteNonCode(
      "const t = res.headers['x-export-truncated'] === 'true'\nblobRequest({ url: '/x/export' })\n",
      { keepStrings: true }
    )
    expect(real.includes(HEADER)).toBe(true)
    // 纯判据：缺消费的必须被点名
    expect(
      callSitesMissingTruncation([
        { file: 'a.ts', consumes: false },
        { file: 'b.ts', consumes: true }
      ])
    ).toEqual(['a.ts'])
  })
})
