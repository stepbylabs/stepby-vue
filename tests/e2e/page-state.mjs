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
 * ## 挂载落定（b154 收 F33 的固定 `waitForTimeout(2500)`）
 *
 * 立的案由 b154 增量轮实测给出，不是推断：同一判据独跑 `--feature=33` **17/17 绿**，
 * 整轮跑到第 9 个功能时 `/403` 报
 * `HTTP 200, title=Stepby管理系统, body前80字=正在加载系统资源，请耐心等待（缺少「403」）`。
 * 那 2500ms 是"我等了 2500ms"，不是"页面到了终态"（㉞ 的第③洞在导航面上的第一断面）：
 * 前面八个功能已经把入口 chunk、认证链与懒加载路由跑过一遍，机器负载高时冷加载
 * `/403` 那条路由的 chunk 就是能超过 2500ms ⇒ **门禁绿红由并行度/负载决定**（④ 禁止的形态），
 * 而这种红下一批的动作必然是"把 2500 调成 5000"，也就是把判据关掉。
 *
 * 落定信号取一条 DOM 事实而不是时间：`index.html` 把 `#loader-wrapper` 放在 **`#app` 内部**，
 * Vue `mount('#app')` 会**替换**其子节点 ⇒ "这个元素还在" 与 "应用已挂载" 是同一件事的两种说法，
 * 且它不随 i18n 文案变化（拿那句中文当尺，改文案那天这条判据就恒真）。
 * 但**只看它消失还不够**：挂载排在路由 chunk 之前，于是存在一段"外壳已换、正文还空"的窗口，
 * 那两拍相同会被 `pollToSettle` 认成终态（正是 ㉞ 第③洞："网络静默 ≠ DOM 到终态"的同形兄弟）。
 *
 * ⚠ 第二版在这里写的是**正文长度下限 40**，被真浏览器一轮当场证伪：`/403`、`/500`、
 * `/network-error` 三页渲染完的 `body.innerText` 实测只有 **30 / 29 / 29 字**（el-result 的
 * 标题 + 副标题 + 两个按钮），于是三条合法页全判红、红在尺上（`落定=15112ms / 96 拍`）。
 * "为把合法页也挡掉"与本仓禁止的"顺手把非法值也当合法"是同一件事的两个方向（前端归一规范 §2）。
 * 现在的谓词不用任何长度启发式：**已挂载 + 正文非空 + 这次要观察的内容已出现**。
 * 第三条不是"用结论当条件"的循环——它只决定**等多久**，不决定**判什么**；
 * 未命中时红出来的文案写明"已挂载但未等到期望内容（正文实测 N 字 = …）"，动作与"缺少 X"同一件事，
 * 而它换来的是：中间态（只有 skip-link 那一拍）不会冒充终态，合法短正文页一到就落定。
 *
 * @returns {{shell:boolean, text:string}} 一次渲染快照（浏览器上下文内执行）
 */
export const RENDER_SNAPSHOT_PROBE = () => {
  return {
    shell: !!document.querySelector('#loader-wrapper'),
    text: document.body ? document.body.innerText || '' : ''
  }
}

/**
 * 纯判据：这一拍能不能算"已挂载、且这次要看的东西已经出现"。
 *
 * 三条各挡一种退化，且互为反证（自检里三条方向相反的夹具逐条受力）：
 * ① 只判正文非空 ⇒ "还没挂载"那一拍（外壳那句中文本身就非空）会被认成终态；
 * ② 只判挂载 + 非空 ⇒ 中间态（布局的 skip-link 等零星文本）稳定两拍就冒充终态；
 * ③ 拿长度/时间当尺 ⇒ 合法短正文页每轮必红，结局是被人放宽（⑯(c)）。
 *
 * @param {{shell:boolean, text:string}} v
 * @param {string[]} [wants] 这一次判据要观察的内容词（空数组 ⇒ 只判"已挂载且有正文"）
 * @returns {boolean}
 */
export function isMountedSettled(v, wants = []) {
  if (v.shell !== false || typeof v.text !== 'string' || v.text.length === 0) return false
  return wants.every((kw) => v.text.includes(kw))
}

