#!/usr/bin/env node
/**
 * b151：`vue-tsc` 的**活性 + 棘轮**门禁（替代裸跑 `vue-tsc --noEmit`）。
 *
 * ## 立案事实（本轮实测，不是推断）
 *
 * `src/types/global.d.ts` 是一份**脚本**（无顶层 import/export），而里面写着
 *
 *   declare module 'vue' { interface ComponentInternalInstance { proxy: any } }
 *
 * 在脚本作用域里这不是 module augmentation，而是**环境模块声明**：它不合并，而是整块顶替真实的
 * `vue` 模块。后果是 `import { ref } from 'vue'` 得到 `any`、`Ref<T>` 得到 `any`，进而 pinia
 * 选项式 store 的 state 在 store 之外也得到 `any`。也就是说门禁电池里的 `vuetsc` 那把，
 * 自 Initial commit 起对**整个 Vue 类型面结构性失明**——它一直"绿"，因为它看不见任何东西。
 *
 * 移除遮蔽后同一条命令实测报 **1885** 条错误。补齐四项"运行时注册了、类型层却不知道"的增强
 * （GlobalDirectives / ComponentCustomProperties / GlobalComponents / ComponentCustomProps）
 * 后降到本轮断面，余量分布在一百多个文件里，不可能在本批清空。
 *
 * ## 因此本脚本判两件事，缺一不可
 *
 * 1. **活性**：跑批前往 `src/`（已 gitignore）写一枚已知必错的探针，跑完必须读到它报的两条
 *    `TS2322`。读不到 ⇒ 类型面又失明了 ⇒ **EXIT=2（UNRUN）**，不是"零错误所以通过"。
 *    这一条是防"把遮蔽改回来当改进"的关键：失明时错误计数会**暴跌**，
 *    任何"只许降"的棘轮都会奖励重新致盲（㉗/⑯(c) 的反面形态），所以尺必须先证明量得到东西。
 * 2. **棘轮**：逐文件条数与总数都只许降。新文件带新错误 ⇒ 红（基线里没有 = 承诺为 0）；
 *    基线里的文件本轮零错误 ⇒ 只打 ℹ（那是修好了，㉙ 的"消失只观察不判红"）。
 *
 * `--update-baseline` **先比后写**（⑤）：有退步就拒绝落盘——退出码撤不回已经写出去的文件。
 *
 * ## 用法
 *
 *   node scripts/check-vuetsc.mjs                 # 活性 + 对账（门禁默认形态）
 *   node scripts/check-vuetsc.mjs --update-baseline
 *   node scripts/check-vuetsc.mjs --selftest
 *   node scripts/check-vuetsc.mjs --json          # 机器可读结果（不含探针行）
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VUE_ROOT = path.resolve(HERE, '..')
const BASELINE_PATH = path.join(VUE_ROOT, 'tests', 'typecheck-baseline.json')
/** 探针文件：必须落在 src 下（tsconfig 的 include 覆盖 src 里的 .ts），且不进版本库（见 .gitignore） */
const PROBE_REL = 'src/__vuetsc_liveness__.ts'
const PROBE_PATH = path.join(VUE_ROOT, PROBE_REL)

const EXIT_PASS = 0
const EXIT_FAIL = 1
const EXIT_UNRUN = 2

/**
 * 探针内容：两条已知必错的赋值，各代表"失明时会被洗成 any"的一类。
 *
 * 刻意 vue 与 pinia 各一条——只测 vue 的话，"vue 类型活了但 store 推断塌成 any"
 * 这一支照样绿。**不加 `@ts-expect-error`**：那个指令在失明时报的是 `TS2578`
 * （"未使用的指令"）而不是"没有错误"，条数照样是 2，会把失明读成通过。
 */
const PROBE_SOURCE = `// 本文件由 scripts/check-vuetsc.mjs 生成，且已 gitignore——它不是产品码，是类型面的活性探针。
import { ref } from 'vue'
import { defineStore } from 'pinia'

const useLivenessProbe = defineStore('__vuetsc_liveness__', { state: () => ({ n: 0 }) })

export const probeVueRef: number = ref('text')
export const probePiniaState: string = useLivenessProbe().n
`

/**
 * 解析 `vue-tsc --noEmit --pretty false` 的正文。
 *
 * 只认 `<file>(<line>,<col>): error TSxxxx:` 这一种形状；其余行（诊断续行、npm warn、
 * `Found N errors` 汇总）不参与计数——**计数必须由逐条行给**，拿汇总行当分母会在
 * 输出被截断时读成"没有错误"（⑥ 零捕获 ≠ PASS）。
 */
