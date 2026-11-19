/**
 * 静态守卫：表单校验规则的 i18n 消息不得在 setup 期被冻结（b206 P2-1）。
 *
 * ## 立案取证
 *
 * `const { t } = useI18n()` 后写 `const rules = { field: [{ message: t('k') }] }`——
 * `t('k')` 在 setup 期求值为**普通字符串快照**，不携带 locale 响应式依赖；普通对象
 * `rules` 也不是 computed。语言切换链（`LangSelect → setLanguage → writeLocale`）只改
 * `i18n.global.locale.value`，而 `AppMain` 的 keep-alive key 是 `route.path`，与语言无关
 * ⇒ 页面不重挂载 ⇒ 校验提示永久停在切换前的语言（用户可见的中英混杂）。
 *
 * b206 实测 9 个页面 24 处中招（个人资料/改密/代码类型/树节点/建表/IP位置/流程提交
 * + 同类横向检索补出的代码生成基本信息/代码生成信息两页 9 处）。
 * 同仓两种正确写法证明是遗漏而非设计：
 * - `message: () => t('k')`（tenant 3 页）——async-validator 在每次校验时调用函数，跟随最新 locale；
 * - `const rules = computed(() => ({...}))`（login/role/oauth 等 9 页）——整个规则对象响应式。
 *
 * ## 判定口径
 *
 * 扫描在 setup 期**立即求值 t()** 的规则容器：`(const|let|var) xxxRules = { ... }`、
 * `= ref({...})` / `reactive({...})` / `shallowRef({...})`（大小写不敏感）。
 * 容器体内出现 `message: t(` 即违规——要求改成 `message: () => t(` 或把整个规则对象改为 computed。
 *
 * 不算缺陷（明确豁免，避免一刀切误报）：
 * - `const rules = computed(() => ({...}))`：规则对象响应式，`t()` 每次重算都跟随 locale；
 * - `message: () => t('k')` / `message: () => someFn(t('k'))`：惰性函数，校验时才求值；
 * - `message: t('a') + t('b')` 只要还在 computed 对象内同样安全（本判据不进入 computed 体）；
 * - validator 回调里的 `t('k')`：每次校验执行，天然惰性（本判据只认 `message:` 键）。
 *
 * b206 同类横向检索补强：`ref({...})` / `reactive({...})` / `shallowRef({...})` 包裹的普通对象
 * **同样在 setup 期冻结**——ref/reactive 只让对象本身响应式，不会重算已经求值的 `t('k')` 字符串。
 * 首版判据只认 `= {` 直接声明，把 `ref({ message: t() })` 误列为"豁免"，真实树里
 * `basicInfoForm.vue`(4)/`genInfoForm.vue`(5) 共 9 处同缺陷逃逸。现统一覆盖三种包裹（排除
 * computed，因 computed 每次重算 `t()` 天然跟随 locale），并同步把该形状加入合成坏用例。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import i18n, { setLanguage } from '@/i18n'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = join(VUE_ROOT, 'src')
const EXCLUDED = new Set(['node_modules', '_tmp', 'dist', 'target'])

/** 规则容器（按**名字**锚定，不枚举声明语法）：
 *  ① 具名绑定 `(const|let|var) xxxRules[: Type] = {` / `= ref({` / `reactive({` / `shallowRef({`；
 *  ② 对象属性 `xxxRules: {`（`const data = reactive({ ..., rules: {...} })` 嵌套形态）。
 *
 * b206 三度补强：前两版靠枚举赋值形状（`= {`、`ref(`…）逐次漏掉 `reactive({ rules: … })`
 * 嵌套（46 处）与 `const x: FormRules = {` 类型标注（7 处）。改为按**容器名**锚定后，
 * 声明语法怎么变都逃不掉，唯一豁免是 `computed(...)`（它每次重算 `t()`，天然跟随 locale，
 * 且形态是 `= computed(` 而非 `= {`，本正则不匹配）。`ElNotification({ message: t() })`
 * 等非规则容器名字不含 Rules ⇒ 不误报（现网 53 处真阳性、0 误报）。 */