/**
 * 未落定时写给人的归因文案（三态各一句，动作互不相同，⑨/㊱：文案会被人当成行动指令）。
 * @param {{shell:boolean, text:string}} v
 * @param {{waitedMs:number, rounds:number, deadlineMs:number}} s
 * @param {string[]} [wants]
 * @returns {string}
 */
export function unmountedDetail(v, s, wants = []) {
  const head = `未落定（${s.waitedMs}ms / ${s.rounds} 拍 / 预算 ${s.deadlineMs}ms）`
  const body = `正文实测 ${v.text.length} 字=${v.text.slice(0, 60)}`
  if (v.shell) {
    return `${head} ⇒ 应用未挂载：#loader-wrapper 仍在 DOM 中，${body}`
  }
  if (v.text.length === 0) {
    return `${head} ⇒ 已挂载但正文为空（布局未渲染出任何内容），${body}`
  }
  const missing = wants.filter((kw) => !v.text.includes(kw))
  return `${head} ⇒ 已挂载但未等到期望内容「${missing.join('、')}」，${body}`
}

/**
 * 挂载落定的默认预算与采样间隔（b154）。
 * 取 15s 不是"多等一会儿更安全"：F33 整轮实测冷加载 `/403` 的路由 chunk 在高负载下能超过
 * 2500ms（旧固定 sleep 的值），而这条尺的止损点在"仍未落定 ⇒ 调用方判红"，预算只决定**多久之后
 * 承认证不了**，不决定判什么（㉞ 第③洞：拿"我等了 N 毫秒"冒充终态）。
 */
export const RENDER_SETTLE_DEADLINE_MS = 15000
export const RENDER_SETTLE_INTERVAL_MS = 150

/**
 * ## 「导航之后等到挂载落定」的唯一实现（b154 收 ㉘：同一句纪律写两遍就有两个严格度）
 *
 * 立的案是 **a11y 那一侧**：`a11y-full.mjs` 在**每条路由**前 `await page.waitForTimeout(PAGE_SETTLE_MS)`
 * （1200ms），58 条路由 ⇒ 每轮固定空等约 70 秒；而 b154 把 F33 的 2500ms 换成落定轮询之后，
 * 这条纪律在两套件里就是**两种严格度**——主套件"必须证明到终态"，a11y 套件"等一个数字"。
 * 后者同时是噪声源与漏检面：机器快时提前跑 axe（动态渲染的表格还没出来 ⇒ 该页可访问名一条没判到，
 * 而这在报告里读起来像"这页没问题"），机器慢时白等。
 *
 * 两个消费者（`main.mjs::visitPageRendered` 与 `a11y-full.mjs` 的两处）一律只调用本函数，
 * 不得自带探针、谓词或选择器——由 `page-state-selftest.mjs` 的接线反查钉住（摘掉调用点即红）。
 *
 * @param {import('playwright').Page} page
 * @param {{wants?:string[], deadlineMs?:number}} [o] `wants` 只决定**等多久**，不决定**判什么**
 * @returns {Promise<{value:{shell:boolean,text:string}, settled:boolean, rounds:number,
 *          run:number, waitedMs:number, deadlineMs:number}>}
 */
export async function waitRenderSettled(page, { wants = [], deadlineMs = RENDER_SETTLE_DEADLINE_MS } = {}) {
  return pollToSettle(() => page.evaluate(RENDER_SNAPSHOT_PROBE), {
    until: (v) => isMountedSettled(v, wants),
    deadlineMs,
    intervalMs: RENDER_SETTLE_INTERVAL_MS,
    stableReads: 2
  })
}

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

