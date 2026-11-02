/**
 * 页面"落确定态"的**唯一**判据实现（批七十四 T1，取代 main.mjs / deep-e2e.mjs 两份重复探针）。
 *
 * ## 为什么必须重写（不是调参）
 *
 * b73 轮 18 把 74 处 `record(M, 'x 页面加载', true)` 换成了四条判据，方向对，但两条判据
 * 的**测量对象选错了**，于是"空壳页与正常页不可区分"：
 * - `contentRoot` 的选择器串里含 `.app-container` 与 `.el-empty`，且在 **整份 document**
 *   上求可见性——布局外壳本身就在 document 里，任何路由状态都恒真；
 * - `text` 取 `document.body.innerText`——导航菜单/面包屑/版权栏恒有文字，
 *   即使是白屏的内容区也能拿到几十字符。
 * 结果：深链落空、路由没匹配组件、内容区空白这三种"用户看得见坏了"的形态仍然记 ✅。
 *
 * ## 现在的判据
 *
 * 关键改动是**测量作用域**：探针先取路由出口 `.app-main`（无布局页退到 `body`），
 * 所有内容量都只在这个作用域里取——外壳的菜单文字再也进不了判据。
 * ① 未落到 ErrorBoundary（崩页兜底）；
 * ② 未落到 404 / error-page 容器；
 * ③ 作用域内没有 error/warning Toast 残留；
 * ④ 作用域内**有内容**：业务元素 ≥1，**或**可见文本 ≥ 40 字符
 *    （两条并列是有意的：iframe 型页面（swagger）、图表页、图片页的 innerText 可以为 0，
 *    判据不得把"合法但不写字"的页面判死——"为规范把合法页挡掉"同样是缺陷）。
 *
 * 探针与判据分离：`PAGE_STATE_PROBE` 是自包含函数（交给 `page.evaluate`），
 * `judgePageLoaded` 是纯函数（自检直接喂合成数据即可证伪，不必起浏览器）。
 */

/** 作用域内的"业务元素"清单：EP 组件 + 内容型标签（判据 ④ 的第一条腿） */
export const CONTENT_SELECTOR =
  '.el-table,.el-card,.el-tree,.el-form,.el-descriptions,.el-row,.el-tabs__content,' +
  '.el-empty,.el-result,.el-timeline,.el-steps,.app-container,canvas,svg,iframe,img,' +
  'video,pre,code,h1,h2,h3,p,ul,ol,table,form'

/** 布局外壳里的"非内容"节点：即便出现在 .app-main 也不得算作业务内容 */
const SHELL_CHILD_SELECTOR = '.el-backtop,.copyright'

/**
 * 浏览器侧探针。必须自包含（`page.evaluate` 不携带闭包），故选择器内联。
 * @returns {{hasLayout:boolean, contentNodes:number, scopeText:number, emptyState:boolean,
 *            crashed:boolean, notFound:boolean, msgToast:number}}
 */
export const PAGE_STATE_PROBE = () => {
  const visible = (root, sel) => Array.from(root.querySelectorAll(sel)).some((el) => el.getClientRects().length > 0)
  const CONTENT =
    '.el-table,.el-card,.el-tree,.el-form,.el-descriptions,.el-row,.el-tabs__content,' +
    '.el-empty,.el-result,.el-timeline,.el-steps,.app-container,canvas,svg,iframe,img,' +
    'video,pre,code,h1,h2,h3,p,ul,ol,table,form'
  const SHELL = '.el-backtop,.copyright'
  const main = document.querySelector('.app-main')
  // 有布局页只看路由出口内部；登录/注册/OAuth 等无布局页退到 body
  const scope = main || document.body
  let contentNodes = 0
  for (const el of Array.from(scope.querySelectorAll(CONTENT))) {
    if (el.closest(SHELL)) continue
    if (el.getClientRects().length > 0) contentNodes += 1
  }
  return {
    hasLayout: !!main,
    contentNodes,
    scopeText: (scope.innerText || '').trim().length,
    emptyState: visible(scope, '.el-empty,.el-result,.el-table__empty-block'),
    crashed: visible(document.body, '.error-boundary'),
    notFound: visible(scope, '.wscn-http404-container,.page-404,.error-page'),
    msgToast: document.querySelectorAll('.el-message--error,.el-message--warning').length
  }
}

