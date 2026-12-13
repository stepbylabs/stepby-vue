/**
 * 静态守卫：**能减少当前页行数的手写分页页必须做删空回退**（b481）。
 *
 * ## 立的案
 *
 * `latestRequest.guard.test.ts` 的 B 规则（带分页必须删空回退）采集面是
 * `isHandwrittenListPage`，它要求页面**声明 `getList`**。实测这个条件把
 * **25 个渲染 el-table 的非组合子页面整页挡在视野外**（39 个里只有 14 个在面内），
 * 其中 8 个带 `<pagination>`：
 *
 * ```
 * views/flow/designer/index.vue      views/monitor/aiHistory/index.vue
 * views/monitor/cache/CacheKeys.vue  views/monitor/observability/index.vue
 * views/system/dataRule/index.vue    views/system/flow/index.vue
 * views/system/user/authRole.vue     views/system/webHook/EventCatalogSection.vue
 * ```
 *
 * `listPageSurface.ts` 的注释已经承认这一点（「竞态判据要定位取数函数体并逐块判票，
 * 目前只能按声明名取体」，放宽面是「另一批的活，按实登记为待办，不得静默当成已覆盖」）。
 * 本判据就是那"另一批"：**删空回退不需要函数名**——它只问"这个页面会不会让当前页
 * 变空"，这与取数函数叫什么无关。所以单独建一条按事实派生的面。
 *
 * ## 判据形式是**先量后写**的（AGENTS 收尾第五问）
 *
 * 三个候选形式在真实数据上的差集：
 *
 * | 形式 | 候选面 | 差集 | 结论 |
 * |---|---|---|---|
 * | ① 渲染 el-table + pagination + 非组合子 + 出现 `del/remove/clear/…` 调用 | 15 | 2 | 假阳性：`clearValidate` / `removeEventListener` 不是删行 |
 * | ② ① ∧ 「值导入 `@/api/*`」∧「被 `await`」 | 9 | 1 | 漏 `recycle`（用 `.then` 不用 `await`） |
 * | ③ ② ∧ 「被调用（`await` 或 promise 链都算）」 | **10** | **1** | ✅ 采用 |
 *
 * 形式 ① 的教训与 b479「`grep useCrudTable` 数出 5 个 vs 实际 1 个」同源：
 * **模式写宽一格，结论就从"1 页"变成"2 页"**。而差集恰为 1 且那一页已证伪
 * ⇒ 这条判据**当前恒绿**，它守的是"下一个新增的删除操作"（防复发），不是"现有缺陷"。
 * 正因如此，判据必须配 ① 采集面自检（面内 ≥ 8 页、逐个点名）② 豁免腐化检查。
 *
 * ## 唯一的豁免（带理由，且必须仍命中）
 *
 * `monitor/observability`：两个"删"是 `clearSlowSql` / `clearErrorLog`——**整表清空**，
 * 清空后 `total = 0`，而 `pageAfterEmptyResult` 在 `total <= 0` 时本身就不动
 * （停在空页是正确语义，不是"前面还有数据"）。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')
const VIEWS_DIR = resolve(SRC_DIR, 'views')

/** 采集面下限：本轮实测 10 页；低于 8 ⇒ 派生走偏（扫不到 ≠ 没缺口） */
const MIN_SURFACE = 8

/** 本轮修的两页 + 早已做对的参照页，必须真的在面里 */
const MUST_HIT = [
  'views/flow/designer/index.vue',
  'views/monitor/cache/CacheKeys.vue',
  'views/system/user/index.vue',
  'views/system/recycle/index.vue'
]

/** 豁免表：`(rel, 为什么不需要删空回退)`；条目必须仍命中，否则报腐化 */
const EXEMPT: Array<{ rel: string; why: string }> = [
  {
    rel: 'views/monitor/observability/index.vue',
    why: '两个"删"是整表清空（clearSlowSql / clearErrorLog），清空后 total = 0，pageAfterEmptyResult 在 total <= 0 时本身不动——停在空页是正确语义'
  }
]

function walkVue(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) walkVue(p, out)
    else if (p.endsWith('.vue')) out.push(p)
  }
  return out
}

/** 值导入（排除 `import type`）自 `@/api/*` 的绑定名 */
function valueImportedApiNames(src: string): string[] {
  const out: string[] = []
  const re = /import\s+(?!type\s)(?:([\s\S]*?)\s+from\s+)?['"]@\/api\/[^'"]+['"]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const clause = m[1]
    if (!clause) continue
    const braces = clause.match(/\{([\s\S]*)\}/)
    const inner = braces ? braces[1] : clause
    for (const part of inner.split(',')) {
      const token = part.trim()
      if (!token || token.startsWith('type ')) continue
      const asSplit = token.split(/\s+as\s+/)
      const name = (asSplit.length > 1 ? asSplit[1] : asSplit[0]).trim()
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.push(name)
    }
  }
  return out
}

