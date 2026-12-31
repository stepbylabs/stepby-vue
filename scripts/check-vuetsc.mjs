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
import * as prettier from 'prettier'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VUE_ROOT = path.resolve(HERE, '..')
const BASELINE_PATH = path.join(VUE_ROOT, 'tests', 'typecheck-baseline.json')
/** 探针文件：必须落在 src 下（tsconfig 的 include 覆盖 src 里的 .ts），且不进版本库（见 .gitignore） */
const PROBE_REL = 'src/__vuetsc_liveness__.ts'
const PROBE_PATH = path.join(VUE_ROOT, PROBE_REL)

/**
 * b694（E1 远端 CI 首跑实证）：tsconfig.json 的 include 显式列了 `auto-imports.d.ts` 与
 * `components.d.ts`，而它们由 vite 构建期插件（unplugin-auto-import / unplugin-vue-components
 * 的 dts:true）生成、且被 .gitignore 忽略 ⇒ 全新克隆上不存在。缺它们时 vue-tsc 不会报"缺文件"，
 * 而是把 `ref` 等全局自动导入当成未定义，对 118 个文件报 398 条 TS2339 假回归（本地因文件在
 * 树上从未暴露）。这里在跑批前先查这两份生成物：缺了 ⇒ EXIT_UNRUN 并给出生成动作（先 build），
 * 不得让"生成物没生成"伪装成"类型债暴涨"被棘轮读成退步、更不得被 --update-baseline 写进基线。
 */
const GENERATED_DECLS = ['auto-imports.d.ts', 'components.d.ts']

/** 缺失的生成声明（纯函数：exists 由调用方注入，自检直接喂各断面） */
function missingGeneratedDecls(exists) {
  return GENERATED_DECLS.filter((rel) => !exists(rel))
}

function missingGeneratedDeclsMessage(missing) {
  return (
    [
      `[FATAL] 缺少 vite 构建期生成的类型声明：${missing.join(' / ')}`,
      '  它们被 .gitignore 忽略、由 unplugin-auto-import / unplugin-vue-components 的 dts:true 在构建时写出，',
      '  tsconfig.json include 了它们；全新克隆上没有 ⇒ vue-tsc 会把全局自动导入当未定义，',
      '  对上百个文件报数百条 TS2339 假回归（E1 远端 CI 首跑实证：398 条 / 118 文件）。',
      '  ⇒ 先跑 npm run build:prod（或 vite build）生成后重试；本轮不作数（UNRUN），不是类型债退步。'
    ].join('\n') + '\n'
  )
}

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

/** 格式化选项：两处（写出与自检）共用同一份，另写一份就必然漂（㉘） */
async function prettierJsonOptions() {
  const config = (await prettier.resolveConfig(BASELINE_PATH)) || {}
  return { ...config, parser: 'json', filepath: BASELINE_PATH }
}

/**
 * 基线文本必须**由格式化器产出**（㉗「生成物的陈旧性只能判语义，不能判字节」的 JS 侧断面）。
 *
 * 立的案（b154 实测）：本脚本原先用 `JSON.stringify(payload, null, 2)` 落盘，而提交时
 * lint-staged 对 staged `.json` 跑 `prettier --write`——prettier 会把放得进 printWidth 的数组
 * **折成一行**，于是 `livenessProbe` 那两枚条目在"提交后的字节"与"下一次 `--update-baseline`
 * 写出的字节"之间永远不等：改动文件跑 `prettier --check` 每轮都会红在生成物自己身上，
 * 而红出来的那一行既不是产品缺陷也不是判据缺陷，把人支使去"再格式化一次"＝按下一次再生成。
 *
 * 方向取"生成器走同一条格式化通道"而不是"给这个文件加豁免"或"判据改成比语义"：
 * 前者让两边**同源**（prettier 自己就是那把尺，本脚本不复制它的规则 ⇒ 不违反 ㉘），
 * 后者要么把"未格式化"变成永久合法态，要么再写一份比较实现。
 * 取不到配置或格式化抛错一律外抛——"格式化通道坏了"不得被读成"那就按原样写"。
 */
