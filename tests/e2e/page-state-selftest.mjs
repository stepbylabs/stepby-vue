/**
 * 页面确定态 + 落定轮询判据自检（批七十四 T1 立，批一百五十扩；常驻工具，非用例门禁）
 *
 * 为什么必须有：`judgePageLoaded` 是 main.mjs 与 deep-e2e.mjs **共用**的确定态判据
 * （合计上千条断言的成败都由它决定）。它坏掉的方式不是抛错，而是**悄悄放宽**——
 * 例如把"作用域"写回 `document.body`，白屏就重新变成 ✅，而 1053 条断言一条都不会红。
 * 所以自检不依赖浏览器：直接喂合成探针数据，验"空壳必须判红、合法形态必须判绿"。
 *
 * b150 扩的第二组针对 `pollToSettle`（"落定只能由事实判"的唯一实现，M21 抽屉与 F101 下拉共用）。
 * 它的坏法同样不是抛错，而是**把"等满了"读成"等到了"**：所以合成用例必须分别造出
 * "稳定但谓词为假""每拍都在变""取尽重复"三种形状，并各配一条方向相反的对照组——
 * 只留一条"能落定"的正控，退化成 `return true` 的实现照样绿。
 * 接线反查钉住两套件**仍在调用**这一份实现（改回手写循环就红），并自带两条反证证明
 * 这条反查自己会红（注释里的调用不算、真实调用必须认得出）。
 *
 * b154 扩的第三组钉的是**另一族恒绿**：keep-alive 判据用整页 `goto` 切页时，实例连同页签一起被
 * 重建，于是"离开缓存页不再取数""回来补采一轮"这两类结论**由重建本身满足**，摘掉产品代码也不红
 * （b151 盘上变异 A 立的正是这一条）。`spaNavigateTo` / `spaMarkedInstanceReused` 把"确实走了 SPA
 * 通道"与"还是同一个实例"做成两条可证伪的前提腿，本组因此必须同时造出四种**判否**形状：
 * 点了但路径没变（点击≠落地，前言 ⑭）、祖先已展开时不得再点它（点一下就把通道关掉）、
 * 离场容器永不退场、容器一张却没有任何标记（= 被重建）。两条腿各配一个反向参数用例
 * （markKey / markValue 传错都必须判否），否则"读数恒真"这种坏法结构上抓不到。
 *
 * 运行：node tests/e2e/page-state-selftest.mjs   （EXIT=0 且打印 SYNTH_OK 为通过）
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  judgePageLoaded,
  PAGE_STATE_PROBE,
  MIN_SCOPE_TEXT,
  pollToSettle,
  classifyErrorPage,
  probeErrorPage,
  errorPageCopyHit,
  ERROR_PAGE_READS,
  ERROR_PAGE_DEDICATED_SELECTOR,
  ERROR_PAGE_CONTAINER_SELECTOR,
  ERROR_PAGE_TEXT_RE,
  ERROR_PAGE_URL_RE,
  ERROR_PAGE_COPY_SPEC,
  ERROR_PAGE_COPY_PROBE,
  RENDER_SNAPSHOT_PROBE,
  isMountedSettled,
  unmountedDetail,
  spaNavigateTo,
  spaMarkedInstanceReused,
  searchRenders
} from './page-state.mjs'

/** 外壳选择器（**拼出来**：写全的话"消费者不得自带选择器"那条反查会匹配到自己这一行，㉔/㊴②） */
const LOADER_SELECTOR = '#loader' + '-wrapper'

const mk = (over = {}) => ({
  hasLayout: true,
  contentNodes: 3,
  scopeText: 200,
  emptyState: false,
  crashed: false,
  notFound: false,
  msgToast: 0,
  ...over
})

const cases = [
  // ---- 必须判绿（"为规范把合法页挡掉"同样是缺陷）----
  { name: '正常列表页', v: mk(), want: true },
  { name: '空态页（无数据，业务上合法）', v: mk({ contentNodes: 1, emptyState: true, scopeText: 30 }), want: true },
  { name: 'iframe 型页面（swagger，innerText 可为 0）', v: mk({ contentNodes: 1, scopeText: 0 }), want: true },
  { name: '纯文本页（文本刚过下限）', v: mk({ contentNodes: 0, scopeText: MIN_SCOPE_TEXT }), want: true },
  { name: '无布局页（登录页）', v: mk({ hasLayout: false }), want: true },
  // ---- 必须判红（改造前这四种全都记 ✅）----
  { name: '空壳：内容区无元素也无文本', v: mk({ contentNodes: 0, scopeText: 0 }), want: false },
  {
    name: '外壳噪声：仅导航文字（改造前 body.innerText>0 恒真）',
    v: mk({ contentNodes: 0, scopeText: MIN_SCOPE_TEXT - 1 }),
    want: false
  },
  { name: '崩页（ErrorBoundary）', v: mk({ crashed: true }), want: false },
  { name: '落 404 容器', v: mk({ notFound: true }), want: false },
  { name: '残留错误 Toast', v: mk({ msgToast: 2 }), want: false },
  // 多因并存时不得只报第一条（台账要求逐项给出实测量）
  { name: '崩页 + Toast 同时成立', v: mk({ crashed: true, msgToast: 1 }), want: false }
]

const failures = []
for (const c of cases) {
  const got = judgePageLoaded(c.v).ok
  if (got !== c.want) failures.push(`${c.name}: 期望 ok=${c.want}，实际 ok=${got}`)
}

// 反向探针：崩溃/404/Toast 三条必须各自出现在 reasons 里（否则"红了也说不清为什么"）
const reasonsOf = (v) => judgePageLoaded(v).reasons.join(' / ')
const pinChecks = [
  ['崩页', reasonsOf(mk({ crashed: true })), 'ErrorBoundary'],
  ['404', reasonsOf(mk({ notFound: true })), '404'],
  ['Toast', reasonsOf(mk({ msgToast: 3 })), 'Toast'],
  ['空壳', reasonsOf(mk({ contentNodes: 0, scopeText: 0 })), 'contentNodes=0']
]
for (const [label, text, needle] of pinChecks) {
  if (!text.includes(needle)) failures.push(`${label} 的失败原因未点名实测依据（应含 ${needle}）：${text}`)
}

// ---------------------------------------------------------------------------
// pollToSettle（落定轮询）——批一百五十新增，M21 与 main F101 共用这一份实现
// ---------------------------------------------------------------------------
// 判据与合成夹具都**不碰浏览器**：`read` 由用例注入，于是"等没等到终态"这件事可以逐条证伪。
const seqRead = (list) => {
  let i = 0
  return async () => list[Math.min(i++, list.length - 1)]
}
const risingRead = () => {
  let i = 0
  return async () => `x${++i}`
}
/** 在两值之间**来回切换**（永不连续相同）——用来证明"未落定"是真的没落定，而不是夹具停了 */
const pingPongRead = (list) => {
  let i = 0
  return async () => list[i++ % list.length]
}
const FAST = { deadlineMs: 120, intervalMs: 5 }

const settleCases = [
  {
    name: '快落定：连续两拍相同即认终态（默认 stableReads=2）',
    read: seqRead(['A']),
    opts: FAST,
    want: { settled: true, rounds: 2 }
  },
  {
    name: '中途变长后稳定：[外壳, 正文, 正文] ⇒ 第三拍才认，取到的必须是正文',
    read: seqRead(['外壳', '正文', '正文']),
    opts: FAST,
    want: { settled: true, rounds: 3, value: '正文' }
  },
  {
    name: '谓词为假但读数稳定 ⇒ 不得放行（"稳定"≠"正确"，这是本函数最容易写歪的一支）',
    read: seqRead(['A']),
    opts: { ...FAST, until: (v) => v === 'B' },
    want: { settled: false }
  },
  {
    name: '谓词中途转真 ⇒ 转真之后仍需连续两拍',
    read: seqRead(['A', 'B', 'B']),
    opts: { ...FAST, until: (v) => v === 'B' },
    want: { settled: true, rounds: 3 }
  },
  {
    name: '每拍都在变 ⇒ 预算走完 settled=false，绝不把最后一拍当终态',
    read: risingRead(),
    opts: FAST,
    want: { settled: false, minRounds: 2 }
  },
  {
    name: 'deadlineMs=0 也必须至少采一拍（调用方不得拿到 undefined）',
    read: seqRead(['A']),
    opts: { deadlineMs: 0, intervalMs: 5 },
    want: { settled: false, rounds: 1 }
  },
  {
    name: 'keyOf 判语义不判字节：键序不同而内容相同的两拍 ⇒ 落定（前言 ⑰）',
    read: pingPongRead([
      { a: 1, b: 2 },
      { b: 2, a: 1 }
    ]),
    opts: {
      ...FAST,
      keyOf: (v) =>
        Object.keys(v)
          .sort()
          .map((k) => `${k}=${v[k]}`)
          .join('&')
    },
    want: { settled: true, rounds: 2 }
  },
  {
    name: '对照组：同两拍走默认 keyOf（JSON 串含键序）⇒ 必须**不**落定（证明上一条落定来自 keyOf，不是夹具停住）',
    read: pingPongRead([
      { a: 1, b: 2 },
      { b: 2, a: 1 }
    ]),
    opts: FAST,
    want: { settled: false }
  },
  {
    name: '夹具自身的正控：seqRead 取尽后重复末值（否则上面几条"落定"全是夹具停了）',
    read: seqRead(['A', 'B']),
    opts: FAST,
    want: { settled: true, rounds: 3, value: 'B' }
  }
]

