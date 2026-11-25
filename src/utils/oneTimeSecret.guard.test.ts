/**
 * 静态守卫：**一次性凭据展示对话框必须封死 × 与 Esc**（b337）。
 *
 * ## 立案取证
 *
 * Element Plus 的 `el-dialog` 默认 `showClose: true` / `closeOnPressEscape: true`
 * （`node_modules/element-plus/es/components/dialog/src/dialog.mjs`），也就是说
 * 只写 `:close-on-click-modal="false"` 只封了三条关闭通道里的一条：
 * 右上角 × 与 Esc 仍然全开，而它们**不走** `before-close` 里的业务确认（本项目那两道
 * 表单守卫也拦不住——这两个框里根本没有表单）。
 *
 * 一次性凭据（PAT 明文 / AK·SK / OAuth client secret）只存哈希，服务端**不会**再给出
 * 第二份明文：误按 Esc 或点 × 就把唯一副本关掉，用户只能重新创建或轮换；轮换对已配置
 * 旧密钥的 RP 是立即断服。这不是"少看一眼"，是**不可逆的资产丢失**。
 *
 * ## 判定口径
 *
 * 1. **登记制**：`ONE_TIME_SECRET_DIALOGS` 逐条登记"文件 → 标题文案键"。登记项必须在
 *    真实树里**仍命中**（删了对话框要撤销登记），且三件套 `:show-close="false"` +
 *    `:close-on-press-escape="false"` + `:close-on-click-modal="false"` 一个都不能少。
 * 2. **反查**：任何 `<el-dialog>` 只要正文里出现一次性凭据的展示容器
 *    （`token-reveal` / `reveal-row`），就必须已被登记——新增一处忘了登记会被抓红，
 *    登记表因此不会随页面演进而变成"永久放行"。
 * 3. **合成双向**：缺任一件必须报；三件齐全不得误报（防止判据写成恒真）。
 *
 * ## 已知局限（写在代码里，不当豁免用）
 *
 * 判据只看对话框属性，不看"这个框里显示的到底是不是一次性凭据"——那需要语义理解。
 * 反查靠 `token-reveal`/`reveal-row` 这两个展示容器类名，新写的展示容器若另起类名，
 * 反查会失明，此时**登记制**仍是主判据（新对话框必须手工登记，否则第 1 条不覆盖它）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, splitTagAttrs, vueTemplateRegion } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 登记：一次性凭据展示对话框（文件 → 标题文案键，仅用于定位与自证） */
const ONE_TIME_SECRET_DIALOGS: Record<string, string> = {
  'views/system/user/profile/patToken.vue': 'pat.token.title',
  'views/system/oauth/client/index.vue': 'sso.secret.title'
}

/** 三件套：缺任一条，× 或 Esc 就能把唯一一份明文关掉 */
const REQUIRED_ATTRS = [':show-close="false"', ':close-on-press-escape="false"', ':close-on-click-modal="false"']

/** 一次性凭据的展示容器类名（反查用） */
const SECRET_BODY_MARKERS = ['token-reveal', 'reveal-row']

export interface SecretDialogBlock {
  /** 开始标签原文 */
  openTag: string
  /** 对话框正文（不含嵌套子对话框的剔重；本判据只需命中展示容器，嵌套无影响） */
  body: string
}

/** 取 `<` 起、跨过引号内的 `>` 到属性区收尾 */
function openTagOf(text: string, at: number): string {
  let i = at
  while (i < text.length) {
    const c = text[i]
    if (c === '"' || c === "'") {
      const q = c
      i++
      while (i < text.length && text[i] !== q) i++
    } else if (c === '>') {
      return text.slice(at, i + 1)
    }
    i++
  }
  return text.slice(at)
}

/** 按深度配对切出所有 `<el-dialog>` 块（嵌套也不截断外层） */
export function dialogBlocksOf(code: string): SecretDialogBlock[] {
  const out: SecretDialogBlock[] = []
  const stack: { openTag: string; start: number }[] = []
  const re = /<el-dialog(?=[\s>/])|<\/el-dialog>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    if (m[0].startsWith('</')) {
      const top = stack.pop()
      if (!top) continue
      out.push({ openTag: top.openTag, body: code.slice(top.start, m.index) })
    } else {
      stack.push({ openTag: openTagOf(code, m.index), start: m.index })
    }
  }
  // 未闭合：照常参与判定（结构坏掉时宁可判红，不静默放过）
  while (stack.length) {
    const top = stack.pop()
    if (top) out.push({ openTag: top.openTag, body: code.slice(top.start) })
  }
  return out
}

/** 开始标签上缺失的必需属性（返回缺失的那些，便于报错时点名） */
export function missingSecretAttrs(openTag: string): string[] {
  const attrs = splitTagAttrs(
    openTag
      .replace(/^<el-dialog/, '')
      .replace(/\/?>$/, '')
      .trim()
  )
  const present = new Set(attrs.map((a) => `${a.name}="${a.value}"`))
  return REQUIRED_ATTRS.filter((req) => !present.has(req))
}

