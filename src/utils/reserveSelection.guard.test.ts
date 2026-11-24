/**
 * 静态守卫：跨页"选中集即提交载荷"的选择器必须开 reserve-selection（b311）。
 *
 * ## 立案
 *
 * `tool/gen/importTable.vue` 是 dialog 内的表选择器：勾选的表名经 `tables.value.join(',')`
 * 直接作为 `importTable({tables})` 的唯一载荷，且带 `<pagination>` 分页。它没有开
 * `reserve-selection`，翻页后 Element Plus 清空选中集并重发 `selection-change([])` ⇒
 * 用户第一页勾的表被静默丢弃，界面仍提示"导入成功"，实际只导入最后一页的几张。
 * 与 b309 的 selectUser/authUser 同族，但 b309 只把"选择器语义"判给了那两处，本页漏网。
 *
 * ## 判定口径
 *
 * 采集面 = src/views 目录下所有 .vue。一个文件若**同时**满足：
 *   ① 模板里有 `type="selection"` 列；
 *   ② 模板里有分页控件（`<pagination` 或 `el-pagination`）；
 *   ③ 脚本里存在 `<选中集变量>.join(',')` 且该值进入提交载荷（`.join` 后接 API 调用）——
 * 则它是"跨页选中集即载荷"的选择器，selection 列必须带 `:reserve-selection="true"`。
 *
 * 列表页的"当前页勾选即操作对象"（如批量删除）虽然也命中"分页 + selection + join"
 * 的形状，但其选中集只作用于当前页、有服务端跨页兜底（notice-center 的
 * markAllUnreadRead）或属于当前页作用域约定（b309 §5），不作为跨页保留语义。
 * 实测另有 6 个列表页同时命中该形状，且四个选择器的容器形态不一（dialog / 页面内嵌
 * 选择区），无法靠容器类型区分。故本守卫**不做全 views 自动分类**，改为逐文件钉住
 * 已知选择器清单（与 latestRequest 的 AD_HOC_ALLOW 同构）：清单内文件必须仍具活性指纹
 * 且开了 reserve-selection，新增同类须人工登记并说明理由。
 *
 * ## 已知落地（白名单必须逐条命中，语料变了就红）
 *
 * - `system/role/selectUser.vue`、`system/role/authUser.vue`、`system/user/authRole.vue`（b309）
 * - `tool/gen/importTable.vue`（b311，本轮）
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, blankHtmlComments, muteNonCode, EXCLUDED_DIRS } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = resolve(VUE_ROOT, 'src')
const VIEWS_REL = 'views'

/** 已落地选择器：每条都必须仍在采集面内且合规（语料迁移即红，防止"白名单成了后门"）。 */
const KNOWN_SELECTORS = [
  'system/role/selectUser.vue',
  'system/role/authUser.vue',
  'system/user/authRole.vue',
  'tool/gen/importTable.vue'
]

/** 去注释视图：保留字符串字面量（type="selection" / .join(',') 都在字面量里），
 *  只抹注释——否则字符串内容被抹掉会连带抹掉判据输入（e2eSuiteScanKit 的 keepStrings 用途）。 */
function codeView(src: string): string {
  const noHtml = blankHtmlComments(src)
  return muteNonCode(noHtml, { keepStrings: true })
}

/** 判断一个 .vue 是否属于"对话框内跨页选中集即载荷"选择器。 */
function isPayloadSelector(code: string): boolean {
  const hasSelectionCol = /type\s*=\s*["']selection["']/.test(code)
  const hasPagination = /<\s*(?:el-)?pagination\b/.test(code)
  // 选中集经 join 参与提交：`.join(',')` 或 `.join(",")` 出现在脚本。
  // 不判容器类型：selectUser 是 dialog、authUser/authRole 是页面内嵌选择区、importTable 是
  // dialog 内的表选择器——容器形态不一，故改用"分页 + selection + join 载荷"作为活性指纹，
  // 逐文件白名单钉住（不做全 views 自动分类，避免 hit 到 6 个当前页作用域的列表页）。
  const joinsPayload = /\.join\(\s*["'][,、]?["']\s*\)/.test(code)
  return hasSelectionCol && hasPagination && joinsPayload
}

/** selection 列是否带 reserve-selection（允许 true / 表达式，但必须显式存在）。 */
function selectionColumnKeepsAcrossPages(code: string): boolean {
  // selection 列可能跨行；从 type="selection" 起算到该标签闭合 '>' 之间须有 reserve-selection
  const re = /<el-table-column\b[^>]*type\s*=\s*["']selection["'][^>]*>/g
  let m: RegExpExecArray | null
  let found = 0
  while ((m = re.exec(code)) !== null) {
    found += 1
    if (!/:\s*reserve-selection\s*=/.test(m[0]) && !/\breserve-selection\b/.test(m[0])) {
      return false
    }
  }
  return found >= 1
}

describe('reserve-selection：跨页选中集即载荷必须保留（b311）', () => {
  // collectByExt 返回相对 SCAN_DIR(src) 的路径；裁到 views 前缀，使 KNOWN_SELECTORS
  // 与读文件的相对路径口径一致（都相对 src/views）。
  const allVue = collectByExt(SCAN_DIR, '', '.vue', EXCLUDED_DIRS)
  const vueFiles = allVue.filter((r) => r.startsWith(`${VIEWS_REL}/`)).map((r) => r.slice(`${VIEWS_REL}/`.length))

  it('采集面：已知选择器必须仍在面上（防止语料迁移后白名单成后门）', () => {
    expect(vueFiles.length).toBeGreaterThan(50)
    for (const rel of KNOWN_SELECTORS) {
      expect(vueFiles).toContain(rel)
    }
  })

  it('逐文件钉住：每个已知选择器的 selection 列必须开 reserve-selection', () => {
    // 刻意不做"全 views 自动分类"：dialog+pagination+join 的形状在 6 个列表页也成立，
    // 但它们选中集是当前页作用域、有服务端跨页兜底（b309 §5 判定不立项），强开会误伤。
    // 这与 latestRequest 的 AD_HOC_ALLOW 同构——白名单逐条登记、语料迁走即红。
    for (const rel of KNOWN_SELECTORS) {
      const code = codeView(readFileSync(resolve(SCAN_DIR, VIEWS_REL, rel), 'utf8'))
      expect(isPayloadSelector(code), `${rel} 不再是"跨页选中集即载荷"选择器，复核后更新清单`).toBe(true)
      expect(selectionColumnKeepsAcrossPages(code), `${rel}: selection 列缺 :reserve-selection="true"`).toBe(true)
    }
  })

  it('可证伪：去掉 importTable 的 reserve-selection 后判据必须转红', () => {
    const original = readFileSync(resolve(SCAN_DIR, VIEWS_REL, 'tool/gen/importTable.vue'), 'utf8')
    const mutated = original.replace(':reserve-selection="true"', '')
    expect(mutated).not.toBe(original)
    const code = codeView(mutated)
    expect(isPayloadSelector(code)).toBe(true)
    expect(selectionColumnKeepsAcrossPages(code)).toBe(false)
    // 原版必须合规（两侧对照，证明变异落在判据区间内）
    expect(selectionColumnKeepsAcrossPages(codeView(original))).toBe(true)
  })
})
