/**
 * 静态守卫：文案工厂的回调注入形态 `createXxx((key) => t(key))` 不得在 setup 期立即求值（b210 P2）。
 *
 * ## 立案取证（i18n 冻结第四族，与 b206/b208/b209 的边界）
 *
 * b206 扫 `*Rules` 的 `message: t(`、b208 扫选项数组的 `label: t(`、b209 扫普通对象/工厂实参的
 * 裸 `t(`——三把守卫采集面全是 `.vue`，且判据只认 `xxx: t(` 属性形态。表单构建器右面板
 * （`tool/build/RightPanel.vue` + `rightPanelOptions.ts`）把文案下放到 `.ts` **纯工厂**，调用点写
 * `createDateTypeOptions((key) => t(key))`：工厂在 setup 期立即执行，`t(key)` 求值成普通字符串快照，
 * 无 locale 响应式依赖。`setLanguage` 只改 locale、`AppMain` keep-alive key=`route.path` 不重挂载
 * ⇒ 切语言后「日期类型/组件分组」选项文案与周格式串 `'YYYY 第 ww 周'` 永久停在旧语言，
 * 且周格式串被写进生成的表单配置（用户可见 + 数据污染）。
 *
 * 主审对照实验（vue-i18n 真实运行）：切 en-US 后冻结快照仍为 `日(date)`/`YYYY 第 ww 周`，
 * 惰性写法给出 `Date (date)`/`YYYY Week ww`。全树 `(key)=>t(key)` 形态恰好 4 处，全在 RightPanel。
 *
 * ## 判定口径
 * - 采集面：递归 `src` 的 `.vue` + `.ts`（三守卫此前只扫 .vue，这是本族逃逸的结构性原因）；
 * - 抹白所有执行体（复用 i18nSetupMessage.guard 的 stripExecutableBodies 单源）——`computed(() =>
 *   createXxx((key)=>t(key)))` 的整个调用在 computed 体内，每次重算跟随 locale，不算缺陷；
 * - 残留的 `create\w+\(\s*\(\s*\w+\s*\)\s*=>\s*t\s*\(` 即违规（工厂名 + 回调注入 t 的立即求值）。
 *
 * 明确豁免：纯工厂**定义**（`export function createXxx(t: (key)=>string)` 是类型标注，非调用形态，不匹配）；
 * 工厂体内 `t('key')` 在惰性回调里，调用时才求值，安全。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scriptSetupRegion } from './e2eSuiteScanKit'
import { stripExecutableBodies } from './i18nSetupMessage.guard.test'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = join(VUE_ROOT, 'src')
const EXCLUDED = new Set(['node_modules', '_tmp', 'dist', 'target'])

export interface FrozenFactoryCall {
  rel: string
  factory: string
  line: number
}

/** .vue 只取 script setup（模板里的 t() 由 vue-i18n 追踪）；.ts 全文。
 *  b391-1：改走引号感知提取——naive `[^>]*` 正则会被 generic 属性值里的 `>` 掐断
 *  （首个泛型组件 StepTable 落地当轮实锤），四守卫收敛到 scriptSetupRegion 单点。 */
function sourceView(rel: string, src: string): string {
  if (!rel.endsWith('.vue')) return src
  return scriptSetupRegion(src) ?? ''
}

// 注释掩码：把行注释与块注释标记替换成等长空格（字符串内的注释符不当注释），保行号对齐。
// b210 自曝：守卫注释里写的工厂调用示例、业务新增的同类说明注释都会被判据当成真代码，
// 必须先在无注释视图上跑（同 gate 侧 js_comment 单源的纪律）。
function maskComments(src: string): string {
  const out = src.split('')
  let i = 0
  let quote: string | null = null
  while (i < src.length) {
    const c = src[i]
    const next = src[i + 1]
    if (quote) {
      // 字符串内容也抹白（保长度）——`'createXxx((key)=>t(key))'` 这类文案不得被当真代码。
      // 保留两端引号与换行，转义字符整对跳过。
      if (c === '\\') {
        i += 2
        continue
      }
      if (c === quote) quote = null
      else if (c !== '\n') out[i] = ' '
      i++
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      i++
      continue
    }
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') {
        out[i] = ' '
        i++
      }
      continue
    }
    if (c === '/' && next === '*') {
      out[i] = out[i + 1] = ' '
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] !== '\n') out[i] = ' '
        i++
      }
      if (i < src.length) {
        out[i] = out[i + 1] = ' '
        i += 2
      }
      continue
    }
    i++
  }
  return out.join('')
}