async function serializeBaseline(payload) {
  const raw = `${JSON.stringify(payload, null, 2)}\n`
  const formatted = await prettier.format(raw, await prettierJsonOptions())
  return formatted.endsWith('\n') ? formatted : `${formatted}\n`
}

/**
 * "这一轮到底要不要写基线"的**语义**判据（b84 N-32 同一条纪律：结论未变即不写文件）。
 *
 * 只比承诺面三件事（total / byFile / livenessProbe），**刻意不比 `generatedAt` 与文本字节**——
 * 比字节就等于又回到本次事故的形状。方向一律向"写"倾斜：取不到、形状不认识、任一量对不上
 * 都按"有变化"处理（"没比出来"不得读成"没变化"，与 `NaN > 容差` 恒 false 同族）。
 */
function baselineSemanticallyEqual(existing, payload) {
  if (!existing || typeof existing !== 'object') return false
  if (existing.total !== payload.total) return false
  const a = existing.byFile
  const b = payload.byFile
  if (!a || typeof a !== 'object' || !b || typeof b !== 'object') return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (const k of kb) if (a[k] !== b[k]) return false
  if (!Array.isArray(existing.livenessProbe) || !Array.isArray(payload.livenessProbe)) return false
  if (existing.livenessProbe.length !== payload.livenessProbe.length) return false
  // 顺序换了指的是探针行的产出序变了：宁可多写一次，不可把"形状动了"读成"没变"
  return existing.livenessProbe.every((p, i) => p === payload.livenessProbe[i])
}

/**
 * 基线文件的**字节**是否是格式化器认可的那一份。
 *
 * `prettier.check` 对**语法坏掉的 JSON 是抛错**而不是返回 false（b154 实测：一次手工改坏的
 * 基线让 `--selftest` 直接崩在 `BABEL_PARSER_SYNTAX_ERROR`——EXIT 非零是对的，但"红在哪条"丢了，
 * 这是 ⑩ 那条自曝在本仓的第三个断面）。这里把"读不动"折算成 `false`：方向一律向"重写"倾斜，
 * 因为"证不了合规"与"合规"是两件事（与 `NaN > 容差` 恒 false 同族）。
 * 文件不存在（text 不是字符串）⇒ 同样 false，首次建立那一支由 `!current` 判。
 */
async function baselineBytesCompliant(text) {
  if (typeof text !== 'string') return false
  try {
    return (await prettier.check(text, await prettierJsonOptions())) === true
  } catch {
    return false
  }
}

/**
 * 「要不要重写基线」的纯判据（自检直接喂各断面；这条决定只有这一份实现，㉘）。
 *
 * 三个方向一律"宁可多写一次"：基线读不到 / 坏了 ⇒ 写；字节不是格式化器认可的形态 ⇒ 写；
 * 承诺面语义变了 ⇒ 写。只有"字节已合规 **且** 逐字段相同"才不写。
 *
 * 为什么必须带"字节"这一条腿（b154 实测）：本次事故的起点正是**字节坏了而语义没变**——
 * 旧写出用 `JSON.stringify(…, null, 2)`（短数组多行），提交时 lint-staged 把它折成一行。
 * 只比语义的话，那份坏字节会被永久供着不修（跳过前提在该处成立不了 ⇒ 要补前提，
 * 不是放宽现有的，⑯(c) 的反面）。
 */
function shouldRewriteBaseline(current, payload, bytesOk) {
  if (!current || current.broken) return true
  if (bytesOk !== true) return true
  return !baselineSemanticallyEqual(current, payload)
}

/**
 * 唯一的落盘出口（两处调用共用，㉘）。返回一句给人看的结论，调用方只负责打印。
 */
