/**
 * 静态守卫：导出按钮必须有同步重入闸（b261/b272/b334 同族）。
 *
 * ## 立的案
 *
 * `:loading="exporting"` 只是 DOM 样式，Element Plus 把 disabled 更新到下一帧；
 * 同一帧双击两次 `handleExport()` 都会进入，各自发一次导出请求——同一查询跑两遍、
 * 下载目录出现 `x.xlsx` 与 `x(1).xlsx`。b261（useExport）与 b272（job/log、user、
 * aiHistory、recording）已修 5+ 页，b334 又发现 auditChange/flow/webHook-log 三页漏网，
 * 其中 webHook-log 连 `:loading` 都没有。
 *
 * ## 判据（承诺面 + 双向 + 差异法活性）
 *
 * 显式登记全仓 11 处"导出按钮 handler"，逐处判定它是否有**同步**重入闸：
 *   - 直接闸：`if (X.value) return` / `if (set.has(key)) return`（占闸在 await 前）
 *   - 组合子闸：handler 只调 `rawHandleExport`（闸在 useExport 内）
 *   - 模块闸：handler 第一句 `await confirmAction(...)`（confirmAction 内部持有同步互斥）
 * 每处同时要求模板确有导出按钮 + 脚本确有网络下载调用（承诺站点消失即本轮不作数，
 * 防止"删掉 handler 蒙过守卫"）。合成正反夹具 + 差异法活性证明判据不是恒真。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')

interface ExportSite {
  file: string
  fn: string
  /** 该 handler 的同步闸形态 */
  guard: 'ref' | 'set' | 'composable' | 'module'
  why: string
}

/** 全仓导出按钮 handler 承诺面（b334 用脚本扫描 11 处 + 逐点回码判定） */
const SITES: ExportSite[] = [
  {
    file: 'views/monitor/logininfor/index.vue',
    fn: 'handleExport',
    guard: 'composable',
    why: 'useExport::rawHandleExport 内有 downloadLoading 同步闸（b261）'
  },
  { file: 'views/system/dict/data.vue', fn: 'handleExport', guard: 'composable', why: '同上（b261）' },
  { file: 'views/system/rateLimit/index.vue', fn: 'handleExport', guard: 'composable', why: '同上（b261）' },
  {
    file: 'views/monitor/operlog/index.vue',
    fn: 'handleExportWithFields',
    guard: 'ref',
    why: 'exportLoading 同步闸（handleExport 仅开字段对话框，真下载在此）'
  },
  {
    file: 'views/system/tenant/index.vue',
    fn: 'handleExport',
    guard: 'module',
    why: 'confirmAction 模块级同步闸（b238）'
  },
  {
    file: 'views/system/webHook/log/index.vue',
    fn: 'handleExport',
    guard: 'ref',
    why: 'b334 新修：此前连 :loading 都没有'
  },
  {
    file: 'views/tool/recording/index.vue',
    fn: 'handleExport',
    guard: 'set',
    why: 'exportInFlight Set 按 recordingId:format 分键（b272）'
  },
  { file: 'views/monitor/job/log.vue', fn: 'handleExport', guard: 'ref', why: 'exportInFlight 同步闸（b272）' },
  {
    file: 'views/system/auditChange/index.vue',
    fn: 'handleExport',
    guard: 'ref',
    why: 'b334 新修：exportLoading 同步闸'
  },
  { file: 'views/system/flow/index.vue', fn: 'handleExport', guard: 'ref', why: 'b334 新修：exporting 同步闸' },
  { file: 'views/system/user/index.vue', fn: 'handleExport', guard: 'ref', why: 'exportInFlight 同步闸（b272）' }
]

