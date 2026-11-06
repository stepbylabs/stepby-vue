// stepby-axum 字段级审计 diff 的前端解析（Tier-S #2）
//
// 中间件对成功的 PUT 请求逐字段计算 before→after 差异，写入 sys_oper_log.oper_diff
// （JSON 数组 [{field,old,new}]）。详情页优先展示该权威结果；对无 oper_diff 的
// 历史日志回退到旧的启发式对比（operParam vs jsonResult），保证老数据仍可展示。

/** 单字段变更条目 */
export interface DiffItem {
  field: string
  oldVal: string
  newVal: string
  changed: boolean
}

/** 后端 oper_diff 数组的单条记录结构 */
interface RawDiffEntry {
  field?: unknown
  old?: unknown
  new?: unknown
}

/** 将任意 JSON 值格式化为展示字符串：字符串原样，对象/数组 JSON 化，null/undefined 空串 */
export function formatDiffValue(val: unknown): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val)
    } catch {
      return String(val)
    }
  }
  return String(val)
}

/**
 * `oper_diff` 的三种结局——**不得折叠成两种**。
 *
 * - `authoritative`：服务端给了权威 diff（`items` 为空数组 = 服务端**确认**无字段变化）
 * - `absent`：这一条没有权威 diff（历史日志），只能走启发式回退
 * - `unreadable`：有权威 diff 字段却读不出条目（坏 JSON / 非数组 / 数组非空但条目全畸形）
 *
 * 立项（b157）：原先三者一律返回 `[]`，而消费点写的是
 * `if (form.operDiff) return []`——于是"后端把 diff 写坏了"在界面上显示成
 * 「本次没有字段变化」，且**连启发式回退都被那一行拦掉**（它只在 `!operDiff` 时才跑）。
 * "读不出来"被读成"没有这件事"是审计面最贵的一种折叠：用户会据此判定一次修改没有发生，
 * 而事实是差异数据坏了（AGENTS 铁律① 的读侧断面在展示层的第七个形态）。
 */
export type OperDiffOutcome = 'authoritative' | 'absent' | 'unreadable'

/** 解析结局：`items` 只在 `authoritative` 下有展示意义 */
export interface OperDiffResult {
  outcome: OperDiffOutcome
  items: DiffItem[]
}

/**
 * 解析服务端权威的字段级差异（sys_oper_log.oper_diff）。
 *
 * 输入为 JSON 数组字符串 [{field,old,new}]；三态结局见 [`OperDiffOutcome`]。
 * 敏感字段值在后端已脱敏为 "***"，此处原样展示。
 */
export function parseOperDiff(operDiff?: string | null): OperDiffResult {
  if (!operDiff) return { outcome: 'absent', items: [] }
  let parsed: unknown
  try {
    parsed = JSON.parse(operDiff)
  } catch {
    return { outcome: 'unreadable', items: [] }
  }
  if (!Array.isArray(parsed)) return { outcome: 'unreadable', items: [] }
  // 空数组是服务端的**正向结论**（见 oper_log.rs 的 compute_field_diff：确认无变化才写 `[]`）
  if (parsed.length === 0) return { outcome: 'authoritative', items: [] }
  const list: DiffItem[] = []
  for (const entry of parsed as RawDiffEntry[]) {
    if (!entry || typeof entry !== 'object') continue
    const field = typeof entry.field === 'string' ? entry.field : ''
    if (!field) continue
    const oldVal = formatDiffValue(entry.old)
    const newVal = formatDiffValue(entry.new)
    list.push({ field, oldVal, newVal, changed: oldVal !== newVal })
  }
  // 数组非空却一条都读不出来 ⇒ 形状坏了，不是"没有变化"
  if (list.length === 0) return { outcome: 'unreadable', items: [] }
  return { outcome: 'authoritative', items: list }
}

/** 判断字段名是否敏感（与后端脱敏类别对齐，用于启发式回退时跳过） */
const SENSITIVE_RE = /password|pwd|token|secret|salt|apikey|api_key|phone|mobile|idcard|idno|email|bankcard|cardnumber/i

/**
 * 历史日志的回退启发式：对比请求参数（operParam，视作"旧"）与返回结果
 * （jsonResult.data，视作"新"）中的同名基础类型字段。仅对无 oper_diff 的旧数据使用。
 *
 * 这里的两处 `catch { /* 跳过 *\/ }` **刻意不做三态**（与 parseOperDiff 方向相反，理由是可见面不同）：
 * 本函数只是近似参考，而它的两个输入原文**就在同一屏上方逐字展示**（formatJson 对坏 JSON
 * 原样输出），"读不出差异"与"读不出来"在这张卡片上对用户是同一件事；把它也升成结局类型
 * 需要再开两个文案键，换来的是与既有原文重复的一句话（AGENTS ⑯(c)：前置条件不成立的判据
 * 是每轮产出噪声的负资产）。**权威 diff 那一支必须三态**，因为它没有可对照的原文——
 * oper_diff 本身不展示，坏了用户什么也看不见。
 */
export function heuristicDiff(operParam?: string, jsonResult?: string): DiffItem[] {
  let oldObj: Record<string, unknown> = {}
  let newObj: Record<string, unknown> = {}
  try {
    if (operParam) oldObj = JSON.parse(operParam)
  } catch {
    /* 非合法 JSON，跳过 */
  }
  try {
    if (jsonResult) {
      const res = JSON.parse(jsonResult)
      newObj = (res && (res as Record<string, unknown>).data) || res || {}
    }
  } catch {
    /* 非合法 JSON，跳过 */
  }
  if (typeof oldObj !== 'object' || oldObj === null) oldObj = {}
  if (typeof newObj !== 'object' || newObj === null) newObj = {}

  const fields = new Set([...Object.keys(oldObj), ...Object.keys(newObj)])
  const list: DiffItem[] = []
  for (const field of fields) {
    if (SENSITIVE_RE.test(field)) continue
    const oldVal = oldObj[field]
    const newVal = newObj[field]
    if (typeof oldVal === 'object' && oldVal !== null) continue
    if (typeof newVal === 'object' && newVal !== null) continue
    const oldStr = oldVal == null ? '' : String(oldVal)
    const newStr = newVal == null ? '' : String(newVal)
    if (oldStr === newStr) continue
    list.push({ field, oldVal: oldStr, newVal: newStr, changed: true })
  }
  return list
}

/** 变更对比卡片该点亮哪一块 */
export type DiffViewKind = 'diffs' | 'confirmed-empty' | 'heuristic-empty' | 'unreadable'

/**
 * 三态解析 + 启发式回退的**唯一分流实现**。
 *
 * 抽成纯函数的理由（⑮）：分流逻辑留在 `.vue` 的 computed 里就没有单测载体，
 * 而"unreadable 不得回退启发式""空数组不得显示成参考差异"这两条正是本批的缺陷面。
 * 卡片可见性由调用方的 `showDiff` 控制，本函数只回答"这块内容是什么"。
 */
export function resolveDiffView(
  operDiff?: string | null,
  operParam?: string,
  jsonResult?: string
): { kind: DiffViewKind; items: DiffItem[] } {
  const parsed = parseOperDiff(operDiff)
  if (parsed.outcome === 'authoritative') {
    return parsed.items.length > 0 ? { kind: 'diffs', items: parsed.items } : { kind: 'confirmed-empty', items: [] }
  }
  if (parsed.outcome === 'unreadable') return { kind: 'unreadable', items: [] }
  const items = heuristicDiff(operParam, jsonResult)
  return { kind: items.length > 0 ? 'diffs' : 'heuristic-empty', items }
}
