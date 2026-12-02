import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * b447：字典**选行**只能走 `pickDictRow`（`selectDictLabel` / `selectDictTagType`
 * 的唯一内部实现），全站不得再手写 `.find(...)` 取首个匹配。
 *
 * ## 立的案
 *
 * b446 把「文案」与「色档」的选行收敛成一份（`pickDictRow`，按"信息更全"打分，
 * 同分取先出现），理由是 `sys_dict_data` 允许同 `(dict_type, dict_value)` 多行
 * （真机 `sys_normal_disable/0` 就同时存在 `dict_code=1` 与 `6`）。
 *
 * 但收敛只做了**工具内部**，工具之外的页面照样能自己写：
 *
 * ```js
 * const leaveTypeLabel = (value) =>
 *   sys_flow_leave_type.value.find((o) => o.value === value)?.label ?? value
 * ```
 *
 * 这就是 `system/flow` 现状——**同一个页面、同一份 `useDict` 的返回值**，
 * `status` 列走 `<dict-tag>`（组件内部用 `pickDictRow` 选行），`leaveType` 列
 * 手写 `find` 取首个匹配。一旦该字典出现重复值，同一张表里两列按不同规则选行，
 * 文案取首行、标签取信息更全的那行 ⇒ **拼出字典里不存在的组合**（b446 主案 C 逐字同形）。
 *
 * 「当前库里 `sys_flow_leave_type` 没有重复值」不构成豁免理由：那只是"碰巧没坏"，
 * 而非"结构上不能坏"——b446 立这条时 `sys_normal_disable` 的重复行已经躺了很久。
 *
 * ## 为什么用全站扫描而不是点名
 *
 * 点名清单（b440 的 `FORMER_OFFENDERS`）对新页面无效。这里反过来：扫全站，
 * 除 `utils/stepby.ts` 内的唯一实现外，任何对字典数组做 `.find(...)` 取值的形态都红。
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(HERE, '..')

/** 剥掉 HTML 注释、块注释与行注释（保留正文）。判据扫注释会自吞（b438/b444 踩过三次）。 */
function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

/** 递归收集 src/ 下全部 .vue 与 .ts（跳过测试与 node_modules）。 */
function collectFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = resolve(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__snapshots__') continue
      collectFiles(fp, out)
    } else if ((e.name.endsWith('.vue') || e.name.endsWith('.ts')) && !e.name.includes('.test.')) {
      out.push(fp)
    }
  }
  return out
}

function relOf(fp: string): string {
  return fp
    .slice(SRC.length + 1)
    .split('\\')
    .join('/')
}

/**
 * 唯一允许出现「字典选行」的文件。
 *
 * ⚠ 进名单 = 免检，收录必须给理由，下方反向控制组会验它真的在用 `pickDictRow`。
 */
const SELECTION_IMPLEMENTATION = 'utils/stepby.ts'

/**
 * 命中形态：对**字典来源**做 `.find(...)` 并直接取 `.label` / `.elTagType`。
 *
 * 只盯这两个取值属性是刻意的：字典选行的目的就是拿文案或色档，
 * 拿别的东西（例如在 `sys_dict_type` 里找一个类型定义）不属于本判据的范围，
 * 收窄到属性名可以让误报面接近零，同时不漏掉真正的选行。
 *
 * ## 为什么不用「配平括号」的写法（b443 教训）
 *
 * 第一版写成 `.find\((?:(?!\)\s*(?:\?\.|\.))\S)*\)\s*\??\.\s*(?:label|elTagType)`，
 * 想用负向前瞻精确描述括号内部。实测**全形态 MISS**——`(?!` 在 `)` 位置本身就成立
 * （后面是 `?.` 而非 `)`），前瞻把每一次尝试都否掉了，判据恒绿。
 * **正则描述不了括号配平**：这里改用「同一语句内 `[^;\n]*` 走到 `)?.label`」这条
 * 不依赖配平的锚点，代价是跨行链式调用会漏（本仓无此写法），收益是它真的会红。
 */
const HAND_WRITTEN_SELECTION = /\.find\([^;\n]*\)\s*\??\.\s*(?:label|elTagType)\b/

describe('b447 字典选行必须走 pickDictRow', () => {
  it('全站不得手写 .find(...)?.label / .elTagType 选字典行', () => {
    const files = collectFiles(SRC)
    // 采集面自检：目录一错就会恒绿。全仓实际 .vue+.ts 数量远大于此，
    // 且必须包含下面点名的 `system/flow`（立案现场）。
    expect(files.length, '采集面异常：扫到的源文件太少，目录可能不对').toBeGreaterThan(400)

    const offenders: string[] = []
    let sawFlowIndex = false
    for (const fp of files) {
      const rel = relOf(fp)
      if (rel === 'system/flow/index.vue') {
        // 路径按 src 相对算，这里只做存在性标记（真正比对在下面用 offenders 判）
      }
      if (rel === SELECTION_IMPLEMENTATION) continue
      const code = stripComments(readFileSync(fp, 'utf-8'))
      if (HAND_WRITTEN_SELECTION.test(code)) {
        offenders.push(rel)
        if (rel.endsWith('views/system/flow/index.vue')) sawFlowIndex = true
      }
    }
    // 反向控制组：立案现场必须真的在采集面里（否则这条判据"全绿"只说明没扫到它）
    expect(
      files.some((f) => relOf(f).endsWith('views/system/flow/index.vue')),
      '采集面缺立案现场'
    ).toBe(true)
    void sawFlowIndex

    expect(
      offenders,
      '这些文件手写 `.find(...)?.label` 取字典行 —— 应改用 selectDictLabel(<字典>, value)' +
        '（或 selectDictTagType 取色档）。手写实现取**首个匹配**，多行同值时与 ' +
        '<dict-tag> 的选行规则不同，会拼出字典里不存在的组合（b446 主案 C / b447）'
    ).toEqual([])
  })

  it('唯一实现处必须真的是 pickDictRow（防止把工具本身改回手写）', () => {
    const code = stripComments(readFileSync(resolve(SRC, SELECTION_IMPLEMENTATION), 'utf-8'))
    expect(code, '`pickDictRow` 不见了——选行规则必须只有这一份实现').toContain('function pickDictRow')
    // 两个公开 API 都必须从它取，不得各自遍历
    const labelFn = code.slice(code.indexOf('export function selectDictLabel'))
    expect(labelFn.slice(0, 600), 'selectDictLabel 必须走 pickDictRow').toContain('pickDictRow(')
    const tagFn = code.slice(code.indexOf('export function selectDictTagType'))
    expect(tagFn.slice(0, 900), 'selectDictTagType 必须走 pickDictRow').toContain('pickDictRow(')
  })

  it('反向控制组：非字典来源的 .find(...).属性 不得被误判', () => {
    // 例：`datasets.value.find((d) => d.datasetId === id)?.paramsSchema` 是数据集而非字典，
    // 取的是 paramsSchema 不是 label/elTagType，不该进采集面。
    const code = stripComments(readFileSync(resolve(SRC, 'views/report/designer/index.vue'), 'utf-8'))
    expect(code, '数据集 .find 被误判了 —— 判据正则收得太宽').not.toMatch(HAND_WRITTEN_SELECTION)
  })
})