/**
 * ## 错误页三态（b154 收 b151 N-150-F，两套件唯一实现）
 *
 * 立的案（b150 台账 §N-150-F 原话的落地）：`main.mjs::is404Page` 与 `deep-e2e.mjs::safeGoto`
 * 各写一份"这一页是不是 404"，而两份都把**读不出来**折成"不是"：
 * `errorContainer.innerText().catch(() => '')` / `page.evaluate(...).catch(() => '')`
 * 拿到空串 ⇒ 函数返回 `false` ⇒ 调用点写的正是 `record(N, 'x 页面加载', !is404)`，
 * 于是**页面上下文已经销毁的页面被记成"加载正常"**。这是前言 ⑥/⑧ 那一族（"取不到"被读成
 * "没有"/"没失败"）在**可达性判据**上的断面，而可达性判据是其余所有判据的前提——它假绿一次，
 * 后面整条链的结论都失去地基。
 *
 * 三态与方向：
 * - `error` —— 四路读数里**至少一路确证命中**；
 * - `ok` —— 四路都**取得到且都不命中**（"确证不是"，不是"没查到"）；
 * - `unknown` —— 有读数取不到（上下文销毁 / evaluate 抛非超时错）。调用方**必须**把它
 *   折算成"这一条证不了"（红并写出哪一路读不出来），不得读成 `ok`。
 * `error` 的判定排在 `unknown` 之前是刻意的：一路确证命中错误页时，另一路恰好读不出来
 * 不改变结论——"页面确实崩在 404"比"探针有一路坏了"更该先说话。
 *
 * 超时**不算**读不出来：`waitFor({state:'visible'})` 超时 = 这个容器不在这页上，是合法读数
 * `false`；把超时折成 unknown 会让每一个正常页面都变成"证不了"（每轮必红的判据最后只会被人
 * 放宽，⑯(c)）。
 */

/** 四路读数的名字（文案直接用它 ⇒ 归因与判定同一事实源，⑧） */
export const ERROR_PAGE_READS = ['URL 落在错误路由', '404 专属容器', '错误结果容器文案命中', '正文以 404 独立开头']

/**
 * 404 视图自己的容器（`src/views/error/404.vue:2` 的根 class）。
 * 判据认它而**不认文案**：文案改了（或切到英文）判据不能跟着失明。
 */
export const ERROR_PAGE_DEDICATED_SELECTOR = '.wscn-http404-container'

/**
 * 通用"错误结果"容器。本仓**只有 `.el-result` 是活的**——`.error-page` / `.page-404` /
 * `[class*="error-container"]` 这三条老 ruoyi 形状在 `src/` 全域实测 0 处命中，
 * 留着只会让"选择器看着很全"这件事掩盖"实际一条都不参与判定"，故按事实删掉。
 * ⚠ `.el-result` 同时被业务页用着（`monitor/operlog`、`sso/consent`、`system/tenant/TenantDomainPanel`），
 * 所以它**必须**与文案条件相与才算命中的——单看容器可见会把"清空完成"的正常页判成 404。
 */
export const ERROR_PAGE_CONTAINER_SELECTOR = '.el-result'

/**
 * URL 这一路：路由解析完落在 `/404`（或 `/not-found`）即错误页，与文案无关。
 * 导出它是因为 `a11y-full.mjs` 也在页面里判同一件事——它原先写的是 `(?:[/?#]|$)`
 * 且作用在 `location.pathname` 上，与这里的 `(\?|$|#)` 作用在完整 href 上是**两种严格度**
 * （㉘：同一句纪律写几遍就有几个严格度）。统一由 `ERROR_PAGE_COPY_SPEC` 供给。
 */
