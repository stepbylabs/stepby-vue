/**
 * 静态守卫：setup 期立即求值的容器里不得有裸 `t()` 文案快照（b209 P2 · i18n 第三族）。
 *
 * ## 立案取证（与 b206 / b208 的边界）
 *
 * b206 修了 `*Rules` 容器的 `message: t()`（`i18nRuleMessage.guard`），b208 修了选项数组的
 * `label: t()`（`i18nOptionLabel.guard`）。但同为 setup 期冻结的两族长期漏网：
 * 1. 普通对象容器：`const sampleVars = { userName: t('k'), content: t('k2') }`（消息模板预览）；
 * 2. 规则工厂实参：`recipientRule(enabled, { empty: t('k'), invalid: ... })`（两处订阅页）。
 *
 * `t('k')` 在 setup 期求值为**普通字符串快照**，不带 locale 响应式依赖。`setLanguage` 只改
 * `i18n.global.locale.value`，而 `AppMain` 的 keep-alive key 是 `route.path`（不含 locale）
 * ⇒ 切语言后页面不重挂载 ⇒ 预览示例值 / 空收件人校验提示永久停在旧语言（用户可见）。
 *
 * b209 实测真树 3 处中招：message/template(sampleVars)、report/sub + SubReportSection
 * (recipientRule empty)。已修为 `computed(() => ({...}))` 与函数式 `empty: () => t()`。
 *
 * ## 判定口径（判据按"函数外的立即求值容器 + 裸 t() 属性值"锚定）
 *
 * 先在 setup 脚本上抹白所有**执行体**（computed / function / 箭头函数体），这些每次调用/重算
 * 都重新读 locale，天然跟随；再扫两类残留的立即求值容器：
 * - A 顶层对象 `const X [: T] = { key: t(...) }`；
 * - B 规则工厂实参 `recipientRule(... { empty: t(...) })`。
 *
 * 明确豁免（避免一刀切误报）：
 * - `label: t(` / `message: t(` 由 b208/b206 两个守卫分别覆盖，本守卫不重复；
 * - 函数体内（含 `=> {...}`、`function f(){}`、computed 体）的局部对象——每次重算；
 * - template 里的 `t('k')`（vue-i18n 直接追踪）；
 * - 抹白保留长度，行号仍对齐（实测报告可定位）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scriptSetupRegion } from './e2eSuiteScanKit'
import i18n, { setLanguage } from '@/i18n'
import { recipientRule } from './emailRecipients'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = join(VUE_ROOT, 'src')
const EXCLUDED = new Set(['node_modules', '_tmp', 'dist', 'target'])

export interface FrozenMessage {
  rel: string
  site: string
  kind: 'object' | 'factory'
  keys: string[]
}

function setupScript(src: string): string {
  // b391-1：改走引号感知提取（generic 属性值里的 `>` 会掐断 naive 正则，四守卫收敛单点）。
  return scriptSetupRegion(src) ?? ''
}

function blankSpan(out: string[], s: string, start: number, end: number): void {
  for (let i = start; i <= Math.min(end, s.length - 1); i++) out[i] = ' '
}

/** 抹白 regex 匹配起点处的括号配对体（computed(...) / ()=>(...)）。 */
function blankCallBodies(s: string, re: RegExp): string {
  const out = s.split('')
  for (const m of s.matchAll(re)) {
    const open = s.indexOf('(', m.index + m[0].length - 1)
    if (open < 0) continue
    let depth = 0
    let end = -1
    for (let i = open; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end > open) blankSpan(out, s, m.index, end)
  }
  return out.join('')
}

