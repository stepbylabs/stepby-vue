/**
 * 静态守卫：回收站的**每个会改变结果集的入口都必须清空 `reserve-selection` 留下的选择**（b437/b481）。
 *
 * ## 立的案
 *
 * 回收站表格的勾选列是 `:reserve-selection="true"`（翻页/筛选后选择被保留，这是它存在的
 * 理由：用户跨页勾选再一次性恢复）。但保留**看不见的行**的选择在这两件事叠加时会变成事故：
 *
 *   · 点「彻底删除」（全系统唯一不可逆的动作）+ 目标不在当前列表上 ⇒ 删掉的是
 *     **用户看不到的那几条**，确认框只写"确定要彻底删除选中的 N 条吗"，N 里含不可见行；
 *   · 点「恢复所选」同理：恢复的是别的分类/别的关键词下的行。
 *
 * 代码里 `handleCategoryChange` 早就 `clearSelection()` 了（换分类必须清），
 * 而 `handleQuery`（搜索/回车）与 `resetQuery`（重置）没有、分页直接绑 `getList`——
 * **同一个动作有四个入口，只在其中一个做了防护**。b437 真机跑 e2e 时当场复现：
 * 恢复 A 之后再搜 B，`.el-table__row` 出现了但勾选框点不动（选择集里还留着 A）。
 *
 * ## b481：判据由「钉字面量」改为「守行为不变式」
 *
 * b437 的第 ② 条原写的是「分页回调不得直接绑 `getList`，必须走 `handleQuery`」——
 * **钉的是实现方式**。实测发现 `handleQuery` 内含 `queryParams.pageNum = 1`（筛选语义），
 * 于是这条判据把一个功能缺陷钉成了"正确形态"：分页器绑它 ⇒ 点「下一页」页码被重置回 1，
 * **用户永远翻不到第 2 页**（全仓 41 处 `@pagination` 里唯一绑错的一处）。
 *
 * 这正是 AGENTS「判据钉字面量会把修复判红」的同型：修缺陷（让翻页能用）必须先改判据，
 * 而判据当时要求代码**保留缺陷形态**才能过。
 *
 * 改为守两条行为不变式（实现方式可自由换）：
 *   ②-a 分页回调**不得**是会重置页码的函数（`handleQuery` / `resetQuery`）；
 *   ②-b 分页回调必须清选择（`clearSelection()` + `selectedIds` 清空）。
 * 两者同时成立才放行——既挡住"翻页失效"，也挡住"翻页后还能删到上一页的行"。
 *
 * 用「函数体定位 + 必含/必不含」而不是正则全文匹配：与 `dataRuleEndpoint.guard.test.ts`
 * 同一纪律——钉住"这件事发生在哪个函数里"，而不是"文件里某处出现过这个字符串"。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { functionBody } from '@/utils/listPageSurface'

const RECYCLE = resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue')

/** 去行注释（保留字符串）：判据不得被注释里的"看起来对的代码"满足 */
function stripLineComments(src: string): string {
  return src
    .split('\n')
    .map((line) => {
      const at = line.indexOf('//')
      return at >= 0 ? line.slice(0, at) : line
    })
    .join('\n')
}

const raw = () => stripLineComments(readFileSync(RECYCLE, 'utf-8'))
const body = (name: string) => functionBody(raw(), name)

/** 模板里 `@pagination="…"` 绑定的标识符（去掉实参形态） */
function paginationHandler(): string {
  const m = /@pagination\s*=\s*"([^"(]+)/.exec(raw())
  expect(m, '模板里没有 @pagination 绑定（分页器被删了？）').toBeTruthy()
  return (m as RegExpExecArray)[1].trim()
}

describe('回收站筛选入口：必须清空跨页保留的选择（b437）', () => {
  it.each(['handleQuery', 'resetQuery'])('%s 同时清空 el-table 选择与 selectedIds', (fn) => {
    const src = body(fn)
    expect(src, `${fn} 函数体没定位到（改名了？承诺站点消失 ≠ 通过）`).toBeTruthy()
    expect(src, `${fn} 必须调 clearSelection()：否则 reserve-selection 保留看不见的行`).toContain('clearSelection()')
    expect(src, `${fn} 必须清空 selectedIds：按钮的 :disabled 读的是它，只清表格等于没清`).toMatch(
      /selectedIds\.value\s*=\s*\[\]/
    )
  })

  it('正控：换分类入口仍保留清理（防止统一收敛时被删掉）', () => {
    const src = body('handleCategoryChange')
    expect(src).toBeTruthy()
    expect(src).toContain('clearSelection()')
    expect(src).toMatch(/selectedIds\.value\s*=\s*\[\]/)
  })
})

describe('回收站分页回调（b481：翻页必须能用，且仍要清选择）', () => {
  it('②-a 分页回调不得是重置页码的筛选函数（否则翻页失效）', () => {
    const handler = paginationHandler()
    expect(
      ['handleQuery', 'resetQuery', 'handleCategoryChange'],
      `分页回调绑成了 ${handler}：它们都会把 pageNum 重置回 1 ⇒ 点「下一页」立即被拉回第 1 页，` +
        '用户永远翻不到第 2 页。分页回调必须用不动页码的函数（专用 handlePageChange 或 getList）。'
    ).not.toContain(handler)
    // 同一判据的反向腿：不得退化成"没绑"（模板里必须真的有分页回调）
    expect(handler.length).toBeGreaterThan(0)
  })

  it('②-b 分页回调必须清选择（翻页后上一页的行不可见，不可逆删除不能带上它）', () => {
    const handler = paginationHandler()
    const src = body(handler)
    expect(src, `${handler} 函数体没定位到（分页回调改名了？承诺站点消失 ≠ 通过）`).toBeTruthy()
    expect(src, `${handler} 必须调 clearSelection()：翻页后上一页的选择不得留在选中集里`).toContain('clearSelection()')
    expect(src, `${handler} 必须清空 selectedIds：只清表格等于没清，按钮仍可点`).toMatch(
      /selectedIds\.value\s*=\s*\[\]/
    )
  })

  it('②-c 分页回调不得重置页码（页码已由 v-model:page 写好，重置即翻页失效）', () => {
    const handler = paginationHandler()
    const src = body(handler)
    expect(src).toBeTruthy()
    expect(
      src,
      `${handler} 内含 pageNum = 1 ⇒ 分页器的 v-model 写入被覆盖，翻页失效（b481 立案的缺陷形态）`
    ).not.toMatch(/queryParams\.pageNum\s*=\s*1\b/)
  })

  it('②-d 采集面自检：三个筛选入口 + 分页回调都必须真的存在（否则上面三条都是空转）', () => {
    for (const fn of ['handleQuery', 'resetQuery', 'handleCategoryChange', paginationHandler()]) {
      expect(body(fn), `${fn} 不存在：判据的采集面塌陷，本轮不作数`).toBeTruthy()
    }
  })
})
