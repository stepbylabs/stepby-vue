/**
 * main.mjs 全量轮逐功能对账（b150 新增）
 *
 * 用途：把两份 main 全量轮日志做**逐功能**判定数对账，并列出判据名级别的差异。
 * 立项原因是这件事已经手做第三遍：b130（1288→1322「145 个老功能逐条同数，差异恰 7 项」）、
 * b140（1322→1387 同法）、b150（1387→1412）——每遍临时写一次集合差，而"手抄的条数"正是
 * AGENTS 前言 72(a) 立案的那一类没有锁的抄本。一次性取证产物必须做成可复跑工具（前言 ㉙）。
 *
 * 与 `deep-verdict-diff.mjs` 的分工：那一把判"同一判据两轮结论是否相同"（环境耦合），
 * 这一把判"两轮之间哪些功能多了/少了哪条判据"（判据面漂移）。两者输入不同、结论不同，不并轨。
 *
 * 用法：
 *   node tests/e2e/main-feature-diff.mjs <roundA.log> <roundB.log>
 *   node tests/e2e/main-feature-diff.mjs --selftest
 *
 * 退出码：
 *   0 = 两轮逐功能同数、逐键同 verdict
 *   1 = 存在差异（新增/消失/翻转/重名/逐条数与汇总行不符）——差异本身要逐条归因，不是"回归"
 *   2 = 用法或输入错误（文件不存在、没有汇总行、功能数低于全量轮下限、正文行出现在汇总行之后）
 */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

// 正文判定行的**唯一**形状：时间戳方括号之后**恰好一个空格**再接标记。
// 这条区分是实测逼出来的，也是本工具存在的前提：日志末尾的报告块会把 SKIP 行**再打一遍**，
// 而那一支缩进两个空格（b150 实测：正文 8 条 + 报告块 8 条 = 16 行 `⏭ SKIP [功能N]`，
// 而 `总计:` 里的 SKIP 是 8）。报告块里的 PASS 行还去掉了 `PASS` 字样（`  ✅ [功能0] …`），
// 所以按"标记紧跟时间戳"取正文，两侧都不会串味。三份真实日志上这条规则逐数成立：
// b140 断面 1387、b150 第一轮 1411、第二轮 1412，与各自 `总计:` 一字不差。
const BODY_RE = /^\[\d\d:\d\d:\d\d\] (✅ PASS|❌ FAIL|⏭ SKIP) \[功能(\d+)\] (.*)$/
const TOTAL_RE = /总计:\s*(\d+)\s+通过:\s*(\d+)\s+失败:\s*(\d+)(?:\s+其中 SKIP:\s*(\d+))?/
// 下限由事实给：注册表自检行自己打「159 项，编号 1..159」，增量轮的子集日志只有几个功能。
// 拿子集日志做全量轮对账会把"这一轮根本没跑那些功能"读成"那些功能少了判据"（前言 ⑩）。
const MIN_FEATURES = 100

/**
 * 解析一份 main 日志。
 * 返回 `fatal`（而不是抛错）：调用方要按"输入坏了"打 EXIT=2，与"判据有差异"的 EXIT=1 分开。
 */