/** 抹白 regex 匹配起点处的花括号配对体（function f(){...} / => {...}）。 */
function blankBraceBodies(s: string, re: RegExp): string {
  const out = s.split('')
  for (const m of s.matchAll(re)) {
    const br = s.indexOf('{', m.index + m[0].length - 1)
    if (br < 0) continue
    let depth = 0
    let end = -1
    for (let i = br; i < s.length; i++) {
      if (s[i] === '{') depth++
      else if (s[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end > br) blankSpan(out, s, m.index, end)
  }
  return out.join('')
}

/** b237：抹白「**无参数**箭头函数体是直接函数调用」的形态 `() => t(...)`。
 *
 *  现有 `=>\s*\{` 只抹花括号体、`() =>\s*\(` 只抹括号包裹的表达式体（`() => ({...})`），
 *  漏了第三种同样**每次调用都重算 locale**的形态：空参数箭头 + 直接函数调用，尤其带换行的
 *  `message: () =>\n  t('k', { field: t('f') })`（rules 里 `lengthRange` 的嵌套参数文案，
 *  b232 引入）。漏抹 ⇒ 调用参数对象里的 `field: t('f')` 被本守卫当成 setup 期顶层冻结对象
 *  误报（假红，两个 i18n 守卫共用本单源同时中招）。
 *
 *  判据：必须 **`()` 空参数** `=>` `IDENT(` 起，抹到该调用闭合括号。带参数箭头 `(key) => t(key)`
 *  是 i18nFactoryTranslation 守卫要抓的**冻结坏形状**，绝不能抹——这是第一版只写 `=>\s*IDENT(`
 *  时踩的回归（上传后那把守卫的合成坏形状与刀口活性同时转红）。`key: t(...)` 真冻结前面是 `:`
 *  而非 `=>`，也不会命中。
 */
function blankArrowCallBodies(s: string): string {
  const out = s.split('')
  const re = /\(\s*\)\s*=>\s*[A-Za-z_$][\w$]*\s*\(/g
  for (const m of s.matchAll(re)) {
    const open = s.indexOf('(', m.index + m[0].length - 1)
    if (open < 0) continue
    let depth = 0
    let end = -1
    for (let i = open; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end > open) blankSpan(out, s, m.index, end)
  }
  return out.join('')
}

/** b210：导出为同族守卫的抹白单源——所有"执行体每次重算跟随 locale"的判据共用同一把刀，
 *  避免两处各写一份正则导致口径漂移（AGENTS ㉘ 单一事实源）。 */
export function stripExecutableBodies(script: string): string {
  let s = blankCallBodies(script, /\bcomputed\s*(?:<[^>]*>)?\s*\(/g)
  s = blankBraceBodies(s, /\b(?:async\s+)?function\s+\w*\s*\([^)]*\)\s*(?::[^{]+)?/g)
  s = blankBraceBodies(s, /=>\s*\{/g)
  s = blankCallBodies(s, /\(\s*\)\s*=>\s*\(/g)
  s = blankArrowCallBodies(s)
  return s
}

/** 纯函数：一个 .vue 源文件 → setup 期冻结文案站点。合成夹具与真树共用同一入口。 */
export function scanFrozenSetupMessages(rel: string, src: string): FrozenMessage[] {
  const out: FrozenMessage[] = []
  const s = stripExecutableBodies(setupScript(src))
  const skip = (k: string) => k === 'label' || k === 'message'
  // A 顶层对象 const X [: T] = { key: t(...) }
  for (const m of s.matchAll(/(?:^|\n)[ \t]*(?:const|let|var)\s+(\w+)\s*(?::[^=;\n]+)?=\s*\{/g)) {
    const br = s.indexOf('{', m.index + m[0].length - 1)
    if (br < 0) continue
    let depth = 0
    let end = -1
    for (let i = br; i < s.length; i++) {
      if (s[i] === '{') depth++
      else if (s[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end <= br) continue
    const keys = [...s.slice(br, end).matchAll(/\b(\w+):\s*t\s*\(/g)].map((x) => x[1]).filter((k) => !skip(k))
    if (keys.length) out.push({ rel, site: m[1], kind: 'object', keys })
  }
  // B 规则工厂实参 recipientRule(... { empty: t(...) })
  for (const m of s.matchAll(/recipientRule\s*\(/g)) {
    const open = s.indexOf('(', m.index + m[0].length - 1)
    if (open < 0) continue
    let depth = 0
    let end = -1
    for (let i = open; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end <= open) continue
    const keys = [...s.slice(open, end).matchAll(/\b(empty|invalid):\s*t\s*\(/g)].map((x) => x[1])
    if (keys.length) out.push({ rel, site: 'recipientRule', kind: 'factory', keys })
  }
  return out
}

function collectVue(dir: string, base: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (EXCLUDED.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...collectVue(full, base))
    else if (name.endsWith('.vue')) out.push(relative(base, full).replace(/\\/g, '/'))
  }
  return out
}

const vueFiles = collectVue(SCAN_DIR, VUE_ROOT)

describe('i18n 静态守卫 · setup 期立即求值容器不得有冻结的 t()（b209 P2）', () => {
  const entries = vueFiles.map((rel) => ({ rel, src: readFileSync(join(VUE_ROOT, rel), 'utf8') }))

  it('采集面自证：面由事实派生（递归 src 的 .vue），体量足够', () => {
    expect(vueFiles.length, 'src 下 .vue 数量（体量下限，腰斩即红）').toBeGreaterThanOrEqual(190)
    expect(vueFiles.every((f) => f.endsWith('.vue'))).toBe(true)
  })

  it('真树：setup 顶层容器不得有冻结的裸 t() 文案', () => {
    const violations = entries.flatMap((e) => scanFrozenSetupMessages(e.rel, e.src))
    const report = violations.map((v) => `${v.rel} ${v.site}[${v.kind}] ${v.keys.join(',')}`)
    expect(report, `冻结的 setup 期文案：\n${report.join('\n')}`).toEqual([])
  })

  it('合成坏形状：普通对象 / recipientRule 实参的裸 t() 必须被抓', () => {
    const bad = [
      { rel: 'bad-object.vue', src: `<script setup>const vars = { name: t('k'), age: t('k2') }</script>` },
      {
        rel: 'bad-factory.vue',
        src: `<script setup>const rules = { email: recipientRule(() => true, { empty: t('k'), invalid: (b) => t('i') }) }</script>`
      }
    ]
    for (const b of bad) {
      expect(scanFrozenSetupMessages(b.rel, b.src).length, `应抓：${b.rel}`).toBeGreaterThan(0)
    }
  })

  it('合成好形状：computed / 函数体内 / label / message 不得误报', () => {
    const good = [
      `<script setup>const vars = computed(() => ({ name: t('k') }))</script>`,
      `<script setup>function f() { const vars = { name: t('k') }; return vars }</script>`,
      `<script setup>const opts = [{ label: t('k') }]</script>`,
      `<script setup>const rules = { name: [{ message: t('k') }] }</script>`,
      `<script setup>const rules = { email: recipientRule(() => true, { empty: () => t('k'), invalid: (b) => t('i') }) }</script>`,
      // b237：箭头体是直接函数调用（含换行 + 嵌套 t 参数对象）——每次校验重算，不是冻结。
      // 真树对应 userInfo.vue 的 `message: () =>\n t('lengthRange', { field: t('nickName') })`。
      `<script setup>const rules = { nick: [{ message: () =>\n    t('range', { field: t('nickName'), min: 2 }) }] }</script>`,
      `<script setup>const rules = { nick: [{ message: () => t('range', { field: t('nickName') }) }] }</script>`
    ]
    for (const src of good) {
      expect(scanFrozenSetupMessages('good.vue', src), `不应报：${src}`).toEqual([])
    }
  })

  it('刀口活性：每个真树 .vue 注入违规必被抓（防止扫描器被改钝）', () => {
    for (const e of entries) {
      const planted = e.src.replace(/<\/script>/, `\nconst plantedVars = { probe: t('probe') }\n</script>`)
      if (!planted.includes('plantedVars')) continue // 无 script 块的文件跳过
      expect(scanFrozenSetupMessages(e.rel, planted).length, `注入后应抓：${e.rel}`).toBeGreaterThan(0)
    }
  })

  it('运行时证据：recipientRule 的函数式 empty 切语言后返回新文案（string 快照则不会）', async () => {
    const emptyText = (): string => i18n.global.t('report.sub.validate.emailRequired')
    const rule = recipientRule(() => true, { empty: () => emptyText(), invalid: (b) => b.join(',') })
    const readErr = (): string | undefined => {
      let msg: string | undefined
      ;(rule.validator as (r: unknown, v: unknown, cb: (e?: Error) => void) => void)(undefined, ' ', (e?: Error) => {
        msg = e?.message
      })
      return msg
    }
    i18n.global.locale.value = 'zh-CN'
    const zh = readErr()
    await setLanguage('en-US')
    const en = readErr()
    expect(zh, '中文提示非空').toBeTruthy()
    expect(en, '英文提示非空').toBeTruthy()
    expect(en, '切语言后函数式 empty 必须返回新文案（快照则相等）').not.toBe(zh)
    await setLanguage('zh-CN')
  })
})
