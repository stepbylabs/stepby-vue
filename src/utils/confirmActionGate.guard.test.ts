/**
 * 「弹框之后才出网」的动作必须有一个**排在弹框之前**的同步占闸（b152 F5）。
 *
 * ## 立的案
 * 本批 F2 修的是"有闸位、但占闸写在 `await` 之后"；盘上取证（`_scratch/b152_confirm_gate_probe2.py`、
 * `_scratch/b152_dialog_family_probe.py`）又找到一整族**连闸都没有**的站点：处理器是
 * `ElMessageBox.confirm(...).then(() => delXxx(id))`，或 `await confirm()` 之后才 `await delXxx(id)`。
 * 两次点击的时序是：
 * ① 第一次点击 ⇒ 弹确认框，此刻界面上**没有任何**在途标志；
 * ② 第二次点击 ⇒ 又弹一个确认框（EP 允许模态框叠放）；
 * ③ 用户依次确认 ⇒ **同一件事做两次**。
 * 对删除/撤销/解绑这类动作，第二次的结局是服务端 4xx —— 用户在一件**已经成功**的事情后面
 * 看到一条错误；对匿名化（GDPR，不可逆）则是两次不可逆执行。
 *
 * ## 判据按"承诺面"而不是按写法（b113(a) 的同一条）
 * 「先占闸再确认」有好几种合规写法（同步 `busy` Set、`X.value = true`、`X.value = 行 id`、
 * 直接 `if (flag.value) return` 早退），抓字面形状必然漏下换写法的。所以面由**事实**派生：
 * 函数体内出现**弹框**，且**在它之后**出现一个来自 `@/api/*` 的导入绑定的调用
 * ——那就是"这次确认之后会真出网"。合规 ⇔ 弹框之前存在一次同步占位（对任一 ref 的赋值），
 * 或该函数经 `useRowActionGuard` 解构出来的守卫生成器调用（**别名也算**：解构改名是本仓主流写法，
 * 按 `guarded(` 字面判会把 flow 设计器那类合规页判成缺陷 —— 取证第一把尺正是这么错的，
 * 已签进下面的反证 ③）。
 *
 * ## 弹框写法是一族，不是一个名字
 * 第一把尺只认 `ElMessageBox.confirm`，于是 `modal.confirm`（站内 `@/plugins/modal` 的封装）
 * 与 `ElMessageBox.prompt`（改口令那类"确认后还要输入"的动作）**整族隐身**。
 * 按名字枚举的判据永远落后于写法一种，所以面由 `DIALOG` 这一份模板拼出的两条正则给出。
 *
 * ## 面按「处」计：一枚弹框只能进面一次
 * `scanFunctionRanges` 会同时给出外层函数区间与其中的回调区间，所以面按**弹框的绝对下标**
 * 去重，判定与面自证共用 `dialogSiteHits` 这一份遍历（同一件事写两遍必漂，㉘）。
 * 这一支上线第一轮就抓到自己的一处根错：`Set.add()` 返回集合本身而不是布尔，
 * `if (!seen.add(k)) continue` 是**永真**的死闸——去重必须由 ⑫ 那条合成正控（嵌套区间只报一处）
 * 逼出来，真树上没有嵌套重复的形状，光看真实树读数一条也发现不了（⑥）。
 *
 * ## 出网动作藏在被调用的本地函数里 ⇒ 由**调用者**那一层的闸兜住
 * `handleSubmit` 先 `submitting.value = true` 再 `await submitTable()`，而 `submitTable()` 自己
 * 弹框 + 出网（`views/tool/gen/createTable.vue` 就是这个形状）：函数体内确实"弹框前没有占位"，
 * 但连点在**外层**已经被闸住。这一支不是豁免表，是一条**反查**：`callerCovered` 取该函数
 * **每一个**调用点所在的全部函数区间，要求区间内在调用之前有一次同步占位或守卫调用。
 * 方向一律取"证不了就算违规"：调用点在模板里（不在任何函数区间内）、一个调用点都找不到、
 * 或有一个调用点没占闸 ⇒ 照常报红。反证 ⑩/⑪ 把"摘掉外层那句占位必须重新报红"与
 * "另有一个没占闸的入口必须照常报"签进用例。
 *
 * ## 一条注释不得替产品背锅
 * 采集一律走 `muteNonCode`（注释与正则字面量置空、字符串保留 ⇒ 导入路径仍读得到）。
 * 只在注释里提到弹框的文件不进面（反证 ⑥）。
 *
 * ## 已知局限（按实登记，不得当成"扫不到就是干净"）
 * 面只覆盖「**同一个函数体内**，弹框之后出现 API 绑定的调用」这一形状；跨函数那一层由上面的
 * 调用者反查兜住，但它认的是**写占位**（`X.value = true`）与守卫调用，调用者只用
 * `if (x.value) return` 这种"读而不写"的早退仍会被报成违规——写占位才是可证的承诺面。
 * 对象/类里的**方法简写**不进函数区间（`e2eSuiteScanKit` 的既有局限），那里的在途约束由
 * `busyGateOrder.guard.test.ts`（占闸必须早于任何 `await`）与 `useRowActionGuard` 的接线反查兜住。
 * 一次性取证尺（`_scratch/b152_dialog_family_probe.py`）自打 34 处、本把尺当时自打 35 处：两把尺的
 * **函数区间取法与掩码器都不同**（取证尺只认 `function NAME` / `const NAME = (` 两形、自带一份
 * 粗略 mask），当时**没有**把这 1 处的差逐文件对账到名——它不影响结论（两把尺的"违规集"分别只有一条
 * `createTable:422` 与零条，承重的是本把尺与它的四支盘上变异），但也不得写成"两把尺一致"。
 * ⚠ **这两个数都是 b152 那一轮的断面，现行值只由上面「面自证」那行 `console.warn` 给**（72(a)：
 * 记下来的数漂的时候不报错）。b157 项 8 把采集面从"同一行的点号"放宽到"点号两侧允许空白"之后，
 * 这一面从 35 涨到 67——涨的不是缺陷数，是**原本隐身的 33 处**第一次被看见（见 `DIALOG` 注释）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankHtmlComments, muteNonCode, lineNumberAt, scanFunctionRanges } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

/**
 * 弹框语义：确认框与输入框两种 × `ElMessageBox` 直调与站内 `modal` 封装两种来源。
 * 两条正则由这一份模板拼出（两处各写一个字面量必漂，㉘）。不带 `g` 的那条只做存在性判定，
 * 带 `g` 的那条只交给 `matchAll`（`matchAll` 会自己复制并复位 lastIndex）。
 *
 * **点号两侧必须允许空白**（b157 项 8）。第一版写的是 `(?:ElMessageBox|modal)\.(?:confirm|prompt)`，
 * 只认同一行的点；而 prettier 在接收者较长时会把成员调用折成
 *
 *     await modal
 *       .confirm(`…`)
 *
 * ——本批实测真实树因此**整片隐身 33 处**（紧凑形态 43 处 / 换行形态额外 33 处，取证
 * `D:/tmp/b157_dialog_newline_probe.mjs`，面 433 个文件）。这不是"新发现的缺陷数"，是
 * **判据的采集面缺口**：那 33 处里有闸没闸都看不见。按 ⑬「锁的输入必须实测」，采集面缺口只能
 * 由放宽**采集**补，不得由豁免补（豁免是把看不见的东西签成合法，这里是把看不见的东西**变成看得见**）。
 */