export function analyze(file) {
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split(/\r?\n/)
  const rows = new Map() // `功能N\0判据名` -> verdict（重名另记，见 dups）
  const dups = new Set()
  const perFeature = new Map() // 功能号 -> {pass, fail, skip}
  const features = new Set()
  let total = 0
  let summary = null
  let summaryAt = -1
  let bodyAfterSummary = 0
  lines.forEach((raw, idx) => {
    const line = raw.trimEnd()
    if (!summary) {
      const t = TOTAL_RE.exec(line)
      if (t && /^\[\d\d:\d\d:\d\d\] 总计:/.test(line)) {
        summary = {
          total: Number(t[1]),
          pass: Number(t[2]),
          fail: Number(t[3]),
          skip: t[4] === undefined ? null : Number(t[4])
        }
        summaryAt = idx
        return
      }
    }
    const m = BODY_RE.exec(line)
    if (!m) return
    total++
    if (summaryAt >= 0 && idx > summaryAt) bodyAfterSummary++
    const verdict = m[1]
    const feature = m[2]
    const rest = m[3]
    const sep = rest.indexOf(' - ')
    // 名字 = 第一个 " - " 之前（writer 的逆运算）。凭证整体缺失时名字就是整段——
    // 与 deep-verdict-diff 同一课：detail 可以没有，按"必须有 ` - `"解析会静默丢掉一批判据，
    // 丢掉的那些不参与对账却仍报"两轮一致"。
    const name = (sep === -1 ? rest : rest.slice(0, sep)).trim()
    if (!name) return
    const key = `功能${feature}\0${name}`
    if (rows.has(key)) dups.add(key)
    rows.set(key, verdict)
    features.add(feature)
    // 逐功能计数取**全部正文行**，而"正文行出现在汇总行之后"这一支由 `inputGaps` 单独判红
    // ——两条腿各判一件事，才能各自被盘上/合成变异单独打中（否则一条坏形状同时让两栏不自洽，
    // 红出来分不清坏在哪）。
    const c = perFeature.get(feature) ?? { pass: 0, fail: 0, skip: 0 }
    if (verdict === '✅ PASS') c.pass++
    else if (verdict === '❌ FAIL') c.fail++
    else c.skip++
    perFeature.set(feature, c)
  })
  return { file, rows, dups, perFeature, features, total, summary, bodyAfterSummary }
}

/** 输入侧的口径闸：汇总行缺失、正文行出现在汇总行之后、功能数低于下限 ⇒ 本轮不作数。 */
export function inputGaps(a) {
  const gaps = []
  if (!a.summary) gaps.push(`${a.file}: 没有「总计:」汇总行 ⇒ 拿不到"这一轮到底跑了多少条"的事实，逐条计数无从对账`)
  if (a.total === 0) gaps.push(`${a.file}: 判定行为 0 ⇒ 这不是 main.mjs 的输出（"一条都没采"与"零差异"逐字节同形）`)
  if (a.bodyAfterSummary > 0) {
    gaps.push(
      `${a.file}: 有 ${a.bodyAfterSummary} 条正文形状的判定行出现在 总计: 之后 ⇒ 日志形状与本工具的取数规则不再一致，不得继续按老口径计数`
    )
  }
  if (a.features.size < MIN_FEATURES) {
    gaps.push(
      `${a.file}: 只数到 ${a.features.size} 个功能（全量轮下限 ${MIN_FEATURES}）⇒ 这是子集/增量轮日志，拿来对全量轮会把"没跑"读成"少了判据"`
    )
  }
  return gaps
}

/** 轮内自洽：逐条计数与汇总行必须同源（前言 ⑧「标签与计数同源」）。 */
export function consistencyGaps(a) {
  const gaps = []
  if (!a.summary) return gaps
  const s = a.summary
  const bodyBefore = [...a.perFeature.values()].reduce((n, c) => n + c.pass + c.fail + c.skip, 0)
  if (bodyBefore !== s.total) {
    gaps.push(`${a.file}: 逐条判定 ${bodyBefore} 条 ≠ 汇总行 总计 ${s.total} ⇒ 两侧不同源，本轮读数不可用`)
  }
  // `通过` 的口径由产出码给（main.mjs 的 `passed = results.filter(r => r.passed)` 里 **SKIP 也是 passed**），
  // 所以关系是 `通过 + 失败 = 总计`，而 `SKIP ⊆ 通过`。按"三者相加等于总计"去判会把两份真实全量日志
  // （b140 的 1387 / b150 的 1412）一起判成不自洽——夹具与判据必须按产出码的语义写，不按直觉（前言 ㉓）。
  if (s.pass + s.fail !== s.total)
    gaps.push(`${a.file}: 汇总行自身不自洽（通过 ${s.pass} + 失败 ${s.fail} ≠ 总计 ${s.total}）`)
  const bodyFail = [...a.perFeature.values()].reduce((n, c) => n + c.fail, 0)
  if (bodyFail !== s.fail) gaps.push(`${a.file}: 逐条 FAIL ${bodyFail} 条 ≠ 汇总行 失败 ${s.fail} 条`)
  const bodySkip = [...a.perFeature.values()].reduce((n, c) => n + c.skip, 0)
  if (s.skip !== null && bodySkip !== s.skip) {
    gaps.push(`${a.file}: 逐条 SKIP ${bodySkip} 条 ≠ 汇总行 SKIP ${s.skip} 条 ⇒ 正文与报告块的同形行未被区分`)
  }
  return gaps
}