function parseErrors(text) {
  const rows = []
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^(.+\.(?:ts|tsx|vue))\((\d+),(\d+)\): error (TS\d+):/.exec(line)
    if (!m) continue
    rows.push({ file: m[1].replace(/\\/g, '/'), line: Number(m[2]), col: Number(m[3]), code: m[4] })
  }
  return rows
}

function countBy(rows, key) {
  const out = {}
  for (const r of rows) out[r[key]] = (out[r[key]] ?? 0) + 1
  return out
}

/** 去掉探针自身的行（探针是尺的一部分，不是债） */
function withoutProbe(rows) {
  return rows.filter((r) => r.file !== PROBE_REL)
}

/**
 * 活性判定：探针必须贡献**两条** `TS2322`（vue 的 ref 一条、pinia 的 store state 一条）。
 *
 * 返回缺哪几条（空数组 = 类型面是活的）。方向一律取"少一条就判失明"：
 * 只命中一条 = 另一支塌成了 any，两支必须各自有权失败。
 */
function livenessProbeGaps(rows) {
  const hits = rows.filter((r) => r.file === PROBE_REL && r.code === 'TS2322')
  const gaps = []
  if (hits.length === 0) {
    gaps.push('探针一条错误都没报 ⇒ vue 与 pinia 的类型面都是 any（失明）')
  } else if (hits.length < 2) {
    gaps.push(`探针只报出 ${hits.length} 条 TS2322（需要 2 条：vue 的 ref 与 pinia 的 store state 各一条）`)
  }
  return gaps
}

/**
 * 棘轮对账：逐文件 + 总数。
 *
 * 只判"变坏"，把"变好"与"文件本轮零错误"分开返回，供上层分别落字——
 * 三者共用同一次解析，不存在两份实现（㉘）。
 */
function compareBaseline(baselineByFile, currentByFile) {
  const regressions = []
  for (const [file, count] of Object.entries(currentByFile)) {
    const committed = baselineByFile[file] ?? 0
    if (count > committed) regressions.push({ file, committed, current: count, lost: count - committed })
  }
  regressions.sort((a, b) => b.lost - a.lost || a.file.localeCompare(b.file))
  const disappeared = []
  for (const [file, committed] of Object.entries(baselineByFile)) {
    if (!(file in currentByFile)) disappeared.push({ file, committed })
  }
  const totalCommitted = Object.values(baselineByFile).reduce((a, b) => a + b, 0)
  const totalCurrent = Object.values(currentByFile).reduce((a, b) => a + b, 0)
  return { regressions, disappeared, totalCommitted, totalCurrent }
}

/** 退步文案：必须写到动作粒度（⑩"只打提示没有动作通道 = 没判"） */
function regressionDetail(v) {
  return v.regressions
    .slice(0, 20)
    .map((r) => `  - ${r.file}：基线 ${r.committed} → 本轮 ${r.current}（多 ${r.lost} 条）`)
    .join('\n')
}

/** 基线形状校验（真实文件与自检的内存对象**共用**这一份，㉘） */
function readBaselineObject(j) {
  if (!j || typeof j !== 'object') return { broken: '不是对象' }
  if (typeof j.byFile !== 'object' || j.byFile === null) return { broken: '缺 byFile 字段' }
  if (!Array.isArray(j.livenessProbe) || j.livenessProbe.length < 2) {
    return { broken: 'livenessProbe 缺失或少于 2 条（探针形状没登记 ⇒ 失明无从判定）' }
  }
  return j
}

function readBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) return null
  try {
    return readBaselineObject(JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')))
  } catch (e) {
    return { broken: `JSON 解析失败：${e.message}` }
  }
}