async function writeBaseline(payload) {
  const current = readBaseline()
  const liveText = fs.existsSync(BASELINE_PATH) ? fs.readFileSync(BASELINE_PATH, 'utf8') : null
  const bytesOk = await baselineBytesCompliant(liveText)
  if (!shouldRewriteBaseline(current, payload, bytesOk)) {
    return `ℹ 承诺面与字节形态都未变（总数 ${payload.total} / ${Object.keys(payload.byFile).length} 个文件）⇒ 基线保持原样，不重写易变字段`
  }
  const prev = current && !current.broken ? String(current.total) : null
  fs.writeFileSync(BASELINE_PATH, await serializeBaseline(payload), 'utf8')
  // 三种"拿不到上一断面"各有各的动作，写成一句话就把它们洗成一件事（⑨ 的归因粒度）：
  // 缺文件 = 首次建立；坏了 = 本次修的是判据自己的输入，**不是**产品债变了。
  if (prev !== null) return `✅ 基线已落盘（总数 ${payload.total}，上一断面 ${prev}）`
  const why = current
    ? `上一份基线读不动（${current.broken}）⇒ 本次是按本轮实测重建承诺面，不是债变了`
    : '上一断面取不到 ⇒ 按首次建立处理'
  return `✅ 基线已落盘（总数 ${payload.total} / ${Object.keys(payload.byFile).length} 个文件；${why}）`
}