for (const c of settleCases) {
  const got = await pollToSettle(c.read, c.opts)
  const why = `settled=${got.settled} rounds=${got.rounds} value=${JSON.stringify(got.value)}`
  if (c.want.settled !== undefined && got.settled !== c.want.settled)
    failures.push(`${c.name}: 期望 settled=${c.want.settled}，实际 ${why}`)
  if (c.want.rounds !== undefined && got.rounds !== c.want.rounds)
    failures.push(`${c.name}: 期望 rounds=${c.want.rounds}，实际 ${why}`)
  if (c.want.minRounds !== undefined && got.rounds < c.want.minRounds)
    failures.push(`${c.name}: 期望 rounds>=${c.want.minRounds}，实际 ${why}`)
  if (c.want.value !== undefined && got.value !== c.want.value)
    failures.push(`${c.name}: 期望 value=${c.want.value}，实际 ${why}`)
  if (got.value === undefined)
    failures.push(`${c.name}: 一次都没采到 ⇒ 调用方拿到 undefined（预算为 0 时同样不得发生）`)
}

// 读数抛错必须**外抛**：吞掉会让"页面崩了"与"页面没内容"同形（读失败 ≠ 空数据）
let settleChecks = 0
let threw = null
try {
  await pollToSettle(
    async () => {
      throw new Error('evaluate 炸了')
    },
    { ...FAST }
  )
} catch (e) {
  threw = e
}
settleChecks++
if (!threw) failures.push('read() 抛错时 pollToSettle 不得吞掉（吞成 settled 或空值都是假绿）')
else if (!String(threw.message).includes('evaluate 炸了'))
  failures.push(`外抛的必须是原始错误，实际是：${threw.message}`)