function runVueTsc() {
  const bin = path.join(VUE_ROOT, 'node_modules', 'vue-tsc', 'bin', 'vue-tsc.js')
  if (!fs.existsSync(bin)) return { missing: bin }
  const r = spawnSync(process.execPath, [bin, '--noEmit', '--pretty', 'false'], {
    cwd: VUE_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  return { out: `${r.stdout ?? ''}${r.stderr ?? ''}`, status: r.status }
}

/** 写探针 ⇒ 跑 ⇒ 无论成败都删探针（探针留在树上会污染下一次裸跑与 git status） */
function measure() {
  fs.writeFileSync(PROBE_PATH, PROBE_SOURCE, 'utf8')
  let run
  try {
    run = runVueTsc()
  } finally {
    try {
      fs.rmSync(PROBE_PATH, { force: true })
    } catch {
      /* 删不掉只说明文件被占用；探针已 gitignore，不影响结论 */
    }
  }
  if (run.missing) return { fatal: `找不到 vue-tsc：${run.missing} ⇒ 先 npm install` }
  const rows = parseErrors(run.out)
  const probeRows = rows.filter((r) => r.file === PROBE_REL)
  const gaps = livenessProbeGaps(rows)
  return { rows: withoutProbe(rows), probeRows, gaps, status: run.status, out: run.out }
}

function buildBaselinePayload(byFile, probeRows) {
  const total = Object.values(byFile).reduce((a, b) => a + b, 0)
  return {
    note: 'scripts/check-vuetsc.mjs 的棘轮基线：逐文件条数只许降；探针形状变更必须与代码同批改 livenessProbe。',
    generatedAt: new Date().toISOString(),
    total,
    byFile,
    livenessProbe: probeRows.map((r) => `${r.file}:${r.line}:${r.code}`)
  }
}

function main(argv) {
  const flags = new Set(argv)
  if (flags.has('--selftest')) return selftest()

  const m = measure()
  if (m.fatal) {
    process.stdout.write(`[FATAL] ${m.fatal}\n`)
    return EXIT_UNRUN
  }
  if (m.gaps.length > 0) {
    process.stdout.write(
      [
        '[FATAL] vue-tsc 类型面**失明**：活性探针没有报出预期的两条错误。',
        ...m.gaps.map((g) => `  - ${g}`),
        "  最常见成因：某份非模块 .d.ts 里写了 declare module 'vue' { … } —— 那是环境模块声明，",
        '  会整块顶替真实 vue 类型（b151 实测：移除遮蔽后同一条命令报出 1885 条错误）。',
        '  增强必须写在**模块**（含顶层 import/export）的 d.ts 里，见 src/types/vue-globals.d.ts。',
        '  ⇒ 本轮不作数（UNRUN）：这里没有产品缺陷可修，修的是判据的输入。'
      ].join('\n') + '\n'
    )
    return EXIT_UNRUN
  }

  const byFile = countBy(m.rows, 'file')
  const byCode = countBy(m.rows, 'code')
  const total = Object.values(byFile).reduce((a, b) => a + b, 0)

  const baseline = readBaseline()
  if (!baseline) {
    // 首次建立断面必须有通道，否则"登记"这件事 100% 打不中（⑮ 的"动作通道是死代码"同族）
    if (flags.has('--update-baseline')) {
      fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(buildBaselinePayload(byFile, m.probeRows), null, 2)}\n`, 'utf8')
      process.stdout.write(`✅ 基线首次建立（总数 ${total} / ${Object.keys(byFile).length} 个文件；此前没有承诺面）\n`)
      return EXIT_PASS
    }
    process.stdout.write(
      `[FATAL] 基线缺失：${path.relative(VUE_ROOT, BASELINE_PATH)}\n  ⇒ 先跑 node scripts/check-vuetsc.mjs --update-baseline（拿本轮断面建立承诺面）\n`
    )
    return EXIT_UNRUN
  }
  if (baseline.broken) {
    process.stdout.write(`[FATAL] 基线坏了：${baseline.broken}\n  ⇒ 修基线文件，不得据此判产品\n`)
    return EXIT_UNRUN
  }

  const v = compareBaseline(baseline.byFile, byFile)
  process.stdout.write(
    [
      `类型检查：本轮 ${total} 条（基线 ${v.totalCommitted}）/ 涉及 ${Object.keys(byFile).length} 个文件`,
      `  探针：${m.probeRows.length} 条已知错误全部命中 ⇒ 类型面是活的`,
      `  按码：${Object.entries(byCode)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([c, n]) => `${c}=${n}`)
        .join(' ')}`
    ].join('\n') + '\n'
  )
  if (flags.has('--json')) {
    process.stdout.write(
      `${JSON.stringify({ total, byFile, byCode, regressions: v.regressions, disappeared: v.disappeared }, null, 2)}\n`
    )
  }
  for (const d of v.disappeared.slice(0, 5)) {
    process.stdout.write(`ℹ 基线里的文件本轮零错误：${d.file}（原 ${d.committed} 条 ⇒ 已修好或已搬走，不判红）\n`)
  }
  if (v.disappeared.length > 5) process.stdout.write(`ℹ 另有 ${v.disappeared.length - 5} 个同类文件本轮零错误\n`)

  const worse = v.regressions.length > 0 || total > v.totalCommitted
  if (flags.has('--update-baseline')) {
    if (worse) {
      process.stdout.write(`[FATAL] 有退步 ⇒ 拒绝写基线（退出码撤不回已经写出去的文件）\n${regressionDetail(v)}\n`)
      return EXIT_FAIL
    }
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(buildBaselinePayload(byFile, m.probeRows), null, 2)}\n`, 'utf8')
    process.stdout.write(`✅ 基线已落盘（总数 ${total}，上一断面 ${v.totalCommitted}）\n`)
    return EXIT_PASS
  }
  if (worse) {
    // 文案必须由**真正触的那一条**给（⑧ 标签与计数同源）：
    // "逐文件退步但总数没涨"（一处改善抵掉一处退步）是最常见的形状，
    // 这时打一句"总数 X > 基线 Y"是自相矛盾的话，人照着提示去查总数就查错了对象（⑯(a)）。
    const reason =
      v.totalCurrent > v.totalCommitted
        ? `总数 ${v.totalCurrent} > 基线 ${v.totalCommitted}`
        : `总数持平或更低（${v.totalCurrent} / 基线 ${v.totalCommitted}），但有文件比自己的承诺更差`
    process.stdout.write(
      `[FAIL] 类型错误棘轮退步：逐文件只许降（本轮比承诺更差的文件 ${v.regressions.length} 个；${reason}）\n${regressionDetail(v)}\n`
    )
    return EXIT_FAIL
  }
  process.stdout.write(
    total < v.totalCommitted
      ? `✅ 类型债减少 ${v.totalCommitted - total} 条（${v.totalCommitted} → ${total}）⇒ 收口时用 --update-baseline 落新断面\n`
      : `✅ 类型债持平（${total} 条）\n`
  )
  return EXIT_PASS
}

