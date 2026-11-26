/**
 * 代码生成编辑页「非法 tableId」分支的形状锁（b346）。
 *
 * 立的案：`onMounted` 解析 `route.params.tableId`，非法值被 `toPositiveInt` 折成 0 后
 * 整段跳过了 `loadDetail()`——页面停在**基本信息与字段列表全空的可编辑表单**上：
 * 没有失败提示、没有重试、没有返回，用户从旧书签/被截断的 URL 进来只会一脸茫然，
 * 还能在这个空表单上点"保存"。
 *
 * 为什么用形状锁而不是挂载测试：本页 setup 依赖 Sortable + 两个子表单 + 路由 + 未保存守卫，
 * 为一条 if 分支搭整套夹具的成本高于收益；而"非法参数 ⇒ 进 invalidParam 态 ⇒ 整卡替换"
 * 这条链没有中间计算，形状即行为。挂载级行为断言留在 `authRolePage.test.ts`（同族修复，
 * 那里依赖少），两处一起覆盖"参数非法"这一族。
 *
 * 四条判据：① 状态位存在；② 非法分支必须置位**且 return**（不能落回 loadDetail）；
 * ③ 模板有对应的整卡替换与文案；④ 该分支不得发请求（`getGenTable` 只在合法时调用）。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = readFileSync(resolve(HERE, 'editTable.vue'), 'utf-8')

describe('gen/editTable 非法 tableId 的形状锁（b346）', () => {
  it('① 存在 invalidParam 状态位', () => {
    expect(SRC).toMatch(/const\s+invalidParam\s*=\s*ref\(false\)/)
  })

  it('② onMounted 的非法分支必须置位并 return（不得继续 loadDetail）', () => {
    // 截取 onMounted 回调体，避免被文件里其它 `tableId === 0` 判据误配
    const start = SRC.indexOf('onMounted(() => {')
    expect(start, 'onMounted 不见了 ⇒ 本锁已失去采集面').toBeGreaterThan(-1)
    const end = SRC.indexOf('\n})', start)
    const body = SRC.slice(start, end)
    expect(body, 'onMounted 里必须判非法 tableId').toMatch(/tableId\s*===\s*0/)
    expect(body, '非法分支必须置 invalidParam').toMatch(/invalidParam\.value\s*=\s*true/)
    // 置位后必须早退：正则是"置位 → 允许若干空行/注释 → return"
    expect(body, '置位后必须 return，否则仍会走 loadDetail 的空表单路径').toMatch(
      /invalidParam\.value\s*=\s*true\s*\n\s*return\b/
    )
  })

  it('③ 模板用整卡替换呈现「参数无效」，且提供返回而非必然失败的重试', () => {
    expect(SRC).toMatch(/<el-card\s+v-if="invalidParam"/)
    expect(SRC, '文案必须走 common.invalidParam（与 authRole 同族同键）').toContain("t('common.invalidParam')")
    // invalidParam 卡里只应有"返回"，不应有"重试"（重试必然还失败 = 假入口）
    const cardStart = SRC.indexOf('<el-card v-if="invalidParam"')
    const cardEnd = SRC.indexOf('</el-card>', cardStart)
    const card = SRC.slice(cardStart, cardEnd)
    expect(card).not.toContain("t('common.retry')")
    expect(card).toContain("t('common.back')")
  })

  it('④ 详情请求只出现在合法分支（非法参数不得发注定 400 的请求）', () => {
    const start = SRC.indexOf('onMounted(() => {')
    const end = SRC.indexOf('\n})', start)
    const body = SRC.slice(start, end)
    const guardIdx = body.indexOf('invalidParam.value = true')
    const loadIdx = body.indexOf('loadDetail()')
    expect(loadIdx, '合法分支仍必须加载详情').toBeGreaterThan(-1)
    expect(guardIdx, '非法分支必须排在 loadDetail 之前').toBeLessThan(loadIdx)
  })
})