/** 页面里**被调用**的删/清/撤类 API（`await` 与 promise 链都算） */
export function calledShrinkApis(src: string): string[] {
  return valueImportedApiNames(src)
    .filter((n) => /^(?:del|delete|remove|clear|purge|revoke|destroy)/i.test(n))
    .filter((n) => new RegExp(`\\b${n}\\s*\\(`).test(src))
}

interface Row {
  rel: string
  shrink: string[]
  hasFallback: boolean
}

const surface: Row[] = []
for (const abs of walkVue(VIEWS_DIR)) {
  const rel = abs
    .slice(SRC_DIR.length + 1)
    .split('\\')
    .join('/')
  const src = readFileSync(abs, 'utf8')
  // 采集面四个条件全部按事实派生，不维护文件清单
  if (!/<el-table(?!-)/.test(src)) continue // ① 渲染表格
  if (!/<pagination\b/.test(src)) continue // ② 有分页
  if (/\buseCrudTable\s*[<(]/.test(src)) continue // ③ 非组合子（组合子自己收敛）
  const shrink = calledShrinkApis(src)
  if (shrink.length === 0) continue // ④ 真的会减少行数
  surface.push({
    rel,
    shrink,
    hasFallback: /\b(?:pageAfterEmptyResult|clampPageToRowCount)\s*\(/.test(src)
  })
}

describe('能减少行数的手写分页页：必须做删空回退（b481）', () => {
  it('① 采集面自检：面内页数达标且逐个点名（扫不到 ≠ 没缺口）', () => {
    const rels = surface.map((s) => s.rel).sort()
    expect(
      rels.length,
      `采集面只有 ${rels.length} 页（<${MIN_SURFACE} ⇒ 派生走偏，本轮不作数）：${rels.join(', ')}`
    ).toBeGreaterThanOrEqual(MIN_SURFACE)
    for (const must of MUST_HIT) {
      expect(rels, `${must} 必须真的在采集面里（否则上面的下限可能由别的页凑够）`).toContain(must)
    }
  })

  it('② 面内每一页都必须有删空回退（豁免除外）', () => {
    const exempt = new Set(EXEMPT.map((e) => e.rel))
    const violations = surface
      .filter((r) => !r.hasFallback && !exempt.has(r.rel))
      .map(
        (r) =>
          `${r.rel}: 会减少行数（${r.shrink.join(' / ')}）但未做删空回退 ⇒ ` +
          '删掉末页最后一条后表格显示「暂无数据」而前面还有数据。' +
          '服务端分页用 pageAfterEmptyResult(，本地切片分页用 clampPageToRowCount('
      )
    expect(violations, `删空回退缺失：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 豁免表不得腐化：登记的页必须仍在面内且真的没做回退，理由必须自足', () => {
    for (const e of EXEMPT) {
      const row = surface.find((r) => r.rel === e.rel)
      expect(row, `豁免登记的 ${e.rel} 已不在采集面里（删了删除操作或删了分页？）⇒ 请撤下这条豁免`).toBeTruthy()
      expect(row?.hasFallback, `${e.rel} 已经做了删空回退 ⇒ 豁免不再成立，请撤下（未命中的豁免必须报撤销）`).toBe(false)
      expect(e.why.length, `豁免理由必须自足：${e.rel}`).toBeGreaterThanOrEqual(20)
      expect(e.why, `豁免理由不得写"同上/见上"：${e.rel}`).not.toMatch(/同上|见上|参见上/)
    }
  })

  it('④ 判据形式自检：收紧前后的差集不同（证明不是把范围写宽凑数）', () => {
    // 形式 ① 的宽口径（认所有 del/remove/clear 调用，含 DOM/本地操作）会多抓出
    // `clearValidate` / `removeEventListener` 这类非删行操作 ⇒ 那些页**不该**在面内。
    // 这一条钉住"面是按 API 调用派生的，不是按标识符前缀"。
    for (const rel of ['views/system/flow/index.vue']) {
      const src = readFileSync(resolve(SRC_DIR, rel), 'utf8')
      expect(
        calledShrinkApis(src),
        `${rel} 只有 clearValidate / removeEventListener 这类本地操作，不得落进面（宽口径会误报）`
      ).toEqual([])
    }
  })
})