/** 主判据：逐功能与逐键差集；不打印（便于 selftest 与真跑共用同一份实现）。 */
export function compare(a, b) {
  const disp = (k) => k.replace('\0', '|')
  const counts = []
  for (const f of new Set([...a.perFeature.keys(), ...b.perFeature.keys()])) {
    const ca = a.perFeature.get(f) ?? { pass: 0, fail: 0, skip: 0 }
    const cb = b.perFeature.get(f) ?? { pass: 0, fail: 0, skip: 0 }
    const na = ca.pass + ca.fail + ca.skip
    const nb = cb.pass + cb.fail + cb.skip
    if (na === nb && ca.fail === cb.fail && ca.skip === cb.skip) continue
    counts.push({ feature: f, a: ca, b: cb, na, nb })
  }
  const keys = new Set([...a.rows.keys(), ...b.rows.keys()])
  const flipped = []
  const onlyA = []
  const onlyB = []
  for (const k of keys) {
    const va = a.rows.get(k)
    const vb = b.rows.get(k)
    if (va === undefined) onlyB.push(k)
    else if (vb === undefined) onlyA.push(k)
    else if (va !== vb) flipped.push(`${disp(k)} -> ${va} / ${vb}`)
  }
  const newFeatures = [...b.features].filter((f) => !a.features.has(f)).sort((x, y) => Number(x) - Number(y))
  const goneFeatures = [...a.features].filter((f) => !b.features.has(f)).sort((x, y) => Number(x) - Number(y))
  const dups = [...a.dups, ...b.dups].map(disp)
  const deltaTotal = (b.summary ? b.summary.total : 0) - (a.summary ? a.summary.total : 0)
  const ok =
    counts.length === 0 &&
    flipped.length === 0 &&
    onlyA.length === 0 &&
    onlyB.length === 0 &&
    newFeatures.length === 0 &&
    goneFeatures.length === 0 &&
    dups.length === 0
  return { ok, counts, flipped, onlyA, onlyB, newFeatures, goneFeatures, dups, deltaTotal, disp }
}

export function printReport(a, b, r) {
  const out = []
  const push = (s) => out.push(s)
  push(
    `A: ${a.file} —— 逐条判定 ${a.total} 条 / 功能 ${a.features.size} 个${a.summary ? ` / 汇总行 总计 ${a.summary.total}（通过 ${a.summary.pass}、失败 ${a.summary.fail}、SKIP ${a.summary.skip}）` : ''}`
  )
  push(
    `B: ${b.file} —— 逐条判定 ${b.total} 条 / 功能 ${b.features.size} 个${b.summary ? ` / 汇总行 总计 ${b.summary.total}（通过 ${b.summary.pass}、失败 ${b.summary.fail}、SKIP ${b.summary.skip}）` : ''}`
  )
  push(`判据数差 = ${r.deltaTotal >= 0 ? '+' : ''}${r.deltaTotal}`)
  if (r.newFeatures.length) push(`ℹ 仅 B 出现的**整个功能** ${r.newFeatures.length} 个：${r.newFeatures.join(', ')}`)
  if (r.goneFeatures.length)
    push(
      `❌ 仅 A 出现的**整个功能** ${r.goneFeatures.length} 个（该轮根本没跑到这些功能）：${r.goneFeatures.join(', ')}`
    )
  if (r.counts.length) {
    push(`❌ 逐功能判定数不同（${r.counts.length} 个功能）：`)
    for (const c of r.counts) {
      const named = [
        ...r.onlyA.filter((k) => k.startsWith(`功能${c.feature}\0`)).map((k) => `仅 A：${r.disp(k)}`),
        ...r.onlyB.filter((k) => k.startsWith(`功能${c.feature}\0`)).map((k) => `仅 B：${r.disp(k)}`)
      ]
      push(
        `  · 功能${c.feature}: A=${c.na}(✅${c.a.pass}/❌${c.a.fail}/⏭${c.a.skip}) B=${c.nb}(✅${c.b.pass}/❌${c.b.fail}/⏭${c.b.skip}) ${c.nb - c.na >= 0 ? '+' : ''}${c.nb - c.na}`
      )
      named.forEach((l) => push(`      ${l}`))
    }
  }
  if (r.flipped.length) {
    push(`❌ 同一条判据两轮 verdict 不同（${r.flipped.length} 条 ⇒ 判据与环境耦合，前言 ④）：`)
    r.flipped.forEach((l) => push(`    · ${l}`))
  }
  if (r.dups.length) {
    push(`❌ 同一功能内判据名重复（${r.dups.length} 处 ⇒ 键会互相覆盖，差集失真）：`)
    r.dups.forEach((l) => push(`    · ${l}`))
  }
  const strayOnly = r.onlyA.filter((k) => !r.counts.some((c) => k.startsWith(`功能${c.feature}\0`)))
  const strayOnlyB = r.onlyB.filter((k) => !r.counts.some((c) => k.startsWith(`功能${c.feature}\0`)))
  if (strayOnly.length + strayOnlyB.length) {
    push(
      `❌ 逐功能判定数相同而成员换了（${strayOnly.length + strayOnlyB.length} 条 ⇒ 改名或同数增删，"零漂移"是假的，前言 ㉗）：`
    )
    strayOnly.forEach((k) => push(`    · 仅 A：${r.disp(k)}`))
    strayOnlyB.forEach((k) => push(`    · 仅 B：${r.disp(k)}`))
  }
  if (r.ok) push('✅ 两轮逐功能同数、逐键同 verdict ⇒ 这两轮的 main 判据面完全一致')
  else push('判据：差异必须逐条指到"哪一批改了哪个功能的判据"，指不到就是漂移（不是"数字变了而已"）')
  return out.join('\n')
}

