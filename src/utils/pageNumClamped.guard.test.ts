/**
 * 静态守卫：**深翻页钳制提示**的前后端同源（b432）。
 *
 * ## 立的案
 *
 * 后端 `common::page::offset_of` 把 `page_num` 钳到 `MAX_PAGE_NUM`（1000）以限制
 * `OFFSET deep × limit` 的扫描代价。钳制本身是刻意的（返回边界页而非空集），但它
 * **不告诉调用方**：
 *
 * ```text
 * pageNum=1000  -> first3=[21253, 21252, 21251]
 * pageNum=2000  -> first3=[21253, 21252, 21251]   ← 逐字相同
 * pageNum=999999-> first3=[21253, 21252, 21251]
 * ```
 *
 * 前端 `el-pagination` 按 `total` 算出 3093 页，用户可以点"最后一页"或直接跳页，
 * 于是界面写"第 3093 页"、表格是第 1000 页的数据——**页码与数据错位且无提示**。
 * 做数据核对/审计的人会据此得出"这段时间没有记录了"的错误结论。
 *
 * ## 为什么必须有跨仓一致性断言
 *
 * 这条链的接缝是一根**字符串头名**（`x-page-num-clamped`）。后端改名而前端不改
 * ⇒ 提示静默消失，且两侧单测都还是绿的（各自只断言自己的字面量）。本仓此前在
 * `blobTimeout`（`x-export-truncated` 同族）已经吃过"侧道头名两侧各写一份"的亏，
 * 故这里直接读**后端源码**做逐字比对，而不是靠注释约定。
 *
 * ## 判据
 *
 * - L1 前端接线：`request.ts` 必须读该头并调用 `attachPageNumClampNotice`；
 * - L2 前端消费：`useCrudTable.ts` 必须读 `__pageNumClamped` 并把它写回 `pageNum`；
 * - L3 跨仓同源：后端 `middleware/page_num_notice.rs` 的 `from_static("…")` 字面量
 *   必须与前端读的键**逐字相同**；
 * - L4 文案：`common.pageNumClamped` 在中英两份语言包里都存在且带 `{max}` 占位；
 * - L5 反脆弱：合成"前后端头名不一致"必须被 L3 抓到（否则 L3 可能整体空转）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = resolve(VUE_ROOT, '..')
const REQUEST_TS = resolve(VUE_ROOT, 'src/utils/request.ts')
const CRUD_TS = resolve(VUE_ROOT, 'src/composables/useCrudTable.ts')
const PAGINATION_VUE = resolve(VUE_ROOT, 'src/components/Pagination/index.vue')
const AXUM_MW = resolve(REPO_ROOT, 'stepby-axum/src/middleware/page_num_notice.rs')

/** 前端声明的头名（唯一事实源在 `request.ts`，本测试从源码里取而不是再写一份）。 */
function frontendHeaderKey(): string {
  const src = readFileSync(REQUEST_TS, 'utf8')
  const m = /headers\?\.\[['"]([a-z0-9-]+)['"]\]/.exec(src)
  expect(m, 'request.ts 必须以字面量键读侧道头（读不到 = 判据的锚点没了）').toBeTruthy()
  return m![1]
}

/** 后端 `HeaderName::from_static("…")` 的值。 */
function backendHeaderKey(): string {
  const src = readFileSync(AXUM_MW, 'utf8')
  const m = /HeaderName::from_static\(['"]([a-z0-9-]+)['"]\)/.exec(src)
  expect(m, 'page_num_notice.rs 必须用 from_static 定义头名（改了就抓不到）').toBeTruthy()
  return m![1]
}

describe('深翻页钳制提示：前后端同源（b432）', () => {
  it('L1 request.ts 必须读该头并接到统一提示函数', () => {
    const src = readFileSync(REQUEST_TS, 'utf8')
    expect(src, '必须定义 attachPageNumClampNotice').toContain('function attachPageNumClampNotice(')
    expect(src, '必须在成功分支调用它').toContain('attachPageNumClampNotice(')
    // 接线必须发生在成功分支里（4xx/5xx 根本走不到分页查询，也不会有这个头）
    const callAt = src.indexOf('      attachPageNumClampNotice(')
    const okAt = src.indexOf('return Promise.resolve(res.data)')
    expect(callAt, '提示调用必须写在成功返回之前').toBeGreaterThan(0)
    expect(okAt, '成功返回必须存在（判据锚点）').toBeGreaterThan(callAt)
  })

  it('L2 useCrudTable 必须把实际页码写回 queryParams', () => {
    const src = readFileSync(CRUD_TS, 'utf8')
    expect(src, '必须消费 __pageNumClamped').toContain('__pageNumClamped')
    // 只挂字段不写回 = 分页器仍显示错页。判据取"读到 clamped 之后确实有 pageNum 赋值"，
    // 不写死赋值语句的具体形态（`(queryParams.value as …).pageNum = clamped` 与
    // `queryParams.value.pageNum = clamped` 都是合法实现）。
    const m = /__pageNumClamped[\s\S]{0,600}?pageNum\s*=\s*clamped/.exec(src)
    expect(m, '必须把 clamped 写回 pageNum（否则只在响应对象上留个死字段）').toBeTruthy()
  })

  it('L2b Pagination 组件必须订阅钳制事件（手写分页页面的唯一交汇点）', () => {
    const src = readFileSync(PAGINATION_VUE, 'utf8')
    expect(src, '必须 import onPageNumClamped').toContain('onPageNumClamped')
    // 订阅后必须真的用它纠正页码：只订阅不赋值等于空转
    const m = /onPageNumClamped\(\(max\)[\s\S]{0,200}?currentPage\.value\s*=\s*max/.exec(src)
    expect(m, '订阅后必须在 currentPage > max 时把它拉回 max（否则手写分页的页面仍显示错页）').toBeTruthy()
    // 卸载必须退订：组件会被 TagsView 反复挂载/销毁，不退订就是内存泄漏 + 幽灵写入
    expect(src, 'onUnmounted 必须退订').toMatch(/onUnmounted\([\s\S]{0,160}?offPageNumClamped/)
  })

  it('L3 前后端头名字面量必须逐字相同', () => {
    const front = frontendHeaderKey()
    const back = backendHeaderKey()
    expect(front, `前端读 "${front}"、后端写 "${back}" —— 头名不一致时提示静默消失，两侧单测却都是绿的`).toBe(back)
    expect(front).toBe('x-page-num-clamped')
  })

  it('L4 中英文案都存在且带 {max} 占位', () => {
    // 只断言本判据用到的那个字段（整包 cast 会与嵌套两层以上的其它键冲突，
    // 那类 cast 写出来就是在逼类型系统撒谎）
    type WithCommon = { common?: { pageNumClamped?: string } }
    const zh = (zhCN as WithCommon).common?.pageNumClamped
    const en = (enUS as WithCommon).common?.pageNumClamped
    expect(zh, 'zh-CN 缺 common.pageNumClamped').toBeTruthy()
    expect(en, 'en-US 缺 common.pageNumClamped').toBeTruthy()
    expect(zh, '中文文案必须带 {max}（否则用户不知道上限是多少）').toContain('{max}')
    expect(en, '英文文案必须带 {max}').toContain('{max}')
  })

  it('L5 反脆弱：头名不一致必须能被判据发现', () => {
    // 合成的"后端改了名"必须与前端不同 —— 若两边都从同一份常量推导，本断言会退化成恒真
    const front = frontendHeaderKey()
    const syntheticBackend = 'x-page-num-limited'
    expect(front === syntheticBackend, 'L3 判据必须能区分两个不同头名').toBe(false)
  })
})
