/**
 * 静态守卫：**能被缓存的页面，其视图必须自己声明组件名**（b152，收台账 b151 N-151-D）。
 *
 * ## 立案
 *
 * `<keep-alive :include>` 比的是**组件的 `name`**，而 `cachedViews` 由
 * `viewKeepAliveName()` 从 `matched` 的**组件**上取这个名字；取不到就 `return`
 * （`store/modules/tagsView.ts::addCachedView`）⇒ 这一页**结构性永不缓存**，
 * 用户离开再回来整页重载，界面上没有任何提示。
 *
 * 动态（菜单）路由有补名通道：`permission.ts` 在 `loadView` 调用点用
 * `withKeepAliveName(loader(), route.name)` 把名字写回组件。
 * **常量路由不经过那条通道**（`src/router/index.ts` 顶层那批 `component: () => import(...)`），
 * 所以它们的身份只能来自 SFC 自己的声明。本批实测：Layout/ParentView 区间内 **9** 枚叶子，
 * 8 枚已声明（`Index` / `Profile` / `AuthRole` / `AuthUser` / `Data` / `JobLog` /
 * `ServerMonitor` / `GenEdit`），唯一没有的 `redirect/index.vue` 是过渡壳页。
 * **今天零缺陷，但没有任何锁判它**——新增一枚 Layout 内的常量路由而忘了写名字，
 * 症状与 b151 那个"从 Initial commit 起就没生效的缓存旋钮"同一族：页面看起来一切正常。
 *
 * ## 判据（三条，方向各异）
 *
 * ① **缺失即红**：Layout/ParentView 区间内的动态 import 叶子，其视图必须能取到组件名；
 *    豁免必须逐条带理由，且**本轮没再命中就要撤销**（永久豁免等于把判据关掉）。
 * ② **重名即红**：组件名是缓存的键，两页同名会共享同一份缓存实例，
 *    关掉其中一个页签会带走另一个的缓存（`delCachedView` 按名移除）。
 * ③ **面自证**：区间解析取到的叶子数低于下限 ⇒ 抛错（"扫不到"与"干净"必须可区分）。
 *
 * 采集面**由事实派生**而不是手抄文件名清单：`component: Layout|ParentView` 的对象区间
 * 用花括号配平取，`children: [...]` 用方括号配平取（区间终点不得复用"声明后第一个花括号"
 * ——那会命中形参的类型注解，AGENTS 前言 ㉞/68(j) 同一课），区间外的顶层路由
 * （`/login` / `/404` 等）**一律不判**：它们不在 `<keep-alive>` 之下，
 * 给它们补名字反而是 b151 §1 反对的"凑一个键"。
 *
 * 刀口只落在**掩码后的代码**上：`src/router/index.ts` 的文件注释里就写着
 * `name:'router-name'` 这个形状（第 20 行），不掩码则判据恒真（㉓）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { muteNonCode } from '@/utils/e2eSuiteScanKit'

const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 叶子数下限：本轮实测 9，取 8 —— 低于它说明区间解析坏了，而不是页面变少了 */
export const MIN_CACHEABLE_LEAVES = 8
/** 带名视图文件下限：本轮实测 80，取 60 —— 掩码/正则形状变了要响亮失败 */
export const MIN_NAMED_VIEWS = 60

/** 壳页：路由存在但页面本身没有"离开再回来"的语义，缓存它没有意义 */
export const NAMELESS_VIEWS_ALLOWED: Record<string, string> = {
  '@/views/redirect/index.vue':
    '/redirect/:path(.*) 是刷新/重开的中转页：进入即 router.replace 到目标路由，页面从不驻留，缓存它等于缓存一次跳转'
}

export interface CacheLeaf {
  /** import 的模块说明符原值，如 `@/views/index.vue` */
  spec: string
  /** 该行在 router 源码里的真实行号（掩码等长 ⇒ 可直接用于原文） */
  line: number
}

function matchBracket(text: string, openIndex: number, open: string, close: string): number {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === open) depth++
    else if (text[i] === close) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function lineOf(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index; i++) if (text[i] === '\n') line++
  return line
}