// 接线反查：两套件必须**调用**这一份实现——注释里提一句不算（㉘：同一句纪律写两遍就有两个严格度）
const HERE = path.dirname(fileURLToPath(import.meta.url))
const LINE_COMMENT_RE = /^\s*(\/\/|\*|\/\*)/
/** 去掉整行注释后数真实调用点（`pollToSettle(` 在 import 行不出现，故无需再掩字符串） */
function countSettleCalls(src) {
  return src
    .split(/\r?\n/)
    .filter((l) => !LINE_COMMENT_RE.test(l))
    .reduce((n, l) => n + (l.match(/pollToSettle\(/g) || []).length, 0)
}
for (const file of ['main.mjs', 'deep-e2e.mjs']) {
  settleChecks++
  const src = fs.readFileSync(path.join(HERE, file), 'utf-8')
  if (countSettleCalls(src) < 1) {
    failures.push(`${file} 不再调用 pollToSettle ⇒ 落定轮询被改回手写循环，同一规则会长出第二份严格度`)
  }
}
// 反证：接线判据自己必须能红（否则它是一条恒真检查）
settleChecks++
if (countSettleCalls(`// await pollToSettle(() => x)\nconst a = 1`) !== 0) {
  failures.push('countSettleCalls 把注释里的调用算了进去 ⇒ 改名/摘除调用点不会被发现')
}
settleChecks++
if (countSettleCalls('const x = await pollToSettle(read, {})') < 1) {
  failures.push('countSettleCalls 认不出真实调用点 ⇒ 接线反查恒红，结局是被放宽')
}

// 探针与判据必须同源：探针返回的字段名若与判据不一致，改名会让判据静默失效
const PROBE_FIELDS = ['hasLayout', 'contentNodes', 'scopeText', 'emptyState', 'crashed', 'notFound', 'msgToast']
let probeFieldChecks = 0
for (const f of PROBE_FIELDS) {
  probeFieldChecks++
  if (!String(PAGE_STATE_PROBE).includes(f)) {
    failures.push(`探针不再产出字段 ${f}，但判据仍在读它 ⇒ 两者已漂移`)
  }
}

// ---------------------------------------------------------------------------
// 错误页三态（b154 收 b151 N-150-F）—— main / deep / a11y 三处共用的唯一实现
// ---------------------------------------------------------------------------
// 立的案不是"探针抛错"，而是**把"读不出来"折成"这一页不是 404"**：
// 旧实现 `innerText().catch(() => '')` / `evaluate(...).catch(() => '')` 拿到空串 ⇒ 返回
// `false` ⇒ 调用点那句 `record(N, 'x 页面加载', !is404)` 就把"页面上下文已销毁"记成 ✅（⑥/⑧）。
// 所以合成用例必须同时覆盖三个方向：命中 ⇒ error、确证不命中 ⇒ ok、**取不到 ⇒ unknown 并点名哪一路**。

const R = (over = {}) => ({ urlHit: false, dedicatedHit: false, containerHit: false, bodyHit: false, ...over })
const classifyCases = [
  { name: '四路全不命中 ⇒ ok（"确证不是"，不是"没查到"）', reads: R(), want: 'ok', wantUnreadable: [] },
  { name: 'URL 落在错误路由 ⇒ error', reads: R({ urlHit: true }), want: 'error' },
  {
    name: '404 专属容器 ⇒ error（判类不判文案 ⇒ 改文案/切英文不会让判据失明）',
    reads: R({ dedicatedHit: true }),
    want: 'error'
  },
  { name: '通用容器文案命中 ⇒ error', reads: R({ containerHit: true }), want: 'error' },
  { name: '正文以 404 独立开头 ⇒ error', reads: R({ bodyHit: true }), want: 'error' },
  {
    name: 'error 排在 unknown 之前：一路确证命中 + 一路读不出来 ⇒ 仍 error',
    reads: R({ containerHit: true, bodyHit: null }),
    want: 'error'
  },
  {
    name: '单路读不出来 ⇒ unknown 且点名那一路（不得只说"证不了"）',
    reads: R({ bodyHit: null }),
    want: 'unknown',
    wantUnreadable: [ERROR_PAGE_READS[3]]
  },
  {
    name: '多路读不出来 ⇒ 全部点名（红了要能逐条行动）',
    reads: R({ urlHit: null, dedicatedHit: null }),
    want: 'unknown',
    wantUnreadable: [ERROR_PAGE_READS[0], ERROR_PAGE_READS[1]]
  },
  {
    name: '四路全读不出来 ⇒ unknown（这一支最像"什么都没查到"，绝不能是 ok）',
    reads: { urlHit: null, dedicatedHit: null, containerHit: null, bodyHit: null },
    want: 'unknown',
    wantUnreadable: ERROR_PAGE_READS
  },
  {
    name: '对照组：false 与 null 必须不同形（把 null 折成 false 就是本案立的那条缺陷）',
    reads: R({ containerHit: false, bodyHit: false }),
    want: 'ok'
  }
]
for (const c of classifyCases) {
  const got = classifyErrorPage(c.reads)
  if (got.state !== c.want)
    failures.push(`${c.name}: 期望 ${c.want}，实际 ${got.state}（unreadable=${got.unreadable.join('|')}）`)
  if (c.wantUnreadable) {
    const want = c.wantUnreadable.join('|')
    if (got.unreadable.join('|') !== want)
      failures.push(`${c.name}: unreadable 期望点名 ${want}，实际 ${got.unreadable.join('|') || '（空）'}`)
  }
}

// ---- 浏览器侧探针：不碰真浏览器，用假 page 把"超时 / 非超时错 / 正常读数"三种结局造出来 ----
const mkTimeoutErr = () => Object.assign(new Error('Timeout 500ms exceeded'), { name: 'TimeoutError' })
const mkDeadErr = () => Object.assign(new Error('Target page, context or browser has been closed'), { name: 'Error' })
/** 假 locator：`wait='visible'|'timeout'|'error'`、`read='ok'|'fail'` */
const fakeBox = (state) => ({
  first: () => ({
    waitFor: ({ timeout }) => {
      if (typeof timeout !== 'number') return Promise.reject(new Error('waitFor 未收到数值 timeout ⇒ 预算参数丢了'))
      if (state.wait === 'visible') return Promise.resolve()
      if (state.wait === 'timeout') return Promise.reject(mkTimeoutErr())
      return Promise.reject(mkDeadErr())
    },
    evaluate: () => (state.read === 'fail' ? Promise.reject(mkDeadErr()) : Promise.resolve(state.text ?? ''))
  })
})
const fakePage = ({
  url = 'http://127.0.0.1:8080/system/user',
  dedicated,
  container,
  body,
  bodyFail = false
} = {}) => ({
  url: () => url,
  locator: (sel) => {
    if (sel === ERROR_PAGE_DEDICATED_SELECTOR) return fakeBox(dedicated || { wait: 'timeout' })
    if (sel === ERROR_PAGE_CONTAINER_SELECTOR) return fakeBox(container || { wait: 'timeout' })
    throw new Error(
      `探针用了未登记的选择器：${sel} ⇒ 两枚选择器必须各自判定（合并成一条逗号选择器时 .first() 取文档序，业务页的 .el-result 会把真 404 根容器挡在后面）`
    )
  },
  evaluate: () => (bodyFail ? Promise.reject(mkDeadErr()) : Promise.resolve(body ?? ''))
})

const probeCases = [
  {
    name: '正常列表页（两容器都等不到、正文很长）⇒ ok',
    page: fakePage({ body: '用户管理 共 15247 条操作记录，其中若干条编号里含 404 子串用于反证：' + 'x'.repeat(200) }),
    want: 'ok'
  },
  {
    name: '被重定向到 /404 ⇒ error（urlHit 单独一路就够，容器还没渲染也算）',
    page: fakePage({ url: 'http://127.0.0.1:8080/404?redirect=%2Fsystem%2Fuser' }),
    want: 'error'
  },
  {
    name: '404 根容器可见 ⇒ error（专属这一路**不读文案**：文案改了判据不能跟着失明）',
    page: fakePage({ dedicated: { wait: 'visible' }, body: 'x'.repeat(300) }),
    want: 'error'
  },
  {
    name: '.el-result 可见且文案含"页面不存在" ⇒ error（通用容器 + 文案相与才算命中的正控）',
    page: fakePage({ container: { wait: 'visible', text: '404错误!\n抱歉，你访问的页面不存在' } }),
    want: 'error'
  },
  {
    name: '业务页的 .el-result 可见但文案无关 ⇒ ok（把这条放宽成"容器可见即 404"会误判 3 个正常页）',
    page: fakePage({
      container: { wait: 'visible', text: '已清空完成' },
      body: '操作日志 清空完成 结果提示' + 'x'.repeat(120)
    }),
    want: 'ok'
  },
  {
    name: '.el-result 可见但文案读不出来 ⇒ unknown 点名容器这一路（旧实现在这里折成空串 ⇒ 判"不是 404"）',
    page: fakePage({ container: { wait: 'visible', read: 'fail' } }),
    want: 'unknown',
    wantUnreadable: [ERROR_PAGE_READS[2]]
  },
  {
    name: '容器文案里只是**含** 404（"共 404 条"）⇒ ok（数据子串不是错误页，b73 实测过的误判）',
    page: fakePage({ container: { wait: 'visible', text: '当前筛选共 404 条记录，第 2 页' }, body: 'y'.repeat(150) }),
    want: 'ok'
  },
  {
    name: '专属容器等待抛**非超时**错（上下文已销毁）⇒ unknown 点名专属这一路',
    page: fakePage({ dedicated: { wait: 'error' } }),
    want: 'unknown',
    wantUnreadable: [ERROR_PAGE_READS[1]]
  },
  {
    name: '只有正文这一路读不出来 ⇒ unknown 且只点名它（不得把三条都算成坏）',
    page: fakePage({ bodyFail: true }),
    want: 'unknown',
    wantUnreadable: [ERROR_PAGE_READS[3]]
  },
  {
    name: 'error 优先于 unknown（活体）：专属读不出来 + 通用文案命中 ⇒ error',
    page: fakePage({ dedicated: { wait: 'error' }, container: { wait: 'visible', text: '页面不存在' } }),
    want: 'error'
  },
  {
    name: '正文就是一行 404（短页面）⇒ error（正文这一路自己的正控）',
    page: fakePage({ body: '404' }),
    want: 'error'
  },
  {
    name: '正文以 404 开头但整页有正文 ⇒ ok（长度闸在位：否则表格页第一条单元格里一个 404 就变红）',
    page: fakePage({ body: '404 用户反馈编号见下 · ' + 'z'.repeat(160) }),
    want: 'ok'
  },
  {
    name: '归因凭证（⑧ 标签与判定同源）：detail 里必须写得出 bodyHit=null',
    page: fakePage({ bodyFail: true }),
    want: 'unknown',
    wantDetail: 'bodyHit=null'
  }
]
for (const c of probeCases) {
  const got = await probeErrorPage(c.page, { timeout: 500 })
  if (got.state !== c.want) failures.push(`${c.name}: 期望 ${c.want}，实际 ${got.state}（${got.detail}）`)
  if (c.wantUnreadable && got.unreadable.join('|') !== c.wantUnreadable.join('|'))
    failures.push(
      `${c.name}: unreadable 期望 ${c.wantUnreadable.join('|')}，实际 ${got.unreadable.join('|') || '（空）'}（${got.detail}）`
    )
  if (c.wantDetail && !got.detail.includes(c.wantDetail))
    failures.push(`${c.name}: detail 未写出 ${c.wantDetail}，实际 ${got.detail}`)
}

// ---- 浏览器侧文案探针（a11y 与 main 的渲染判据共用）：spec 必须带 flags ----
// `^\s*404\s*$` 丢了"非 `m`"这个 flag 就变成"任意一行恰好是 404"——数据单元格里的 404 会把
// 正常页判成错误页（main 里 tokenId 那次误判就是这一族的形状）。
let copySpecChecks = 0
const expectCopy = (name, cond) => {
  copySpecChecks++
  if (!cond) failures.push(`浏览器探针 spec：${name} 不成立`)
}
const rebuildUrl = () => new RegExp(ERROR_PAGE_COPY_SPEC.urlSource, ERROR_PAGE_COPY_SPEC.urlFlags)
const rebuildText = () => new RegExp(ERROR_PAGE_COPY_SPEC.textSource, ERROR_PAGE_COPY_SPEC.textFlags)
expectCopy('textFlags 与正则同源', ERROR_PAGE_COPY_SPEC.textFlags === ERROR_PAGE_TEXT_RE.flags)
expectCopy('urlFlags 与正则同源', ERROR_PAGE_COPY_SPEC.urlFlags === ERROR_PAGE_URL_RE.flags)
expectCopy('重建的 URL 正则认得出 /404?x=1', rebuildUrl().test('http://h/404?x=1'))
expectCopy('重建的文案正则不把"行内含 404"判成错误页', !rebuildText().test('编号 404 与 144804 的表格'))
// 这一条才是 flags 的**受力面**：`m` 把锚定支从"整串是 404"放宽成"任意一行是 404"，
// 而表格页的 innerText 里"某一列单独成行的 404"是常态（上面那条同串无 `m` 也判不出差别）。
expectCopy(
  '重建的文案正则不把"某一行恰好是 404"的多行正文判成错误页',
  !rebuildText().test('用户反馈列表\n404\n共 12 条')
)
expectCopy('重建的文案正则认得出 404 视图原文', rebuildText().test('404错误!\n抱歉，你访问的页面不存在'))
expectCopy('自检夹具正控：整串 404 命中锚定支', /^\s*404\s*$/.test('404'))
// 浏览器探针必须**自包含**：回调体里引用本文件的 import 绑定会在浏览器里抛 ReferenceError
// （`src/utils/e2eBrowserBoundary.guard.test.ts` 钉整棵树，这里再钉"这份探针的输入只有 spec"）
const probeSrc = String(ERROR_PAGE_COPY_PROBE)
for (const binding of ['ERROR_PAGE_', 'classifyErrorPage', 'probeErrorPage', 'HERE', 'fs.']) {
  expectCopy(`回调体不含本文件绑定 ${binding}`, !probeSrc.includes(binding))
}
expectCopy('裁决：三读全不命中 ⇒ 不是错误页', !errorPageCopyHit({ dedicated: false, urlHit: false, copyHit: false }))
expectCopy('裁决：urlHit 单独一路即算错误页', errorPageCopyHit({ dedicated: false, urlHit: true, copyHit: false }))

// ---- 接线反查：三份消费者必须都在调用这一份实现，且内联分类必须为 0 ----
let wiringChecks = 0
/** 剔行首注释后计数（注释里提一句不算接上，㉘/⑬） */
function countCalls(src, needle) {
  return src
    .split(/\r?\n/)
    .filter((l) => !LINE_COMMENT_RE.test(l))
    .reduce((n, l) => n + (l.split(needle).length - 1), 0)
}
/** 非注释行里是否出现某个"内联错误页分类"的形状（按**子串**判，不按正则：正则的元字符转义层数本身就是第二个洞，b149 §8.6） */
function inlineHits(src) {
  const lines = src.split(/\r?\n/).filter((l) => !LINE_COMMENT_RE.test(l))
  return INLINE_NEEDLES.filter((n) => lines.some((l) => l.includes(n)))
}
// 「把它 import 进来」不等于「用了它」：M-G 盘上变异（a11y 改回内联形状、import 原样留着）实测
// 单写常量名的那条腿照常绿 ⇒ 必须钉**传参形状**（`evaluate(<探针>,`），import 行产不出这个文本。
// 同样拼出来，免得说明文字自己成为 needle（㉔/㊴②）。
const PROBE_USE = 'evaluate(' + 'ERROR_PAGE_COPY_PROBE'
const SUITES = {
  'main.mjs': ['probeErrorPage(', PROBE_USE, 'errorPageCopyHit('],
  'deep-e2e.mjs': ['probeErrorPage('],
  'a11y-full.mjs': [PROBE_USE, 'errorPageCopyHit(']
}
// needle 一律**拼出来**：写全的话反查判据会匹配到自己这一行而恒绿（㉔/㊴②"反向 needle 不得出现在判据源码里"）。
// 只收"分类器自己的形状"（URL 正则、行锚定的 404、错误文案串），**不收选择器字面量**——
// `.wscn-http404-container` 在 deep 里还是**正向**断言（"404 视图必须渲染出来"）的参数，那是另一族判据。
const INLINE_NEEDLES = ['(404' + '|' + 'not-found)', '\\s*404' + '\\s*', '页面不' + '存在', 'Page Not' + ' Found']
for (const [file, needles] of Object.entries(SUITES)) {
  const src = fs.readFileSync(path.join(HERE, file), 'utf-8')
  for (const needle of needles) {
    wiringChecks++
    if (countCalls(src, needle) < 1)
      failures.push(`${file} 不再引用 ${needle} ⇒ 错误页判定被改回内联第二份（同一句纪律写两遍就有两个严格度，㉘）`)
  }
  wiringChecks++
  const inline = inlineHits(src)
  if (inline.length > 0) failures.push(`${file} 里仍有内联错误页分类的形状：${inline.join(' / ')} ⇒ 判据漂回第二份实现`)
}
// 反证一：接线判据自己必须能红（注释里提一句不算、摘掉调用点要认得出）
wiringChecks += 2
if (countCalls(`// await probeErrorPage(page)\nconst a = 1`, 'probeErrorPage(') !== 0)
  failures.push('countCalls 把注释里的引用算成了调用 ⇒ 摘掉调用点不会被发现')
if (countCalls('const x = await probeErrorPage(page, {})', 'probeErrorPage(') < 1)
  failures.push('countCalls 认不出真实调用点 ⇒ 接线反查恒红，结局是被放宽')
// 反证二：内联分类的判据必须真能抓到坏形状（否则它是一条恒绿的检查）
wiringChecks++
// 夹具里的坏形状在**运行时**才拼成连续文本（源码里不出现连续字面串，免得反查的 needle 与
// 它自己的说明文本互相顶包，㉘/74(d)），但拼出来与真实第二份实现逐字符相同（㉓：夹具形状 = 产出形状）。
const SYNTH_INLINE = [
  '  const re = /\\/' + '(404|not-found)' + '(?:[/?#]|$)/',
  '  const bad = /(^|' + '\\n)\\s*404\\s*' + '(\\n|$)/.test(txt)',
  "  const zh = '" + '页面不' + '存在' + "'",
  "  const en = '" + 'Page Not' + ' ' + 'Found' + "'"
].join('\n')
const synthHits = inlineHits(SYNTH_INLINE)
if (synthHits.length !== INLINE_NEEDLES.length)
  failures.push(
    `内联分类反查抓不到合成坏形状（命中 ${synthHits.length} 条 / 应 ${INLINE_NEEDLES.length} 条：${synthHits.join(' | ')}）⇒ 真实第二份实现会照样绿`
  )
// 反证三：注释里的同形文本不得算成内联分类（否则改一句说明文字就被判红，判据成了噪声源）
wiringChecks++
const SYNTH_COMMENT = ['  // 这里以前写的是 (404' + '|' + 'not-found) 与 页面不' + '存在', '  const a = 1'].join('\n')
if (inlineHits(SYNTH_COMMENT).length !== 0)
  failures.push('inlineHits 把注释里的形状算成了内联分类 ⇒ 写说明文字就会被判红')
// 正控：page-state.mjs 自己必须仍然持有这些形状（否则上面那条"0 处"会因为整条判据消失而恒绿，⑥）
const ownSrc = fs.readFileSync(path.join(HERE, 'page-state.mjs'), 'utf-8')
for (const [label, needle] of [
  ['专属容器选择器', ERROR_PAGE_DEDICATED_SELECTOR],
  ['通用容器选择器', ERROR_PAGE_CONTAINER_SELECTOR],
  ['URL 正则', INLINE_NEEDLES[0]],
  ['文案正则', INLINE_NEEDLES[2]]
]) {
  wiringChecks++
  if (!ownSrc.includes(needle))
    failures.push(`${label} 不在 page-state.mjs 里了 ⇒ 唯一实现被拆走，反查的"0 处"不再有含义`)
}

// ---------------------------------------------------------------------------
// 挂载落定尺（b154 收 F33 的固定 sleep）
//
// 立案是 b154 增量轮的盘上实测，不是推断：同一判据独跑 `--feature=33` 17/17 绿，整轮跑到
// 第 9 个功能时 `/403` 红在「正文只剩 index.html 外壳」。旧尺是 `waitUntil:'load'` +
// 固定 sleep——那句话只证明"我等了 N 毫秒"，不证明页面到了终态（前言 ㉞ 第③洞在导航面的断面），
// 而照着这次红去做的动作必然是"把 N 调大"，也就是把判据关掉（⑯(c)）。
//
// ⚠ 第二版（正文长度下限 40）也被**同一批的真浏览器轮**证伪：`/403`·`/500`·`/network-error`
// 渲染完的 innerText 实测 30 / 29 / 29 字 ⇒ 三条合法页全判红、红在尺上（`96 拍 / 15112ms`）。
// 本组因此把"合法短正文页必须落定"签成一条**受力用例**（下面 MOUNT_WANT 那一族）——
// 它不是装饰：正是这条用例把长度启发式判成缺陷的。
// ---------------------------------------------------------------------------
const mkSnap = (over = {}) => ({ shell: false, text: '已渲染的业务内容'.repeat(6), ...over })
const MOUNT_WANT = '业务终态标记'
const mountCases = [
  // 必须判"未落定"的六种形状
  {
    name: '外壳元素仍在 DOM（正文再长也不算挂载）',
    v: mkSnap({ shell: true, text: 'x'.repeat(80) }),
    wants: [],
    want: false
  },
  { name: '已挂载但正文为空（布局还没渲染出东西）', v: mkSnap({ text: '' }), wants: [], want: false },
  { name: 'text 不是字符串（读数形状坏了不得猜）', v: { shell: false, text: null }, wants: [], want: false },
  // fail-closed 那一支：shell 字段缺失时 `!v.shell` 会成立 ⇒ 必须严格相等，
  // 否则探针改名/漏字段这件事会被读成"已挂载"（与 `NaN > 容差` 恒 false 同族）
  { name: 'shell 字段缺失（undefined 不得当成 false）', v: { text: 'x'.repeat(80) }, wants: [], want: false },
  {
    name: '期望内容还没到（中间态：非空但不含待观察词）',
    v: mkSnap({ text: '跳转到主内容' }),
    wants: [MOUNT_WANT],
    want: false
  },
  {
    name: '期望词只命中一部分 ⇒ 不算落定',
    v: mkSnap({ text: MOUNT_WANT }),
    wants: [MOUNT_WANT, '另一个词'],
    want: false
  },
  // 必须判"已落定"——"为把合法页也挡掉"同样是缺陷（前端归一规范 §2 的第二方向）
  { name: '无待观察词：已挂载且正文非空即落定', v: mkSnap(), wants: [], want: true },
  {
    name: '合法短正文错误页必须落定（/403 实测 30 字那一族）',
    v: mkSnap({ text: `403 ${MOUNT_WANT}` }),
    wants: ['403'],
    want: true
  },
  { name: '期望词全部命中即落定', v: mkSnap({ text: `A ${MOUNT_WANT} B` }), wants: [MOUNT_WANT, 'B'], want: true },
  { name: 'wants 传空数组而非 undefined（缺省不得当成"全不命中"）', v: mkSnap(), wants: undefined, want: true }
]
let mountChecks = 0
for (const c of mountCases) {
  mountChecks++
  const got = isMountedSettled(c.v, c.wants)
  if (got !== c.want)
    failures.push(`挂载落定判据「${c.name}」：期望 ${c.want}，实际 ${got} ⇒ 这一拍会被当成终态 / 终态被拒`)
}
// 活体对照：谓词必须**真的喂进 pollToSettle**。只单测谓词的话，"稳定但谓词为假"那一支
// 由 pollToSettle 自己决定，两处各写各的必然漂（㉘）。
// 「已挂载、正文非空、但期望内容还没到」必须**连续两拍**：只给一拍时，摘掉待观察词这一维的
// 变异会在下一拍（内容已齐）才落定，`rounds` 仍是序列长度 ⇒ 这条活体对照不受力
// （N-B 首跑实测就是这里漏的：夹具只给一拍时红 2 条而不是 4 条）。
const mountSeq = [
  { shell: true, text: '正在加载系统资源' + 'a'.repeat(40) },
  { shell: true, text: '正在加载系统资源' + 'a'.repeat(40) },
  { shell: false, text: '跳转到主内容' },
  { shell: false, text: '跳转到主内容' },
  { shell: false, text: `403 ${MOUNT_WANT}` },
  { shell: false, text: `403 ${MOUNT_WANT}` }
]
const mountUntil = (v) => isMountedSettled(v, [MOUNT_WANT])
let mountCursor = 0
const liveSettle = await pollToSettle(async () => mountSeq[Math.min(mountCursor++, mountSeq.length - 1)], {
  until: mountUntil,
  deadlineMs: 100000,
  intervalMs: 1
})
mountChecks += 2
if (liveSettle.settled !== true || liveSettle.rounds !== mountSeq.length)
  failures.push(
    `加载中/中间态的两拍被当成落定（settled=${liveSettle.settled} / rounds=${liveSettle.rounds} / 应 true·${mountSeq.length}）` +
      ` ⇒ "外壳已换、期望内容还到了"那一拍会冒充终态`
  )
if (!liveSettle.value.text.includes(MOUNT_WANT))
  failures.push(`落定时取到的不是最后一拍读数：${JSON.stringify(liveSettle.value).slice(0, 60)}`)
// 永不挂载那一支：必须走完预算并交回 settled:false（调用方据此判红，不得洗成 SKIP）
const neverSettle = await pollToSettle(async () => ({ shell: true, text: 'x'.repeat(80) }), {
  until: mountUntil,
  deadlineMs: 30,
  intervalMs: 1,
  stableReads: 2
})
mountChecks++
if (neverSettle.settled !== false || neverSettle.rounds < 2)
  failures.push(
    `恒为加载中却没有走完预算（settled=${neverSettle.settled} / rounds=${neverSettle.rounds}）⇒ 哨兵方向坏了，` +
      `"页面没起来"会被读成"落定了"`
  )
// 恒不命中那一支（挂载了但期望内容永不到）同样必须走完预算
const neverWant = await pollToSettle(async () => ({ shell: false, text: '跳转到主内容' }), {
  until: mountUntil,
  deadlineMs: 30,
  intervalMs: 1,
  stableReads: 2
})
mountChecks++
if (neverWant.settled !== false)
  failures.push('已挂载但期望内容永不出现却报落定 ⇒ 待观察词这一维不承重，中间态会冒充终态')
// 未落定的归因文案必须三分因：动作不同（查产物/服务 ↔ 查布局渲染 ↔ 查这页该渲染什么）
const s = { waitedMs: 1234, rounds: 8, deadlineMs: 15000 }
const dShell = unmountedDetail({ shell: true, text: '正在加载系统资源' }, s, [MOUNT_WANT])
const dEmpty = unmountedDetail({ shell: false, text: '' }, s, [MOUNT_WANT])
const dWant = unmountedDetail({ shell: false, text: '跳转到主内容' }, s, [MOUNT_WANT])
mountChecks += 4
if (!dShell.includes('未挂载') || !dShell.includes(LOADER_SELECTOR))
  failures.push(`外壳未挂载的文案不含归因事实：${dShell.slice(0, 60)}`)
if (dEmpty.includes('未挂载') || !dEmpty.includes('正文为空'))
  failures.push(`「已挂载但正文为空」被写成别的成因 ⇒ 归因把人支使去查产物而不是查渲染（⑨ 的又一形态）`)
if (!dWant.includes(MOUNT_WANT) || !dWant.includes('期望内容'))
  failures.push(`未等到期望内容的文案没点名是哪个词：${dWant.slice(0, 80)}`)
if (new Set([dShell, dEmpty, dWant]).size !== 3) failures.push('三种未落定成因文案两两同形 ⇒ 无法归因')
for (const [name, d] of [
  ['未挂载', dShell],
  ['正文为空', dEmpty],
  ['期望内容未到', dWant]
]) {
  mountChecks++
  if (!d.includes(`${s.waitedMs}ms`) || !d.includes('正文实测'))
    failures.push(`${name} 的文案缺落定实测（等待时长或正文字数）：${d.slice(0, 80)}`)
}
// 浏览器探针必须自包含（与文案探针同一条纪律）：回调体引用本文件绑定 ⇒ 浏览器里抛
// ReferenceError ⇒ 被外层 catch 吞掉就是"永远未落定"，红得完全归不了因。
for (const binding of ['ERROR_PAGE_', 'classifyErrorPage', 'pollToSettle', 'isMountedSettled', 'HERE', 'fs.']) {
  mountChecks++
  if (String(RENDER_SNAPSHOT_PROBE).includes(binding))
    failures.push(`挂载探针回调体里引用了本文件绑定 ${binding} ⇒ 浏览器上下文里不存在这个 name`)
}
// ---- 落定接线的反查：唯一实现自带三条纪律，消费者只许调用它 ----
// 面一律收窄到"被约束的那一段"：全文反查会同时被"别处合法的 sleep"灌满假红、
// 被"摘掉本段的 sleep"漏成真绿（㉞ 计数面选错 / ㊴② 检查范围收窄到函数体）。
/**
 * 取"函数头之后的**函数体**"。
 * ⚠ 必须**先跳过形参括号**再找第一个 `{`：`waitRenderSettled(page, { wants = [] } = {})` 的形参里
 * 就有花括号，"声明后第一个花括号"会把**参数默认值**当成函数体（b140 §3.3 的同一枚洞在参数带对象
 * 默认值这一形状上第三次露头；本组反查第一次真跑就红在这里，函数体只截到 52 字符）。
 * 括号推进时按引号状态跳过字符串，否则 `header: string = "("` 这类默认值会把配平算歪（b140 (h) 同族）。
 */
function jsFunctionBody(src, header) {
  const at = src.indexOf(header)
  if (at < 0) return null
  let i = at + header.length - 1 // 函数头末尾那个 "("
  let depth = 0
  for (; i < src.length; i += 1) {
    const c = src[i]
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(src, i)
      continue
    }
    if (c === '(') depth += 1
    else if (c === ')') {
      depth -= 1
      if (depth === 0) break
    }
  }
  if (depth !== 0) return null
  const open = src.indexOf('{', i + 1)
  if (open < 0) return null
  let braces = 0
  for (let k = open; k < src.length; k += 1) {
    const c = src[k]
    if (c === "'" || c === '"' || c === '`') {
      k = skipString(src, k)
      continue
    }
    if (c === '{') braces += 1
    else if (c === '}') {
      braces -= 1
      if (braces === 0) return src.slice(open + 1, k)
    }
  }
  return null
}
/** 从引号起始处走到闭合处（模板串的 `${}` 不展开：本仓被约束的这几段里没有嵌表达式的模板串） */
function skipString(src, start) {
  const q = src[start]
  for (let k = start + 1; k < src.length; k += 1) {
    if (src[k] === '\\') k += 1
    else if (src[k] === q) return k
  }
  return src.length
}
/** 剔行首注释后的代码行（注释里提一句不算接上，也不算违例，㉘/⑬） */
function codeLinesOf(body) {
  return body.split(/\r?\n/).filter((l) => !LINE_COMMENT_RE.test(l))
}
const SLEEP_NEEDLE = 'wait' + 'ForTimeout('
const SETTLE_NEEDLE = 'waitRender' + 'Settled('
/**
 * 一个消费文件对"落定"这件事的合规性：调用数必须够（撤掉一处就要红，66(c)：
 * "这个文件里提到过它"不能证明"每个入口都接了它"）、固定 sleep 不得回来、
 * 外壳选择器不得自带（那是唯一实现的私有事实）。
 * @returns {string[]} 缺口清单（空 ⇒ 合规）
 */