const DIALOG = '(?:(?:ElMessageBox|modal)\\s*\\.\\s*(?:confirm|prompt)|confirmAction)'
const DIALOG_RE = new RegExp(`\\b${DIALOG}\\s*\\(`)
const DIALOG_SCAN_RE = new RegExp(`\\b${DIALOG}\\s*\\(`, 'g')
/** 具名导入与默认导入都算（默认导入的命名空间形态 `api.x()` 由同一条正则取绑定名） */
const API_IMPORT_RE = /import\s+(?:\{([^}]*)\}|([\w$]+))\s+from\s+['"]@\/api\/[^'"]+['"]/g
/** b607：本仓写入也有直接走 `request({ url, method })` 的（AI 历史删除等），
 *  只认 `@/api/*` 绑定会让「弹框后直接 request」整族隐身；默认导入同样按出网调用计入。 */
const REQUEST_IMPORT_RE = /import\s+([\w$]+)\s+from\s+['"]@\/utils\/request['"]/g
const GUARD_DESTRUCTURE_RE = /const\s*\{([^}]*)\}\s*=\s*useRowActionGuard/g
/** 同步占位：对任一 ref 的赋值（`==`/`===` 不参与——负向前查把比较排除掉）。
 * 刻意**不带 g**：带 g 的 `.test()` 会推进 lastIndex，同一把尺两次调用结果不同（用例会假红）。 */
