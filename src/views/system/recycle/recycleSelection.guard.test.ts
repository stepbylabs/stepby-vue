/**
 * 静态守卫：回收站的**每个筛选入口都必须清空 `reserve-selection` 留下的选择**（b437）。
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
 * ## 判据
 *
 * ① 定位 `handleQuery` / `resetQuery` 两个函数体，各自必须同时含 `clearSelection()` 与
 *    `selectedIds` 清空——**只清 el-table 不清 ref 等于没清**（Button 的 `:disabled`
 *    读的是 `selectedIds`，ref 不清就一直可点，点了会拿被清掉的主键发请求）；
 * ② 分页回调不得直接绑 `getList`（绕过清理），必须走 `handleQuery`；
 * ③ 换分类入口的正控：`handleCategoryChange` 仍保留清理（防止有人"统一收敛"时把它删掉）。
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

const body = (name: string) => functionBody(stripLineComments(readFileSync(RECYCLE, 'utf-8')), name)

describe('回收站筛选入口：必须清空跨页保留的选择（b437）', () => {
  it.each(['handleQuery', 'resetQuery'])('%s 同时清空 el-table 选择与 selectedIds', (fn) => {
    const src = body(fn)
    expect(src, `${fn} 函数体没定位到（改名了？承诺站点消失 ≠ 通过）`).toBeTruthy()
    expect(src, `${fn} 必须调 clearSelection()：否则 reserve-selection 保留看不见的行`).toContain('clearSelection()')
    expect(src, `${fn} 必须清空 selectedIds：按钮的 :disabled 读的是它，只清表格等于没清`).toMatch(
      /selectedIds\.value\s*=\s*\[\]/
    )
  })

  it('分页回调不得直接绑 getList（会绕过清理）', () => {
    const src = stripLineComments(readFileSync(RECYCLE, 'utf-8'))
    expect(src, '分页必须走 handleQuery，否则翻页后上一页的选择仍在选中集里').not.toMatch(/@pagination\s*=\s*"getList"/)
    expect(src).toMatch(/@pagination\s*=\s*"handleQuery"/)
  })

  it('正控：换分类入口仍保留清理（防止统一收敛时被删掉）', () => {
    const src = body('handleCategoryChange')
    expect(src).toBeTruthy()
    expect(src).toContain('clearSelection()')
    expect(src).toMatch(/selectedIds\.value\s*=\s*\[\]/)
  })
})