function settleWiringGaps(src, { minCalls, sleepCap }) {
  const gaps = []
  const calls = countCalls(src, SETTLE_NEEDLE)
  if (calls < minCalls) gaps.push(`调用 ${calls} 处，至少 ${minCalls} 处`)
  const sleeps = countCalls(src, SLEEP_NEEDLE)
  if (sleeps > sleepCap) gaps.push(`固定 sleep ${sleeps} 处，上限 ${sleepCap} 处`)
  if (codeLinesOf(src).some((l) => l.includes(LOADER_SELECTOR))) gaps.push(`自带外壳选择器 ${LOADER_SELECTOR}`)
  return gaps
}
const mainSrc = fs.readFileSync(path.join(HERE, 'main.mjs'), 'utf-8')
const a11ySrc = fs.readFileSync(path.join(HERE, 'a11y-full.mjs'), 'utf-8')

// ① 唯一实现自己必须仍然走那条尺（"消费者都在调用一个空壳"是最隐蔽的失效形态，⑥）
const ownSettleBody = jsFunctionBody(ownSrc, 'export async function waitRenderSettled(')
mountChecks++
if (ownSettleBody === null) {
  failures.push('waitRenderSettled 函数体取不到 ⇒ 唯一实现已不存在，本组所有接线判据全部不作数')
} else if (ownSettleBody.length < 80 || ownSettleBody.length > 4000) {
  failures.push(
    `waitRenderSettled 函数体长度 ${ownSettleBody.length} 不在可信区间 ⇒ 花括号配平坏了，不得据此判任何结论`
  )
} else {
  const own = codeLinesOf(ownSettleBody)
  for (const needle of ['pollToSettle(', 'isMountedSettled(v, wants)', 'RENDER_SNAPSHOT_PROBE', 'stableReads: 2']) {
    mountChecks++
    if (!own.some((l) => l.includes(needle)))
      failures.push(`waitRenderSettled 体内不再出现 ${needle} ⇒ 落定的三条纪律（轮询 / 谓词 / 探针 / 连续两拍）被拆走`)
  }
}