const CLAIM_RE = /[\w$]+\.value\s*=(?!=)/

/** 面下限：真实树上的现行值由「面自证」那行自打，下限只挡"一个都没扫到"（"扫不到"与"干净"不得同形）。
 *  b152 建这把尺时自打 35 处、b157 放宽采集后自打 67 处，而下限始终是 20——
 *  刻意不取"实测值"当下限：那样任何一次合规重构都会把它判成故障，而它要挡的只是采集通道坏了。 */
const MIN_FACE = 20

function escapeRe(s: string): string {
  return s.replace(/\$/g, '\\$')
}

function muteScript(raw: string, isVue: boolean): string {
  const text = isVue ? blankHtmlComments(raw) : raw
  return muteNonCode(text, { keepStrings: true })
}

/** 收集 `@/api/*` 导入进来的绑定名（含 `x as y` 的 y） */
function apiBindings(masked: string): string[] {
  const out: string[] = []
  for (const m of masked.matchAll(API_IMPORT_RE)) {
    for (const part of (m[1] ?? m[2] ?? '').split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()!
        .trim()
      if (name) out.push(name)
    }
  }
  for (const m of masked.matchAll(REQUEST_IMPORT_RE)) {
    const name = m[1]?.trim()
    if (name) out.push(name)
  }
  return [...new Set(out)]
}

/** 收集 `useRowActionGuard` 解构出来的守卫生成器名（别名也算，见文件头） */
function guardBindings(masked: string): string[] {
  const out: string[] = []
  for (const m of masked.matchAll(GUARD_DESTRUCTURE_RE)) {
    for (const part of m[1].split(',')) {
      const name = part.split(':').pop()!.trim()
      if (name) out.push(name)
    }
  }
  return [...new Set(out)]
}

export interface DialogSite {
  /** 弹框在**函数体内**的相对下标；绝对下标 = 区间起点 + 它（嵌套区间靠它去重） */
  at: number
  /** 弹框之前是否存在同步占位 */
  claimedEarly: boolean
  /** 该函数是否经守卫单一实现 */
  guarded: boolean
  /** 弹框之后被调用的 API 绑定（判据只在非空时产出站点） */
  apis: string[]
}

/**
 * 单个函数体的**逐弹框**判定（导出给用例逐支驱动，聚合与归因共用这一份实现）。
 *
 * 按弹框逐个判，而不是"函数里出现过弹框"——一个函数可能先弹一个纯本地清理的确认框、
 * 再弹一个后接出网的框，按函数聚合会把前者的合规算到后者头上（反之也一样：出网那一次
 * 之前没有占位，却因为前一次有占位被洗白）。
 */
