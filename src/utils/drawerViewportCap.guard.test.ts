import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * b246：窄屏下固定宽度抽屉的关闭按钮落到视口外的 UX 缺陷。
 *
 * el-drawer 的 `size` 由 Element Plus 写成内联 width，固定 px 的抽屉
 * （flow/designer 480px、scimGroup 560px、TenantDomainDrawer 860px、report/designer 360px）
 * 在 ≤768px 屏上整块溢出、关闭按钮不可达。dialog 早有全局 95% 盖帽，drawer 一直漏网。
 *
 * 修法是一处全局盖帽（index.scss 的 @media 内给 .el-drawer.ltr/.rtl 设 width:95% !important），
 * 覆盖当前与未来所有抽屉，而不是逐个改 25 个 size 属性。本锁钉三件可证伪的事：
 *   ① 盖帽声明存在（读规则体，不读全文——注释里写一句 width:95% 不算）；
 *   ② 它必须在 ≤768px 的媒体查询内（否则桌面抽屉也被压成 95%，属误伤）；
 *   ③ 带 !important（否则压不过 Element Plus 的内联 width，盖帽是死样式）。
 * 删掉任一条 → 对应 it 红，防止"顺手清理样式"把这条 UX 修复又撤掉。
 */
const CSS_PATH = 'src/assets/styles/index.scss'
const read = () => readFileSync(resolve(process.cwd(), CSS_PATH), 'utf8')

/** 去掉行注释与块注释，避免注释里的声明替真样式作证（同 transitionGhostSurface.guard 口径）。 */
function codeOnly(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\n)\s*\/\/[^\n]*/g, '$1')
}

/** 取 @media (max-width: Npx) 块的内容（按花括号配平），没有则返回 null。 */
function mediaBlock(css: string, maxPx: number): string | null {
  const code = codeOnly(css)
  const re = new RegExp(`@media\\s*\\(max-width:\\s*${maxPx}px\\)`)
  const m = re.exec(code)
  if (!m) return null
  const open = code.indexOf('{', m.index)
  if (open < 0) return null
  let depth = 0
  for (let i = open; i < code.length; i++) {
    if (code[i] === '{') depth++
    else if (code[i] === '}') {
      depth--
      if (depth === 0) return code.slice(open + 1, i)
    }
  }
  return null
}

/** 取选择器列表里含 target 的规则体（不精确等于，兼容 `.el-drawer.ltr,\n.el-drawer.rtl`）。 */
function ruleBodies(css: string, target: string): string[] {
  const out: string[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(codeOnly(css)))) {
    const selectors = (m[1].split(';').pop() ?? '').split(',').map((s) => s.trim())
    if (selectors.some((s) => s === target || s.startsWith(`${target}.`) || s.endsWith(`.${target}`))) {
      out.push(m[2])
    }
  }
  return out
}

const DRAWER_CAP = /\bwidth\s*:\s*95%\s*!important/

describe('窄屏抽屉盖帽（b246：固定 size 抽屉在 ≤768px 溢出视口）', () => {
  const css = read()

  it('≤768px 媒体查询必须存在（整个响应式断面在，盖帽才有落点）', () => {
    expect(mediaBlock(css, 768)).not.toBeNull()
  })

  it('媒体查询内 .el-drawer.ltr 与 .el-drawer.rtl 都有 width:95% !important 盖帽', () => {
    const within = mediaBlock(css, 768) ?? ''
    const ltr = ruleBodies(within, '.el-drawer.ltr')
    const rtl = ruleBodies(within, '.el-drawer.rtl')
    expect(ltr.length).toBeGreaterThan(0)
    expect(rtl.length).toBeGreaterThan(0)
    expect(ltr.some((b) => DRAWER_CAP.test(b))).toBe(true)
    expect(rtl.some((b) => DRAWER_CAP.test(b))).toBe(true)
  })

  it('盖帽只作用于窄屏：媒体查询外的 .el-drawer.ltr 不得被全局压到 95%（桌面误伤反证）', () => {
    const outside = codeOnly(css).replace(mediaBlock(css, 768) ?? '', '')
    const outsideBodies = ruleBodies(outside, '.el-drawer.ltr')
    expect(outsideBodies.some((b) => DRAWER_CAP.test(b))).toBe(false)
  })

  it('解析器自身可证伪：删掉盖帽声明必须判红', () => {
    const broken = '@media (max-width: 768px) {\n  .el-drawer.ltr { width: 480px; }\n}\n'
    const within = mediaBlock(broken, 768) ?? ''
    expect(ruleBodies(within, '.el-drawer.ltr').some((b) => DRAWER_CAP.test(b))).toBe(false)
  })

  it('注释里的盖帽不算数（读规则体，不读全文）', () => {
    const commentOnly =
      '/* .el-drawer.ltr { width: 95% !important; } */\n@media (max-width: 768px) {\n  .el-drawer.ltr { width: 480px; }\n}\n'
    const within = mediaBlock(commentOnly, 768) ?? ''
    expect(ruleBodies(within, '.el-drawer.ltr').some((b) => DRAWER_CAP.test(b))).toBe(false)
  })
})