// ② 主套件：钉在 visitPageRendered 函数体（这一族判据被约束的就是这一段）
const visitBody = jsFunctionBody(mainSrc, 'async function visitPageRendered(')
mountChecks++
if (visitBody === null) {
  failures.push('visitPageRendered 函数体取不到 ⇒ 采集面坏了，本组"接线 / 内联 sleep"两条判据全部不作数')
} else if (visitBody.length < 600 || visitBody.length > 20000) {
  failures.push(`visitPageRendered 函数体长度 ${visitBody.length} 不在可信区间 ⇒ 花括号配平坏了，不得据此判任何结论`)
} else {
  const lines = codeLinesOf(visitBody)
  mountChecks++
  if (!lines.some((l) => l.includes(SETTLE_NEEDLE)))
    failures.push('visitPageRendered 体内不再调用落定唯一实现 ⇒ 挂载落定被改回各自手写，唯一实现失去消费者')
  mountChecks++
  if (lines.some((l) => l.includes(SLEEP_NEEDLE)))
    failures.push(
      'visitPageRendered 体内仍有固定 sleep ⇒ "等了 N 毫秒"重新冒充终态' +
        '（b154 实测：独跑全绿、整轮负载下 /403 红在正文只剩加载外壳）'
    )
  // 正控：挂载信号这条 DOM 事实只能住在 page-state.mjs，消费者不得自带选择器
  mountChecks++
  if (lines.some((l) => l.includes(LOADER_SELECTOR)))
    failures.push('main.mjs 自己写了外壳选择器 ⇒ 同一件事长出第二份实现，改名那天两边各判各的（㉘）')
}

// ③ a11y 套件：两处（登录后 + 每条路由）都必须调用；整文件只许留**一处** sleep——
// 那是键盘遍历里"等浏览器派发焦点"的 25ms 步间隔（在循环内、有退出条件），不是"等完读一眼"的落定 sleep。
mountChecks++
const a11yGaps = settleWiringGaps(a11ySrc, { minCalls: 2, sleepCap: 1 })
if (a11yGaps.length > 0)
  failures.push(
    `a11y-full.mjs 的落定接线有缺口：${a11yGaps.join('；')} ⇒ ` +
      '每条路由固定等 1200ms 的形状回来（58 路由 ≈ 每轮空等 70 秒），或"页面到没到终态"重新由秒表决定'
  )