export const ERROR_PAGE_URL_RE = /\/(404|not-found)(\?|$|#)/

/** 容器文案：整体就是 404，或含明确的"不存在"语义（`error.e404.title` 是 `404错误!` + message 含"页面不存在"） */
export const ERROR_PAGE_TEXT_RE = /^\s*404\s*$|404.*Not Found|页面不存在|Page Not Found/i

/** 正文读数上限：只在"整页几乎没有正文、开头就是 404"时才算命中（防表格里的 404 子串误判，见 b73 实证） */
export const ERROR_PAGE_BODY_LIMIT = 200
export const ERROR_PAGE_BODY_MAX_LEN = 100

/**
 * 浏览器侧读数的入参（`source` 与 `flags` 分开携带，不传整条正则）：函数与正则都不能跨进
 * 浏览器上下文，只能按字符串传；而**丢掉 flags 会改变语义**——`^\s*404\s*$` 加上 `m` 之后
 * 变成"任意一行恰好是 404"，数据单元格里一个 `404` 就把正常页判成错误页
 * （`main.mjs` 里那条"tokenId 含 404 曾被误判"的注释记的正是这一族误报）。
 */
export const ERROR_PAGE_COPY_SPEC = {
  dedicatedSelector: ERROR_PAGE_DEDICATED_SELECTOR,
  urlSource: ERROR_PAGE_URL_RE.source,
  urlFlags: ERROR_PAGE_URL_RE.flags,
  textSource: ERROR_PAGE_TEXT_RE.source,
  textFlags: ERROR_PAGE_TEXT_RE.flags
}

/**
 * 浏览器上下文内的"错误路由 / 404 专属容器 / 错误文案"探针。
 * `a11y-full.mjs` 的页面加载判据与 `main.mjs` 的两条渲染判据共用这一份，于是"什么算错误页文案"
 * 只有一处定义；Node 侧的 `probeErrorPage` 用的也是同一组常量。
 * ⚠ 回调体内只许用形参 `spec` 与 DOM 全局：引用本文件的 import 绑定会在浏览器里抛
 * `ReferenceError`（`src/utils/e2eBrowserBoundary.guard.test.ts` 常驻钉住这一条）。
 */
export const ERROR_PAGE_COPY_PROBE = (spec) => {
  const txt = document.body ? document.body.innerText || '' : ''
  return {
    dedicated: !!document.querySelector(spec.dedicatedSelector),
    urlHit: new RegExp(spec.urlSource, spec.urlFlags).test(location.href),
    copyHit: new RegExp(spec.textSource, spec.textFlags).test(txt)
  }
}

/**
 * 浏览器侧三读的裁决：任一命中即"这一页是错误页"。
 * a11y 与 main 的渲染判据各自取它的正/反两用 —— 组合只写这一遍，
 * 免得"三读里读几路"这件事在两处变成两种严格度（㉘）。
 */
export function errorPageCopyHit(reads) {
  return !!reads.dedicated || !!reads.urlHit || !!reads.copyHit
}

/**
 * 纯分类器：每路读数 ∈ true（命中）| false（确证未命中）| null（读不出来）。
 * @param {{urlHit:(boolean|null), dedicatedHit:(boolean|null), containerHit:(boolean|null), bodyHit:(boolean|null)}} reads
 * @returns {{state:'error'|'ok'|'unknown', unreadable:string[]}}
 */
export function classifyErrorPage(reads) {
  const list = [
    [ERROR_PAGE_READS[0], reads.urlHit],
    [ERROR_PAGE_READS[1], reads.dedicatedHit],
    [ERROR_PAGE_READS[2], reads.containerHit],
    [ERROR_PAGE_READS[3], reads.bodyHit]
  ]
  if (list.some(([, v]) => v === true)) return { state: 'error', unreadable: [] }
  const unreadable = list.filter(([, v]) => v === null).map(([name]) => name)
  return unreadable.length > 0 ? { state: 'unknown', unreadable } : { state: 'ok', unreadable: [] }
}

/** Playwright 的"等不到"是合法读数（元素不在这页上），其余错误才是探针自己坏了 */
function isTimeoutLike(err) {
  return /Timeout/i.test(`${err?.name || ''} ${err?.message || ''}`)
}

/** 把"等一个元素可见"折算成 true/false/null（null = 探针坏了，不是"没有"） */
async function waitVisibleRead(promiseFactory, timeout) {
  try {
    return await promiseFactory()
      .waitFor({ state: 'visible', timeout })
      .then(
        () => true,
        (err) => {
          if (isTimeoutLike(err)) return false
          throw err
        }
      )
  } catch {
    return null
  }
}

/**
 * 通用错误结果容器这一路：可见 **且** 文案命中才算 `true`（`.el-result` 被业务页共用，
 * 单看可见会把"清空完成"的正常页判成 404）；可见但**读不到文案**算 `null`（旧实现
 * `.catch(() => '')` 折成空串 ⇒ 容器明明在页上却判"不是 404"，正是本函数立案的那条通道）。
 * 取文案走 `evaluate` 而不是 `innerText()`：后者自带 actionability 等待（默认 30s），
 * 会把一次 500ms 预算的探针拖成 30s（b88 §9 同一条——"轮询到落定"会被它偷成"轮询到超时"）。
 */
async function readErrorResultContainer(page, timeout) {
  const box = page.locator(ERROR_PAGE_CONTAINER_SELECTOR).first()
  const seen = await waitVisibleRead(() => box, timeout)
  if (seen !== true) return seen
  try {
    return ERROR_PAGE_TEXT_RE.test(await box.evaluate((el) => el.innerText))
  } catch {
    return null
  }
}

/** 正文这一路：只在"整页几乎没有正文、开头就是 404"时算命中的（表格里的 404 子串不算，b73 实证） */
async function readErrorPageBody(page) {
  try {
    const bodyText = await page.evaluate(
      (limit) => document.body.innerText.trim().substring(0, limit),
      ERROR_PAGE_BODY_LIMIT
    )
    return /^404\b/.test(bodyText) && bodyText.length < ERROR_PAGE_BODY_MAX_LEN
  } catch {
    return null
  }
}

/**
 * 浏览器侧三态探针（`main.mjs::is404Page` 与 `deep-e2e.mjs::safeGoto` 共用这一份）。
 * 本函数**不抛错**：读不出来折算成 `unknown` + 点名是哪一路，由调用方决定结局——
 * 两套件因此共用同一条"证不了"通道，不会一边抛错、一边吞成通过。
 *
 * 四路读数**并发**取（`Promise.all`）：两枚容器选择器都得拿到完整预算，串联等待要么
 * 把每次调用变成 `2 × timeout`（主套件 34 个调用点、deep 每个页面都要过一次 ⇒ 全量轮白付几分钟），
 * 要么把预算对半砍（那等于把判据改松）。并发还保住了"两枚选择器各判各的"：合并成一条
 * `A, B` 选择器时 `.first()` 取的是**文档序**第一个命中，业务页里一个排在前头的 `.el-result`
 * 会把真正的 404 根容器挡在后面 ⇒ 真 404 判成"不是"（假绿方向，比慢更坏）。
 *
 * @param {import('playwright').Page} page
 * @param {{timeout?:number}} [options] `timeout` = 等容器出现的预算（等不到算"不在"）
 * @returns {Promise<{state:'error'|'ok'|'unknown', unreadable:string[], detail:string}>}
 */
export async function probeErrorPage(page, options = {}) {
  const { timeout = 1000 } = options

  let urlHit = null
  try {
    urlHit = ERROR_PAGE_URL_RE.test(page.url())
  } catch {
    urlHit = null
  }

  const [dedicatedHit, containerHit, bodyHit] = await Promise.all([
    waitVisibleRead(() => page.locator(ERROR_PAGE_DEDICATED_SELECTOR).first(), timeout),
    readErrorResultContainer(page, timeout),
    readErrorPageBody(page)
  ])

  const { state, unreadable } = classifyErrorPage({ urlHit, dedicatedHit, containerHit, bodyHit })
  return {
    state,
    unreadable,
    detail: `urlHit=${urlHit}, dedicatedHit=${dedicatedHit}, containerHit=${containerHit}, bodyHit=${bodyHit}`
  }
}

/**
 * SPA 切页（两套件唯一实现，b154 从 main 的功能 160 里抽出）。
 *
 * 为什么必须有共享实现而不是各写一份：整页 `goto` 会把 `<keep-alive>` 的实例连同页签一起重建
 * ⇒「离开缓存页时不再取数」「回来补采一轮」这类判据当场恒绿，摘掉被测代码也不红（b151 盘上变异 A
 * 立的正是这一条）。凡判"缓存页往返"的判据都必须走这一条通道，并自己回读前提（见 `spaInstanceReused` 那条纪律）。
 *
 * 三条形状约束都是真机探针实测出来的，不是推断（取证形状记于台账 b151 §6）：
 * ① `AppLink` 把 `<a>` 包在 `el-menu-item` **外面**（`<a><li>…</li></a>`），所以
 *    `.el-menu-item a[href=…]` 结构上永远匹配不到，只有 `.sidebar-container a[href=…]` 命中；
 * ② 分组展开状态由 `li.el-sub-menu` 的 `is-opened` 类给出，`aria-expanded` 这个版本根本没写
 *    ⇒ 判据只能读类名；把"未展开"读反就会点掉一个**已展开**的分组（探针实测：可见 200×44 → 0×0），
 *    于是导航通道在自己手里被关掉，红出来的是"点不到"而不是"没有这条通道"；
 * ③ 展开是带过渡的（`el-collapse-transition-*`），点完标题那一刻锚点尺寸仍可能是 0
 *    ⇒ 必须轮询到可见再点，不能点完就断言。
 *
 * 优先点页签（按 `data-path`，路径就是路由身份，不靠标题文案——locale 一改文案就漂），
 * 页签还不存在时点侧栏 `router-link`。返回"到没到"，到达由 `location.pathname` **轮询**实证
 * （不是"点击返回成功"——AGENTS 前端归一规范 §3③）。
 *
 * `via`（b155）：`'any'`（默认，保持上面那条次序）| `'tab'` | `'menu'`。
 * **为什么需要 `'menu'` 这一档，而不是让所有人都走默认**：页签的 `to` 是
 * `{ path: tag.path, query: tag.query }`，而 `moveToCurrentTag` 在 `fullPath` 变化时会
 * `updateVisitedView(route)` ⇒ `tag.query` 被刷成**当前**查询串 ⇒ 点页签回来**必然带着**条件，
 * "URL 什么都没带"这个状态在这条路上结构性不出现。判 `republish` 那一支（切回来不取数、只把
 * 现状写回地址栏）的判据走页签，就等于把前提设在"永远不会成立"上——摘掉整个通道也不红
 * （b155 盘上变异 M-E/M-H 实测照常绿，正是这条）。侧栏 `router-link` 只给 path，
 * 那才是"从菜单再进一次"的原样动作。
 */
export async function spaNavigateTo(page, path, { arriveBudgetMs = 8000, expandBudgetMs = 4000, via = 'any' } = {}) {
  const delay = (ms) => new Promise((r) => setTimeout(r, ms))
  // 档位写错不得静默按默认档跑（"我点名要页签、实际走了侧栏"这件事必须响亮）
  if (via !== 'any' && via !== 'tab' && via !== 'menu') {
    throw new Error(`spaNavigateTo: 未知 via 档位 ${JSON.stringify(via)}（合法值 any|tab|menu）`)
  }

  const arrive = async () => {
    const deadline = Date.now() + arriveBudgetMs
    while (Date.now() < deadline) {
      const here = await page.evaluate(() => location.pathname).catch(() => '')
      if (here === path) return true
      await delay(200)
    }
    return false
  }

  const tab = page.locator(`.tags-view-item[data-path="${path}"]`).first()
  if (via !== 'menu' && (await tab.isVisible().catch(() => false))) {
    const clicked = await tab
      .click({ timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    if (clicked && (await arrive())) return true
  }
  // 点名要页签这条通道时，侧栏与展开回落在结构上都不许碰——
  // 否则"这条通道坏了"会被读成"换一条路走通了"（与默认档的"页签拒点 ⇒ 回落侧栏"刻意相反）
  if (via === 'tab') return false

  const link = page.locator(`.sidebar-container a[href="${path}"]`).first()
  if (await link.isVisible().catch(() => false)) {
    const clicked = await link
      .click({ timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    if (clicked && (await arrive())) return true
  }

  // 分组折叠着 ⇒ 只点开**尚未展开**的祖先分组（点开已展开的等于把它关掉）
  const expanded = await page
    .evaluate((p) => {
      const anchor = document.querySelector(`.sidebar-container a[href="${p}"]`)
      if (!anchor) return false
      let opened = false
      let node = anchor.parentElement
      while (node && node !== document.body) {
        if (node.classList?.contains('el-sub-menu') && !node.classList.contains('is-opened')) {
          const title = node.querySelector(':scope > .el-sub-menu__title')
          if (title) {
            title.click()
            opened = true
          }
        }
        node = node.parentElement
      }
      return opened
    }, path)
    .catch(() => false)
  if (!expanded) return false

  const deadline = Date.now() + expandBudgetMs
  while (Date.now() < deadline) {
    if (await link.isVisible().catch(() => false)) break
    await delay(150)
  }
  const retried = await link
    .click({ timeout: 5000 })
    .then(() => true)
    .catch(() => false)
  return retried && (await arrive())
}

/**
 * 缓存页往返后「实例被复用」的读数（两套件唯一实现，b154 从 main 的功能 160 里抽出）。
 *
 * 为什么这条腿必须存在：keep-alive 名单装的是路由名、组件名是另一个（b151 立的那条）⇒ 全站缓存
 * 从未命中 ⇒ "切页签"等于"重建实例"，于是"离开后不再取数""回来补采一轮""作废后选项回来了"这类
 * 结论**全部由重建满足**，摘掉被测代码也不红（b151 盘上变异 A 实测）。凡判"缓存页往返"的判据，
 * 都必须先证明"这还是同一个实例"，而这不是"我点了页签"能推断出来的。
 *
 * 三条形状约束都是盘上实测出来的，不是推断：
 * ① 别的视图根节点同样叫 `.app-container`，在**另一页**上读必然读不到这枚标记
 *    ——那会把"复用正常"报成"前提不成立"（AGENTS ⑯(a)：判据读的是哪个节点）；
 * ② `AppMain` 的 `<Transition mode="out-in">` 让**离场的上一页节点在过渡期间仍留在文档里**
 *    （b131 立过这条：看得见、命中得到、但已失效），且 `location.pathname` 在导航那一刻就变了
 *    ⇒ "路径已是本页"完全不等于"读到的是本页的 DOM"；
 * ③ 由此，"文档里只剩一个容器"也**还不是**落定条件——b151 的 ⑫⑬ 首跑正是采到
 *    `容器1/标记0`（那一个是正在离场的字典页容器），而同样的两拍在 ⑭ 读成 `容器1/标记1`。
 *    落定必须取「路径是本页、容器只剩一个、且那一个就是带标记的那一个」（AGENTS ㉞：由事实判落定）。
 *
 * 读数取不到（evaluate 抛错）时返回 `hosts:-1/marked:-1` 而不是 0——"不知道"不得读成"没有标记"
 * （`NaN > 容差` 恒 false 同族），而 `settled`  consequently 恒 false，调用方据此判前提不成立。
 */
export async function spaMarkedInstanceReused(page, { path, markKey, markValue, budgetMs = 6000 } = {}) {
  const delay = (ms) => new Promise((r) => setTimeout(r, ms))
  const deadline = Date.now() + budgetMs
  let last = { onPage: false, hosts: -1, marked: -1, settled: false }
  for (;;) {
    const read = await page
      .evaluate(
        ({ p, key, value }) => {
          const hosts = [...document.querySelectorAll('.app-main .app-container')]
          return {
            onPage: location.pathname === p,
            hosts: hosts.length,
            marked: hosts.filter((h) => h[key] === value).length
          }
        },
        { p: path, key: markKey, value: markValue }
      )
      .catch(() => ({ onPage: false, hosts: -1, marked: -1 }))
    last = { ...read, settled: read.onPage && read.hosts === 1 && read.marked === 1 }
    if (last.settled) break
    if (Date.now() >= deadline) break
    await delay(200)
  }
  return last
}

/**
 * 搜索结果"DOM 行数 == 本次响应自己的 rows 长度"判据（b195，fail-closed 收口）。
 *
 * serverRows 由**本次响应体**解析得到（不是共享接口的 latest total，那是别的请求的结果）。
 * - `serverRows >= 0`：真值对账，DOM 行数必须精确相等；
 * - `serverRows < 0`：响应体没能解析出行数（非 JSON / 流式 / 压缩 / 形状不符）⇒ **不可对账**，
 *   返回 false（fail-closed）。旧实现退回 `state.settled`（"有行即落定"），会被搜索前的陈旧
 *   DOM 骗过——那正是这条判据注释自己记录的缺陷形态。
 *
 * 合法空表走 `rows=[] ⇒ serverRows=0 ⇒ domRows===0` 通过；不要把"真返回空"与"没解析到"
 * 混成同一档 settled 兜底。调用方须先给响应体异步解析留出窗口，避免解析未完成时误判不可对账。
 */
export function searchRenders(serverRows, domRows) {
  if (typeof serverRows !== 'number' || serverRows < 0 || !Number.isFinite(serverRows)) return false
  return domRows === serverRows
}