export function judgeDialogSites(maskedBody: string, apis: string[], guards: string[]): DialogSite[] {
  const sites: DialogSite[] = []
  for (const m of maskedBody.matchAll(DIALOG_SCAN_RE)) {
    const at = m.index ?? 0
    const after = maskedBody.slice(at + m[0].length)
    const called = apis.filter((a) => new RegExp(`\\b${escapeRe(a)}\\s*\\(`).test(after))
    if (called.length === 0) continue
    sites.push({
      at,
      claimedEarly: CLAIM_RE.test(maskedBody.slice(0, at)),
      guarded: guards.some((g) => new RegExp(`\\b${escapeRe(g)}\\s*\\(`).test(maskedBody)),
      apis: called
    })
  }
  return sites
}

/**
 * 该函数的**每一个**调用点之前是否已有同步占位 / 守卫调用（外层闸）。
 *
 * 取"全部调用点"而不是"存在一个"：只要有一个入口没占闸，连点就从那个入口复现缺陷。
 * 调用点落在任何函数区间之外（模板 `@click="foo()"`、模块顶层）⇒ 证不了 ⇒ 不算覆盖。
 * 声明处（`function foo(`）不是调用点：向前跳过空白认出 `function` 关键字后剔除。
 * 找不到任何调用点同样返回 false——"没人调用它"不代表"它被闸住了"。
 */
function callerCovered(masked: string, name: string, guards: string[]): boolean {
  const ranges = scanFunctionRanges(masked)
  const callRe = new RegExp(`\\b${escapeRe(name)}\\s*\\(`, 'g')
  let found = 0
  for (const m of masked.matchAll(callRe)) {
    const at = m.index ?? -1
    let j = at - 1
    while (j >= 0 && /\s/.test(masked[j])) j--
    if (/\bfunction$/.test(masked.slice(Math.max(0, j - 7), j + 1))) continue
    found++
    const owners = ranges.filter((r) => r.name !== name && at >= r.start && at < r.end)
    if (owners.length === 0) return false
    const covered = owners.some((r) => {
      const before = masked.slice(r.start, at)
      return CLAIM_RE.test(before) || guards.some((g) => new RegExp(`\\b${escapeRe(g)}\\s*\\(`).test(before))
    })
    if (!covered) return false
  }
  return found > 0
}

/** 一枚站点在文件里的完整身份：绝对下标（去重键）、弹框自身行号、所在函数名 */
interface SiteHit {
  /** 弹框在**掩码后全文**里的下标（同一枚弹框被嵌套区间重复取到时它是同一个值） */
  key: number
  /** 弹框所在的 1-based 行号（掩码等长 ⇒ 可信） */
  line: number
  /** 所在函数名（匿名回调为 null ⇒ 无从反查调用者） */
  name: string | null
  site: DialogSite
}

/**
 * 单文件的逐弹框站点采集——**判定与面自证共用这一份遍历**（同一件事写两遍必漂，㉘）。
 *
 * 去重按弹框的绝对下标：`scanFunctionRanges` 会同时给出外层函数区间与其中的回调区间，
 * 同一枚弹框因此被两个区间各取一次；不去重则"一处"在报告与面计数里都是两行
 * （㉗：分子与分母必须是同一个东西）。
 *
 * 返回 `null` = 该文件没有任何 `@/api/*` 绑定（不可能"确认后出网"，不在面上）。
 */
export function dialogSiteHits(rel: string, raw: string): { hits: SiteHit[]; guards: string[]; masked: string } | null {
  const masked = muteScript(raw, rel.endsWith('.vue'))
  const apis = apiBindings(masked)
  if (apis.length === 0) return null
  const guards = guardBindings(masked)
  const hits: SiteHit[] = []
  const seen = new Set<number>()
  for (const r of scanFunctionRanges(masked)) {
    for (const site of judgeDialogSites(masked.slice(r.start, r.end), apis, guards)) {
      const key = r.start + site.at
      // `Set.add()` 返回**集合本身**（恒真值），拿它的返回值判重复会永远不生效——
      // 必须先 `has` 再 `add`（⑫ 那条"嵌套区间只得报一处"的用例就是这一支的正控）
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ key, line: lineNumberAt(masked, key), name: r.name, site })
    }
  }
  return { hits, guards, masked }
}