// 反证：提取器、计数器与两条反查自己必须能红（否则是恒绿检查，⑥）
mountChecks += 6
// 本组第一次真跑就红在这一支：形参里的对象默认值被当成了函数体（截到 52 字符）。
// 夹具就是这个形状，去掉"先跳形参括号"这一步它必然退回参数片段。
const PARAM_OBJECT_BODY = jsFunctionBody(
  'export async function f(page, { wants = [] } = {}) {\n  return pollToSettle(page)\n}\n',
  'export async function f('
)
if (!PARAM_OBJECT_BODY || !PARAM_OBJECT_BODY.includes('pollToSettle'))
  failures.push(
    `提取器把形参的对象默认值当成了函数体（取到 ${JSON.stringify(PARAM_OBJECT_BODY)}）⇒ 采集面坏，判据红在尺上`
  )
if (jsFunctionBody('const a = 1\nfunction other() { return 2 }', 'async function visitPageRendered(') !== null)
  failures.push('函数头不存在时提取器仍返回内容 ⇒ 采集面坏了会被读成"没有违规"（⑥）')
if (
  !jsFunctionBody(
    `async function visitPageRendered(x) { await page.${SLEEP_NEEDLE}2500) }`,
    'async function visitPageRendered('
  )
)
  failures.push('提取器认不出真实函数体 ⇒ 接线反查恒红，结局是被放宽')
const COMMENT_ONLY_SLEEP = [
  'async function visitPageRendered(x) {',
  '  // await page.' + SLEEP_NEEDLE + '2500)',
  '  waitRenderSettled(page)',
  '}'
].join('\n')
if (
  (() => {
    const b = jsFunctionBody(COMMENT_ONLY_SLEEP, 'async function visitPageRendered(')
    return b
      .split(/\r?\n/)
      .filter((l) => !LINE_COMMENT_RE.test(l))
      .some((l) => l.includes(SLEEP_NEEDLE))
  })()
)
  failures.push('注释里的 sleep 形状被算成违规 ⇒ 写一句说明文字就被判红，判据成了噪声源')
// 计数形态必须真能数"处"：只接一处（撤掉另一处）与 sleep 回来各判一次缺口（66(c)）
if (
  settleWiringGaps(`await ${SETTLE_NEEDLE}page)\nawait ${SETTLE_NEEDLE}page)`, { minCalls: 2, sleepCap: 1 }).length !==
  0
)
  failures.push('两处合法调用被判成缺口 ⇒ 计数口径坏了')
if (
  settleWiringGaps(`await ${SETTLE_NEEDLE}page)`, { minCalls: 2, sleepCap: 1 }).length === 0 ||
  settleWiringGaps(`await ${SETTLE_NEEDLE}page)\nawait page.${SLEEP_NEEDLE}1200)`, { minCalls: 1, sleepCap: 0 })
    .length === 0
)
  failures.push('撤掉一处调用 / 把固定 sleep 加回来都没被判成缺口 ⇒ 这条接线反查恒绿（⑥）')

// ---------------------------------------------------------------------------
// SPA 切页与"实例被复用"读数（b154 项5：两条前提腿的双向自检 + 接线反查）
//
// 立案（b151 盘上变异 A，本批把它做成常驻判据）：keep-alive 名单装的是路由名、组件名是另一个，
// 于是"切页签"实际等于"重建实例"——「离开缓存页不再取数」「回来补采一轮」这类结论**全部由整页
// 重建满足**，摘掉被测代码也照样绿。修法是把两件事做成可证伪的读数：① 切页必须走 SPA 通道
// （`spaNavigateTo`），② 到达后必须证明"还是同一个实例"（`spaMarkedInstanceReused`）。
// 两者都是"点了没落地就记账"的同族（前言 ⑭），所以合成用例必须同时造出
// "点了但路径没变""展开后仍不可见""离场节点永不退场""实例被重建"这四种**必须判否**的形状。
//
// 夹具不碰浏览器：`page.locator` / `page.evaluate` 按被调用的**分支**给值，
// 于是"页签优先、侧栏回落、最后展开祖先"这条次序本身也受约束（次序写反 = 点了个看不见的面板）。
// ---------------------------------------------------------------------------
const SPA_PATH = '/system/user'

/**
 * 假 page：只实现 `spaNavigateTo` 真正调到的四个面。
 * ⚠ 选择器串**拼出来**（`'data-' + 'path='`）——写全的话下面那条"消费者不得自带选择器"的反查
 * 会匹配到自己这一行而恒绿（㉔/㊴②：正向 needle 会被掩码剔掉，反向 needle 不得出现在判据源码里）。
 */
function navStub({
  tabVisible = false,
  tabClicksOk = true,
  linkVisible = false,
  linkVisibleAfterExpand = true,
  linkClicksOk = true,
  paths = [SPA_PATH],
  expand = false,
  pathnameThrows = false
} = {}) {
  const TAB_SEL = 'data-' + 'path='
  const LINK_SEL = 'sidebar-' + 'container'
  const calls = { tabClicks: 0, linkClicks: 0, expandCalls: 0, pathReads: 0 }
  let pathIdx = 0
  const box = (visible, ok, bucket) => ({
    isVisible: async () => visible,
    click: async () => {
      if (!visible) throw new Error('element is not visible')
      if (!ok) throw new Error('click refused')
      calls[bucket] += 1
    }
  })
  const tab = box(tabVisible, tabClicksOk, 'tabClicks')
  /**
   * 侧栏锚点必须**按调用时刻**求可见性：Playwright 的 `locator().first()` 是惰性句柄，
   * `isVisible()` 每次都重新解析 DOM。把它做成一次性快照就等于把"展开之后才可见"这一支
   * 从夹具里删掉——而那一支正是本函数唯一存在的理由（形状约束③）。
   */
  const link = {
    isVisible: async () => (calls.expandCalls > 0 ? linkVisibleAfterExpand : linkVisible),
    click: async () => {
      const v = calls.expandCalls > 0 ? linkVisibleAfterExpand : linkVisible
      if (!v) throw new Error('element is not visible')
      if (!linkClicksOk) throw new Error('click refused')
      calls.linkClicks += 1
    }
  }
  return {
    calls,
    page: {
      locator: (sel) => {
        if (sel.includes(TAB_SEL)) return { first: () => tab }
        if (sel.includes(LINK_SEL)) return { first: () => link }
        throw new Error(`假 page 收到未登记的选择器：${sel}`)
      },
      evaluate: async (_fn, arg) => {
        if (arg === undefined) {
          calls.pathReads += 1
          if (pathnameThrows) throw new Error('上下文已销毁')
          // 取尽后重复末值（与 seqRead 同一条夹具纪律：否则"落定"全是夹具停了）
          return paths[Math.min(pathIdx++, paths.length - 1)]
        }
        calls.expandCalls += 1
        return expand
      }
    }
  }
}

