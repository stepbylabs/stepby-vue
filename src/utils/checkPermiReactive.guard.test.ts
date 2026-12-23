/**
 * 静态守卫：`checkPermi()` 的判定结果必须包在 `computed()` 里（b216 权限快照族）。
 *
 * ## 立案取证
 *
 * `checkPermi` 读的是 `useUserStore().permissions`（响应式 store），但 tenant 模块曾有 4 处
 * 在 setup 期一次性调用求值成普通 boolean 快照——数据源是响应式的，一次性调用切断了依赖链：
 * 任何来源的运行时权限变更（跨标签页身份广播、未来的不重挂载刷新）都不会驱动按钮态重算。
 * 与同仓 15+ 处 `computed(() => checkPermi([...]))` 口径不一致（同一判据两种写法）。
 *
 * ## 判据（承诺面从真树派生，不硬编码名单）
 *
 * 扫描 src 下所有生产 `.vue`/`.ts`：凡有 `const <name> = checkPermi([...])`（一次性赋值）的
 * 站点即违规；合法形态是 `const <name> = computed(() => checkPermi([...]))`。
 * 从真树派生面 ⇒ 新增页面一次性快照自动被抓，不需要更新名单。
 *
 * 双向自检：合成一次性快照必须点名，computed 形态不误报，站点消失（无 checkPermi）不进面，
 * 逐站点差异法（把真实某文件的 computed 摘掉）必须红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = resolve(VUE_ROOT, 'src')

/** 递归收集生产源文件（排除测试/守卫自身） */
export function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, out)
    } else if (/\.(vue|ts|js)$/.test(name) && !/\.(test|spec)\./.test(name)) {
      out.push(full)
    }
  }
  return out
}

/** 去掉注释与字符串内容，避免注释里的示例代码被当真代码证据 */
export function codeOnly(src: string): string {
  const out: string[] = []
  let quote: string | null = null
  let esc = false
  let lineComment = false
  let blockComment = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (lineComment) {
      if (c === '\n') {
        lineComment = false
        out.push(c)
      }
      continue
    }
    if (blockComment) {
      if (c === '*' && n === '/') {
        blockComment = false
        i++
      } else if (c === '\n') out.push(c)
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      out.push(' ')
      continue
    }
    if (c === '/' && n === '/') {
      lineComment = true
      i++
      continue
    }
    if (c === '/' && n === '*') {
      blockComment = true
      i++
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      out.push(' ')
      continue
    }
    out.push(c)
  }
  return out.join('')
}

/** 一次性 `const x = checkPermi(...)` 赋值（audit 中用窗口前导排除 computed(() => ...)） */
const SNAPSHOT_RE = /\b(?:const|let|var)\s+\w+\s*=\s*checkPermi\s*\(/g

/** 纯判据：返回该文件的一次性快照站点行号（1 基） */
export function auditCheckPermi(code: string): number[] {
  const bad: number[] = []
  for (const hit of code.matchAll(SNAPSHOT_RE)) {
    // 若该赋值起点被某个 computed(...) 包裹（往前 40 字符内有 computed 且在本次赋值前未闭合），
    // 视为合法；用窗口近似即可——真树形态固定为 computed(() => checkPermi([...]))。
    const window = code.slice(Math.max(0, hit.index! - 60), hit.index!)
    if (/computed\s*\(\s*(?:\([^)]*\)\s*=>\s*)?$/.test(window)) continue
    bad.push(code.slice(0, hit.index!).split('\n').length)
  }
  return bad
}

describe('checkPermi 响应式守卫（b216 权限快照族）', () => {
  function realFiles(): string[] {
    return collectSourceFiles(SRC).filter((f) => {
      const code = codeOnly(readFileSync(f, 'utf8'))
      return /checkPermi\s*\(/.test(code)
    })
  }

  it('① 采集面非空：真树确有 checkPermi 站点（防守卫空跑假绿）', () => {
    const files = realFiles()
    expect(files.length).toBeGreaterThanOrEqual(10)
    console.warn(`[checkPermiReactiveGuard] checkPermi 站点文件 ${files.length} 个`)
  })

  it('② 真实树：无一次性快照站点（0 违规）', () => {
    const violations = realFiles().flatMap((f) => {
      const lines = auditCheckPermi(codeOnly(readFileSync(f, 'utf8')))
      return lines.map((n) => `${f.replace(/\\/g, '/')}:${n} 一次性 checkPermi 快照`)
    })
    expect(violations, `权限快照违规：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 合成双向：一次性快照必须点名，computed 形态不误报，无 checkPermi 不进面', () => {
    expect(auditCheckPermi(codeOnly('const hasPerm = checkPermi(["a:b"])'))).toEqual([1])
    expect(auditCheckPermi(codeOnly('const hasPerm = computed(() => checkPermi(["a:b"]))'))).toEqual([])
    expect(auditCheckPermi(codeOnly('const x = 1'))).toEqual([])
    // 注释里的示例不算
    expect(auditCheckPermi(codeOnly('// const x = checkPermi(["a:b"])\nconst y = 2'))).toEqual([])
  })

  it('④ 逐站点差异法：摘掉任一真实文件的 computed 包装必须被抓', () => {
    const directComputed = /computed\s*(?:<[^>]*>)?\s*\(\s*\(\s*\)\s*=>\s*checkPermi\s*\(/
    const files = realFiles().filter((f) => directComputed.test(codeOnly(readFileSync(f, 'utf8'))))
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const code = codeOnly(readFileSync(f, 'utf8'))
      const stripped = code.replace(/computed\s*(?:<[^>]*>)?\s*\(\s*\(\s*\)\s*=>\s*(?=checkPermi\s*\()/g, '')
      expect(stripped, `${f}: 差异法必须实际改动源码（否则判据恒绿）`).not.toBe(code)
      expect(auditCheckPermi(stripped).length > 0, `${f}: 摘掉 computed 包装后必须被抓`).toBe(true)
    }
  })

  it('⑤ 承诺面稳定性：b216 修复的 3 个 tenant 文件必须仍在面内', () => {
    const files = realFiles().map((f) => f.replace(/\\/g, '/'))
    expect(files.some((f) => f.endsWith('/system/tenant/TenantDomainPanel.vue'))).toBe(true)
    expect(files.some((f) => f.endsWith('/system/tenant/nav/index.vue'))).toBe(true)
    expect(files.some((f) => f.endsWith('/system/tenant/index.vue'))).toBe(true)
  })
})
