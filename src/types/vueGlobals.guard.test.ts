/**
 * 静态守卫：vue 的**类型注册面必须与运行时注册同源**，且任何脚本（非模块）文件都不得用
 * `declare module '<有真实类型的包>'` 遮蔽那份类型（b151）。
 *
 * ## 立的案（本批实测，不是推测）
 *
 * `src/types/global.d.ts` 是一个**脚本**（没有顶层 `import`/`export`）。它里面那句为了
 * `proxy: any` 而写的 `declare module 'vue' { … }`，在 TS 的语义里不是"增强"而是**环境模块声明**：
 * 它不合并，而是**整块顶替**真实 `vue` 模块。于是从 Initial commit 起
 * `ref()` / `Ref<T>` / pinia store 的 state 全是 `any`，门禁里的 `vuetsc` 对 Vue 类型面
 * 一条都看不见——把那句话删掉后，同一条命令实测报出 **1885** 条错误。
 *
 * 同一把尺子量到的是整族，而不只是 `vue` 一个名字：本批把 `src/**` 里所有
 * `declare module` 逐个交给 **TypeScript 自己的模块解析器**判"这个说明符到底有没有真实类型可遮蔽"，
 * 于是 `fuse.js`（7.5.0 起自带 `dist/fuse.d.ts`）与 `vue-cropper`（自带 `lib/typings/index.d.ts`）
 * 也被同样遮蔽着。删掉这两份手抄桩后实测错误数 **810 → 802**，且减少全部集中在两个消费者文件
 * （`HeaderSearch` 2→1、`userAvatar` 8→2）——**手抄的窄桩不是"少检查"，是把真实契约换成假的**：
 * 桩里 `search(): T[]` 与 `DefineComponent`（零 props）都少于库的实际形状。
 *
 * ## 判据形状
 *
 * 1. **遮蔽锁**：脚本文件里 `declare module '<spec>'`，且 `<spec>` 被 TS 解析到 `.d.ts/.d.mts/.d.cts`
 *    ⇒ 违规。方向取"由解析给"而不是"由名字清单给"：`js-cookie` / `nprogress` / `file-saver` /
 *    `sortablejs` 这些**库里根本没有类型**的包，环境声明是唯一合法的来路，把它们一起禁掉就是砍能力；
 *    通配（`*.vue`）与 Vite 查询后缀（`@element-plus/icons-vue?catalog`）同理不参与。
 * 2. **注册面同源锁**：`GlobalComponents` / `GlobalDirectives` / `ComponentCustomProperties` 的成员名
 *    必须与**运行时注册站点**逐名相等——图标名取自 `svgicon.ts` 的 `elementIcons`（真实导出由
 *    `elementIcons.guard.test.ts` 钉），指令名取自 `app.directive('x', …)` 的调用点，
 *    全局属性名取自 `app.config.globalProperties.x =` 的赋值点。两份清单必然漂（㉘），所以只许派生。
 *    多余项按"该撤下"报（未命中的豁免必须报撤销，与 b85 那张表同一取向）。
 *
 * ## 已知局限（按实登记，不当成干净）
 *
 * `ComponentCustomProps` 那份 DOM 透传名单**不由运行时派生**（它描述的是"哪些属性允许落到根元素上"，
 * 运行时没有对应注册表），其名单逐条来自本轮 `vue-tsc` 的 TS2353 实测计数，本守卫只钉住"它必须是模块
 * 且这块声明还在"；而 kebab-case 的全局组件标签（`<pagination>` / `<dict-tag>`）在 `strictTemplates`
 * 下**不产生任何诊断**（Volar 把带连字符的标签当潜在原生元素放行）——那是一处类型面的既有盲区，
 * 主仓 `main.ts` 的 11 个 `app.component(...)` 因此没有可判的对应物，台账 b151 按实登记为局限。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { elementIcons } from '@/components/SvgIcon/svgicon'
import { collectByExt, muteComments } from '@/utils/e2eSuiteScanKit'

// 本文件位于 src/types/ ⇒ 上溯两级就是 Vue 仓根（锚点由脚本位置反推，不依赖启动目录，前言 ⑫）
const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = resolve(VUE_ROOT, 'src')
const TS_OPTS: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ESNext,
  strict: true
}
const TS_HOST = ts.createCompilerHost(TS_OPTS)
/** 判定用的"假导入方"：说明符是裸包名，与具体目录无关，取仓内一个稳定位置即可 */
const RESOLVE_FROM = resolve(SRC, '__resolver__.ts')

