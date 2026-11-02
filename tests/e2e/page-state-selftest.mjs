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
 * 运行：node tests/e2e/page-state-selftest.mjs   （EXIT=0 且打印 SYNTH_OK 为通过）
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { judgePageLoaded, PAGE_STATE_PROBE, MIN_SCOPE_TEXT, pollToSettle } from './page-state.mjs'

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
  const src = fs.readFileSync(path.join(HERE, file), 'utf-8')
  if (countSettleCalls(src) < 1) {
    failures.push(`${file} 不再调用 pollToSettle ⇒ 落定轮询被改回手写循环，同一规则会长出第二份严格度`)
  }
}
// 反证：接线判据自己必须能红（否则它是一条恒真检查）
if (countSettleCalls(`// await pollToSettle(() => x)\nconst a = 1`) !== 0) {
  failures.push('countSettleCalls 把注释里的调用算了进去 ⇒ 改名/摘除调用点不会被发现')
}
if (countSettleCalls('const x = await pollToSettle(read, {})') < 1) {
  failures.push('countSettleCalls 认不出真实调用点 ⇒ 接线反查恒红，结局是被放宽')
}

// 探针与判据必须同源：探针返回的字段名若与判据不一致，改名会让判据静默失效
for (const f of ['hasLayout', 'contentNodes', 'scopeText', 'emptyState', 'crashed', 'notFound', 'msgToast']) {
  if (!String(PAGE_STATE_PROBE).includes(f)) {
    failures.push(`探针不再产出字段 ${f}，但判据仍在读它 ⇒ 两者已漂移`)
  }
}

if (failures.length > 0) {
  console.error('SYTH_FAIL:')
  for (const f of failures) console.error(`  · ${f}`)
  process.exit(1)
}
console.log(
  `SYNTH_OK: 判据合成用例 ${cases.length} 条双向通过（${cases.filter((c) => c.want).length} 绿 / ${cases.filter((c) => !c.want).length} 红）` +
    ` + 落定轮询 ${settleCases.length} 条双向 + 抛错外传 1 条 + 接线反查 2 条与反证 2 条 = 合计 ${cases.length + settleCases.length + 5} 条`
)