/**
 * 取**壳层区间内**的动态 import 叶子：`component: Layout` / `component: ParentView`
 * 所在对象 → 其 `children: [...]` 区间 → 区间内每个 `component: () => import('X')`。
 */
export function cacheableLeaves(routerSource: string): CacheLeaf[] {
  const code = muteNonCode(routerSource, { keepStrings: true })
  const out: CacheLeaf[] = []
  const seen = new Set<string>()
  for (const m of code.matchAll(/component:\s*(Layout|ParentView)\s*,/g)) {
    const objStart = code.lastIndexOf('{', m.index)
    const objEnd = objStart < 0 ? -1 : matchBracket(code, objStart, '{', '}')
    if (objEnd < 0) continue
    const seg = code.slice(objStart, objEnd + 1)
    const chKey = seg.search(/children\s*:/)
    if (chKey < 0) continue
    const arrStart = objStart + chKey + seg.slice(chKey).indexOf('[')
    const arrEnd = matchBracket(code, arrStart, '[', ']')
    if (arrEnd < 0) continue
    for (const lm of code
      .slice(arrStart, arrEnd + 1)
      .matchAll(/component:\s*\(\s*\)\s*=>\s*import\(\s*['"]([^'"]+)['"]/g)) {
      const abs = arrStart + lm.index
      if (seen.has(lm[1] + '@' + abs)) continue
      seen.add(lm[1] + '@' + abs)
      out.push({ spec: lm[1], line: lineOf(code, abs) })
    }
  }
  return out
}

/** 视图声明的组件名：`<script name="X">`（本仓主用 unplugin-vue-setup-extend-plus）/ `defineOptions` / 选项式 `export default` */
export function viewComponentName(vueSource: string): string | undefined {
  const script = vueSource.match(/<script\b[^>]*\bname=["']([^"']+)["']/)
  if (script) return script[1]
  const code = muteNonCode(vueSource, { keepStrings: true })
  const raw = (start: number, close: string) => {
    const open = start < 0 ? -1 : vueSource.indexOf('{', start)
    const end = open < 0 ? -1 : matchBracket(vueSource, open, '{', close)
    return end < 0 ? '' : vueSource.slice(open, end + 1)
  }
  const opts = code.match(/defineOptions\s*\(/)
  if (opts) {
    const body = raw(opts.index ?? -1, '}')
    const n =
      muteNonCode(body, { keepStrings: true }).match(/\bname\s*:\s*['"]([^'"]+)['"]/) ||
      body.match(/\bname\s*:\s*['"]([^'"]+)['"]/)
    if (n) return n[1]
  }
  const def = code.match(/export\s+default\s*\{/)
  if (def) {
    const body = raw(def.index ?? -1, '}')
    const n = body.match(/\bname\s*:\s*['"]([^'"]+)['"]/)
    if (n) return n[1]
  }
  return undefined
}

/**
 * 把视图的组件名声明**摘掉**，得到缺陷形状（差异法活性用）。
 *
 * 三条声明通道各自处理，且**摘不掉就抛**——变异没落地时"缺口恰好 +1"是假的，
 * 而"变异没落地"和"判据不承重"在报告里同形（前言 ㉖）。
 * 名字先验形状再拼正则：视图名是标识符，含引号/反斜杠的形状说明上游解析坏了，不得静默放过。
 */
export function stripComponentName(text: string, name: string): string {
  if (!/^[A-Za-z_$][\w$-]*$/.test(name)) throw new Error(`组件名形状不可识别: ${name}`)
  const openTag = /<script\b[^>]*>/.exec(text)
  if (openTag && new RegExp(`\\bname\\s*=\\s*["']${name}["']`).test(openTag[0])) {
    const strippedTag = openTag[0].replace(new RegExp(`\\s*\\bname\\s*=\\s*["']${name}["']`), '')
    return text.replace(openTag[0], () => strippedTag)
  }
  const prop = new RegExp(`\\bname\\s*:\\s*(['"])${name}\\1\\s*,?`)
  if (prop.test(text)) return text.replace(prop, '')
  throw new Error(`摘不掉组件名 ${name} ⇒ viewComponentName 与 stripComponentName 的声明通道不同源`)
}

/**
 * ① 缺失判据 + 豁免活性。返回违规描述；空集 = 通过。
 * `readView` 注入 ⇒ 同一份判据既能喂真实树，也能喂合成双向。
 */
export function cacheIdentityGaps(leaves: CacheLeaf[], readView: (spec: string) => string | undefined): string[] {
  const out: string[] = []
  const hitAllow = new Set<string>()
  for (const leaf of leaves) {
    const text = readView(leaf.spec)
    if (text === undefined) {
      out.push(`router/index.ts:${leaf.line} 视图 ${leaf.spec} 读不到文件 ⇒ 无法证明它有缓存身份`)
      continue
    }
    if (viewComponentName(text)) continue
    const reason = NAMELESS_VIEWS_ALLOWED[leaf.spec]
    if (reason) {
      hitAllow.add(leaf.spec)
      continue
    }
    out.push(
      `router/index.ts:${leaf.line} ${leaf.spec} 在 Layout/ParentView 区间内却没有组件名 ⇒ 该页永不缓存（:include 无键可匹配）`
    )
  }
  for (const spec of Object.keys(NAMELESS_VIEWS_ALLOWED)) {
    if (!hitAllow.has(spec)) out.push(`豁免已失效：${spec} 本轮没再出现 ⇒ 必须撤销这条登记`)
  }
  return out
}

/** ② 重名判据：名字是缓存的键，同名两页共享一份缓存 */
export function duplicateViewNames(entries: Array<[file: string, name: string]>): string[] {
  const byName = new Map<string, string[]>()
  for (const [file, name] of entries) {
    const list = byName.get(name)
    if (list) list.push(file)
    else byName.set(name, [file])
  }
  const out: string[] = []
  for (const [name, files] of byName) {
    if (files.length > 1) out.push(`组件名重复 ${name}: ${files.join(' , ')} ⇒ 关一个页签会带走另一个的缓存`)
  }
  return out
}

function readRouter(): string {
  return readFileSync(resolve(SRC_DIR, 'router/index.ts'), 'utf8').replace(/\r\n/g, '\n')
}

function walkViews(dir: string): string[] {
  const out: string[] = []
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, ent.name)
    if (ent.isDirectory()) out.push(...walkViews(p))
    else if (ent.name.endsWith('.vue')) out.push(p)
  }
  return out
}

function readViewBySpec(spec: string): string | undefined {
  if (!spec.startsWith('@/')) return undefined
  const p = resolve(SRC_DIR, spec.slice(2))
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return undefined
  }
}

