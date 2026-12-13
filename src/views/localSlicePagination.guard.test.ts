/**
 * 静态守卫：**本地切片分页**的页码必须收敛（b481）。
 *
 * ## 立的案
 *
 * 本仓有两类分页，服务端分页的空页回退只管得住其中一类：
 *
 * - **服务端分页**（`useCrudTable` / 手写 `getList`）：`rows=[] / total>0` ⇒
 *   `pageAfterEmptyResult` 收敛到末页。
 * - **本地切片分页**：全量拉取后在前端 `slice`。行数仍非 0，只是不再填满当前页 ⇒
 *   服务端分页的空页回退**看不见**这种越界，必须用 `clampPageToRowCount`。
 *
 * b479 只核了 `reserve-selection` 那 6 个页面；b481 实测全仓**只有 3 个**本地切片分页
 * 页面，其中 2 个没有收敛：
 *
 * - `views/monitor/cache/CacheKeys.vue`：`handleClearCacheKey` 清除成功后调
 *   `getCacheKeys()`（**无参** ⇒ `targetChanged === false` ⇒ 不重置 `keyPage`），
 *   而清除让 `cacheKeys` 变短 ⇒ 末页最后一条清掉后停在空页。**可复现**。
 * - `views/system/user/authRole.vue`：`loadAuthRole` 的 `.catch` 会把 `roles` 置空，
 *   且改 `pageSize` 时 `Pagination` 的钳页判据（`targetPage * val > total`）与
 *   "当前页越界"不是同一件事 ⇒ 结构性缺口。
 *
 * ## 判据
 *
 * **按事实派生**，不维护文件清单（AGENTS ⑯(c)：前置条件不成立的判据是负资产）：
 * 采集面 = 脚本里出现「按页码 slice」的形状，即
 * `.slice((<page> - 1) * <size>, …)` / `.slice(start, start + size)` 且 `start`
 * 由 `(page - 1) * pageSize` 算出——本仓真实写法只有一种（`X.slice((p - 1) * s, p * s)`
 * 与 `X.slice(start, start + s)`），两种都认。
 *
 * 面内每一页必须满足：
 *   ① 调了 `clampPageToRowCount(`（**调用形态**，带括号——钉裸函数名会被 import 行满足）；
 *   ② 该调用必须在 `watch(` 里（切片页码不会自己收敛，必须有响应式触发器）；
 *   ③ 采集面自检：面内页数 ≥ 3 且逐个点名 b481 修的两页。
 *
 * ## 为什么不并进 latestRequest.guard 的 B 规则
 *
 * B 规则的采集面是 `isHandwrittenListPage`（**必须声明 `getList`**），而本地切片分页
 * 的两页恰好都不声明 `getList`（`getCacheKeys` / `loadAuthRole`）⇒ 它们整页在 B 规则
 * 视野外。合成一条新判据而不是放宽 B 的面：B 的面一放宽会把 25 个"未声明 getList"的
 * 页面全抓进来，其中多数没有分页或不是取数表格（b140 已实测过放宽面的假阳性代价）。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { maskVueScript } from '@/utils/listPageSurface'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')
const VIEWS_DIR = resolve(SRC_DIR, 'views')

function walkVue(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) walkVue(p, out)
    else if (p.endsWith('.vue')) out.push(p)
  }
  return out
}

/** 采集面：脚本里按页码切片（两种真实写法） */
const LOCAL_SLICE_RES = [
  // `X.slice((page - 1) * size, page * size)`
  /\.slice\(\s*\(\s*[A-Za-z_$][\w$.]*\s*-\s*1\s*\)\s*\*\s*[A-Za-z_$][\w$.]*\s*,/,
  // `const start = (page - 1) * size` … `X.slice(start, start + size)`
  /=\s*\(\s*[A-Za-z_$][\w$.]*\s*-\s*1\s*\)\s*\*\s*[A-Za-z_$][\w$.]*\s*(?:\n|;|$)/
]

/** 该页是不是本地切片分页（脚本块内命中任一形状） */
export function isLocalSlicePage(maskedScript: string): boolean {
  return LOCAL_SLICE_RES.some((re) => re.test(maskedScript))
}

/** 从 `open`（指向 `(`）起按括号配对取整段；不配对返回 null（输入坏了，不得当合规） */
function parenSpan(text: string, open: number): string | null {
  if (text[open] !== '(') return null
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') {
      depth -= 1
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return null
}

/**
 * `clampPageToRowCount(` 是否出现在**某个 `watch(` 的回调体里**。
 *
 * 为什么按结构判而不是"文件里有没有 `watch` 字样"：切片页码不会自己收敛，
 * 必须有响应式触发器；只在文件里搜 `watch` 会被"别处的 watch"满足（恒绿），
 * 只搜 `clampPageToRowCount` 会被 import 行满足（同样恒绿）。
 * 第一版用 `watch\s*\(\s*\[[^\]]*\][^)]*=>` 匹配三页全红——`[^)]*` 跨不过空参 `()`，
 * 判据自己写错却被当成"三页都没接"，排查方向被带偏；改按括号配对取 watch 的整段参数。
 */
export function clampsInsideWatch(maskedScript: string): boolean {
  for (const m of maskedScript.matchAll(/\bwatch\s*\(/g)) {
    const span = parenSpan(maskedScript, (m.index ?? 0) + m[0].length - 1)
    if (span && /\bclampPageToRowCount\s*\(/.test(span)) return true
  }
  return false
}

describe('本地切片分页：页码必须收敛（b481）', () => {
  const surface: Array<{ rel: string; masked: string }> = []
  for (const abs of walkVue(VIEWS_DIR)) {
    const rel = abs
      .slice(SRC_DIR.length + 1)
      .split('\\')
      .join('/')
    const masked = maskVueScript(readFileSync(abs, 'utf8'))
    if (isLocalSlicePage(masked)) surface.push({ rel, masked })
  }

  it('① 采集面自检：面内页数达标且逐个点名（扫不到 ≠ 没缺口）', () => {
    const rels = surface.map((s) => s.rel).sort()
    expect(
      rels.length,
      `本地切片分页采集面只有 ${rels.length} 页（<3 ⇒ 派生走偏，本轮不作数）：${rels.join(', ')}`
    ).toBeGreaterThanOrEqual(3)
    // 点名：b481 修的两页必须真的在面里（一个是可复现缺陷、一个是结构性缺口）
    for (const must of ['views/monitor/cache/CacheKeys.vue', 'views/system/user/authRole.vue']) {
      expect(rels, `${must} 必须真的在本地切片分页的采集面里`).toContain(must)
    }
    // 正控：早已做对的在线用户页也必须在面里（否则判据对"做对了"没有区分力）
    expect(rels, 'monitor/online 是正确形态的参照，必须在面里').toContain('views/monitor/online/index.vue')
  })

  it('② 面内每一页都必须调 clampPageToRowCount 且包在 watch 里', () => {
    const violations: string[] = []
    for (const { rel, masked } of surface) {
      // 调用形态（带括号）：钉裸函数名会被 import 行满足 ⇒ 恒绿
      if (!/\bclampPageToRowCount\s*\(/.test(masked)) {
        violations.push(
          `${rel}: 本地切片分页但未调 clampPageToRowCount( ⇒ 行数变短后页码越界，表格停在空页而前面还有数据`
        )
        continue
      }
      // 收敛必须有响应式触发器：切片页码不会自己变
      if (!clampsInsideWatch(masked)) {
        violations.push(
          `${rel}: clampPageToRowCount( 不在任何 watch(...) 的回调体里 ⇒ 没人会在行数变化时调它（只有 import 行不算）`
        )
      }
    }
    expect(violations, `本地切片分页未收敛：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 反向：非切片页面不得被误报（判据不能把服务端分页也判成违规）', () => {
    // 服务端分页页面的典型代表：行集直接来自响应，不做 slice
    for (const rel of ['views/system/user/index.vue', 'views/system/role/index.vue']) {
      const masked = maskVueScript(readFileSync(resolve(SRC_DIR, rel), 'utf8'))
      expect(isLocalSlicePage(masked), `${rel} 是服务端分页，不得落进本地切片面（误报会让判据变成噪声）`).toBe(false)
    }
  })
})