/** 取函数体的花括号配对切片（跳过字符串/注释内的括号） */
function fnBody(src: string, name: string): string | null {
  const m = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)[^\\{]*\\{`).exec(src)
  if (!m) return null
  const i = m.index + m[0].length - 1
  let depth = 0
  let quote: string | null = null
  let esc = false
  let lc = false
  let bc = false
  for (let j = i; j < src.length; j++) {
    const c = src[j]
    const n = src[j + 1]
    if (lc) {
      if (c === '\n') lc = false
      continue
    }
    if (bc) {
      if (c === '*' && n === '/') {
        bc = false
        j++
      }
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && n === '/') {
      lc = true
      j++
      continue
    }
    if (c === '/' && n === '*') {
      bc = true
      j++
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return src.slice(i, j + 1)
    }
  }
  return null
}

/** 去掉注释与字符串内容，只留可执行代码（注释里写"await"不得干扰闸位判定） */
function executable(src: string): string {
  let out = ''
  let quote: string | null = null
  let esc = false
  let lc = false
  let bc = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (lc) {
      if (c === '\n') {
        lc = false
        out += c
      }
      continue
    }
    if (bc) {
      if (c === '*' && n === '/') {
        bc = false
        i++
      } else if (c === '\n') out += c
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && n === '/') {
      lc = true
      i++
      continue
    }
    if (c === '/' && n === '*') {
      bc = true
      i++
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c
      continue
    }
    out += c
  }
  return out
}

/** 同步闸判据：四种合法形态各自识别，且必须在任何 await 之前（module 闸自身同步持锁，不受 await 影响） */
function hasSyncGuard(body: string, kind: ExportSite['guard']): boolean {
  const code = executable(body)
  const firstAwait = code.search(/\bawait\b/)
  const head = firstAwait < 0 ? code : code.slice(0, firstAwait)
  if (kind === 'ref') return /if\s*\(\s*\w+\.value\s*\)\s*return/.test(head)
  if (kind === 'set') return /if\s*\(\s*\w+\.has\([^)]*\)\s*\)\s*return/.test(head)
  if (kind === 'composable') return /\brawHandleExport\s*\(/.test(head)
  if (kind === 'module') return /\bconfirmAction\s*\(/.test(code)
  return false
}

function read(rel: string): string {
  return readFileSync(resolve(SRC, rel), 'utf8')
}

function audit(src: string, site: ExportSite): string[] {
  const out: string[] = []
  // 承诺站点存在性：模板里出现 handleExport（@click 直调 / @command 带参均可）+ 网络下载调用
  if (!/handleExport/.test(src.split('<script')[0]))
    out.push(`${site.file}: 模板导出按钮 handleExport 消失（承诺站点坏）`)
  if (!/\bdownload\s*\(|\bexport\w*\s*\(|\brawHandleExport\s*\(/.test(src))
    out.push(`${site.file}: 下载调用消失（承诺站点坏）`)
  const body = fnBody(src, site.fn)
  if (!body) {
    out.push(`${site.file}::${site.fn}: 函数体找不到（承诺站点坏）`)
    return out
  }
  if (!hasSyncGuard(body, site.guard)) {
    out.push(`${site.file}::${site.fn}: 缺同步重入闸（${site.guard}）—— 同帧双击并发两次导出（b261/b272/b334）`)
  }
  return out
}

describe('导出按钮同步重入闸（b261/b272/b334 承诺面）', () => {
  it('① 合成双向：四种合法闸形态各自放行，缺闸/闸在 await 后各自报红', () => {
    const mk = (body: string, guard: ExportSite['guard'], site: Partial<ExportSite> = {}) =>
      audit(
        `<el-button @click="handleExport" />\n` +
          `function ${site.fn ?? 'handleExport'}() { ${body} }\n` +
          `download('/x/export', {}, 'x.xlsx')`,
        { file: 'x.vue', fn: site.fn ?? 'handleExport', guard, why: '', ...site }
      )
    expect(mk('if (exportLoading.value) return; exportLoading.value = true; download();', 'ref')).toEqual([])
    expect(mk('if (exportInFlight.has(k)) return; exportInFlight.add(k); download();', 'set')).toEqual([])
    expect(mk('rawHandleExport(query);', 'composable')).toEqual([])
    expect(mk('const ok = confirmAction(t("x")); if (!ok) return; download();', 'module')).toEqual([])
    expect(mk('exportLoading.value = true; await x(); download();', 'ref').length).toBeGreaterThan(0)
    expect(mk('await x(); if (exportLoading.value) return; download();', 'ref').length).toBeGreaterThan(0)
  })

  it('② 真实树：11 处承诺站点全部有同步闸（本轮三处新修不回退）', () => {
    const problems = SITES.flatMap((s) => audit(read(s.file), s))
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('③ 采集面体量：承诺面覆盖 11 个导出 handler（删站点必须显式改守卫）', () => {
    expect(SITES.length).toBe(11)
  })

  it('④ 差异法活性：逐处摘掉同步闸必须精确报红', () => {
    for (const site of SITES) {
      const src = read(site.file)
      const body = fnBody(src, site.fn)
      expect(body, `${site.file}::${site.fn} 函数体应可读`).not.toBeNull()
      const brokenBody =
        site.guard === 'ref'
          ? body!.replace(/if\s*\(\s*\w+\.value\s*\)\s*return\s*/, '')
          : site.guard === 'set'
            ? body!.replace(/if\s*\(\s*\w+\.has\([^)]*\)\s*\)\s*return\s*/, '')
            : site.guard === 'composable'
              ? body!.replace(/\brawHandleExport\s*\(/, 'noGuardRaw(')
              : body!.replace(/\bconfirmAction\s*\(/, 'noGuardConfirm(')
      expect(brokenBody).not.toBe(body, `${site.file}: 变异未生效`)
      const brokenSrc = src.replace(body!, brokenBody)
      expect(audit(brokenSrc, site).length, `${site.file}::${site.fn} 摘闸后应精确报红`).toBeGreaterThan(0)
    }
  })
})
