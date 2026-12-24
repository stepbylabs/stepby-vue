/**
 * 流程图前端校验与规范化 · 纯函数（G-02 M3）
 *
 * 与后端 `common/flow_graph.rs` 白名单校验器**双份对齐**（前后端双份校验中，
 * 前端保存前先拦——防绕过语义一致、错误提示即时）。规模上界/类型白名单/
 * id 唯一/连通性（BFS start→end + 孤儿审批节点）/环检测（DFS 三色）/
 * 条件白名单/多签门槛合法性，逐条对齐后端实现。
 */
import type { FlowGraph, FlowGraphNode, FlowGraphEdge, FlowNodeType } from '@/api/flow'

const NODE_ID_MAX = 32
const MAX_NODES = 64
// b304：以下五组判据加 export——它们是与后端 `common/flow_graph.rs` 逐项对齐的
// 双端判据（跨仓守卫 flowGraph.guard.test.ts 逐条钉住集合/数字相等），不是模块私有细节
export const MAX_EDGES = 128
export const NODE_TYPES: FlowNodeType[] = ['start', 'approve', 'end']
export const ACTIONS_WHITELIST = ['delegate', 'countersign_add', 'countersign_del']
export const CONDITION_OPS = ['=', '!=', '>', '>=', '<', '<=']
export const MULTI_MODES = ['single', 'countersign', 'or_sign', 'weighted']

/**
 * 校验失败消息（i18n key + 插值参数）
 *
 * 本模块是**无 Vue 上下文的纯函数**，不能直接调 `t()`：只产出稳定的 `flowDef.validate.*`
 * 键名，渲染端（`views/flow/designer/index.vue` 的错误清单）用 `t(msg.key, msg.params)` 翻译，
 * 中文文案的唯一事实源在 `src/i18n/locales/{zh-CN,en-US}/system.ts` 的 `flowDef.validate`。
 */
export interface GraphValidationMessage {
  /** i18n 消息键（flowDef.validate.*） */
  key: string
  /** 插值参数（节点 id、上界值等；键名与消息里的 {x} 对应） */
  params?: Record<string, string | number>
}

/** 校验失败错误（含所有问题清单，便于表单一次性呈现） */
export interface GraphValidationResult {
  ok: boolean
  errors: GraphValidationMessage[]
}

function isIdChar(c: string): boolean {
  return /[A-Za-z0-9_-]/.test(c)
}

function validateAssignee(a: string, nodeId: string, errors: GraphValidationMessage[]): void {
  if (a === 'dept_leader') return
  if (a.startsWith('role:')) {
    const key = a.slice(5)
    if (key.length > 0 && key.length <= 64 && [...key].every(isIdChar)) return
  }
  errors.push({ key: 'flowDef.validate.assigneeInvalid', params: { id: nodeId, assignee: a } })
}