/**  fixtures 里的声明文本一律运行时拼接：本守卫自己就在采集面所在的仓里，
 * 把 `declare module 'vue'` 整串写进源码（哪怕是字符串）都会在面被放宽的那一刻变成真站点。 */
function j(...parts: string[]): string {
  return parts.join('')
}
const DECLARE_MODULE = j('declare ', 'module')

/** 顶层 `import` / `export` ⇒ 该文件是模块，`declare module` 在其中是**增强**而非遮蔽 */
function isModuleFile(masked: string): boolean {
  return /^(?:import|export)\b/m.test(masked)
}

/** 说明符是否解析到"真实的类型声明"（只有这种才会被环境声明顶替） */
function resolvesToDeclaredTypes(spec: string): boolean {
  if (spec.includes('*') || spec.includes('?')) return false
  const r = ts.resolveModuleName(spec, RESOLVE_FROM, TS_OPTS, TS_HOST)
  const file = r.resolvedModule?.resolvedFileName ?? ''
  return /\.d\.(ts|mts|cts)$/.test(file)
}

interface DeclSite {
  file: string
  line: number
  spec: string
  isModule: boolean
}

/** 采集面：`src/**` 的全部 `.ts`（含 `.d.ts`），**不含** `*.test.ts`——测试文件不出包，
 * 里面出现的合成文本不得被当成生产声明站点（否则本守卫会抓到自己的夹具，那是判据的洞不是产品的洞）。 */
function declarationSites(): DeclSite[] {
  const files = collectByExt(VUE_ROOT, 'src', '.ts').filter((rel) => !rel.endsWith('.test.ts'))
  const out: DeclSite[] = []
  for (const rel of files) {
    const raw = readFileSync(resolve(VUE_ROOT, rel), 'utf-8')
    const masked = muteComments(raw)
    const isModule = isModuleFile(masked)
    const re = new RegExp(`^\\s*${DECLARE_MODULE}\\s*'([^']+)'`, 'gm')
    let m: RegExpExecArray | null
    while ((m = re.exec(masked)) !== null) {
      const line = masked.slice(0, m.index).split('\n').length
      out.push({ file: rel, line, spec: m[1], isModule })
    }
  }
  return out
}

/** 取 `interface <name> { … }` 的花括号配平区间（同一文件里有多个同名接口时取第一个） */
function interfaceBody(src: string, name: string): string {
  const head = `interface ${name} {`
  const i = src.indexOf(head)
  expect(i, `vue-globals.d.ts 必须包含 interface ${name}`).toBeGreaterThan(-1)
  let depth = 0
  let k = i + head.length - 1
  for (; k < src.length; k++) {
    if (src[k] === '{') depth++
    else if (src[k] === '}') {
      depth--
      if (depth === 0) break
    }
  }
  return src.slice(i + head.length, k)
}

/** 接口成员名集合：跳过注释行，取每行行首标识符或引号键（`'aria-label'?:` ⇒ `aria-label`） */
function memberNames(body: string): string[] {
  const out: string[] = []
  for (const line of body.split('\n')) {
    const s = line.trim()
    if (!s || s.startsWith('*') || s.startsWith('//') || s.startsWith('/*')) continue
    const m = /^'([^']+)'|^([A-Za-z_$][\w$]*)/.exec(s)
    if (m) out.push(m[1] ?? m[2])
  }
  return out
}

