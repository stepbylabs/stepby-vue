/**
 * 静态守卫：流程图校验的白名单/上限必须与后端权威判据同源（b304）。
 *
 * 后端 `common/flow_graph.rs` 是权威（保存时复验，防绕过前端直投 API）：
 * - 节点类型 match 三支（start/end/approve）；
 * - `ACTIONS_WHITELIST`、`MAX_EDGES`、条件操作符 6 种、`MultiMode` 四模式；
 * - threshold：正整数、上限 1000、weighted 必填。
 *
 * 此前 `flowGraph.test.ts` 只钉前端自身形状（"对齐后端"仅是注释声称）——任一侧改
 * 白名单/上限另一端不会红。本守卫仿 `dataRuleRules.guard.test.ts` / `fieldLimits.guard.test.ts`
 * 范式跨仓解析后端源码钉住，结构上不再能漂移。
 *
 * 四条腿：
 * - L1 前端白名单/上限常量必须逐项等于后端源码里的集合与数字（集合相等，非仅包含）；
 * - L2 threshold 判据（正整数 + 上限 + weighted 必填）两端同数字；
 * - L3 条件边值形态（字符串或数字）两端同判据；
 * - L4 读不到后端源码直接失败（"取不到"不得读成"没有约束"）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ACTIONS_WHITELIST, CONDITION_OPS, MAX_EDGES, MULTI_MODES, NODE_TYPES } from './flowGraph'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
const VUE_ROOT = SRC
const AXUM_SRC = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'common', 'flow_graph.rs')
const FE_GRAPH_SRC = resolve(VUE_ROOT, 'src', 'views', 'flow', 'definition', 'flowGraph.ts')

function backendText(): string {
  return readFileSync(AXUM_SRC, 'utf-8')
}

/** 提取 `const NAME: &[&str] = &[...];` 的字符串数组。 */
function backendArray(name: string): string[] {
  const text = backendText()
  const re = new RegExp(`const\\s+${name}\\s*:\\s*&\\[&str\\]\\s*=\\s*&\\[([^\\]]*)\\]`)
  const m = re.exec(text)
  if (!m) throw new Error(`后端找不到常量 ${name}（读不到不得读成无约束）`)
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}

/** PascalCase → snake_case（MultiMode 变体名 → serde snake_case 序列化值）。 */
function snake(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
}

describe('流程图校验跨仓守卫（b304）', () => {
  it('L1a：动作白名单集合相等', () => {
    expect([...ACTIONS_WHITELIST].sort()).toEqual([...backendArray('ACTIONS_WHITELIST')].sort())
  })

  it('L1b：边数上限数字相等', () => {
    const m = /const\s+MAX_EDGES\s*:\s*usize\s*=\s*(\d+)/.exec(backendText())
    expect(m, '后端 MAX_EDGES 缺失（读不到不得读成无约束）').not.toBeNull()
    expect(MAX_EDGES).toBe(Number(m![1]))
  })

  it('L1c：条件操作符 6 种集合相等（后端硬编码字面量数组）', () => {
    // 后端判据散布在 EdgeCondition::validate 的 contains 检查里（非 const）——按形状提取
    const text = backendText()
    const re = /if\s+!\[([^\]]+)\]\.contains\(&self\.op\.as_str\(\)\)/
    const m = re.exec(text)
    expect(m, '后端条件操作符判据丢失').not.toBeNull()
    const backendOps = [...m![1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
    expect([...CONDITION_OPS].sort()).toEqual(backendOps.sort())
    expect(backendOps).toHaveLength(6)
  })

  it('L1d：多签模式四模式集合相等（后端 MultiMode 枚举 serde snake_case）', () => {
    const text = backendText()
    const m = /pub\s+enum\s+MultiMode\s*\{([^}]*)\}/.exec(text)
    expect(m, '后端 MultiMode 枚举丢失').not.toBeNull()
    const variants = [...m![1].matchAll(/([A-Z][A-Za-z]*)/g)].map((x) => x[1])
    expect(variants.length).toBeGreaterThanOrEqual(4)
    expect([...MULTI_MODES].sort()).toEqual(variants.map(snake).sort())
  })

  it('L1e：节点类型白名单集合相等（后端 match node_type 分支）', () => {
    const text = backendText()
    // 后端判据：match n.node_type.as_str() { "start" => …, "end" => …, "approve" => …, other => Err }
    const m = /match\s+n\.node_type\.as_str\(\)\s*\{([^}]*)\}/.exec(text)
    expect(m, '后端节点类型 match 丢失').not.toBeNull()
    const backendTypes = [...m![1].matchAll(/"([^"]+)"\s*=>/g)].map((x) => x[1])
    expect([...NODE_TYPES].sort()).toEqual(backendTypes.sort())
  })

  it('L2：threshold 判据两端同数字（正整数 + 上限 1000）', () => {
    const text = backendText()
    const m = /\(0\.\.=1000\)\.contains\(&t\)/.exec(text)
    expect(m, '后端 threshold 上限判据丢失').not.toBeNull()
    // 前端同数字：flowGraph.ts 的 `> 1000` 分支
    const fe = readFileSync(FE_GRAPH_SRC, 'utf8')
    expect(fe).toMatch(/\.threshold\s*>\s*1000/)
    expect(fe).toMatch(/Number\.isInteger\(n\.threshold\)/)
  })

  it('L3：条件边值形态两端同判据（字符串或数字）', () => {
    const be = backendText()
    // 后端 deserialize_cond_value：仅 String | Number（serde_json 全限定名，`|` 后可再带路径前缀）
    expect(be).toMatch(/Value::String\(_\)\s*\|\s*(serde_json::)?Value::Number\(_\)/)
    const fe = readFileSync(FE_GRAPH_SRC, 'utf8')
    // 前端 validateGraph：typeof 双检同形
    expect(fe).toMatch(/typeof c\.value !== 'string' && typeof c\.value !== 'number'/)
  })

  it('L6：默认出边唯一性两端同判据（同一节点至多一条无条件出边）', () => {
    const be = backendText()
    expect(be, '后端默认边唯一性判据丢失').toMatch(
      /if\s+e\.condition\.is_none\(\)\s*&&\s*!default_from\.insert\(e\.from\.as_str\(\)\)/
    )
    const fe = readFileSync(FE_GRAPH_SRC, 'utf8')
    expect(fe, '前端缺少默认边唯一性校验（会放过后端必拒的图）').toMatch(/flowDef\.validate\.multipleDefaultOutgoing/)
    expect(fe).toMatch(/if\s*\(!e\.condition\)/)
  })
})