const PLAIN_RULES_DECL =
  /\b(?:const|let|var)\s+(\w*[Rr]ules\w*)\s*(?::[^=;\n]+)?=\s*(?:(?:ref|reactive|shallowRef)\s*\(\s*)?\{|\b(\w*[Rr]ules\w*)\s*:\s*\{/g

export interface FrozenRuleMessage {
  rel: string
  ruleName: string
  count: number
}

/** 纯函数：一个 .vue 源文件 → 冻结的 i18n 校验消息站点。合成夹具与真树共用同一入口。 */
export function scanFrozenRuleMessages(rel: string, src: string): FrozenRuleMessage[] {
  const out: FrozenRuleMessage[] = []
  PLAIN_RULES_DECL.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = PLAIN_RULES_DECL.exec(src))) {
    const start = m.index + m[0].length - 1 // 指向 '{'
    let depth = 0
    let end = -1
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const body = end > start ? src.slice(start, end) : ''
    const count = (body.match(/message:\s*t\s*\(/g) || []).length
    if (count) out.push({ rel, ruleName: m[1] ?? m[2], count })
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

describe('i18n 静态守卫 · 表单校验消息不得在 setup 期被冻结（b206 P2-1）', () => {
  const entries = vueFiles.map((rel) => ({ rel, src: readFileSync(join(VUE_ROOT, rel), 'utf8') }))

  afterEach(() => {
    i18n.global.locale.value = 'zh-CN'
    localStorage.clear()
  })

  it('采集面自证：面由事实派生（递归 src 的 .vue），体量足够', () => {
    expect(vueFiles.length, 'src 下 .vue 数量（体量下限，腰斩即红）').toBeGreaterThanOrEqual(190)
    expect(vueFiles.every((f) => f.endsWith('.vue'))).toBe(true)
  })

  it('真树：规则容器（含 ref/reactive/shallowRef 包裹）里不得有冻结的 message: t(...)', () => {
    const violations = entries.flatMap((e) => scanFrozenRuleMessages(e.rel, e.src))
    const report = violations.map((v) => `${v.rel} ${v.ruleName} ×${v.count}`)
    expect(report, `冻结的 i18n 校验消息：\n${report.join('\n')}`).toEqual([])
  })

  it('合成坏形状：普通对象/ref/reactive/shallowRef + message: t(...) 必须被抓', () => {
    const bad = [
      "const rules = {\n  name: [{ required: true, message: t('a') }]\n}",
      "const submitRules = {\n  title: [{ message: t('flow.title'), trigger: 'blur' }]\n}",
      "const configRules = {\n  src: [{ required: true, message: t('x') }]\n}",
      // b206 同类：ref/reactive/shallowRef 包裹的普通对象同样在 setup 期冻结
      "const rules = ref({ name: [{ message: t('a') }] })",
      "const rules = reactive({ name: [{ message: t('a') }] })",
      "let configRules = shallowRef({ src: [{ message: t('x') }] })",
      // b206 三度补强：reactive 宿主内的 `rules: {...}` 嵌套（46 处同形态）
      "const data = reactive({ form: {}, rules: { name: [{ message: t('a') }] } })",
      // b206 三度补强：`const x: FormRules = {...}` 类型标注（7 处同形态）
      "const verifyRules: FormRules = { code: [{ message: t('a') }] }"
    ]
    for (const src of bad) {
      expect(scanFrozenRuleMessages('synthetic/bad.vue', src).length, src).toBe(1)
    }
    const good = [
      "const rules = computed(() => ({\n  name: [{ message: t('a') }]\n}))",
      "const rules = computed<FormRules>(() => ({\n  name: [{ message: t('a') }]\n}))",
      "const rules = {\n  name: [{ message: () => t('a') }]\n}",
      // ref/reactive 包裹但用惰性函数式 message ⇒ 校验时才求值，跟随最新 locale
      "const rules = ref({ name: [{ message: () => t('a') }] })",
      "const rules = reactive({ name: [{ message: () => t('a') }] })",
      "const rules = {\n  name: [{ validator: (r,v,cb) => cb(new Error(t('a'))) }]\n}",
      // 非规则容器（名字不含 Rules）的 message: t() 不误报（真树 ElNotification 形态）
      "ElNotification({ title: t('a'), message: t('b'), type: 'success' })"
    ]
    for (const src of good) {
      expect(scanFrozenRuleMessages('synthetic/good.vue', src).length, src).toBe(0)
    }
  })

  it('刀口活性：每个被测文件注入一条冻结消息违规，必须被抓（掩码/括号平衡不坏）', () => {
    let caught = 0
    for (const e of entries) {
      const planted = e.src + "\nconst plantedRules = { x: [{ message: t('probe') }] }\n"
      if (scanFrozenRuleMessages(e.rel, planted).some((v) => v.ruleName === 'plantedRules')) caught++
    }
    expect(caught, '每条合成违规都必须被命中（括号平衡读取失效时这一条会红）').toBe(entries.length)
  })

  it('运行时行为：函数式 message 随语言切换、setup 期冻结字符串不随（修复正确性硬证据）', async () => {
    const t = (k: string) => i18n.global.t(k)
    i18n.global.locale.value = 'zh-CN'
    // 模拟 b206 修复前的写法：setup 期求值一次，之后语言切换不再重算
    const frozenMessage = t('common.search')
    // 模拟修复后的写法：每次校验调用，跟随最新 locale
    const lazyMessage = () => t('common.search')
    const zhFrozen = frozenMessage
    const zhLazy = lazyMessage()
    await setLanguage('en-US')
    expect(frozenMessage, '冻结写法：语言切换后仍是旧值（正是 bug 根因）').toBe(zhFrozen)
    expect(lazyMessage(), '函数式写法：语言切换后必须给出新语言文案').not.toBe(zhLazy)
    expect(lazyMessage(), '新语言文案必须是真实的英文译文').toBe('Search')
  })
})