/** 运行时注册站点：`app.directive('x', …)` / `app.config.globalProperties.x =` */
function codeOf(rel: string): string {
  return muteComments(readFileSync(resolve(VUE_ROOT, rel), 'utf-8'))
}

function runtimeDirectiveNames(): string[] {
  const src = codeOf('src/directive/index.ts')
  return [...src.matchAll(/app\.directive\(\s*'([^']+)'/g)].map((m) => m[1])
}

function runtimeGlobalPropertyNames(): string[] {
  const names = new Set<string>()
  for (const rel of ['src/main.ts', 'src/plugins/index.ts']) {
    for (const m of codeOf(rel).matchAll(/app\.config\.globalProperties\.([A-Za-z_$][\w$]*)\s*=/g)) {
      names.add(m[1])
    }
  }
  return [...names].sort()
}

/**
 * 不属于本仓注册站点、但确实由第三方插件注册的名字 ⇒ 必须逐条带理由 + **锚点仍要命中**。
 * `@vueuse/motion` 的 `MotionPlugin` 在 `main.ts` 里 `app.use(...)`，运行时确实产出 `v-motion`；
 * 有人摘掉那行 `app.use` 时锚点失效，本条登记即报撤销（"豁免必须仍命中"）。
 */
const EXTERNAL_DIRECTIVES: Record<string, { needleFile: string; needle: string; why: string }> = {
  vMotion: {
    needleFile: 'src/main.ts',
    needle: j('app.use(', 'MotionPlugin', ')'),
    why: '由 @vueuse/motion 的 MotionPlugin 注册（本仓不持有 app.directive 语句），main.ts 的 app.use 是锚点'
  }
}

/** 把 `app.directive('hasRole')` 这类注册名折算成模板类型层的键（Vue 用 `v` + PascalCase） */
function typeKeyForDirective(name: string): string {
  return 'v' + name.charAt(0).toUpperCase() + name.slice(1)
}

describe('vue 类型注册面守卫（b151）', () => {
  const sites = declarationSites()

  it('采集面自证：三份已知声明文件都必须在面里，且面不得塌到个位数', () => {
    const files = new Set(sites.map((s) => s.file))
    expect(sites.length, '`declare module` 站点数低于下限 ⇒ 扫描器坏了，不得读成"没有遮蔽"').toBeGreaterThanOrEqual(8)
    for (const f of ['src/types/global.d.ts', 'src/types/vue-globals.d.ts', 'src/shims-vue.d.ts']) {
      expect(files.has(f), `${f} 必须出现在采集面里`).toBe(true)
    }
  })

  it('遮蔽锁：脚本文件不得 declare module 一个解析得到类型的包（真实树 0 处）', () => {
    const bad = sites.filter((s) => !s.isModule && resolvesToDeclaredTypes(s.spec))
    expect(
      bad.map((s) => `${s.file}:${s.line} declare module '${s.spec}'`),
      '环境模块声明会**整块顶替**真实类型（b151 实测：`declare module "vue"` 让 vuetsc 失明，' +
        '删掉后报出 1885 条）；要么把文件改成模块（加顶层 export {}），要么删掉这份手抄桩'
    ).toEqual([])
  })

  it('遮蔽锁合成违规：脚本 + declare module <typed> 必须被抓（vue 与自带类型的第三方各一条）', () => {
    const cases: [string, string][] = [
      ['vue', j("declare module '", 'vue', "' { const x: number }")],
      ['fuse.js', j("declare module '", 'fuse.js', "' { const y: number }")]
    ]
    for (const [spec, text] of cases) {
      const masked = muteComments(text)
      const isModule = isModuleFile(masked)
      expect(isModule, `${spec}：这段文本必须被判为脚本`).toBe(false)
      expect(resolvesToDeclaredTypes(spec), `${spec}：必须有真实类型可遮蔽，否则夹具不成立`).toBe(true)
    }
  })

  it('遮蔽锁合规反例：增强(模块文件)／通配／无类型包／查询后缀 都不得报', () => {
    const moduleAugment = j("import 'vue'\nexport {}\ndeclare module 'vue' { interface Foo {} }")
    expect(isModuleFile(muteComments(moduleAugment)), '有顶层 export ⇒ 是增强').toBe(true)
    const cases = [
      j("declare module '", '*.vue', "' { const c: number }"),
      j("declare module '", 'js-cookie', "' { const c: number }"),
      j("declare module '", '@element-plus/icons-vue?catalog', "' { const c: number }")
    ]
    for (const text of cases) {
      const spec = /'([^']+)'/.exec(muteComments(text))![1]
      expect(resolvesToDeclaredTypes(spec), `${spec}：不得被当成"有真实类型可遮蔽"`).toBe(false)
    }
  })

  it('注释行里的 declare module 不算站点（掩码必须承重）', () => {
    const commented = `// ${DECLARE_MODULE} 'vue' {\n/* ${DECLARE_MODULE} 'vue' */`
    expect(muteComments(commented).includes(DECLARE_MODULE), '注释必须被掩掉，否则本守卫会抓到自己').toBe(false)
    // 反证：同样这行去掉注释符号后必须留着（掩码不得把代码也吃掉）
    const live = `${DECLARE_MODULE} 'vue' {`
    expect(muteComments(live).includes(DECLARE_MODULE), '代码里的声明必须可见').toBe(true)
  })

  it('三份 vue 增强文件必须是模块（写在脚本里就是遮蔽）', () => {
    for (const rel of ['src/types/vue-globals.d.ts', 'src/shims-vue.d.ts', 'src/types/components.d.ts']) {
      const s = sites.find((x) => x.file === rel)
      expect(s, `${rel} 必须仍带 declare module（增强点消失了本条应红，而不是静默通过）`).toBeDefined()
      expect(s!.isModule, `${rel} 必须是模块：脚本里的 declare module 会整块顶替 vue 类型`).toBe(true)
    }
  })

  it('global.d.ts 里不得再出现被遮蔽的 vue 声明（本批事故的定点回归锁）', () => {
    const raw = readFileSync(resolve(VUE_ROOT, 'src/types/global.d.ts'), 'utf-8')
    const masked = muteComments(raw)
    expect(masked.includes(j("declare module 'vue'")), 'global.d.ts 重新引入这句 ⇒ vuetsc 再次失明').toBe(false)
  })

  it('GlobalComponents 与 svgicon.ts 的 elementIcons 逐名相等（两份清单必漂）', () => {
    const src = readFileSync(resolve(VUE_ROOT, 'src/types/vue-globals.d.ts'), 'utf-8')
    const declared = new Set(memberNames(interfaceBody(src, 'GlobalComponents')))
    const runtime = new Set(Object.keys(elementIcons))
    const missing = [...runtime].filter((n) => !declared.has(n))
    const extra = [...declared].filter((n) => !runtime.has(n))
    expect(missing, '运行时注册了但类型层不知道 ⇒ strictTemplates 报假"未注册组件"').toEqual([])
    expect(extra, '类型层声明了但运行时没注册 ⇒ 这条声明没有生效路径（写了没接线＝没写）').toEqual([])
    expect(runtime.size, '图标登记表不得塌成空集').toBeGreaterThanOrEqual(50)
  })

  it('GlobalDirectives 与 app.directive(...) 注册站点同源，多余项必须带仍命中的锚点', () => {
    const src = readFileSync(resolve(VUE_ROOT, 'src/types/vue-globals.d.ts'), 'utf-8')
    const declared = new Set(memberNames(interfaceBody(src, 'GlobalDirectives')))
    const runtime = runtimeDirectiveNames().map(typeKeyForDirective)
    expect(runtime.length, '指令注册站点数低于下限 ⇒ 采集面坏了').toBeGreaterThanOrEqual(4)
    expect(
      runtime.filter((n) => !declared.has(n)),
      '运行时注册了但类型层不知道'
    ).toEqual([])
    for (const n of [...declared].filter((x) => !runtime.includes(x))) {
      const ext = EXTERNAL_DIRECTIVES[n]
      expect(ext, `${n}：类型层声明了却既非本仓注册站点、也未登记理由`).toBeDefined()
      expect(codeOf(ext.needleFile).includes(ext.needle), `${n}：登记的锚点已失效（${ext.why}）⇒ 撤下这条声明`).toBe(
        true
      )
    }
  })

  it('ComponentCustomProperties 与 globalProperties 赋值站点集合相等', () => {
    const src = readFileSync(resolve(VUE_ROOT, 'src/types/vue-globals.d.ts'), 'utf-8')
    const declared = new Set(memberNames(interfaceBody(src, 'ComponentCustomProperties')))
    const runtime = runtimeGlobalPropertyNames()
    expect(runtime.length, 'globalProperties 注册站点数低于下限 ⇒ 采集面坏了').toBeGreaterThanOrEqual(2)
    expect([...declared].sort(), '类型层与运行时注册必须逐名相同').toEqual(runtime)
  })

  it('四个注册面接口都必须在册（少一块就少一片类型可见面）', () => {
    const src = readFileSync(resolve(VUE_ROOT, 'src/types/vue-globals.d.ts'), 'utf-8')
    for (const name of ['GlobalDirectives', 'ComponentCustomProperties', 'ComponentCustomProps', 'GlobalComponents']) {
      expect(src.includes(`interface ${name} {`), `${name} 必须存在`).toBe(true)
    }
  })
})