/** 全量校验（对齐后端 validate 语义，返回问题清单而非首错） */
export function validateGraph(graph: FlowGraph): GraphValidationResult {
  const errors: GraphValidationMessage[] = []
  // 1. 规模上界
  if (graph.nodes.length === 0) errors.push({ key: 'flowDef.validate.nodesEmpty' })
  if (graph.nodes.length > MAX_NODES)
    errors.push({ key: 'flowDef.validate.nodesOverLimit', params: { max: MAX_NODES } })
  if (graph.edges.length > MAX_EDGES)
    errors.push({ key: 'flowDef.validate.edgesOverLimit', params: { max: MAX_EDGES } })
  // 2. 节点逐一校验
  const ids = new Set<string>()
  const starts: FlowGraphNode[] = []
  const ends: FlowGraphNode[] = []
  for (const n of graph.nodes) {
    if (!n.id || n.id.length > NODE_ID_MAX) {
      errors.push({ key: 'flowDef.validate.nodeIdInvalid', params: { max: NODE_ID_MAX, id: n.id } })
      continue
    }
    if (ids.has(n.id)) {
      errors.push({ key: 'flowDef.validate.nodeIdDuplicated', params: { id: n.id } })
      continue
    }
    ids.add(n.id)
    if (!NODE_TYPES.includes(n.type)) {
      errors.push({ key: 'flowDef.validate.nodeTypeNotAllowed', params: { type: n.type } })
      continue
    }
    if (n.type === 'approve') {
      if (!n.assignees || n.assignees.length === 0) {
        errors.push({ key: 'flowDef.validate.approveNodeMissingAssignees', params: { id: n.id } })
      } else {
        for (const a of n.assignees) validateAssignee(a, n.id, errors)
      }
      const mode = n.multi ?? 'single'
      if (!MULTI_MODES.includes(mode)) {
        errors.push({ key: 'flowDef.validate.multiModeInvalid', params: { id: n.id, mode } })
      }
      if (n.threshold !== undefined) {
        if (!Number.isInteger(n.threshold) || n.threshold <= 0) {
          errors.push({ key: 'flowDef.validate.thresholdNotPositiveInt', params: { id: n.id } })
        } else if (n.threshold > 1000) {
          errors.push({ key: 'flowDef.validate.thresholdOutOfRange', params: { id: n.id, threshold: n.threshold } })
        }
      }
      if (mode === 'weighted' && n.threshold === undefined) {
        errors.push({ key: 'flowDef.validate.weightedMissingThreshold', params: { id: n.id } })
      }
    }
    for (const act of n.actions ?? []) {
      if (!ACTIONS_WHITELIST.includes(act)) {
        errors.push({ key: 'flowDef.validate.actionNotAllowed', params: { id: n.id, action: act } })
      }
    }
    if (n.type === 'start') starts.push(n)
    if (n.type === 'end') ends.push(n)
  }
  if (starts.length !== 1)
    errors.push({ key: 'flowDef.validate.startCountMustBeOne', params: { count: starts.length } })
  if (ends.length !== 1) errors.push({ key: 'flowDef.validate.endCountMustBeOne', params: { count: ends.length } })
  if (errors.length > 0 || starts.length !== 1 || ends.length !== 1) {
    return { ok: false, errors: dedupeMessages(errors) }
  }
  const startId = starts[0].id
  const endId = ends[0].id
  // 3. 边校验：端点存在 + 无自环 + 重复 + 条件白名单
  const seenEdges = new Set<string>()
  const adj = new Map<string, string[]>()
  for (const e of graph.edges as FlowGraphEdge[]) {
    if (!ids.has(e.from)) errors.push({ key: 'flowDef.validate.edgeFromMissing', params: { from: e.from } })
    if (!ids.has(e.to)) errors.push({ key: 'flowDef.validate.edgeToMissing', params: { to: e.to } })
    if (e.from === e.to) errors.push({ key: 'flowDef.validate.selfLoop', params: { id: e.from } })
    const key = `${e.from}\u0000${e.to}`
    if (seenEdges.has(key)) errors.push({ key: 'flowDef.validate.duplicateEdge', params: { from: e.from, to: e.to } })
    seenEdges.add(key)
    if (e.condition) {
      const c = e.condition
      if (!c.field || c.field.length > 64 || !/^[A-Za-z0-9_]+$/.test(c.field)) {
        errors.push({
          key: 'flowDef.validate.conditionFieldInvalid',
          params: { from: e.from, to: e.to, field: c.field }
        })
      }
      if (!CONDITION_OPS.includes(c.op)) {
        errors.push({
          key: 'flowDef.validate.conditionOpNotAllowed',
          params: { from: e.from, to: e.to, op: c.op }
        })
      }
      if (typeof c.value !== 'string' && typeof c.value !== 'number') {
        errors.push({ key: 'flowDef.validate.conditionValueInvalid', params: { from: e.from, to: e.to } })
      }
    }
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from)!.push(e.to)
  }
  // 4. 可达性：start 可达 end + 孤儿审批节点
  const visited = new Set<string>([startId])
  const queue = [startId]
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const nx of adj.get(cur) ?? []) {
      if (!visited.has(nx)) {
        visited.add(nx)
        queue.push(nx)
      }
    }
  }
  if (!visited.has(endId)) errors.push({ key: 'flowDef.validate.endUnreachable' })
  for (const n of graph.nodes) {
    if (n.type === 'approve' && !visited.has(n.id)) {
      errors.push({ key: 'flowDef.validate.approveNodeUnreachable', params: { id: n.id } })
    }
  }
  // 5. 环检测：DFS 三色标记（允许汇聚，不允许环）
  const state = new Map<string, 0 | 1 | 2>()
  const dfs = (id: string): void => {
    state.set(id, 1)
    for (const nx of adj.get(id) ?? []) {
      const st = state.get(nx) ?? 0
      if (st === 1) errors.push({ key: 'flowDef.validate.cycleDetected', params: { from: id, to: nx } })
      else if (st === 0) dfs(nx)
    }
    state.set(id, 2)
  }
  dfs(startId)
  // 6. 默认边唯一性：同一节点多条无条件出边时路由只采用声明序第一条，其余分支永远
  //    不可达（BFS 却会误以为可达）。与后端 flow_graph.rs 步 6 同口径，放在环检测之后。
  const defaultFrom = new Set<string>()
  for (const e of graph.edges as FlowGraphEdge[]) {
    if (!e.condition) {
      if (defaultFrom.has(e.from)) {
        errors.push({ key: 'flowDef.validate.multipleDefaultOutgoing', params: { id: e.from } })
      }
      defaultFrom.add(e.from)
    }
  }
  // 环错误去重（DFS 可能报同环多次）
  return { ok: errors.length === 0, errors: dedupeMessages(errors) }
}