// ==================== selftest ====================

const TMP_DIRS = []

function writeLog(lines, tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mfd-${tag}-`))
  TMP_DIRS.push(dir)
  const file = path.join(dir, `${tag}.log`)
  fs.writeFileSync(file, lines.join('\n'), 'utf8')
  return file
}

/** 造一份"内部自洽"的日志：正文行 + 报告块 + 总计行，数字由正文行算出。 */
function mkLog(bodyLines, tag) {
  const pass = bodyLines.filter((l) => l.includes('✅ PASS [功能')).length
  const fail = bodyLines.filter((l) => l.includes('❌ FAIL [功能')).length
  const skip = bodyLines.filter((l) => l.includes('⏭ SKIP [功能')).length
  const total = pass + fail + skip
  // 报告块的形状由 main.mjs 的打印代码给出（`const tag = r.skipped ? '⏭ SKIP' : r.passed ? '✅' : '❌'`），
  // 与正文**刻意不同**：PASS/FAIL 去掉字样、SKIP 保留、整行缩进两空格。夹具必须按产出码写成这样，
  // 否则"缩进不匹配"这一支证明不了自己抓的是真实形态（前言 ㉓）。
  const report = bodyLines.map((l) =>
    l
      .replace('✅ PASS [功能', '✅ [功能')
      .replace('❌ FAIL [功能', '❌ [功能')
      .replace(/^\[(\d\d:\d\d:\d\d)\] /, '[$1]   ')
  )
  // 汇总行的「通过」同样**含 SKIP**（`passed = results.filter(r => r.passed)`，而 SKIP 条目 passed=true），
  // 且 skipped===0 时整段 `  其中 SKIP: n` 不打印 —— 两条都由产出码给出。
  const aggregate = `[00:00:09] 总计: ${total}  通过: ${pass + skip}  失败: ${fail}${skip > 0 ? `  其中 SKIP: ${skip}` : ''}`
  return {
    file: writeLog([...bodyLines, aggregate, ...report], tag),
    counts: { pass, fail, skip, total }
  }
}

/** 自检计数器下限：低于它说明有用例丢失或 expect 没被调用（"没跑"不得冒充"跑干净"，前言 ⑥）。 */
const MIN_EXPECT_CASES = 20

function selftest() {
  const base = [
    '[00:00:01] ✅ PASS [功能0] 注册表自检: 编号连续 - 159 项',
    '[00:00:02] ✅ PASS [功能101] 任务进度页：表格渲染 - table=true',
    '[00:00:03] ⏭ SKIP [功能118] ② 前置 SCIM provisioning 建组 - SKIP：无凭据（兜底 API=200 ✓）',
    '[00:00:04] ✅ PASS [功能158] ① 录制链页面可达 - ok'
  ]
  const failures = []
  // 条数**必须由计数器给**：此前这行打印写的是字面量 "14 类"，而本批加进 ⑤b/⑤c 两条之后它照打 14，
  // 于是"条数由本行自打"这句自己就是错的（72(a)：记下来的数漂的时候不报错；⑮：承诺没有生效路径）。
  let ran = 0
  const expect = (name, cond, detail) => {
    ran += 1
    if (!cond) failures.push(`${name}${detail ? `（${detail}）` : ''}`)
  }

  // ① 相同两轮 ⇒ 必须 OK（且报告块的重打行不得让数翻倍）
  const a0 = mkLog(base, 'same-a')
  const b0 = mkLog(base, 'same-b')
  const r0 = compare(analyze(a0.file), analyze(b0.file))
  expect('① 相同两轮必须判 OK', r0.ok, `counts=${r0.counts.length} only=${r0.onlyA.length + r0.onlyB.length}`)
  expect(
    '①b 报告块不得让判定数翻倍（轮内自洽必须成立）',
    consistencyGaps(analyze(a0.file)).length === 0,
    consistencyGaps(analyze(a0.file)).join(' / ')
  )

  // ② 某功能 +1 条判据（本批 F101 的真实形状）⇒ 必须点名功能与那条判据名
  const withExtra = mkLog(
    [...base, '[00:00:05] ✅ PASS [功能101] 任务类型筛选项与后端白名单同源 - 视图==后端'],
    'extra-b'
  )
  const r2 = compare(analyze(a0.file), analyze(withExtra.file))
  expect('② 功能 +1 条必须抓到', !r2.ok && r2.counts.some((c) => c.feature === '101' && c.nb - c.na === 1))
  expect(
    '②b 必须点名多出来的那条判据名',
    r2.onlyB.some((k) => k.startsWith('功能101\0') && k.includes('白名单同源')),
    r2.onlyB.join(',')
  )

  // ③ 整个功能消失（该轮没跑到）⇒ 必须抓到
  const r3 = compare(analyze(a0.file), analyze(mkLog(base.slice(0, 3), 'gone-feature-b').file))
  expect('③ 整个功能消失必须抓到', r3.goneFeatures.includes('158'), r3.goneFeatures.join(','))

  // ④ 同一条判据两轮 verdict 不同 ⇒ 必须抓到（与 deep-verdict-diff 同一族，但输入是 main）
  const flip = mkLog(
    base.map((l) => (l.includes('功能158') ? l.replace('✅ PASS', '❌ FAIL') : l)),
    'flip-b'
  )
  const r4 = compare(analyze(a0.file), analyze(flip.file))
  expect('④ verdict 翻转必须抓到', r4.flipped.length === 1 && r4.flipped[0].includes('功能158'), r4.flipped.join(','))

  // ⑤ 逐功能判定数相同而成员换了 ⇒ 必须抓到（否则"零漂移"是假的）
  const swapLines = base.map((l) =>
    l.includes('功能158') ? l.replace('① 录制链页面可达', '① 换了个名字的同一功能判据') : l
  )
  const swapped = mkLog(swapLines, 'swap-b')
  const a5 = analyze(a0.file)
  const b5 = analyze(swapped.file)
  const r5 = compare(a5, b5)
  expect('⑤ 成员换了而该功能判定数相同必须抓到', !r5.ok, '被判成一致 ⇒ 差集只比总数就等于没比')
  // ⑤b 断言必须落在**这一支**上：r5.ok 为假可能来自任何一支红，只看它等于没判这一支（前言 ⑥/⑩）
  const rep5 = printReport(a5, b5, r5)
  expect(
    '⑤b 成员差集必须恰为两侧各一条且文案点名"逐功能判定数相同"',
    r5.onlyA.length === 1 && r5.onlyB.length === 1 && rep5.includes('逐功能判定数相同而成员换了（2 条'),
    `onlyA=${r5.onlyA.length} onlyB=${r5.onlyB.length} report=${rep5.split('\n').filter((l) => l.includes('成员换了'))[0] ?? '<无>'}`
  )
  // ⑤c 标签与条件同源（⑧ / 条目 75(b)）：**功能总数不同**时（b140↔b150 的真实形状，158 vs 160）
  // 这一支照样要红，而文案不得说"功能总数相同"——那是把条件写反，人照着理解就是签反事实。
  const grownLines = [...swapLines, '[10:00:01] ✅ PASS [功能160] 新增加的那个功能判据']
  const a5c = analyze(a0.file)
  const b5c = analyze(mkLog(grownLines, 'grown-c').file)
  const r5c = compare(a5c, b5c)
  const rep5c = printReport(a5c, b5c, r5c)
  expect(
    '⑤c 功能总数不同时，成员差集仍按逐功能口径说，且旧措辞必须不出现',
    a5c.features.size !== b5c.features.size &&
      rep5c.includes('逐功能判定数相同而成员换了') &&
      !rep5c.includes('功能总数相同而成员换了'),
    `featuresA=${a5c.features.size} featuresB=${b5c.features.size}`
  )

  // ⑥ 汇总行缺失 ⇒ 输入坏了（不是"零差异"）
  const noTotal = writeLog(base, 'no-total')
  const gaps6 = inputGaps(analyze(noTotal))
  expect(
    '⑥ 没有 总计: 行必须拒绝判据',
    gaps6.some((g) => g.includes('总计')),
    gaps6.join(' / ')
  )
  expect('⑥b 汇总行坏了时轮内自洽不参与判红（必须早退而不是崩）', consistencyGaps(analyze(noTotal)).length === 0)

  // ⑦ 逐条数与汇总行不符 ⇒ 两侧不同源，本轮读数不可用
  const lieTotal = writeLog([...base, '[00:00:09] 总计: 999  通过: 999  失败: 0'], 'lie-total')
  expect(
    '⑦ 汇总行与逐条不符必须点名',
    consistencyGaps(analyze(lieTotal)).some((g) => g.includes('999')),
    consistencyGaps(analyze(lieTotal)).join(' / ')
  )

  // ⑧ 子集日志不得冒充全量轮（下限由事实给）
  const subset = mkLog(base.slice(0, 2), 'subset')
  expect(
    '⑧ 功能数低于下限必须拒绝',
    inputGaps(analyze(subset.file)).some((g) => g.includes('下限')),
    inputGaps(analyze(subset.file)).join(' / ')
  )

  // ⑨ 正文形状的判定行出现在汇总行之后 ⇒ 取数规则不再成立，必须响亮失败
  const oddShape = writeLog(
    [
      ...base,
      '[00:00:09] 总计: 5  通过: 4  失败: 0  其中 SKIP: 1',
      '[00:00:10] ✅ PASS [功能999] 汇总行之后又冒出一条正文 - 形状坏了'
    ],
    'odd-shape'
  )
  const oddGaps = inputGaps(analyze(oddShape))
  expect(
    '⑨ 汇总行之后的正文行必须点名',
    oddGaps.some((g) => g.includes('不再一致')),
    oddGaps.join(' / ')
  )

  // ⑩ 空日志不得读成"两轮一致"（前言 ⑥）
  const empty = writeLog(['[00:00:01] stepby 端到端主测试脚本'], 'empty')
  const an = analyze(empty)
  expect(
    '⑩ 零判定行必须拒绝判据',
    an.total === 0 && inputGaps(an).some((g) => g.includes('判定行为 0')),
    inputGaps(an).join(' / ')
  )

  // ⑪ 同功能内判据重名 ⇒ 键互相覆盖，差集失真，必须抓到
  const dupA = mkLog(
    ['[00:00:01] ✅ PASS [功能7] 同名判据 - 一处', '[00:00:02] ❌ FAIL [功能7] 同名判据 - 另一处', ...base.slice(1)],
    'dup-a'
  )
  expect('⑪ 重名必须抓到', analyze(dupA.file).dups.size === 1, String(analyze(dupA.file).dups.size))

  // ⑫ 噪声行不计入 + 凭证含竖线/" - " 的名字取法
  const noise = analyze(
    writeLog(
      [
        '[00:00:00] ==========================================',
        '[00:00:00] === 功能 101：冒烟页深度功能验证 ===',
        '[00:00:01] ✅ PASS [功能30] 导出 - 文件名 = a - b.xlsx',
        '[00:00:02] ✅ PASS [功能21] 侧栏主题 - 全部名称=dark|light|auto',
        '[00:00:03] 产物预检：入口 /static/js/index-xxxx.js — 新鲜且与服务一致'
      ],
      'noise'
    )
  )
  expect('⑫ 表头/标题/预检行不得计入', noise.total === 2, String(noise.total))
  expect(
    '⑫b 名字必须停在第一个 " - "（含竖线的凭证合法）',
    noise.rows.has('功能30\0导出') && noise.rows.has('功能21\0侧栏主题'),
    [...noise.rows.keys()].join(',')
  )

  // ⑭ **文案侧**必须有载体：本批第一次真跑就崩在 `c.disp is not a function`（打印函数不在任何
  //     合成用例的覆盖里，而它才是人拿去做归因的那一段）。取数对了不等于说得出来。
  const rep2 = printReport(analyze(a0.file), analyze(withExtra.file), r2)
  expect(
    '⑭ 报告必须点名功能与那条判据名',
    rep2.includes('功能101') && rep2.includes('仅 B') && rep2.includes('白名单同源'),
    rep2.slice(0, 120)
  )
  const rep4 = printReport(analyze(a0.file), analyze(flip.file), r4)
  expect(
    '⑭b 翻转必须在报告里可见且可归因',
    rep4.includes('功能158') && rep4.includes('verdict 不同'),
    rep4.slice(0, 120)
  )
  const repSame = printReport(analyze(a0.file), analyze(b0.file), r0)
  expect('⑭c 两轮一致必须打出 OK 句而不是空文本', repSame.includes('两轮逐功能同数'), repSame.slice(-80))

  // ⑬ 真实树正控：本批与上一批的两份全量 main 日志必须被解析成"与各自汇总行同数"的读数
  //     （合成夹具只证明规则本身会响；"锁的输入非空且形状对"必须由真文件作证，前言 ⑬）。
  //     b694（CI fresh clone 首跑）：原先指向 gitignored 的 tests/e2e/_logs/，CI 上两份都不在 ⇒
  //     ⑬c 必红。现改为入库的紧凑夹具（从同一对真实日志裁剪：判定行 + 汇总行；本地路径等非判定行已剔除），
  //     保留每份 1387 / 1412 条真实判定与汇总同数的正控语义。
  const REAL_LOGS = ['tests/e2e/fixtures/main-logs/b140_main.log', 'tests/e2e/fixtures/main-logs/b150_main.log']
  for (const rel of REAL_LOGS) {
    const abs = path.resolve(import.meta.dirname, '..', '..', rel)
    if (!fs.existsSync(abs)) continue // 缺席由下面的 realSeen 兜住，不在这里静默
    const one = analyze(abs)
    expect(`⑬ 真日志 ${rel} 逐条数必须等于汇总行`, consistencyGaps(one).length === 0, consistencyGaps(one).join(' / '))
    expect(`⑬b 真日志 ${rel} 必须过得了输入闸`, inputGaps(one).length === 0, inputGaps(one).join(' / '))
  }
  const realSeen = REAL_LOGS.filter((rel) => fs.existsSync(path.resolve(import.meta.dirname, '..', '..', rel))).length
  expect('⑬c 真日志正控至少要读到一份（两份都不在 ⇒ 这条腿空跑）', realSeen >= 1, `读到 ${realSeen} 份`)

  // ⑭ 退出码忠实（本批盘上变异抓回的真缺陷）：`main()` 里每个 `return` 都会跳过块尾那句
  // `process.exit(code)` ⇒ 自检与三条 FATAL 通道**全部恒返回 0**。这里用子进程真取一次码：
  // 三条通道各自的期望值不同形（0 / 1 / 2），所以"一律 0"与"一律 2"都红不了这一支。
  // 刻意不 spawn `--selftest`：那会自我递归（子进程又会 spawn）。
  // 夹具必须过**输入闸**（`MIN_FEATURES` 是全量轮下限）：拿 4 个功能的样例走 CLI 只会命中"低于下限"
  // 那支 FATAL ⇒ 三条腿全部退 2，看着像"退出码修好了"其实一条都没判（前言 ㉓：夹具形状 ≠ 产出形状）。
  const fullBase = Array.from(
    { length: MIN_FEATURES + 20 },
    (_, i) =>
      `[00:${String(Math.floor(i / 60) + 1).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}] ✅ PASS [功能${i}] 判据 ${i} - ok`
  )
  const fullA = mkLog(fullBase, 'cli-a')
  const fullB = mkLog(
    fullBase.map((l) => (l.includes('[功能7]') ? l.replace('判据 7', '判据 7 改了名字') : l)),
    'cli-b'
  )
  const SELF = path.join(import.meta.dirname, 'main-feature-diff.mjs')
  const spawnCode = (argv) => spawnSync(process.execPath, [SELF, ...argv], { encoding: 'utf8' }).status
  const c0 = spawnCode([fullA.file, fullA.file])
  const c1 = spawnCode([fullA.file, fullB.file])
  const c2 = spawnCode([path.join(import.meta.dirname, '_no_such_round.log'), fullA.file])
  expect('⑭a 同一份日志两轮必须退 0', c0 === 0, `实取 ${c0}`)
  expect('⑭b 有成员差集必须退 1（旧实现这里恒 0）', c1 === 1, `实取 ${c1}`)
  expect('⑭c 日志不存在必须退 2', c2 === 2, `实取 ${c2}`)

  if (failures.length) {
    console.log('SYNTH_FAIL:')
    failures.forEach((f) => console.log(`  · ${f}`))
    return 1
  }
  // 计数器自证下限：加腿时忘了写 expect，或 expect 被整段摘掉，都会让 ran 掉到下限以下——
  // "一条都没跑"与"全跑了且干净"在打印里必须不同形（前言 ⑥）。
  if (ran < MIN_EXPECT_CASES) {
    console.log(`SYNTH_FAIL: 自检计数器只转到 ${ran} 条（下限 ${MIN_EXPECT_CASES}）⇒ 有用例丢失或 expect 未被调用`)
    return 1
  }
  console.log(
    `SYNTH_OK main 逐功能对账 ${ran} 条双向（含报告文案侧三条 + 真日志正控；条数由 expect 计数器给，文档不抄）`
  )
  return 0
}

// ==================== CLI ====================

function main() {
  const args = process.argv.slice(2)
  let code = 2
  try {
    if (args.includes('--selftest')) {
      code = selftest()
      return
    }
    const [fa, fb] = args
    if (!fa || !fb) {
      console.log('用法: node tests/e2e/main-feature-diff.mjs <roundA.log> <roundB.log> | --selftest')
      code = 2
      return
    }
    for (const f of [fa, fb]) {
      if (!fs.existsSync(f)) {
        console.log(`[FATAL] 日志不存在：${f}`)
        code = 2
        return
      }
    }
    const a = analyze(fa)
    const b = analyze(fb)
    const gaps = [...inputGaps(a), ...inputGaps(b), ...consistencyGaps(a), ...consistencyGaps(b)]
    if (gaps.length) {
      // 口径闸排在内容比对之前（前言 ⑨）：坏了的输入只会产出假的"零差异"
      console.log('[FATAL] 本轮不作数（输入侧口径闸）：')
      gaps.forEach((g) => console.log(`  · ${g}`))
      code = 2
      return
    }
    const r = compare(a, b)
    console.log(printReport(a, b, r))
    code = r.ok ? 0 : 1
  } finally {
    for (const dir of TMP_DIRS) {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // 清理是卫生不是判据：删不掉（仍被占用）只计数，不得伪装成判据失败
      }
    }
    // 退出码必须落在 finally 里：`try` 内的每个 `return` 都会跳过块尾那句 `process.exit(code)`，
    // 于是 `--selftest` 与三条 FATAL 通道**全部恒返回 0**（盘上变异实测：文案退回旧措辞 ⇒ 打印了
    // 两条红而 rc 仍是 0）。这是 `run-detached.mjs` 在 b82 修过的同一件事——**退出码忠实**：
    // 结论与退出码必须同源，否则这把尺在电池里就是一枚恒绿的装饰（前言 ⑤/⑧/⑮）。
    process.exit(code)
  }
}

main()