/**
 * b151：vuedraggable 的**转发项必须在调用点由 `SortableOptions` 给类型**（遮蔽删除后的补偿锁）。
 *
 * 立的案是本批自己踩的一次"手抄清单漏站点"：删掉 `global.d.ts` 里那份
 * `declare module 'vuedraggable'` 时，改动名单抄的是那份注释里写的"实测 10 处"，
 * 而 `RightPanel.vue` 的 `:animation` 根本不在名单里——是 vue-tsc 复跑报出来才发现的。
 * 所以这一锁的三个集合**全部由事实派生**，一个都不抄：
 * ① 库自带的 props ← 解析 `node_modules/vuedraggable/src/vuedraggable.d.ts` 的 AST；
 * ② 消费者文件 ← 全 `src` 下 import 了 vuedraggable 的 `.vue`；
 * ③ 标签上的属性 ← 按**引号状态**扫 `<draggable` 开标签（值里就有 `>`，
 *   用 `[^>]*` 会把开标签截断，AGENTS ㉞④ 那条同族教训）。
 *
 * 判红方向：库未声明、又不在 `v-bind` 对象里的属性 ⇒ 违规（它件件真实生效，但类型层看不见，
 * 于是"拖拽选项写错名字"这件事只会静默失效，不会报错）。
 */