/** 纯函数：源文件 → setup 期冻结的工厂回调调用站点。合成夹具与真树共用同一入口。 */
export function scanFrozenFactoryCalls(rel: string, src: string): FrozenFactoryCall[] {
  const out: FrozenFactoryCall[] = []
  const script = stripExecutableBodies(maskComments(sourceView(rel, src)))
  const re = /\b(create\w+)\s*\(\s*\(\s*\w+\s*\)\s*=>\s*t\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(script))) {
    const line = script.slice(0, m.index).split('\n').length
    out.push({ rel, factory: m[1], line })
  }
  return out
}

function collectSources(dir: string, base: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (EXCLUDED.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...collectSources(full, base))
    else if (name.endsWith('.ts') || name.endsWith('.vue')) out.push(relative(base, full).replace(/\\/g, '/'))
  }
  return out
}

const sourceFiles = collectSources(SCAN_DIR, VUE_ROOT)

describe('i18n 静态守卫 · 文案工厂回调注入不得在 setup 期冻结（b210 P2）', () => {
  const entries = sourceFiles.map((rel) => ({ rel, src: readFileSync(join(VUE_ROOT, rel), 'utf8') }))

  it('采集面自证：面由事实派生（递归 src 的 .vue+.ts），含跨 .ts 工厂调用点', () => {
    expect(sourceFiles.length, 'src 下 .vue+.ts 数量（体量下限，腰斩即红）').toBeGreaterThanOrEqual(800)
    expect(sourceFiles.some((f) => f.endsWith('.ts'))).toBe(true)
    expect(sourceFiles.some((f) => f.endsWith('.vue'))).toBe(true)
  })

  it('真树：不得有 setup 期立即求值的 createXxx((key)=>t(key))', () => {
    const violations = entries.flatMap((e) => scanFrozenFactoryCalls(e.rel, e.src))
    const report = violations.map((v) => `${v.rel}:${v.line} ${v.factory}`)
    expect(report, `冻结的工厂回调文案：\n${report.join('\n')}`).toEqual([])
  })

  it('合成坏形状：立即求值的工厂回调注入必须被抓', () => {
    const bad = [
      { rel: 'x.vue', src: `<script setup>const opts = createOptions((key) => t(key))</script>` },
      { rel: 'x.ts', src: `const fmt = createFormat((k) => t(k))` }
    ]
    for (const b of bad) {
      expect(scanFrozenFactoryCalls(b.rel, b.src).length, `应抓：${b.rel}`).toBeGreaterThan(0)
    }
  })

  it('合成好形状：computed 包裹 / 纯工厂定义 / 工厂体内的惰性 t() 不得误报', () => {
    const good = [
      `<script setup>const opts = computed(() => createOptions((key) => t(key)))</script>`,
      `export function createOptions(t: (key: string) => string) { return [{ label: t('k') }] }`,
      `<script setup>function f() { const opts = createOptions((key) => t(key)); return opts }</script>`
    ]
    for (const src of good) {
      expect(scanFrozenFactoryCalls('good.ts', src), `不应报：${src}`).toEqual([])
    }
  })

  it('注释里的形态不得误报（b210 自曝固化：守卫说明与业务说明注释都含 createXxx((key)=>t(key))）', () => {
    const withComments = [
      `// 例：createOptions((key) => t(key)) 在 setup 期会冻结\nconst ok = computed(() => createOptions((key) => t(key)))`,
      `/* createOptions((key) => t(key)) */\nconst fmt = computed(() => createFormat((k) => t(k)))`,
      `<script setup>const c = 'createOptions((key) => t(key))' 字符串内也不是代码</script>`
    ]
    for (const src of withComments) {
      expect(scanFrozenFactoryCalls('comments.ts', src), `注释/字符串形态不应报：${src}`).toEqual([])
    }
  })

  it('刀口活性：每个真树源文件注入违规必被抓（防止扫描器被改钝）', () => {
    for (const e of entries) {
      // .vue 注入 script setup 内（模板段不计）；.ts 注入文件**开头**——末尾可能处于未闭合的
      // 模板串/注释状态（词法状态机边界），开头第一个 token 一定是代码，避免活性测试自身假红。
      const planted = e.rel.endsWith('.vue')
        ? e.src.replace(/<\/script>/, `\nconst planted = createProbe((key) => t(key))\n</script>`)
        : `const planted = createProbe((key) => t(key))\n` + e.src
      if (!planted.includes('createProbe')) continue
      expect(scanFrozenFactoryCalls(e.rel, planted).length, `注入后应抓：${e.rel}`).toBeGreaterThan(0)
    }
  })
})
