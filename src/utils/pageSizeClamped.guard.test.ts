/**
 * 静态守卫：**每页条数钳制提示**的前后端同源（b482）。
 *
 * ## 立的案
 *
 * 后端 `PageDomain::limit()` 把 `pageSize` 钳到 `MAX_PAGE_SIZE`（100）。钳制本身是
 * 刻意的（防大分页拖垮 DB），但它**不告诉调用方**：
 *
 * ```text
 * /monitor/operlog/list?pageSize=1000 -> rows=100, total=6451, 响应里没有任何头
 * ```
 *
 * 分页器仍写"每页 1000 条"。用户按"我选了 1000 条"估算自己看到的覆盖面
 * （例如核对"这批 300 条都在不在"），实际只拿到了前 100 条——**与 b432 的深翻页
 * 是同一族缺口的另一半**：页码有 `x-page-num-clamped`，每页条数此前完全静默。
 *
 * ## 判据
 *
 * - L1 前端接线：`request.ts` 必须读 `x-page-size-clamped` 并在成功分支调用；
 * - L2 前端消费：`useCrudTable.ts` 必须把 `__pageSizeClamped` 写回 `queryParams.pageSize`；
 * - L2b `Pagination` 必须订阅并纠正控件（手写分页页面的唯一交汇点），且卸载退订；
 * - L3 跨仓同源：后端 `HeaderName::from_static("…")` 与前端读的键**逐字相同**；
 * - L3b 后端接线：中间件必须用 `PAGE_SIZE_CLAMP.scope(...)` 包住内层栈——
 *   没这层作用域，handler 里的上报根本读不到（判据会变成"永不触发"）；
 * - L4 文案：`common.pageSizeClamped` 中英都存在且带 `{max}`；
 * - L5 反脆弱：合成"后端改名"必须与前端不同（L3 不是恒真表达式）。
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

/** 前端在 `attachPageSizeClampNotice` 里读的头名（从源码取，不在这里再写一份）。 */
function frontendHeaderKey(): string {
  const src = readFileSync(REQUEST_TS, 'utf8')
  const fnAt = src.indexOf('function attachPageSizeClampNotice(')
  expect(fnAt, 'request.ts 必须定义 attachPageSizeClampNotice（判据锚点）').toBeGreaterThan(0)
  const m = /headers\?\.\[['"]([a-z0-9-]+)['"]\]/.exec(src.slice(fnAt, fnAt + 600))
  expect(m, 'attachPageSizeClampNotice 必须以字面量键读侧道头').toBeTruthy()
  return m![1]
}

/** 后端 `PAGE_SIZE_CLAMPED_HEADER` 定义的 `from_static("…")` 值。 */
function backendHeaderKey(): string {
  const src = readFileSync(AXUM_MW, 'utf8')
  const at = src.indexOf('PAGE_SIZE_CLAMPED_HEADER')
  expect(at, 'page_num_notice.rs 必须定义 PAGE_SIZE_CLAMPED_HEADER').toBeGreaterThan(0)
  const m = /HeaderName::from_static\(['"]([a-z0-9-]+)['"]\)/.exec(src.slice(at, at + 200))
  expect(m, '头名必须用 from_static 定义（改了就抓不到）').toBeTruthy()
  return m![1]
}

describe('每页条数钳制提示：前后端同源（b482）', () => {
  it('L1 request.ts 必须读该头并接到统一提示函数', () => {
    const src = readFileSync(REQUEST_TS, 'utf8')
    expect(src).toContain('function attachPageSizeClampNotice(')
    const callAt = src.indexOf('      attachPageSizeClampNotice(')
    const okAt = src.indexOf('return Promise.resolve(res.data)')
    expect(callAt, '提示调用必须写在成功分支里（4xx/5xx 走不到分页查询）').toBeGreaterThan(0)
    expect(okAt, '成功返回必须存在（判据锚点）').toBeGreaterThan(callAt)
    expect(src, '必须把实际条数挂到响应对象上').toContain('__pageSizeClamped')
    expect(src, '必须把请求条数挂到响应对象上（b484 的归属判据）').toContain('__pageSizeRequested')
  })

  it('L2 useCrudTable 必须把实际条数写回 queryParams（不重发）', () => {
    const src = readFileSync(CRUD_TS, 'utf8')
    expect(src, '必须消费 __pageSizeClamped').toContain('__pageSizeClamped')
    const m = /__pageSizeClamped[\s\S]{0,600}?pageSize\s*=\s*clampedSize/.exec(src)
    expect(m, '必须把 clampedSize 写回 pageSize（否则只在响应对象上留个死字段）').toBeTruthy()
  })

  it('L2b Pagination 组件必须订阅并纠正控件，且卸载退订', () => {
    const src = readFileSync(PAGINATION_VUE, 'utf8')
    expect(src).toContain('onPageSizeClamped')
    // b484：必须用请求值确认归属（全局广播不能只按"当前值更大"改写别人的分页器）；
    // 没有请求值头时不得回退成"只收缩"——无身份信号仍可能压掉别的页面。
    const m =
      /onPageSizeClamped\(\(actual,\s*requested\)[\s\S]{0,700}?requested === undefined[\s\S]{0,300}?pageSize\.value\s*=\s*actual/.exec(
        src
      )
    expect(m, '订阅后必须要求 requested 存在、按 requested 归属判断，再收缩到实际条数').toBeTruthy()
    expect(src, '请求值必须与控件当前值逐值比较').toContain('Number(pageSize.value) !== requested')
    expect(src, 'onUnmounted 必须退订').toMatch(/onUnmounted\([\s\S]{0,220}?offPageSizeClamped/)
  })

  it('L3 前后端头名字面量必须逐字相同', () => {
    const front = frontendHeaderKey()
    const back = backendHeaderKey()
    expect(front, `前端读 "${front}"、后端写 "${back}" —— 头名不一致时信号静默消失，两侧单测却都是绿的`).toBe(back)
    expect(front).toBe('x-page-size-clamped')
  })

  it('L3b 中间件必须为 task-local 上报开作用域', () => {
    const src = readFileSync(AXUM_MW, 'utf8')
    // b483 把"建作用域 + 执行 + 取记录"收进 page::run_with_clamp_report；中间件不再
    // 直接写 PAGE_SIZE_CLAMP.scope(...)。判据必须跟着实现形态走，同时验证作用域
    // 仍在生产代码里（否则上报落在作用域外，被静默忽略、永久不触发）。
    //
    // b484：必须**排除测试段、并钉到真实调用表达式**再断言——测试代码自己也会调用
    // run_with_clamp_report，文档注释里也有这个函数名；按整文件/裸函数名匹配会让
    // "生产接线被删掉"仍然绿（变异 M3 两次实证）。
    const testsAt = src.indexOf('#[cfg(test)]')
    expect(testsAt, 'page_num_notice.rs 必须保留测试模块锚点').toBeGreaterThan(0)
    const prod = src.slice(0, testsAt)
    expect(prod, '中间件必须通过 run_with_clamp_report 建立/读取作用域').toContain(
      'page::run_with_clamp_report(next.run(req))'
    )
    const pageSrc = readFileSync(resolve(REPO_ROOT, 'stepby-axum/src/common/page.rs'), 'utf8')
    const pageTestsAt = pageSrc.indexOf('#[cfg(test)]')
    expect(pageTestsAt, 'common/page.rs 必须保留测试模块锚点').toBeGreaterThan(0)
    const pageProd = pageSrc.slice(0, pageTestsAt)
    expect(pageProd, 'page.rs 必须用 PAGE_SIZE_CLAMP.scope(...) 包住内层栈').toMatch(/PAGE_SIZE_CLAMP\s*\.scope\(/)
    expect(pageProd, '读完必须清空记录（避免同请求多响应复用）').toContain('take_page_size_clamp')
  })

  it('L3c 两个钳制头必须在 CORS expose_headers 清单里（跨域部署才读得到）', () => {
    // 浏览器只把 safelisted 头暴露给 JS；同源部署（本地 dev）测不出来，跨域时静默消失。
    // b432 的 x-page-num-clamped 当时就漏了这一条，b482 与 x-page-size-clamped 一并补齐。
    const src = readFileSync(resolve(REPO_ROOT, 'stepby-axum/src/router/mod.rs'), 'utf8')
    const testsAt = src.indexOf('#[cfg(test)]')
    const at = src.indexOf('.expose_headers([')
    expect(at, 'router/mod.rs 必须有 expose_headers 清单').toBeGreaterThan(0)
    expect(at, '命中的不能是测试代码里的同名字面量').toBeLessThan(testsAt)
    const block = src.slice(at, at + 900)
    expect(block).toContain('x-page-size-clamped')
    expect(block, 'b432 的页码头同样漏了 expose（同族缺口）').toContain('x-page-num-clamped')
    expect(block, 'b484 的归属头漏 expose 会让跨域部署退回"只收缩"的保守分支').toContain('x-page-size-requested')
  })

  it('L3d 归属头的前后端字面量必须逐字相同', () => {
    const front = readFileSync(REQUEST_TS, 'utf8')
    expect(front, "request.ts 必须按字面量读 'x-page-size-requested'").toContain("headers?.['x-page-size-requested']")
    const back = readFileSync(AXUM_MW, 'utf8')
    const backTestsAt = back.indexOf('#[cfg(test)]')
    expect(backTestsAt, 'page_num_notice.rs 必须保留测试模块锚点').toBeGreaterThan(0)
    expect(back.slice(0, backTestsAt), 'page_num_notice.rs 必须按同一字面量定义归属头').toContain(
      'HeaderName::from_static("x-page-size-requested")'
    )
  })

  it('L4 中英文案都存在且带 {max} 占位', () => {
    type WithCommon = { common?: { pageSizeClamped?: string } }
    const zh = (zhCN as WithCommon).common?.pageSizeClamped
    const en = (enUS as WithCommon).common?.pageSizeClamped
    expect(zh, 'zh-CN 缺 common.pageSizeClamped').toBeTruthy()
    expect(en, 'en-US 缺 common.pageSizeClamped').toBeTruthy()
    expect(zh, '中文文案必须带 {max}（否则用户不知道上限是多少）').toContain('{max}')
    expect(en, '英文文案必须带 {max}').toContain('{max}')
  })

  it('L5 反脆弱：头名不一致必须能被判据发现', () => {
    const front = frontendHeaderKey()
    const syntheticBackend = 'x-page-size-limited'
    expect(front === syntheticBackend, 'L3 判据必须能区分两个不同头名').toBe(false)
  })
})