/**
 * 单文件判定：返回违规描述（空数组 = 合规或不在面内）。
 *
 * 行号取**弹框自己**那一行而不是函数体首行：一个函数里可以有两个弹框（合规的本地清理 +
 * 后接出网的那个），报函数首行会把人指向错的那一句（⑨：提示必须能定位到要改的那一行）。
 */
export function auditConfirmGates(rel: string, raw: string): string[] {
  const found = dialogSiteHits(rel, raw)
  if (!found) return []
  const out: string[] = []
  for (const h of found.hits) {
    if (h.site.claimedEarly || h.site.guarded) continue
    // 函数体内没有闸，但调用它的那一层先占了闸 ⇒ 连点在外层就被挡住
    if (h.name && callerCovered(found.masked, h.name, found.guards)) continue
    out.push(
      `${rel}: 第 ${h.line} 行的弹框**之后**` +
        `直接出网（${h.site.apis.join(', ')}），弹框之前没有任何同步占位 ` +
        `⇒ 连点会弹两个确认框、各做一遍；要么先同步占位再弹框，要么走 useRowActionGuard`
    )
  }
  return out
}

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = resolve(dir, name)
    if (statSync(abs).isDirectory()) {
      if (name === 'types' || name === 'node_modules') continue
      collectFiles(abs, out)
    } else if (
      name.endsWith('.vue') ||
      (name.endsWith('.ts') && !name.includes('.test.') && !name.includes('.guard.'))
    ) {
      out.push(abs)
    }
  }
  return out
}