/** 对话标题里声明的 i18n 键（`t('a.b')` / `t("a.b")`），取不到返回 null */
export function titleKeyOf(openTag: string): string | null {
  const m = /:title="\s*t\(\s*['"]([\w.]+)['"]\s*\)\s*"/.exec(openTag)
  return m ? m[1] : null
}

function scanFile(
  rel: string,
  raw: string
): { found: SecretDialogBlock[]; violations: string[]; unregistered: string[] } {
  const region = vueTemplateRegion(raw)
  if (!region) return { found: [], violations: [], unregistered: [] }
  const blocks = dialogBlocksOf(region.code)
  const wanted = new Set(
    Object.entries(ONE_TIME_SECRET_DIALOGS)
      .filter(([f]) => f === rel)
      .map(([, k]) => k)
  )
  const found = blocks.filter((b) => {
    const key = titleKeyOf(b.openTag)
    return key !== null && wanted.has(key)
  })
  const violations = found.flatMap((b) =>
    missingSecretAttrs(b.openTag).map((attr) => `${rel} 的一次性凭据对话框缺 ${attr}`)
  )
  // 反查：出现一次性凭据展示容器却没被登记 ⇒ 新站点漏登记（登记表不得变成永久放行）
  const unregistered = blocks
    .filter((b) => SECRET_BODY_MARKERS.some((mark) => b.body.includes(mark)))
    .filter((b) => !found.includes(b))
    .map((b) => `${rel} 含一次性凭据展示容器但未登记（title=${titleKeyOf(b.openTag) ?? '无'}）`)
  return { found, violations, unregistered }
}

function scanAll(): { vueFiles: number; found: Record<string, number>; violations: string[]; unregistered: string[] } {
  const files = collectByExt(VUE_ROOT, 'src', '.vue')
  const found: Record<string, number> = {}
  const violations: string[] = []
  const unregistered: string[] = []
  for (const f of files) {
    const rel = f.replace(/^src\//, '')
    const r = scanFile(rel, readFileSync(resolve(VUE_ROOT, f), 'utf8'))
    if (r.found.length) found[rel] = r.found.length
    violations.push(...r.violations)
    unregistered.push(...r.unregistered)
  }
  return { vueFiles: files.length, found, violations, unregistered }
}

describe('oneTimeSecret 守卫：一次性凭据对话框必须封死 × / Esc / 遮罩', () => {
  it('真实树：登记项全部命中，且三个关闭通道全封', () => {
    const { vueFiles, found, violations, unregistered } = scanAll()
    expect(vueFiles).toBeGreaterThanOrEqual(180)
    // 登记必须仍在真实树命中（对话框被删/改名后要撤销登记，否则这条闸会慢慢空转）
    for (const [file, key] of Object.entries(ONE_TIME_SECRET_DIALOGS)) {
      expect(found[file], `${file} 未命中一次性凭据对话框（title=${key}）——已删除则撤销登记`).toBeGreaterThanOrEqual(1)
    }
    expect(unregistered, `含一次性凭据展示容器但未登记的对话框：\n${unregistered.join('\n')}`).toEqual([])
    expect(
      violations,
      `一次性凭据可被 × / Esc / 遮罩关掉（唯一一份明文将永久丢失）：\n${violations.join('\n')}`
    ).toEqual([])
  })

  it('合成双向：缺任一件必报、三件齐不得误报、标题键必须能定位', () => {
    const mk = (attrs: string): string =>
      `<template><el-dialog v-model="a" :title="t('pat.token.title')" ${attrs}>` +
      '<div class="token-reveal"><code>xx</code></div></el-dialog></template>'
    const compliant = mk(REQUIRED_ATTRS.join(' '))
    const r1 = scanFile('views/system/user/profile/patToken.vue', compliant)
    expect(r1.found, '合规形状必须能被定位').toHaveLength(1)
    expect(r1.violations, '三件套齐全不得误报').toEqual([])

    // 只封遮罩（改造前的真实形状）⇒ 必须报 × 与 Esc 两件
    const onlyModal = mk(':close-on-click-modal="false"')
    const r2 = scanFile('views/system/user/profile/patToken.vue', onlyModal)
    expect(r2.violations).toHaveLength(2)
    expect(r2.violations.join('\n')).toContain('show-close')
    expect(r2.violations.join('\n')).toContain('close-on-press-escape')

    // 一个都不封 ⇒ 三件全报
    const bare = mk('')
    expect(scanFile('views/system/user/profile/patToken.vue', bare).violations).toHaveLength(3)

    // 反查：类名命中但标题键不同 ⇒ 判"未登记"
    const other = `<template><el-dialog v-model="a" :title="t('other.title')"><div class="reveal-row" /></el-dialog></template>`
    const r3 = scanFile('views/system/oauth/client/index.vue', other)
    expect(r3.unregistered).toHaveLength(1)
    expect(r3.unregistered[0]).toContain('未登记')
  })
})