const navCases = [
  {
    name: '页签已开 ⇒ 点页签，不碰侧栏',
    stub: { tabVisible: true },
    want: true,
    wantCalls: { tabClicks: 1, linkClicks: 0 }
  },
  {
    name: '页签没开 ⇒ 回落侧栏 router-link',
    stub: { linkVisible: true },
    want: true,
    wantCalls: { tabClicks: 0, linkClicks: 1 }
  },
  {
    name: '分组折叠 ⇒ 先展开祖先再点（展开之后才可见）',
    stub: { expand: true, linkVisible: false, linkVisibleAfterExpand: true },
    want: true,
    wantCalls: { expandCalls: 1, linkClicks: 1 }
  },
  {
    // 本族最贵的一支：`click()` 成功只证明事件派发了（AGENTS 前端归一规范 §3③）
    name: '点了但路径没变 ⇒ false（点击返回 ≠ 点击落地）',
    stub: { tabVisible: true, paths: ['/system/role'] },
    want: false
  },
  {
    name: '页签点击被拒 ⇒ 必须退回侧栏而不是直接判失败',
    stub: { tabVisible: true, tabClicksOk: false, linkVisible: true },
    want: true,
    wantCalls: { tabClicks: 0, linkClicks: 1 }
  },
  {
    name: '祖先已展开（探针返回 false）⇒ false 且一次都不点侧栏（点开已展开的分组等于把通道关掉）',
    stub: { expand: false },
    want: false,
    wantCalls: { linkClicks: 0, tabClicks: 0 }
  },
  {
    name: 'pathname 读数抛错 ⇒ false 而不抛穿（取不到不得当成"到了"）',
    stub: { tabVisible: true, pathnameThrows: true },
    want: false
  },
  {
    name: '展开后锚点始终不可见 ⇒ false（点了个看不见的面板不算落地）',
    stub: { expand: true, linkVisibleAfterExpand: false },
    want: false,
    wantCalls: { linkClicks: 0 }
  },
  // ---- b155：`via` 档位。立案是盘上变异 M-E/M-H 在本批第一轮**照常绿**——页签的 `to` 带着
  // 当前查询串（moveToCurrentTag 会 updateVisitedView），所以"URL 什么都没带"这一支在默认通道
  // 下结构性不出现，`republish` 摘掉也不红。判据必须能点名走哪条入口，而"点了页签"不得被
  // 读成"走了侧栏"（两侧都由下面的 wantCalls 作证）。
  {
    name: 'via=menu 且页签开着 ⇒ 只点侧栏，一次都不碰页签（republish 支的前提由这条通道给）',
    via: 'menu',
    stub: { tabVisible: true, linkVisible: true },
    want: true,
    wantCalls: { tabClicks: 0, linkClicks: 1 }
  },
  {
    name: 'via=menu 且分组折叠 ⇒ 展开后点侧栏（回落链不能被档位切断）',
    via: 'menu',
    stub: { expand: true, linkVisibleAfterExpand: true },
    want: true,
    wantCalls: { tabClicks: 0, expandCalls: 1, linkClicks: 1 }
  },
  {
    name: 'via=menu 但侧栏锚点取不到 ⇒ false（不得偷偷改用页签把这一支洗成"走通了"）',
    via: 'menu',
    stub: { tabVisible: true, expand: false },
    want: false,
    wantCalls: { tabClicks: 0, linkClicks: 0 }
  },
  {
    name: 'via=tab 且页签开着 ⇒ 点页签不碰侧栏（与默认档同形）',
    via: 'tab',
    stub: { tabVisible: true, linkVisible: true },
    want: true,
    wantCalls: { tabClicks: 1, linkClicks: 0 }
  },
  {
    name: 'via=tab 但页签没开 ⇒ false（点名页签时不得回落侧栏）',
    via: 'tab',
    stub: { tabVisible: false, linkVisible: true },
    want: false,
    wantCalls: { linkClicks: 0 }
  },
  {
    name: 'via=tab 且页签点击被拒 ⇒ false 且不回落（默认档那支"退回侧栏"必须仍成立，见上）',
    via: 'tab',
    stub: { tabVisible: true, tabClicksOk: false, linkVisible: true },
    want: false,
    wantCalls: { linkClicks: 0 }
  },
  {
    name: 'via 拼错 ⇒ 抛错而不是按默认档静默跑（档位写错必须响亮）',
    via: 'menue',
    stub: { tabVisible: true, linkVisible: true },
    wantThrow: true
  }
]
let spaChecks = 0
for (const c of navCases) {
  const s = navStub(c.stub)
  if (c.wantThrow) {
    // 必须**抛**才算过：档位写错时按默认档跑，读起来和"走对了通道"一模一样
    spaChecks++
    let threw = false
    try {
      await spaNavigateTo(s.page, SPA_PATH, {
        arriveBudgetMs: 150,
        expandBudgetMs: 150,
        via: c.via
      })
    } catch (e) {
      threw = true
      if (!String(e && e.message).includes('via')) {
        failures.push(`SPA 切页「${c.name}」抛了但没点名档位：${e && e.message}`)
      }
    }
    if (!threw) failures.push(`SPA 切页「${c.name}」：非法 via 未抛 ⇒ 档位校验不承重`)
    continue
  }
  const got = await spaNavigateTo(s.page, SPA_PATH, {
    arriveBudgetMs: 150,
    expandBudgetMs: 150,
    via: c.via ?? 'any'
  })
  spaChecks++
  if (got !== c.want)
    failures.push(`SPA 切页「${c.name}」：期望 ${c.want}，实际 ${got}（读数 ${s.calls.pathReads} 次）`)
  for (const [k, v] of Object.entries(c.wantCalls ?? {})) {
    spaChecks++
    if (s.calls[k] !== v)
      failures.push(`SPA 切页「${c.name}」：期望 ${k}=${v}，实际 ${s.calls[k]} ⇒ 点击次序写反（页签优先这条不承重）`)
  }
}
// 夹具正控：pathname 读数必须"取尽后重复末值"，否则上面那些"落定"全是夹具停了（⑥）
spaChecks++
{
  const s = navStub({ tabVisible: true })
  await spaNavigateTo(s.page, SPA_PATH, { arriveBudgetMs: 150 })
  if (s.calls.pathReads < 1) failures.push('navStub 一次 pathname 都没读 ⇒ 到达判据没被调用，上面八条全是 vacuous')
}

/** 假 page：实现 `spaMarkedInstanceReused` 唯一调到的那个 evaluate（arg 必须逐字段消费） */
function reuseStub({ shapes, evaluateThrows = false }) {
  const reads = []
  let i = 0
  return {
    reads,
    page: {
      evaluate: async (_fn, arg) => {
        if (evaluateThrows) throw new Error('上下文已销毁')
        const s = shapes[Math.min(i, shapes.length - 1)]
        i += 1
        // 标记按 `${key}:${value}` 存 ⇒ key/value 任一传错都必须读不到（参数承重）
        const marked = s.marks.filter((m) => m === `${arg.key}:${arg.value}`).length
        const r = { onPage: s.pathname === arg.p, hosts: s.hosts, marked }
        reads.push(r)
        return r
      }
    }
  }
}
const TAIL_PATH = '/monitor/logtail'
const MARK = '__b154' + 'TailInstance'
const REUSED = { pathname: TAIL_PATH, hosts: 1, marks: [`${MARK}:logtail`] }
const reuseCases = [
  { name: '唯一带标记容器 + 路径是本页 ⇒ 复用成立', stub: { shapes: [REUSED] }, args: {}, want: { settled: true } },
  {
    name: '过渡期两拍：[容器 2 张, 容器 1 张且带标记] ⇒ 轮询之后认落定',
    stub: { shapes: [{ ...REUSED, hosts: 2 }, REUSED] },
    args: { budgetMs: 400 },
    want: { settled: true, minReads: 2 }
  },
  {
    name: '恒两容器 ⇒ settled=false（离场节点永不退场不能读成"本页只剩一个"）',
    stub: { shapes: [{ ...REUSED, hosts: 2 }] },
    args: { budgetMs: 250 },
    want: { settled: false }
  },
  {
    // 本案立的那条：整页重建同样给出"这一页有内容"，所以它必须判否
    name: '容器一张但没有任何标记 ⇒ settled=false（实例被重建 = 前提不成立）',
    stub: { shapes: [{ pathname: TAIL_PATH, hosts: 1, marks: [] }] },
    args: { budgetMs: 250 },
    want: { settled: false }
  },
  {
    name: '路径还在别的页 ⇒ settled=false（pathname 在导航那刻就变了，不等于 DOM 到终态）',
    stub: { shapes: [{ ...REUSED, pathname: '/system/dict' }] },
    args: { budgetMs: 250 },
    want: { settled: false }
  },
  {
    name: 'markValue 传错 ⇒ settled=false（读数不是恒真）',
    stub: { shapes: [REUSED] },
    args: { markValue: 'nope', budgetMs: 250 },
    want: { settled: false }
  },
  {
    name: 'markKey 传错 ⇒ settled=false（同上，另一维）',
    stub: { shapes: [REUSED] },
    args: { markKey: 'nopeKey', budgetMs: 250 },
    want: { settled: false }
  },
  {
    name: 'evaluate 抛错 ⇒ hosts=-1 而不是 0（"不知道"不得读成"没有标记"）',
    stub: { shapes: [REUSED], evaluateThrows: true },
    args: { budgetMs: 0 },
    want: { settled: false, hosts: -1 }
  },
  {
    name: 'budgetMs=0 也必须至少采一拍（调用方不得拿到 undefined）',
    stub: { shapes: [REUSED] },
    args: { budgetMs: 0 },
    want: { settled: true, reads: 1 }
  }
]
for (const c of reuseCases) {
  const s = reuseStub(c.stub)
  const got = await spaMarkedInstanceReused(s.page, { path: TAIL_PATH, markKey: MARK, markValue: 'logtail', ...c.args })
  spaChecks++
  if (got.settled !== c.want.settled)
    failures.push(`实例复用读数「${c.name}」：期望 settled=${c.want.settled}，实际 ${JSON.stringify(got)}`)
  if (c.want.hosts !== undefined && got.hosts !== c.want.hosts)
    failures.push(`实例复用读数「${c.name}」：期望 hosts=${c.want.hosts}，实际 ${got.hosts} ⇒ "取不到"被折成了"没有"`)
  // 返回形状必须三个数都是数字：缺字段会让调用方的 `=== 1` 静默为 false（与 `NaN > 容差` 同族）
  spaChecks++
  if (
    typeof got.onPage !== 'boolean' ||
    typeof got.hosts !== 'number' ||
    typeof got.marked !== 'number' ||
    typeof got.settled !== 'boolean'
  )
    failures.push(`实例复用读数「${c.name}」形状坏了：${JSON.stringify(got)}`)
  if (c.want.minReads !== undefined && s.reads.length < c.want.minReads)
    failures.push(
      `实例复用读数「${c.name}」只采了 ${s.reads.length} 拍（应 ≥${c.want.minReads}）⇒ "轮询到落定"被写成了"看一眼"`
    )
  if (c.want.reads !== undefined && s.reads.length !== c.want.reads)
    failures.push(`实例复用读数「${c.name}」采了 ${s.reads.length} 拍，期望 ${c.want.reads}`)
}