/**
 * 「落定只能由事实判」的**唯一**轮询实现（批一百五十）。
 *
 * ## 为什么必须有这一条，而且只许有一份
 *
 * 两套件各写过一次"导航后读一眼"：`safeGoto` → `page.evaluate` → 判文本长度。
 * b150 全量轮的实测形状是 `❌ [M21] 用户详情: 内容渲染 - 抽屉文本=6 字，含详情字段=false`
 * ——`.el-drawer` 的外壳已经可见（`waitForVisibleDrawer` 由此返回 true），而
 * `<el-descriptions>` 还在 detail 请求的路上；同一份代码另一些轮次记 ✅。
 * 结论由网络快慢决定 = 前言 ④/㉞ 明令禁止的形态；而"复原期望值"也不能改成
 * "把预算走完当通过"（那是拿"我等了 6 秒"冒充终态，㉞ 的第③洞）。
 *
 * ## 语义（两条腿共用一份，取更严的那个）
 *
 * - **连续 `stableReads` 拍读数相同**才算落定；只相同 1 拍不算（防动画读到半截）。
 * - 给了 `until` ⇒ 还要求这连续几拍**都满足谓词**（F101 的"等于契约期望集合"），
 *   谓词是读数的函数，故读数相同 ⇒ 谓词同真同假，无需单独重置计数。
 * - 预算走完仍未落定 ⇒ `settled:false`，调用方必须把它读成**证不了终态**并判红
 *   （详情面板本不该持续变化；把它洗成 SKIP 就是前言 ⑯(c) 的"给不可能的形状编理由"）。
 * - 读数**抛错一律外抛**，不折成"稳定"也不折成"空"：`page.evaluate` 抛的是判据输入坏了，
 *   吞掉会让"页面崩了"与"页面没内容"同形（与"读失败 ≠ 空数据"整个族一致）。
 * - 至少采一拍：`deadlineMs: 0` 也要有 `value` 与 `rounds:1`，调用方不得拿到 `undefined`。
 *
 * 本函数与浏览器无关（`read` 由调用方注入），自检直接喂合成读数即可证伪。
 *
 * @param {() => Promise<any>} read 一次取数（可以是 `page.evaluate`）
 * @param {{until?:(v:any)=>boolean, deadlineMs?:number, intervalMs?:number,
 *          stableReads?:number, keyOf?:(v:any)=>string}} [o]
 * @returns {Promise<{value:any, settled:boolean, rounds:number, run:number,
 *                     waitedMs:number, deadlineMs:number}>}
 */
export async function pollToSettle(
  read,
  { until = null, deadlineMs = 6000, intervalMs = 120, stableReads = 2, keyOf = (v) => JSON.stringify(v) } = {}
) {
  const t0 = Date.now()
  let value
  let rounds = 0
  let run = 0
  let lastKey = null
  let settled = false
  for (;;) {
    const v = await read()
    rounds += 1
    const k = keyOf(v)
    run = k === lastKey ? run + 1 : 1
    lastKey = k
    value = v
    if (run >= stableReads && (!until || until(v))) {
      settled = true
      break
    }
    if (Date.now() - t0 >= deadlineMs) break
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return { value, settled, rounds, run, waitedMs: Date.now() - t0, deadlineMs }
}

/**
 * 判据 ④ 的文本下限（空壳的内容区拿不到，正常页轻松超过）
 */
export const MIN_SCOPE_TEXT = 40

/**
 * 纯判据：给定探针结果，给出结论、失败原因与可直接落台账的实测量。
 * @param {ReturnType<typeof PAGE_STATE_PROBE>} v
 * @returns {{ok:boolean, reasons:string[], detail:string, emptyState:boolean}}
 */
export function judgePageLoaded(v) {
  const reasons = []
  if (v.crashed) reasons.push('落到 ErrorBoundary（崩页兜底）')
  if (v.notFound) reasons.push('落到 404/error-page 容器')
  if (v.msgToast > 0) reasons.push(`残留 error/warning Toast ×${v.msgToast}`)
  if (v.contentNodes === 0 && v.scopeText < MIN_SCOPE_TEXT) {
    reasons.push(`内容区既无业务元素也无足量文本（contentNodes=0, text=${v.scopeText}）`)
  }
  return {
    ok: reasons.length === 0,
    reasons,
    emptyState: v.emptyState,
    detail:
      `layout=${v.hasLayout}, contentNodes=${v.contentNodes}, scopeText=${v.scopeText}, ` +
      `emptyState=${v.emptyState}, msgToast=${v.msgToast}, crashed=${v.crashed}, ` +
      `notFound=${v.notFound}`
  }
}
