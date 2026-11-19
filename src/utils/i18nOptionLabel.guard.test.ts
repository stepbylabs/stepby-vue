/**
 * 静态守卫：下拉/DictTag 选项数组的 label 不得在 setup 期被冻结（b208 P2）。
 *
 * ## 立案取证
 *
 * b206 已修表单校验规则的 `message: t()` 冻结（`i18nRuleMessage.guard`），但普通选项数组
 * `const xxxOptions = [{ label: t('k') }]` 是同一根因的另一族：`t('k')` 在 setup 期求值为
 * **普通字符串快照**，数组也不是 computed；`setLanguage` 只改 `i18n.global.locale.value`，
 * 而 `AppMain` 的 keep-alive key 是 `route.path`（不含 locale）⇒ 页面不重挂载 ⇒
 * 切语言后表头/表单 label 跟随新语言，这些选项的 label 却永久停在旧语言（同屏中英混杂）。
 *
 * b208 实测 6 个文件 7 处中招：message/channel、message/log(2)、message/template、
 * monitor/operlog(exportColumns)、tool/build/CodeTypeDialog、system/dict/data。
 * 同仓多页已用正确写法 `computed(() => [{ label: t('k') }])`（alert/report/observability/
 * DataScopeDialog）——computed 每次重算 `t()` 天然跟随 locale，证明是遗漏而非设计。
 *
 * ## 判定口径
 *
 * 扫 `<script setup>` 块里**立即求值**的选项数组声明：
 *   `(const|let|var) <名字含 Options/Columns 或任意名> = [ ... ]`
 *   或 `= ref([...])` / `reactive([...])` / `ref<Type>([...])`（大小写不敏感）。
 *   数组体内出现 `label: t(` 即违规。
 *
 * 不算缺陷（明确豁免，避免一刀切误报）：
 * - `computed(() => [...])` / `computed<T>(() => [...])`：每次重算 `t()`，跟随 locale；
 * - 函数体内声明的局部数组（在打开对话框/事件回调里构造，每次都重算）；
 * - template 里的 `t('k')`（vue-i18n 直接追踪，天然响应）；
 * - 名字含 Rules 的容器（由 i18nRuleMessage.guard 覆盖，本守卫不重复）。
 *
 * b208 同类横向检索：本守卫与 i18nRuleMessage.guard 是同一根因的两族（选项 label vs
 * 规则 message），判据按"容器名 + label 键"锚定，互不重叠、互不误报。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = join(VUE_ROOT, 'src')
const EXCLUDED = new Set(['node_modules', '_tmp', 'dist', 'target'])

export interface FrozenOptionLabel {
  rel: string
  varName: string
  count: number
}

/** script setup 块内容（没有则空串）——只在 setup 顶层判据，template 里的 t() 不扫。 */
function setupScript(src: string): string {
  const m = src.match(/<script[^>]*\bsetup\b[^>]*>([\s\S]*?)<\/script>/)
  return m ? m[1] : ''
}

/** 把 `computed(...)` 整体（含嵌套括号）替换为等长空白——其内部 `t()` 每次重算跟随 locale，
 *  其中的局部数组声明不得当冻结缺陷（b208 workbench shortcuts 误报实证）。 */
function blankComputedBodies(script: string): string {
  const out = script.split('')
  const re = /\bcomputed\s*(?:<[^>]*>)?\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(script))) {
    const open = script.indexOf('(', m.index + m[0].length - 1)
    if (open < 0) continue
    let depth = 0
    let end = -1
    for (let i = open; i < script.length; i++) {
      if (script[i] === '(') depth++
      else if (script[i] === ')') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end > open) for (let i = m.index; i <= end; i++) out[i] = ' '
  }
  return out.join('')
}