describe('vuedraggable 转发项补偿锁（b151）', () => {
  const VUE_BUILTINS = new Set([
    'class',
    'style',
    'ref',
    'key',
    'id',
    'v-bind',
    'v-if',
    'v-else',
    'v-show',
    'v-for',
    'v-model',
    'v-slot'
  ])

  /** ① 库声明的 props：由 d.ts 的 AST 给，不抄名单 */
  function libraryDeclaredProps(): string[] {
    const rel = 'node_modules/vuedraggable/src/vuedraggable.d.ts'
    const abs = resolve(VUE_ROOT, rel)
    const text = readFileSync(abs, 'utf-8') // 读不到直接抛：判据源缺失必须响亮失败（前言 ②）
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true)
    let found: string[] = []
    const walk = (node: ts.Node): void => {
      const args = (node as ts.Node & { typeArguments?: ts.NodeArray<ts.TypeNode> }).typeArguments
      if (!found.length && args?.length && /DefineComponent\s*</.test(node.getText(sf).slice(0, 60))) {
        const first = args[0]
        if (ts.isTypeLiteralNode(first)) {
          found = first.members.map((m) => (m.name ? m.name.getText(sf) : '')).filter(Boolean)
        }
      }
      ts.forEachChild(node, walk)
    }
    walk(sf)
    expect(
      found.length,
      '解析不到 vuedraggable 的 props 字面量 ⇒ 库的 d.ts 形状变了，本锁要跟着改'
    ).toBeGreaterThanOrEqual(7)
    // 正控：找到的必须是那一块 props，而不是 DefineComponent 的其它类型参数
    for (const must of ['list', 'modelValue', 'itemKey', 'componentData']) {
      expect(found, `解析结果缺 ${must} ⇒ 取错了类型参数`).toContain(must)
    }
    return found
  }

  /** camelCase ↔ kebab-case 都算同一个属性名（模板写 `item-key`，d.ts 写 `itemKey`） */
  const sameName = (a: string, b: string) => a === b || a.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`) === b

  /** ③ 按引号状态取 `<draggable` 开标签的属性名序列（值里的 `>` 不得截断标签） */
  function draggableTagAttrs(src: string): string[][] {
    const tags: string[][] = []
    const token = '<draggable'
    let from = 0
    for (;;) {
      const start = src.indexOf(token, from)
      if (start < 0) return tags
      // 只认真标签：`<draggable-item` 是另一个组件（构建器的递归项）
      const next = src[start + token.length]
      from = start + token.length
      if (next && !/[\s/>]/.test(next)) continue
      let i = start + token.length
      let quote = ''
      let body = ''
      for (; i < src.length; i++) {
        const c = src[i]
        if (quote) {
          if (c === quote) quote = ''
          body += c
          continue
        }
        if (c === '"' || c === "'" || c === '`') {
          quote = c
          body += c
          continue
        }
        if (c === '>') break
        body += c
      }
      tags.push(attributeNames(body))
    }
  }

  /**
   * 属性名 = 一轮里"名字"那一段（到空白或 `=` 为止），随后必须把 `=` 与它的值**整段吃掉**。
   *
   * 这不是风格问题：第一版只前进到 `=` 就交给下一轮，而下一轮的"跳空白"对 `=` 不生效、
   * 取名又在 `=` 处立刻 break 产出空名 ⇒ `i` 原地不动，**每个带值的属性都会把这条循环钉死**
   * （实测整只守卫挂满 200s 被 timeout 杀掉，报的是 `Worker exited unexpectedly`，
   * 看起来像环境崩溃，其实是判据自己的死循环）。现在每一轮都至少消耗一个字符。
   */
  function attributeNames(body: string): string[] {
    const out: string[] = []
    let i = 0
    const ws = () => {
      while (i < body.length && /\s/.test(body[i])) i++
    }
    ws()
    while (i < body.length) {
      let name = ''
      while (i < body.length && !/[\s=]/.test(body[i])) {
        name += body[i]
        i++
      }
      if (name) out.push(name.replace(/^[:@#]/, ''))
      ws()
      if (body[i] !== '=') continue
      i++ // 吃掉 '='
      ws()
      const q = body[i]
      if (q === '"' || q === "'" || q === '`') {
        i++
        while (i < body.length && body[i] !== q) i++
        i++ // 吃掉闭合引号；未闭合时由这一句把 i 推到串尾，同样保证前进
      } else {
        while (i < body.length && !/\s/.test(body[i])) i++
      }
      ws()
    }
    return out
  }

  /** 违规判定：既不是库声明的 props，也不是 Vue 内置指令，又没被 v-bind 对象带走 */
  function forwardAttrViolations(libProps: string[], attrs: string[]): string[] {
    return attrs.filter((a) => {
      const bare = a.startsWith('v-bind') ? '' : a
      if (!bare) return false
      if (VUE_BUILTINS.has(bare.replace(/^:/, ''))) return false
      return !libProps.some((p) => sameName(p, bare.replace(/^:/, '')))
    })
  }

  const libProps = libraryDeclaredProps()

  /** ② 消费者集合由 import 事实派生（抄名单 = 下一次漏站点的原因，本批实测踩过） */
  function consumers(): string[] {
    return collectByExt(VUE_ROOT, 'src', '.vue').filter((rel) =>
      readFileSync(resolve(VUE_ROOT, rel), 'utf-8').includes(j("from 'vuedrag", "gable'"))
    )
  }

  it('真实树 0 违规：每个 <draggable> 的非库属性都必须走带 SortableOptions 类型的 v-bind', () => {
    const list = consumers()
    expect(
      list.length,
      'vuedraggable 消费者少于 4 个 ⇒ import 形状变了，采集面塌了（扫不到 ≠ 干净）'
    ).toBeGreaterThanOrEqual(4)
    const bad: string[] = []
    for (const rel of list) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf-8')
      for (const attrs of draggableTagAttrs(src)) {
        for (const a of forwardAttrViolations(libProps, attrs)) bad.push(`${rel} ⇒ ${a}`)
      }
    }
    expect(bad, '这些属性经 $attrs 转发给 Sortable.create()，写错名字只会静默失效 ⇒ 必须由 v-bind 对象带类型').toEqual(
      []
    )
  })

  it('接线反查：每个消费者都必须真的 import 了 SortableOptions（锁的是通道，不是巧合）', () => {
    for (const rel of consumers()) {
      const src = muteComments(readFileSync(resolve(VUE_ROOT, rel), 'utf-8'))
      expect(src.includes('SortableOptions'), `${rel} 用了 vuedraggable 却没有 SortableOptions 类型来源`).toBe(true)
    }
  })

  it('合成违规：裸写 :animation / group / handle / @end 必须逐条点名', () => {
    const attrs = attributeNames(' :list="rows" :animation="340" group="g" handle=".h" @end="onEnd" item-key="k"')
    const v = forwardAttrViolations(libProps, attrs)
    expect(v).toContain('animation')
    expect(v).toContain('group')
    expect(v).toContain('handle')
    expect(v).toContain('end')
    // 库声明的 props 与 Vue 内置都不得误报（否则下一句就有人给判据加豁免）
    for (const ok of ['list', 'item-key', 'class', 'v-bind', 'v-model', 'component-data']) {
      expect(v, `${ok} 是合法写法，不得报`).not.toContain(ok)
    }
  })

  it('合成违规：合规形状必须 0 报（防判据退化成"永远报"）', () => {
    const attrs = attributeNames(' v-bind="opt" :list="rows" item-key="k" class="board" tag="div" ref="r"')
    expect(forwardAttrViolations(libProps, attrs)).toEqual([])
  })

  it('开标签扫描器：属性值里的 `>` 不得把标签截断（值里带比较运算的写法必须整条读完）', () => {
    const src = '<draggable v-bind="a" :list="rows.filter((r) => r.n > 1)" handle=".h"></draggable>'
    const tags = draggableTagAttrs(src)
    expect(tags.length, '开标签必须被读到').toBe(1)
    // 截断的话 `handle` 会掉到标签外（那就是漏报），所以它必须在名序列里；
    // 恰为这三个也同时作证"值里的文本没有被当成新属性"。
    expect(tags[0], '属性名序列必须恰为这三个 ⇒ 既没截断也没把值内容读成属性').toEqual(['v-bind', 'list', 'handle'])
  })

  /** 取名的循环必须**每轮都前进**——第一版在 `=` 处原地打转，整只守卫挂死 200s（见上面注释） */
  it('属性名取值器：带值/裸值/未闭合引号/前导等号四种形状都必须终止并给出名字', () => {
    expect(attributeNames(' :list="rows" handle=".h"')).toEqual(['list', 'handle'])
    expect(attributeNames(' :list=rows sort')).toEqual(['list', 'sort'])
    expect(attributeNames(' list="unclosed')).toEqual(['list']) // 未闭合引号吞掉余文，但**必须终止**
    expect(attributeNames(' =')).toEqual([]) // 光棍等号：既不能产出名字，也不能原地打转
    expect(attributeNames(' =42 list="k"')).toEqual(['list'])
    expect(attributeNames('')).toEqual([])
  })
})