/** 同 key + 同参数的消息只留一条（DFS 报环会重复推送完全相同的项） */
function dedupeMessages(list: GraphValidationMessage[]): GraphValidationMessage[] {
  const seen = new Set<string>()
  const out: GraphValidationMessage[] = []
  for (const m of list) {
    const id = `${m.key}|${JSON.stringify(m.params ?? null)}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push(m)
  }
  return out
}

/**
 * `graph_json` 的解析事实（b157）。
 *
 * 立的案与 `utils/webhookSubscription.ts` 是同一条纪律在**流程图存储面**的断面：改造前这一句
 * 把「库里存的值读不出来」折成空图，而空图在设计器里是**一个可编辑、可保存的合法状态**
 * （节点/边全空 + 一次「保存」= 用空图覆盖原存储）。于是一次只想改流程名的编辑，
 * 会把一串无法解析（但也许只是被截断、可人工救回）的 `graph_json` 静默替换成空流程，
 * 而界面上"本来就没有节点"与"读不出来"逐像素同形。
 */
export interface GraphFacts {
  /**
   * 可直接渲染的图。`dirty` 为真时它是**空图占位**，只用于"画布上什么都不画"，
   * 不得被消费方当成"库里就是这个"——包括当成保存的基线、或当成版本对比的一侧。
   */
  graph: FlowGraph
  /**
   * 库里有内容，但读不出图结构（非法 JSON、整体不是对象、`nodes` / `edges` 不是数组）。
   * 这一档既不等于「空流程」也不等于任何图：它只知道"这里有一个值，我不认识"。
   */
  dirty: boolean
}

/**
 * 三态解析：缺省 / 空串 ⇒ 空图且**不脏**（那是"这一版还没存过图"的合法形态，新建流程即此形状）；
 * 合法 JSON 且 `nodes` / `edges` 都是数组 ⇒ 图（`{"nodes":[],"edges":[]}` 是真·空流程，也不脏）；
 * 其余一切 ⇒ `dirty`。
 *
 * 最后一条方向刻意"向报错倾斜"：`"[]"`、`"123"`、`'{"nodes":"x"}'` 在改造前都落进同一个空图。
 * 后端 `common/flow_graph.rs` 的校验器对这三种形态一律拒绝落库，所以它们只可能来自
 * 历史数据或被截断的写入——正是最不该被"用空图覆盖"的那一类。
 */
export function parseGraphJson(raw: string | null | undefined): GraphFacts {
  const empty = { nodes: [], edges: [] } as FlowGraph
  if (raw == null) return { graph: empty, dirty: false }
  const text = raw.trim()
  if (!text) return { graph: empty, dirty: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { graph: empty, dirty: true }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { graph: empty, dirty: true }
  }
  const v = parsed as Partial<FlowGraph>
  if (!Array.isArray(v.nodes) || !Array.isArray(v.edges)) {
    return { graph: empty, dirty: true }
  }
  return {
    graph: { nodes: v.nodes as FlowGraphNode[], edges: v.edges as FlowGraphEdge[] },
    dirty: false
  }
}

/** 版本对比：两图的节点/边差异清单（用于版本对比视图） */
export interface GraphDiff {
  addedNodes: string[]
  removedNodes: string[]
  changedNodes: string[]
  addedEdges: string[]
  removedEdges: string[]
  changedEdges: string[]
}

function edgeKey(e: FlowGraphEdge): string {
  return `${e.from}->${e.to}`
}

function nodeFingerprint(n: FlowGraphNode): string {
  return JSON.stringify({
    t: n.type,
    n: n.name ?? '',
    a: n.assignees ?? [],
    m: n.multi ?? 'single',
    th: n.threshold,
    ac: n.actions ?? []
  })
}

function edgeFingerprint(e: FlowGraphEdge): string {
  return JSON.stringify({ c: e.condition ?? null })
}

/** 语义化版本对比（same-code 跨版本：节点/边的增删改） */
export function diffGraphs(oldG: FlowGraph, newG: FlowGraph): GraphDiff {
  const oldNodes = new Map(oldG.nodes.map((n) => [n.id, n]))
  const newNodes = new Map(newG.nodes.map((n) => [n.id, n]))
  const oldEdges = new Map(oldG.edges.map((e) => [edgeKey(e), e]))
  const newEdges = new Map(newG.edges.map((e) => [edgeKey(e), e]))
  const diff: GraphDiff = {
    addedNodes: [],
    removedNodes: [],
    changedNodes: [],
    addedEdges: [],
    removedEdges: [],
    changedEdges: []
  }
  for (const [id, n] of newNodes) {
    if (!oldNodes.has(id)) diff.addedNodes.push(id)
    else if (nodeFingerprint(n) !== nodeFingerprint(oldNodes.get(id)!)) diff.changedNodes.push(id)
  }
  for (const [id, _n] of oldNodes) {
    if (!newNodes.has(id)) diff.removedNodes.push(id)
  }
  for (const [k, e] of newEdges) {
    if (!oldEdges.has(k)) diff.addedEdges.push(k)
    else if (edgeFingerprint(e) !== edgeFingerprint(oldEdges.get(k)!)) diff.changedEdges.push(k)
  }
  for (const [k] of oldEdges) {
    if (!newEdges.has(k)) diff.removedEdges.push(k)
  }
  return diff
}