/** 纯函数：一个 .vue 源文件 → setup 期冻结 label 的选项数组站点。合成夹具与真树共用同一入口。 */
export function scanFrozenOptionLabels(rel: string, src: string): FrozenOptionLabel[] {
  const out: FrozenOptionLabel[] = []
  // 先抹掉 computed 体（含其中的局部数组），再扫顶层声明；保字符串长度使行号仍对齐。
  const script = blankComputedBodies(setupScript(src))
  // 顶层声明：行首（允许缩进）const/let/var 名 = [ 或 = ref(<T>)([ 或 reactive([。
  // 排除 `= computed(`（computed 每次重算 t()）。用负向先行断言挡在等号之后。
  const decl =
    /(?:^|\n)[ \t]*(?:const|let|var)\s+(\w+)\s*(?::[^=;\n]+)?=\s*(?!computed\s*\()(?:(?:ref|reactive|shallowRef)\s*(?:<[^>]*>)?\s*\(\s*)?\[/g
  let m: RegExpExecArray | null
  while ((m = decl.exec(script))) {
    const varName = m[1]
    // 名字含 Rules 的由 i18nRuleMessage.guard 覆盖，避免重复
    if (/[Rr]ules/.test(varName)) continue
    const bracketPos = script.indexOf('[', m.index + m[0].length - 1)
    if (bracketPos < 0) continue
    let depth = 0
    let end = -1
    for (let i = bracketPos; i < script.length; i++) {
      if (script[i] === '[') depth++
      else if (script[i] === ']') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const body = end > bracketPos ? script.slice(bracketPos, end) : ''
    const count = (body.match(/label:\s*t\s*\(/g) || []).length
    if (count) out.push({ rel, varName, count })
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

describe('i18n 静态守卫 · 选项数组 label 不得在 setup 期被冻结（b208 P2）', () => {
  const entries = vueFiles.map((rel) => ({ rel, src: readFileSync(join(VUE_ROOT, rel), 'utf8') }))

  it('采集面自证：面由事实派生（递归 src 的 .vue），体量足够', () => {
    expect(vueFiles.length, 'src 下 .vue 数量（体量下限，腰斩即红）').toBeGreaterThanOrEqual(190)
    expect(vueFiles.every((f) => f.endsWith('.vue'))).toBe(true)
  })

  it('真树：setup 顶层静态选项数组不得有冻结的 label: t(...)', () => {
    const violations = entries.flatMap((e) => scanFrozenOptionLabels(e.rel, e.src))
    const report = violations.map((v) => `${v.rel} ${v.varName} ×${v.count}`)
    expect(report, `冻结的 i18n 选项 label：\n${report.join('\n')}`).toEqual([])
  })

  it('合成坏形状：普通数组 / ref / reactive / 带类型 ref 的 label: t(...) 必须被抓', () => {
    const bad = [
      "<script setup>const opts = [{ label: t('a'), value: 1 }]</script>",
      "<script setup>const opts = ref([{ label: t('a'), value: 1 }])</script>",
      "<script setup>const opts = reactive([{ label: t('a') }])</script>",
      "<script setup>const opts = ref<Opt[]>([{ label: t('a') }])</script>"
    ]
    for (const src of bad) {
      expect(scanFrozenOptionLabels('synthetic/bad.vue', src).length, src).toBe(1)
    }
  })

  it('合成好形状：computed / 函数内 / template / Rules 容器不得误报', () => {
    const good = [
      "<script setup>const opts = computed(() => [{ label: t('a'), value: 1 }])</script>",
      "<script setup>const opts = computed<Opt[]>(() => [{ label: t('a') }])</script>",
      // 函数体内的局部数组（每次调用重算）
      "<script setup>function f() { const opts = [{ label: t('a') }]; return opts }</script>",
      // computed 回调体内的局部数组（b208 workbench shortcuts 形态，每次重算跟随 locale）
      "<script setup>const shortcuts = computed(() => {\n  const list = [{ label: t('a') }]\n  return list\n})</script>",
      // Rules 容器由 i18nRuleMessage.guard 覆盖，本守卫不重复
      "<script setup>const optsRules = [{ label: t('a') }]</script>",
      // template 里的 t() 由 vue-i18n 直接追踪
      "<template><span>{{ t('a') }}</span></template>"
    ]
    for (const src of good) {
      expect(scanFrozenOptionLabels('synthetic/good.vue', src).length, src).toBe(0)
    }
  })

  it('刀口活性：每个被测文件注入一条冻结选项违规，必须被抓', () => {
    let caught = 0
    for (const e of entries) {
      const script = setupScript(e.src)
      const planted = script
        ? e.src.replace(/<\/script>/, "\nconst plantedOptions = [{ label: t('probe') }]\n</script>")
        : e.src + "\n<script setup>const plantedOptions = [{ label: t('probe') }]</script>"
      if (scanFrozenOptionLabels(e.rel, planted).some((v) => v.varName === 'plantedOptions')) caught++
    }
    expect(caught, '每条合成违规都必须被命中（括号平衡/脚本提取失效时这一条会红）').toBe(entries.length)
  })
})