// ---- 接线反查：两个消费点必须**调用**这两份实现，且不得自带选择器（第二份实现 = 第二把尺，㉘）----
// 反向 needle 一律**拼出来**，且收窄到"锚点型定位器"这一形状（`a[href="`）：
// b151 探针实测 `AppLink` 把 `<a>` 包在 `<li>` 外面 ⇒ `.el-menu-item a[href=…]` **结构上永远匹配不到**，
// deep-e2e 的 M36 曾照着这个形状写过一份私有切页通道，每条页面都静默落到整页刷新兜底，
// 于是"多标签生成 ≥ 1"恒成立——判据数的是自己的兜底（⑥/⑭ 在导航面的同族）。
const SPA_TAB_NEEDLE = 'data-' + 'path="'
const SPA_LINK_NEEDLE = 'a[' + 'href="'
const SPA_SUITES = ['main.mjs', 'deep-e2e.mjs']
for (const [fn, minNavigate, minReused] of [
  ['testFeature160', 1, 1],
  ['testFeature161', 2, 1]
]) {
  const body = jsFunctionBody(mainSrc, `async function ${fn}(`)
  spaChecks++
  if (body === null) {
    failures.push(`main.mjs 的 ${fn} 函数体取不到 ⇒ 采集面坏了，本组接线判据全部不作数`)
    continue
  }
  if (body.length < 600 || body.length > 30000)
    failures.push(`${fn} 函数体长度 ${body.length} 不在可信区间 ⇒ 花括号配平坏了，不得据此判任何结论`)
  const lines = codeLinesOf(body)
  const navCalls = lines.filter((l) => l.includes('spaNavigateTo(')).length
  const reusedCalls = lines.filter((l) => l.includes('spaMarkedInstanceReused(')).length
  spaChecks++
  if (navCalls < minNavigate)
    failures.push(
      `${fn} 体内只调用 ${navCalls} 处 spaNavigateTo（应 ≥${minNavigate}）⇒ 切页被改回整页 goto，前提腿恒绿（b151 变异 A）`
    )
  spaChecks++
  if (reusedCalls < minReused)
    failures.push(
      `${fn} 体内没有 spaMarkedInstanceReused ⇒ "同一实例"这条前提没人证，"离开不取数/回来补采"会由整页重建满足`
    )
  spaChecks++
  const inline = lines.filter((l) => l.includes(SPA_TAB_NEEDLE) || l.includes(SPA_LINK_NEEDLE))
  if (inline.length > 0)
    failures.push(
      `${fn} 里自带了页签/锚点选择器（${inline.length} 行）⇒ 同一件事长出第二份实现，改 DOM 那天两边各判各的（㉘）`
    )
}
// 两份套件都不得出现切页通道的私有形状；deep-e2e 还必须**调用**唯一实现（并轨不能只做一半）
for (const file of SPA_SUITES) {
  const src = fs.readFileSync(path.join(HERE, file), 'utf-8')
  for (const needle of [SPA_TAB_NEEDLE, SPA_LINK_NEEDLE]) {
    spaChecks++
    const hits = codeLinesOf(src).filter((l) => l.includes(needle)).length
    if (hits > 0) failures.push(`${file} 仍有 ${needle} 共 ${hits} 行 ⇒ 切页通道被就地复刻`)
  }
  spaChecks++
  if (codeLinesOf(src).filter((l) => l.includes('spaNavigateTo(')).length < 1)
    failures.push(`${file} 不再调用 spaNavigateTo ⇒ 唯一实现失去该消费者，私有那份切页形状会漂回来`)
}
// 正控：唯一实现必须仍持有这两个形状，否则上面那条"0 处"会因为判据消失而恒绿（⑥）
for (const needle of [SPA_TAB_NEEDLE, SPA_LINK_NEEDLE]) {
  spaChecks++
  if (!ownSrc.includes(needle))
    failures.push(`page-state.mjs 里找不到 ${needle} ⇒ 唯一实现被拆走，"消费者 0 处内联"不再有含义`)
}
// 反证一：内联复刻的形状必须被抓到（夹具运行时才拼成连续文本，74(d)）
spaChecks++
{
  const SYNTH_INLINE = ['  const el = page.locator(`.tags-view-item[' + '"data-path="${p}"]' + '`)'].join('\n')
  if (!codeLinesOf(SYNTH_INLINE).some((l) => l.includes(SPA_TAB_NEEDLE)))
    failures.push('反查抓不到内联页签选择器的合成形状 ⇒ "自带选择器 = 0 处"那条是恒绿检查')
}
// 反证二：整页刷新冒充 SPA 切页（前提腿的相反方向）必须被点数出来
spaChecks++
{
  const okBody = [
    'async function testFeatureX() {',
    '  await spaNavigateTo(page, p)',
    '  return spaMarkedInstanceReused(page, { path: p })',
    '}'
  ].join('\n')
  if (codeLinesOf(okBody).filter((l) => l.includes('spaNavigateTo(')).length < 1)
    failures.push('反查认不出真实调用点 ⇒ 接线判据恒红，结局是被放宽')
}
// 反证三：F160 不得将两枚 helper 就地重写为本地闭包（`const spaTo = async (…)` 是复刻的形状）
spaChecks++
{
  const body = jsFunctionBody(mainSrc, 'async function testFeature160(')
  if (body && body.includes('const spaTo = ' + 'async'))
    failures.push('testFeature160 里另写了一份 spaTo 实现 ⇒ 唯一实现失去消费者')
}

// ---- b195：searchRenders（搜索行数对账，fail-closed）双向 + 两消费点接线反查 ----
// 坏法不是抛错而是 fail-open：serverRows=-1（响应体没解析出行数）时退回 settled，
// 搜索前的陈旧 DOM 让断言假绿。这组用合成输入钉"不可对账必须 false"。
let renderChecks = 0
const expectRender = (name, got, want) => {
  renderChecks++
  if (got !== want) failures.push(`searchRenders：${name} 期望 ${want} 实得 ${got}`)
}
expectRender('精确对账：响应 1 行 / DOM 1 行 ⇒ true', searchRenders(1, 1), true)
expectRender('不一致：响应 1 行 / DOM 2 行 ⇒ false', searchRenders(1, 2), false)
expectRender('合法空表：响应 0 行 / DOM 0 行 ⇒ true', searchRenders(0, 0), true)
expectRender('不可对账：serverRows=-1 / DOM 3 行 ⇒ false（fail-closed）', searchRenders(-1, 3), false)
expectRender('不可对账：serverRows=-1 / DOM 0 行 ⇒ false', searchRenders(-1, 0), false)
expectRender('损坏输入：serverRows=NaN ⇒ false', searchRenders(NaN, 1), false)
expectRender('损坏输入：serverRows=非数值 ⇒ false', searchRenders('1', 1), false)
// 接线反查：deep-e2e 两个消费点必须真的调用这一份实现，且 fail-open 三元形状不得回流。
{
  const HERE = path.dirname(fileURLToPath(import.meta.url))
  const de = fs.readFileSync(path.join(HERE, 'deep-e2e.mjs'), 'utf8')
  const calls = de
    .split(/\r?\n/)
    .filter((l) => !LINE_COMMENT_RE.test(l))
    .reduce((n, l) => n + (l.split('searchRenders(').length - 1), 0)
  // 一次 import 不算；两个消费点各一次 ⇒ 至少 2 次真实调用
  renderChecks++
  if (calls < 2) failures.push(`searchRenders 在 deep-e2e 的真实调用仅 ${calls} 处（应为 ≥2：两消费点）`)
  renderChecks++
  if (/serverRows\s*<\s*0\s*\?\s*state\.settled/.test(de) || /serverRows\s*<\s*0\s*\?\s*.*settled/.test(de))
    failures.push('deep-e2e 仍有 serverRows<0 ? …settled 的 fail-open 形状回流')
}

if (failures.length > 0) {
  console.error('SYNTH_FAIL:')
  for (const f of failures) console.error(`  · ${f}`)
  process.exit(1)
}
// 合计**只由各组计数器相加**，不写魔法数（⑧ 标签与计数同源 / 72(a) 记下来的数漂的时候不报错）：
// 上一版这里的 `+ 5`、`+ 3` 是手抄的，而 pinChecks 与探针字段两组**从来没进过合计**——
// 于是"合计 25 条"读起来像"这个脚本一共判 25 件事"，实际有 36 件。
const TOTAL =
  cases.length +
  pinChecks.length +
  probeFieldChecks +
  settleCases.length +
  settleChecks +
  classifyCases.length +
  probeCases.length +
  copySpecChecks +
  wiringChecks +
  mountChecks +
  spaChecks +
  renderChecks
console.log(
  `SYNTH_OK: 确定态判据 ${cases.length} 条双向（${cases.filter((c) => c.want).length} 绿 / ${cases.filter((c) => !c.want).length} 红）` +
    ` + 失败原因点名 ${pinChecks.length} 条 + 探针字段同源 ${probeFieldChecks} 条` +
    ` + 落定轮询 ${settleCases.length} 条双向 + 外抛/接线/反证 ${settleChecks} 条` +
    ` + 错误页分类 ${classifyCases.length} 条双向 + 错误页探针 ${probeCases.length} 条` +
    ` + 浏览器探针 spec/自包含 ${copySpecChecks} 条` +
    ` + 三套件接线反查与正控 ${wiringChecks} 条` +
    ` + 挂载落定尺 ${mountChecks} 条（判据 ${mountCases.filter((c) => c.want).length} 绿 / ${mountCases.filter((c) => !c.want).length} 红、` +
    `活体对照、三态归因、探针自包含、消费者函数体反查与反证）` +
    ` + SPA 切页 ${navCases.length} 条双向（${navCases.filter((c) => c.want).length} 绿 / ${navCases.filter((c) => c.want === false).length} 红 / ${navCases.filter((c) => c.wantThrow).length} 必抛）` +
    ` + 实例复用读数 ${reuseCases.length} 条双向（${reuseCases.filter((c) => c.want.settled).length} 绿 / ${reuseCases.filter((c) => !c.want.settled).length} 红）` +
    ` + 两消费点函数体接线、两套件内联复刻反查与正控 = 本组 ${spaChecks} 条` +
    ` + 搜索行数对账 ${renderChecks} 条（fail-closed 不可对账必 false + 两消费点接线反查）` +
    ` = 合计 ${TOTAL} 条`
)