async function main(argv) {
  const flags = new Set(argv)
  if (flags.has('--selftest')) return selftest()

  // b694：生成声明缺失必须先于 measure() 拦下（快失败，且不让 --update-baseline 把假回归写进基线）。
  const missingDecls = missingGeneratedDecls((rel) => fs.existsSync(path.join(VUE_ROOT, rel)))
  if (missingDecls.length > 0) {
    process.stdout.write(missingGeneratedDeclsMessage(missingDecls))
    return EXIT_UNRUN
  }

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
      process.stdout.write(`${await writeBaseline(buildBaselinePayload(byFile, m.probeRows))}\n`)
      return EXIT_PASS
    }
    process.stdout.write(
      `[FATAL] 基线缺失：${path.relative(VUE_ROOT, BASELINE_PATH)}\n  ⇒ 先跑 node scripts/check-vuetsc.mjs --update-baseline（拿本轮断面建立承诺面）\n`
    )
    return EXIT_UNRUN
  }
  if (baseline.broken) {
    // 坏了的基线必须有自己的**重建通道**，否则"修基线文件"这句话没有动作可执行（⑮ 的动作通道、
    // ⑩ 的"只打提示=没判"）：承诺面读不动 ⇒ 本轮无法比对，这不是"有退步"，也不是"通过"。
    // 落盘的那一句必须写明"上一份承诺面不可读"，否则下一批会把这一轮的断面当成"债突然少了"。
    if (flags.has('--update-baseline')) {
      process.stdout.write(
        `⚠️ 基线坏了（${baseline.broken}）⇒ 无法与上一承诺面对账；本轮按 --update-baseline 重建断面。\n`
      )
      process.stdout.write(`${await writeBaseline(buildBaselinePayload(byFile, m.probeRows))}\n`)
      return EXIT_PASS
    }
    process.stdout.write(
      `[FATAL] 基线坏了：${baseline.broken}\n  ⇒ 修基线文件，不得据此判产品；` +
        `确认是文件本身坏了（而非产品债）时，用 --update-baseline 按本轮实测重建断面\n`
    )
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
    process.stdout.write(`${await writeBaseline(buildBaselinePayload(byFile, m.probeRows))}\n`)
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

async function selftest() {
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

  // ⑲b 缺失生成声明（b694）：全新克隆缺 auto-imports.d.ts / components.d.ts ⇒ 必须点名缺哪份，
  //     且"全在"必须是空集（正控——否则恒报缺 = 门禁永久 UNRUN）。
  eq('⑲b 生成声明齐全 ⇒ 不缺', missingGeneratedDecls(() => true).length, 0)
  eq(
    '⑲b 缺 components.d.ts ⇒ 点名到它',
    missingGeneratedDecls((rel) => rel !== 'components.d.ts').join(','),
    'components.d.ts'
  )
  trueish(
    '⑲b 缺失文案给出生成动作（build）并点名文件',
    missingGeneratedDeclsMessage(['components.d.ts']).includes('npm run build:prod') &&
      missingGeneratedDeclsMessage(['components.d.ts']).includes('components.d.ts'),
    '文案没给动作或没点名文件'
  )

  // ⑳ payload 必须能被自己的读回通道原样接受（否则"写出去"与"读回来"是两份实现；
  //    这个导出此前**没有任何消费者**，本条把它接上——AGENTS「写了没接线＝没写」）
  const payload = buildBaselinePayload({ 'src/a.vue': 2 }, [
    { file: PROBE_REL, line: 7, col: 1, code: 'TS2322' },
    { file: PROBE_REL, line: 8, col: 1, code: 'TS2322' }
  ])
  trueish(
    '⑳产出形状能被 readBaselineObject 读回',
    readBaselineObject(payload).broken === undefined,
    JSON.stringify(readBaselineObject(payload).broken)
  )
  eq('⑳payload.total 与逐文件求和同源', payload.total, 2)

  // ⑳b 「未变即不写」的正控：同一份承诺面必须判为相等（含 generatedAt 不同——它本来就该被忽略）
  const shifted = { ...payload, generatedAt: '2000-01-01T00:00:00.000Z' }
  trueish(
    '⑳b 同承诺面（易变字段不同）判为未变',
    baselineSemanticallyEqual(shifted, payload),
    '被误判为有变化 ⇒ 每轮都重写基线'
  )

  // ⑳c 三个相反方向都必须判"有变化"（"没比出来"不得读成"没变化"）
  trueish(
    '⑳c total 变了必须判有变化',
    !baselineSemanticallyEqual({ ...payload, total: 3 }, payload),
    'total 不参与比较 ⇒ 退步会被静默落盘'
  )
  trueish(
    '⑳c 少一个文件必须判有变化',
    !baselineSemanticallyEqual(buildBaselinePayload({ 'src/a.vue': 2 }, []), payload),
    '键集合不参与比较'
  )
  trueish(
    '⑳c 探针顺序换了也判有变化（宁可多写一次）',
    !baselineSemanticallyEqual({ ...payload, livenessProbe: [...payload.livenessProbe].reverse() }, payload),
    '探针序不参与比较'
  )
  trueish('⑳c 基线取不到时不得判"未变"', !baselineSemanticallyEqual(null, payload), 'null 被读成相等 ⇒ 首次建立打不中')

  // ⑳f 「要不要重写」三条腿各自承重（这一支缺任何一条都会让本次的坏字节永久留在库里）
  const good = { total: payload.total, byFile: payload.byFile, livenessProbe: payload.livenessProbe }
  trueish(
    '⑳f 语义未变 + 字节合规 ⇒ 不重写',
    shouldRewriteBaseline(good, payload, true) === false,
    '被读成要重写 ⇒ 每轮都动基线'
  )
  trueish(
    '⑳f 语义未变 + 字节不合规 ⇒ 必须重写（本次事故的形状）',
    shouldRewriteBaseline(good, payload, false) === true,
    '只看语义 ⇒ 坏字节被永久供着'
  )
  trueish(
    '⑳f 字节合规 + 语义变了 ⇒ 必须重写',
    shouldRewriteBaseline({ ...good, total: 999 }, payload, true) === true,
    '退步会被静默落盘'
  )
  trueish('⑳f 基线坏了 ⇒ 重写', shouldRewriteBaseline({ broken: 'x' }, payload, true) === true, '坏了的基线不修')
  trueish(
    '⑳f 字节合规性取不到（null/undefined）⇒ 按重写处理',
    shouldRewriteBaseline(good, payload, undefined) === true,
    '"证不了合规"被读成"合规"'
  )

  // ⑳d 生成物必须与格式化器同源（b154 立的案：lint-staged 会把短数组折成一行，
  //    而 JSON.stringify 不会 ⇒ 两边字节永远不等，`prettier --check` 每轮红在生成物身上）
  const text = await serializeBaseline(payload)
  trueish(
    '⑳d 落盘文本必须是格式化器眼里的合规形态',
    (await prettier.check(text, await prettierJsonOptions())) === true,
    '生成器与 prettier 不同源 ⇒ 提交钩子与再生成永远互相改写'
  )
  // 反证：同一段文本改掉缩进必须被判不合规——证明上一条的"合规"来自格式化通道本身，
  // 而不是"prettier.check 对这类文件恒真"（⑥：反脆弱必须配一条真能转红的对照）
  const malformed = text.replace('\n  "note"', '\n    "note"')
  trueish('⑳d 反证夹具确实改动了文本', malformed !== text, '替换没命中 ⇒ 这条对照什么都没判')
  trueish(
    '⑳d 改掉缩进必须被判不合规（上一条不是恒真）',
    (await prettier.check(malformed, await prettierJsonOptions())) === false,
    'prettier.check 恒真 ⇒ ⑳d 没有约束力'
  )

  // ⑳e 真实基线文件的**当前字节**必须已经是同源形态（这条就是本次事故的活体判据：
  //     生成器改回 JSON.stringify 后，下一轮 --selftest 必红在这里）
  if (fs.existsSync(BASELINE_PATH)) {
    const liveText = fs.readFileSync(BASELINE_PATH, 'utf8')
    trueish(
      '⑳e 已提交的基线字节必须等于格式化器输出',
      (await baselineBytesCompliant(liveText)) === true,
      '基线文件的字节不是格式化器认可的那一份 ⇒ 提交钩子会改写它'
    )
  } else {
    trueish('⑳e 基线文件缺失必须响亮失败', false, `${path.relative(VUE_ROOT, BASELINE_PATH)} 读不到`)
  }

  // ⑳g 字节合规性判定自己：语法坏的 JSON 必须折算成 false 而**不是抛**（b154 实测——
  //     一次手工改坏的基线让 `--selftest` 崩在 BABEL_PARSER_SYNTAX_ERROR，
  //     EXIT 非零是对的，但"红在哪条"丢了，⑩ 那条自曝的第三个断面）。
  trueish(
    '⑳g 非法 JSON 文本必须判不合规且不抛',
    (await baselineBytesCompliant('{"byFile": ,,,}')) === false,
    '坏文本没被折算成 false（要么抛穿、要么被读成合规）'
  )
  trueish(
    '⑳g 非字符串（文件不存在）必须判不合规',
    (await baselineBytesCompliant(null)) === false && (await baselineBytesCompliant(undefined)) === false,
    '取不到被读成合规 ⇒ 首次建立那一支走不到写'
  )
  trueish(
    '⑳g 合规文本必须判合规（上一条不是恒 false）',
    (await baselineBytesCompliant(text)) === true,
    '合规被判坏 ⇒ 每轮重写基线'
  )

  const failed = cases.filter((c) => !c.ok)
  for (const c of cases) process.stdout.write(`${c.ok ? '  ✅' : '  ❌'} ${c.name}${c.ok ? '' : ` ⟵ ${c.detail}`}\n`)
  process.stdout.write(`${failed.length === 0 ? 'SYNTH_OK' : 'SYNTH_FAIL'}：${cases.length} 条双向（条数由脚本自打）\n`)
  return failed.length === 0 ? EXIT_PASS : EXIT_FAIL
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // main 是 async（序列化要走 prettier 那条通道）⇒ 退出码只能 await 之后给，
  // 用 `process.exit(main(...))` 会拿到 Promise，退出码恒 0＝门禁自己把自己洗绿（⑧ 同族）
  main(process.argv.slice(2)).then((code) => process.exit(code))
}

// 本模块**不导出**任何东西：全仓对 `check-vuetsc` 的引用只有 `run-gates.py` 的两条 CLI 载体
// （`vuetsc` / `vuetscsynth`），没有一个 importer——此前那份 export 清单是零消费者的模块面，
// 按 verify-then-delete 撤掉（判据与内部函数一律由本文件的 `--selftest` 直接调用作证）。