/* ------------------------------------------------------------------ 自检 */

function selftest() {
  const cases = []
  const eq = (name, got, want) =>
    cases.push({ name, ok: got === want, detail: `实际 ${String(got)} / 期望 ${String(want)}` })
  const trueish = (name, cond, detail) => cases.push({ name, ok: !!cond, detail })

  const SAMPLE = [
    'npm warn Unknown project config "store-dir".',
    "src/views/a.vue(10,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/views/a.vue(11,5): error TS2322: Type 'undefined' is not assignable to type 'string'.",
    "src/views/b/index.ts(3,1): error TS2345: Argument of type 'number'.",
    'src\\components\\C.vue(7,2): error TS2353: Object literal may only specify known properties.',
    '  Try `npm i --save-dev @types/x`?',
    `src/${'__vuetsc_liveness__.ts'}(7,14): error TS2322: Type 'Ref<string>' is not assignable to type 'number'.`,
    `src/__vuetsc_liveness__.ts(8,14): error TS2322: Type 'number' is not assignable to type 'string'.`,
    'Found 5 errors in 4 files.',
    ''
  ].join('\n')

  const rows = parseErrors(SAMPLE)
  // ① 逐条行必须解析出来，且**不数**汇总行与提示行（a.vue 2 + b 1 + C.vue 1 + 探针 2）
  eq('①解析条数=6（含探针 2 条）', rows.length, 6)
  // ② Windows 反斜杠路径必须归一
  trueish(
    '②反斜杠路径归一',
    rows.some((r) => r.file === 'src/components/C.vue'),
    'C.vue 未归一成正斜杠'
  )
  // ③ 探针行必须被剔出债
  eq('③探针行不进债', withoutProbe(rows).length, 4)
  // ④ 逐文件计数
  eq('④逐文件计数 a.vue=2', countBy(withoutProbe(rows), 'file')['src/views/a.vue'], 2)
  // ⑤ 活性正控：两条都在 ⇒ 无缺口
  eq('⑤两条探针都命中 ⇒ 类型面活', livenessProbeGaps(rows).length, 0)
  // ⑥ 合成失明（探针一条都没报）必须点名
  eq('⑥探针零命中必须判失明', livenessProbeGaps(withoutProbe(rows)).length, 1)
  // ⑦ 合成半失明（只报一条）同样必须判失明
  const oneProbe = rows.filter((r) => r.file === PROBE_REL).slice(0, 1)
  eq('⑦只命中一条探针也必须判失明', livenessProbeGaps(oneProbe).length, 1)
  // ⑧ 探针报了但不是 TS2322（例如 @ts-expect-error 的 TS2578）⇒ 仍判失明
  eq('⑧探针报非 TS2322 不得算命中', livenessProbeGaps([{ file: PROBE_REL, line: 7, col: 1, code: 'TS2578' }]).length, 1)
  // ⑨ 退步必须点名，且新文件按"承诺为 0"判退步
  const c1 = compareBaseline({ 'src/views/a.vue': 1 }, { 'src/views/a.vue': 2, 'src/views/new.vue': 1 })
  eq('⑨逐文件退步抓到 2 个（含新文件）', c1.regressions.length, 2)
  // ⑩ 总数持平但成员换了 ⇒ 逐文件必须抓到（"补了一条又新漏一条"在总数上同形，㉗）
  const c2 = compareBaseline(
    { 'src/views/a.vue': 2, 'src/views/b.ts': 1 },
    { 'src/views/a.vue': 1, 'src/views/b.ts': 2 }
  )
  eq('⑩总数相同而 a 少 b 多 ⇒ 仍判退步 1 个文件', c2.regressions.length, 1)
  eq('⑩总数相同', c2.totalCurrent, c2.totalCommitted)
  // ⑪ 全绿（都 ≤ 基线）不得报。**夹具形状 = countBy 的真实产出形状**：零错误的文件根本不在集合里
  //（㉓：按被测方的产出形状造夹具，否则"文件本轮变干净"这一支证明不了任何东西）
  const c3 = compareBaseline({ 'src/views/a.vue': 2 }, {})
  eq('⑪改善不判退步', c3.regressions.length, 0)
  // ⑫ 文件本轮零错误只进观察
  eq('⑫零错误的文件只算观察', c3.disappeared.length, 1)
  // ⑬ 基线缺字段必须坏（不得读成"没有债"）
  trueish('⑬空 byFile 的基线被判坏', readBaselineObject({ total: 0 }).broken !== undefined, '缺字段的基线没被判坏')
  // ⑭ 探针形状没登记 ⇒ 基线坏
  trueish(
    '⑭缺 livenessProbe 的基线被判坏',
    readBaselineObject({ byFile: { a: 1 } }).broken !== undefined,
    '缺探针登记的基线没被判坏'
  )
  // ⑮ 只登记一条探针形状也判坏（两支必须都在册）
  trueish(
    '⑮单条探针形状的基线被判坏',
    readBaselineObject({ byFile: { a: 1 }, livenessProbe: ['x:1:TS2322'] }).broken !== undefined,
    '单条没被判坏'
  )
  // ⑯ 真实基线在册，且探针形状 ≥2、逐文件求和等于 total（⑧ 标签与计数同源）
  const live = readBaseline()
  trueish('⑯真实基线在册', !!live && !live.broken, live && live.broken ? `基线坏了：${live.broken}` : '基线读不到')
  if (live && !live.broken) {
    eq(
      '⑯基线 total 与逐文件求和同源',
      live.total,
      Object.values(live.byFile).reduce((a, b) => a + b, 0)
    )
    trueish('⑯基线探针形状 ≥2 条', live.livenessProbe.length >= 2, `只有 ${live.livenessProbe.length} 条`)
  }
  // ⑰ 退步文案必须点名到文件（不得只说"有退步"）
  trueish('⑰退步文案点名文件', regressionDetail(c1).includes('src/views/a.vue'), '文案没点名')
  // ⑱ 探针源码自身必须含两个"必错"赋值（否则探针恒不报错 = 恒失明，尺自己坏了也得判）
  trueish(
    '⑱探针源码含 ref 与 store 两条赋值',
    /: number = ref\(/.test(PROBE_SOURCE) && /: string = useLivenessProbe\(\)\.n/.test(PROBE_SOURCE),
    '探针形状变了'
  )
  // ⑲ 探针不得带 @ts-expect-error（那会把失明读成 TS2578 计数，见 ⑧）
  trueish('⑲探针不得使用 @ts-expect-error', !PROBE_SOURCE.includes('ts-expect-error'), '指令会让失明读成"有错误"')

  const failed = cases.filter((c) => !c.ok)
  for (const c of cases) process.stdout.write(`${c.ok ? '  ✅' : '  ❌'} ${c.name}${c.ok ? '' : ` ⟵ ${c.detail}`}\n`)
  process.stdout.write(`${failed.length === 0 ? 'SYNTH_OK' : 'SYNTH_FAIL'}：${cases.length} 条双向（条数由脚本自打）\n`)
  return failed.length === 0 ? EXIT_PASS : EXIT_FAIL
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}

export {
  parseErrors,
  withoutProbe,
  countBy,
  livenessProbeGaps,
  compareBaseline,
  regressionDetail,
  readBaselineObject,
  buildBaselinePayload,
  PROBE_REL,
  PROBE_SOURCE
}