describe('confirmActionGate：弹框后的出网动作必须有同步占闸（b152 F5）', () => {
  const files = collectFiles(SRC_DIR)
  const faces: Array<{ rel: string; hit: SiteHit }> = []
  const violations: string[] = []
  for (const abs of files) {
    const raw = readFileSync(abs, 'utf8')
    if (!DIALOG_RE.test(raw)) continue
    const rel = abs.slice(VUE_ROOT.length + 1).replace(/\\/g, '/')
    // 面与判定走**同一次遍历**：面自证的数与判据读的数必须是同一个东西（㉗）
    const found = dialogSiteHits(rel, raw)
    if (!found) continue
    for (const hit of found.hits) faces.push({ rel, hit })
    violations.push(...auditConfirmGates(rel, raw))
  }

  it('真实生产码 0 处「弹框后出网、弹框前无占闸」', () => {
    expect(violations).toEqual([])
  })

  it('采集面必须真在扫（面自证 + 下限）', () => {
    expect(faces.length).toBeGreaterThanOrEqual(MIN_FACE)
    // 面必须至少覆盖两个不同文件，否则这一面其实来自同一处的重复计数
    expect(new Set(faces.map((f) => f.rel)).size).toBeGreaterThanOrEqual(2)
    // 面按"处"计：同一枚弹框被外层区间与内层回调区间各取一次 ⇒ 键必须互不相同
    expect(new Set(faces.map((f) => `${f.rel}#${f.hit.key}`)).size).toBe(faces.length)
    console.warn(
      `[confirmActionGate] 扫 ${files.length} 个文件｜弹框后出网的站点 ${faces.length} 处｜` +
        `其中经守卫单一实现 ${faces.filter((f) => f.hit.site.guarded).length} 处、` +
        `函数体内已同步占位 ${faces.filter((f) => f.hit.site.claimedEarly).length} 处｜` +
        `两个都不占（靠调用者反查覆盖）${faces.filter((f) => !f.hit.site.guarded && !f.hit.site.claimedEarly).length} 处`
    )
  })

  it('② 合成缺陷：删掉确认之前的占位必须被抓', () => {
    const bad = `<script setup>
import { ElMessageBox } from 'element-plus'
import { delThing } from '@/api/system/thing'
function handleDel(id: number): void {
  ElMessageBox.confirm('?', '警告').then(() => delThing(id))
}
</script>`
    const hits = auditConfirmGates('synthetic/bad.vue', bad)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('delThing')
  })

  it('③ 合成合规：解构别名走 useRowActionGuard 不得报（本仓主流写法）', () => {
    const ok = `<script setup>
import { ElMessageBox } from 'element-plus'
import { delThing } from '@/api/system/thing'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
const { guarded: guardRowAction } = useRowActionGuard<number>()
function handleDel(id: number): void {
  void guardRowAction(id, () => ElMessageBox.confirm('?'), async () => { await delThing(id) })
}
</script>`
    expect(auditConfirmGates('synthetic/alias.vue', ok)).toEqual([])
  })

  it('④ 合成合规：弹框之前已同步占位不得报', () => {
    const ok = `<script setup>
import { ElMessageBox } from 'element-plus'
import { delThing } from '@/api/system/thing'
const running = ref(false)
async function handleDel(id: number): Promise<void> {
  if (running.value) return
  running.value = true
  try {
    await ElMessageBox.confirm('?')
    await delThing(id)
  } finally {
    running.value = false
  }
}
</script>`
    expect(auditConfirmGates('synthetic/early.vue', ok)).toEqual([])
  })

  it('⑤ 反证：弹框之后不出网（本地状态清理）不进面', () => {
    // 夹具**必须同时 import 一个 API**：不 import 时采集会在 `apis.length === 0` 那一步提前返回，
    // 这一条判的就不是"本地清理不进面"，而是"这个文件压根没扫"（前言 ⑥ 的正控缺失）。
    const local = `<script setup>
import { ElMessageBox } from 'element-plus'
import { delThing } from '@/api/system/thing'
function clearRecent(): void {
  ElMessageBox.confirm('?').then(() => recent.value = [])
}
</script>`
    expect(auditConfirmGates('synthetic/local.vue', local)).toEqual([])
    // 同一份夹具把出网补上 ⇒ 必须立刻进面（这一条的"不得报"确实来自判定而不是输入为空）
    const withApi = local.replace('recent.value = []', 'delThing(1)')
    expect(auditConfirmGates('synthetic/local2.vue', withApi)).toHaveLength(1)
  })

  it('⑥ 反证：只在注释里提到确认框不得进面（掩码承重）', () => {
    const commented = `<script setup>
import { delThing } from '@/api/system/thing'
// 这里刻意不用 ElMessageBox.confirm，直接删除
function handleDel(id: number): void {
  delThing(id)
}
</script>`
    expect(auditConfirmGates('synthetic/comment.vue', commented)).toEqual([])
  })

  it('⑦ 反证：非 @/api 的导入（本地 util）不算出网', () => {
    const util = `<script setup>
import { ElMessageBox } from 'element-plus'
import { copyText } from '@/utils/clipboard'
import { delThing } from '@/api/system/thing'
function handleCopy(text: string): void {
  ElMessageBox.confirm('?').then(() => copyText(text))
}
</script>`
    expect(auditConfirmGates('synthetic/util.vue', util)).toEqual([])
    // 把出网的那一句换成 API 绑定 ⇒ 必须报（证明"不报"来自"它不是 @/api"，不是来自没扫到）
    const swapped = util.replace('copyText(text)', 'delThing(text)')
    expect(auditConfirmGates('synthetic/util2.vue', swapped)).toHaveLength(1)
  })

  it('⑧ 判定式自身双向：同一函数体取掉/补上占位，结论必须翻转', () => {
    const apis = ['delThing']
    const withoutClaim = `function handleDel(id) { ElMessageBox.confirm('?').then(() => delThing(id)) }`
    const withClaim = `function handleDel(id) { busy.value = true; ElMessageBox.confirm('?').then(() => delThing(id)) }`
    expect(judgeDialogSites(withoutClaim, apis, [])).toHaveLength(1)
    expect(judgeDialogSites(withoutClaim, apis, [])[0].claimedEarly).toBe(false)
    expect(judgeDialogSites(withClaim, apis, [])[0].claimedEarly).toBe(true)
    // 同一把尺连调两次必须同结果（带 g 的 .test() 会把这件事变成"第二次看不见了"）
    expect(judgeDialogSites(withClaim, apis, [])).toHaveLength(1)
    // 比较运算不得被读成占位（否则 `if (x.value === y)` 就把闸"补"上了）
    const compareOnly = `function handleDel(id) { if (busy.value === true) return; ElMessageBox.confirm('?').then(() => delThing(id)) }`
    expect(judgeDialogSites(compareOnly, apis, [])[0].claimedEarly).toBe(false)
    // 出网调用写在弹框**之前**（取数）⇒ 不进面
    const fetchBefore = `function handleDel(id) { delThing(id); ElMessageBox.confirm('?') }`
    expect(judgeDialogSites(fetchBefore, apis, [])).toHaveLength(0)
  })

  it('⑨ 弹框是一族写法：modal.confirm 与 ElMessageBox.prompt 必须同样进面', () => {
    const shaped = [
      `<script setup>
import { delThing } from '@/api/system/thing'
function handleDel(id: number): void {
  modal.confirm('?', '警告').then(() => delThing(id))
}
</script>`,
      `<script setup>
import { ElMessageBox } from 'element-plus'
import { resetPwd } from '@/api/system/user'
async function handleReset(id: number): Promise<void> {
  const { value } = await ElMessageBox.prompt('新密码', '标题')
  await resetPwd(id, value)
}
</script>`,
      // b157 项 8 的第三种形态：prettier 把成员调用折成换行。这一支是"放宽采集"的正控——
      // 摘掉 `\s*\.\s*` 里的空白容忍，本条必须立刻回到 0 处（即"看不见"）。
      `<script setup>
import { delThing } from '@/api/system/thing'
async function handleDel(id: number): Promise<void> {
  await modal
    .confirm('确认删除？')
  await delThing(id)
}
</script>`
    ]
    for (const src of shaped) {
      const hits = auditConfirmGates('synthetic/family.vue', src)
      expect(hits).toHaveLength(1)
      // 抓到了 ≠ 抓对了：文案必须点名那一次出网，否则"1 处"可能来自无关判定
      expect(hits[0]).toMatch(/delThing|resetPwd/)
    }
    // 反证：同一份换行夹具把弹框摘掉（只留普通成员调用）⇒ 不得凭空产出一处
    const noDialog = shaped[2].replace("  await modal\n    .confirm('确认删除？')\n", '')
    expect(auditConfirmGates('synthetic/family-none.vue', noDialog)).toEqual([])
    // 反证：换行形态同样只在注释里出现 ⇒ 掩码必须仍然生效（放宽不得把盲区从"少扫"变成"多报"）
    const commentedOut = shaped[2].replace('  await modal', '  // await modal')
    expect(auditConfirmGates('synthetic/family-comment.vue', commentedOut)).toEqual([])
    // 面计数也必须认这一形态：judgeDialogSites 直接喂三个字符，紧凑与换行两种写法各 1 处
    expect(judgeDialogSites(`function a(){ modal\n  .confirm('?'); delThing(1) }`, ['delThing'], [])).toHaveLength(1)
    expect(judgeDialogSites(`function a(){ modal.confirm('?'); delThing(1) }`, ['delThing'], [])).toHaveLength(1)
  })

  it('⑩ 分层形状：外层先占闸、出网藏在被调用的本地函数里 ⇒ 不得报；摘掉外层占位必须重新报', () => {
    // 真实来源 views/tool/gen/createTable.vue：handleSubmit 占闸 → await submitTable()，
    // 而 submitTable 自己弹框 + 出网。函数体内没有闸，承诺面在外层。
    const layered = (outerGate: string): string => `<script setup>
import { createTable } from '@/api/tool/gen'
const submitting = ref(false)
async function handleSubmit(): Promise<void> {
  ${outerGate}
  try {
    await submitTable()
  } finally {
    submitting.value = false
  }
}
async function submitTable(): Promise<void> {
  await modal.confirm('无主键，仍要创建？')
  await createTable(form.value)
}
</script>`
    const guarded = 'if (submitting.value) return\n  submitting.value = true'
    expect(auditConfirmGates('synthetic/layered.vue', layered(guarded))).toEqual([])
    // 反证：摘掉外层那句占位 ⇒ 同一份夹具必须报红（否则"覆盖"来自没扫到，而不是外层真有闸）
    expect(auditConfirmGates('synthetic/layered-bad.vue', layered('/* 外层没有占位 */'))).toHaveLength(1)
  })

  it('⑪ 调用者覆盖是反查不是豁免：另有一个没占闸的入口必须照常报', () => {
    const twoCallers = `<script setup>
import { createTable } from '@/api/tool/gen'
const submitting = ref(false)
async function handleSubmit(): Promise<void> {
  submitting.value = true
  try {
    await submitTable()
  } finally {
    submitting.value = false
  }
}
async function handleOther(): Promise<void> {
  await submitTable()
}
async function submitTable(): Promise<void> {
  await modal.confirm('无主键，仍要创建？')
  await createTable(form.value)
}
</script>`
    const hits = auditConfirmGates('synthetic/two.vue', twoCallers)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('createTable')
  })

  it('⑫ 嵌套区间只得报一处，且报的是弹框自己那一行', () => {
    // 弹框写在 `forEach` 的回调里 ⇒ `scanFunctionRanges` 同时给出外层函数区间与回调区间，
    // 同一枚弹框被两个区间各取一次。不去重就是"一处报两行"（面计数同样被灌大，㉗）。
    const nested = `<script setup>
import { ElMessageBox } from 'element-plus'
import { delThing } from '@/api/system/thing'
function outer(id: number): void {
  [1].forEach(() => {
    ElMessageBox.confirm('?').then(() => delThing(id))
  })
}
</script>`
    const hits = auditConfirmGates('synthetic/nested.vue', nested)
    expect(hits).toHaveLength(1)
    // 期望行号由夹具自己算，不手抄数字（手抄的数换了写法就漂，72(a)）
    const dialogLine = nested.split('\n').findIndex((l) => l.includes('ElMessageBox.confirm')) + 1
    expect(hits[0]).toContain(`第 ${dialogLine} 行`)
  })

  it('⑬ confirmAction 封装与直接 request 出网同样入面；先占闸/走守卫才放行', () => {
    const unguarded = `<script setup>
import { confirmAction } from '@/utils/confirm'
import request from '@/utils/request'
async function removeHistory(id: number): Promise<void> {
  if (!(await confirmAction('确认删除？'))) return
  await request({ url: '/system/ai/history/' + id, method: 'delete' })
}
</script>`
    const hits = auditConfirmGates('synthetic/wrapper.vue', unguarded)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('request')
    // 仅导入但不调用 request 的本地清理确认不得被误判（证明命中来自调用而非 import）
    const localOnly = unguarded.replace(
      "await request({ url: '/system/ai/history/' + id, method: 'delete' })",
      'history.value = []'
    )
    expect(auditConfirmGates('synthetic/wrapper-local.vue', localOnly)).toEqual([])
    const guarded = `<script setup>
import { confirmAction } from '@/utils/confirm'
import request from '@/utils/request'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
const { guarded: guardRemove } = useRowActionGuard<number>()
async function removeHistory(id: number): Promise<void> {
  await guardRemove(id, () => confirmAction('确认删除？'), async () => {
    await request({ url: '/system/ai/history/' + id, method: 'delete' })
  })
}
</script>`
    expect(auditConfirmGates('synthetic/wrapper-guarded.vue', guarded)).toEqual([])
  })
})