describe('常量路由的缓存身份：可缓存的页必须自己声明组件名', () => {
  const leaves = cacheableLeaves(readRouter())

  it('采集面自证：区间解析确实取到叶子', () => {
    expect(leaves.length, `本轮只解析到 ${leaves.length} 枚壳层内叶子 ⇒ 解析器坏了，不作数`).toBeGreaterThanOrEqual(
      MIN_CACHEABLE_LEAVES
    )
    expect(new Set(leaves.map((l) => l.spec)).size).toBeGreaterThanOrEqual(MIN_CACHEABLE_LEAVES)
  })

  it('真实树：壳层区间内每一枚叶子都能取到组件名（豁免逐条带理由且必须仍命中）', () => {
    const gaps = cacheIdentityGaps(leaves, readViewBySpec)
    expect(gaps, `缺口: ${gaps.join(' | ')}`).toEqual([])
  })

  it('真实树：全站视图的组件名两两不重复', () => {
    const entries: Array<[string, string]> = []
    for (const p of walkViews(resolve(SRC_DIR, 'views'))) {
      const n = viewComponentName(readFileSync(p, 'utf8'))
      if (n) entries.push([p.replace(SRC_DIR + '/', ''), n])
    }
    expect(entries.length, `带名视图仅 ${entries.length} 个 ⇒ 采集面坏了`).toBeGreaterThanOrEqual(MIN_NAMED_VIEWS)
    expect(duplicateViewNames(entries), `重名: ${duplicateViewNames(entries).join(' | ')}`).toEqual([])
  })

  it('合成坏形状必须被抓：缺名 / 读不到文件 / 豁免失效 / 重名', () => {
    const synth: CacheLeaf[] = [
      { spec: '@/views/a.vue', line: 10 },
      { spec: '@/views/b.vue', line: 20 }
    ]
    const missing = cacheIdentityGaps(synth, (s) =>
      s === '@/views/a.vue' ? '<script setup lang="ts"></script>' : '<script setup name="B"></script>'
    )
    expect(missing.some((m) => m.includes('views/a.vue') && m.includes('永不缓存'))).toBe(true)

    const unreadable = cacheIdentityGaps(synth, () => undefined)
    expect(unreadable.some((m) => m.includes('读不到文件'))).toBe(true)

    const staleAllow = cacheIdentityGaps(
      [{ spec: '@/views/c.vue', line: 30 }],
      () => '<script setup lang="ts"></script>'
    )
    expect(staleAllow.some((m) => m.includes('views/c.vue'))).toBe(true)
    // redirect 那条豁免本轮没再出现 ⇒ 必须点名撤销，而不是静默留着
    expect(staleAllow.some((m) => m.includes('豁免已失效') && m.includes('redirect'))).toBe(true)

    const dup = duplicateViewNames([
      ['views/x/index.vue', 'Same'],
      ['views/y/index.vue', 'Same'],
      ['views/z/index.vue', 'Other']
    ])
    expect(dup.length).toBe(1)
    expect(dup[0]).toContain('Same')
  })

  it('合规形状不得误报：壳层外没有名字的路由不判，注释里的形状不判，豁免命中不报', () => {
    const router = [
      "// 模板: name:'router-name' 一定要填写",
      "export const constantRoutes = [{ path: '/login', component: () => import('@/views/login.vue') },",
      "  { path: '/redirect', component: Layout, hidden: true, children: [{ path: '/redirect/:path(.*)', component: () => import('@/views/redirect/index.vue') }] },",
      "  { path: '/index', component: Layout, children: [{ path: '', component: () => import('@/views/index.vue'), name: 'Index' }] }]",
      "const other = [{ path: '/x', component: () => import('@/views/error/404.vue') }]"
    ].join('\n')
    const got = cacheableLeaves(router)
    // 壳层外的 login / 404 不得进面；两枚壳层内叶子按出现序
    expect(got.map((g) => g.spec)).toEqual(['@/views/redirect/index.vue', '@/views/index.vue'])
    const gaps = cacheIdentityGaps(got, (s) =>
      s === '@/views/redirect/index.vue' ? '<script setup lang="ts"></script>' : '<script setup name="Index"></script>'
    )
    expect(gaps, `误报: ${gaps.join(' | ')}`).toEqual([])
  })

  it('差异法活性：逐枚叶子摘掉组件名，缺口必须恰好 +1 且点名该视图', () => {
    const named = leaves
      .map((leaf) => ({ leaf, name: viewComponentName(readViewBySpec(leaf.spec) ?? '') }))
      .filter((x): x is { leaf: CacheLeaf; name: string } => !!x.name)
    // 摘名是对"有名字的叶子"做的；豁免那条本来就没名字，得由 ② 的撤销腿管
    expect(named.length, `有名字的叶子仅 ${named.length} 枚 ⇒ 采集面或声明通道变了`).toBeGreaterThanOrEqual(
      MIN_CACHEABLE_LEAVES - Object.keys(NAMELESS_VIEWS_ALLOWED).length
    )
    for (const { leaf, name } of named) {
      const gaps = cacheIdentityGaps(leaves, (spec) => {
        const text = readViewBySpec(spec)
        if (text === undefined) return undefined
        return spec === leaf.spec ? stripComponentName(text, name) : text
      })
      expect(gaps, `摘掉 ${leaf.spec} 的 ${name} 后必须恰好红一条`).toHaveLength(1)
      expect(gaps[0]).toContain(leaf.spec)
    }
  })
})
