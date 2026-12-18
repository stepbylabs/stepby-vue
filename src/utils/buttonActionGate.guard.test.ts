/**
 * 静态守卫：绑定在按钮上的 `:loading="GATE"` 动作处理器必须有**同步早退闸**（b606）。
 *
 * 立的案：`:loading` 只是下一次渲染后的 UI 反馈，同一拍连点/程序化二次触发时
 * 处理器仍会再次进入。b152/b179/b230 分别覆盖了"先 await 后占闸""回调式 validate"
 * "硬编码 4 个出站处理器"，但全仓一组普通写/清空/提交按钮仍只有 `gate.value = true`
 * 没有 `if (gate.value) return`：
 * - aiConfig / uploadConfig 的保存与测试连接；
 * - ipLocation 已有闸、但配置/立即更新在加载失败后仍可拿默认值出网；
 * - 流程审批、批量已读、角色选人、套餐能力保存、数据集/流程保存、TOTP 生成、
 *   录制步骤/导入/回放、日志清空、可观测性清空、PDF 导出、链校验、HTTP 调试。
 *
 * 判据按"数据流出口"派生：
 * 1. 采集面：模板里绑在 `<el-button :loading="GATE">` 上的裸标识符；不维护函数名清单。
 * 2. 违规：脚本里任一 `GATE.value = true`，其**最外层具名函数体**在写入点之前没有
 *    `if (...GATE.value...) return` 形态的同步早退。
 * 3. 豁免必须写自足理由，并校验豁免键在当前源码中仍被观测到（防豁免腐化）。
 *
 * 只读取数/预览不需要此闸（最新请求票据收敛，允许切换目标重入）；回调由上游同步闸
 * 守卫、别名布尔闸属于显式例外，均逐条列入 EXEMPT。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { maskVueSource, templateRegion } from '@/utils/listPageSurface'
import { scanFunctionRanges } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

export interface ButtonActionFinding {
  file: string
  fn: string
  gate: string
}

export const BUTTON_ACTION_GATE_EXEMPT: Record<string, string> = {
  'src/components/ExcelImportDialog/index.vue#handleHttpRequest:isUploading':
    'Element Plus 上传回调；唯一入口 handleSubmit 已在同步首行守卫 isUploading，且 uploadRef.submit() 同步派发 http-request',
  'src/views/ai/panel/index.vue#ask:loading':
    '只读问答（AI 对话）动作，由 aiBusy 跨写者互斥闸同步挡住，不属于写/出站动作',
  'src/layout/components/HeaderNotice/DetailView.vue#fetchDetail:loading':
    '只读通知详情；按最新请求票据收敛，允许切换通知目标时重入',
  'src/views/monitor/job/JobStatsPanel.vue#load:loading': '只读任务统计；按最新请求票据收敛，允许切换时间范围时重入',
  'src/views/monitor/operlog/index.vue#loadArchiveList:archiveLoading':
    '只读归档锚点列表；按最新请求票据收敛，不产生写副作用',
  'src/views/monitor/operlog/index.vue#loadComplianceReport:complianceLoading':
    '只读合规报告；属于查询，不产生写副作用',
  'src/views/report/dataset/index.vue#runPreview:previewing':
    '只读数据集预览查询；按 previewGuard 最新票据收敛，允许切换预览目标时重入',
  'src/views/system/dataRule/index.vue#loadRoles:rolesLoading': '只读角色下拉数据源；页面加载辅助查询，不产生写副作用',
  'src/views/system/recycle/index.vue#getList:loading': '只读回收站列表；按最新请求票据收敛，不产生写副作用',
  'src/views/tool/reportBoard/index.vue#loadPage:loading':
    '只读报表看板加载；与 postNewBoard 共用 loading，读侧允许重入并按票据收敛',
  'src/views/tool/reportBoard/index.vue#refreshData:refreshing':
    '按钮统一走同步单飞包装 refreshUser；换看板/换范围需直接重入 refreshData 并由 refreshGuard 作废旧轮',
  'src/views/system/tenant/index.vue#loadCapabilities:capabilityLoading':
    '切换能力位套餐需直接重入 loadCapabilities 并由 capabilityGuard 作废旧套餐；重试按钮走同步单飞包装 retryCapabilities',
  'src/views/system/tenant/nav/index.vue#loadAll:loading':
    '切换租户身份需直接重入 loadAll 并由 loadGuard 作废旧租户；刷新/重试按钮走同步单飞包装 reloadAll',
  'src/views/system/tenant/TenantDomainPanel.vue#loadList:loading':
    '宿主切换租户需直接重入 loadList 并由 listGuard 作废旧身份；刷新/重试按钮走同步单飞包装 reloadList',
  'src/views/system/user/view.vue#load:loading':
    '打开另一个详情对象需直接重入 load 并由 detailGuard 作废旧对象；重试按钮走同步单飞包装 retryLoad',
  'src/views/tool/gen/importTable.vue#handleImportTable:importing':
    '同 tick 同步闸为别名布尔 importBusy（if (importBusy) return 在 importing.value=true 之前），importing 仅负责按钮渲染反馈'
}

const BUTTON_OPEN_RE = /<el-button\b[\s\S]*?>/g
const LOADING_BIND_RE = /:loading="([A-Za-z_$][\w$]*)"/g
// b609：`:loading="gateId === row.id"` / `gateIds.includes(row.id)` 这类表达式绑定
// 不在旧裸标识符采集面内。只取表达式首个标识符作为 gate；由 useRowActionGuard 派生的
// runningIds 没有直接 `.value = ...` 赋值点，天然不会进判据，直接赋值的 ref 闸会被收进来。
const EXPR_LOADING_BIND_RE = /:loading="\s*([A-Za-z_$][\w$]*)\s*(?:\.includes\(|===|!==|==|!=)/g
const EXPR_RESET_RHS_RE = /^(?:false\b|null\b|undefined\b|''|""|``)/

function collectVue(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = resolve(dir, name)
    if (statSync(abs).isDirectory()) {
      if (name === 'types' || name === 'node_modules') continue
      collectVue(abs, out)
    } else if (name.endsWith('.vue')) out.push(abs)
  }
  return out
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 审计一份 Vue 源码，返回违规列表与"被观测到的豁免键集合"。
 * 使用 maskVueSource 保持逐字符等长并屏蔽注释：注释里的 `gate.value = true` 不是判据。
 */
export function auditButtonActionGates(
  raw: string,
  rel: string,
  exempt: Record<string, string> = {}
): { findings: ButtonActionFinding[]; observedKeys: Set<string> } {
  const masked = maskVueSource(raw)
  const tpl = templateRegion(masked)
  const bareGates = new Set<string>()
  const exprGates = new Set<string>()
  for (const m of tpl.matchAll(BUTTON_OPEN_RE)) {
    for (const lm of m[0].matchAll(LOADING_BIND_RE)) bareGates.add(lm[1])
    for (const lm of m[0].matchAll(EXPR_LOADING_BIND_RE)) exprGates.add(lm[1])
  }
  const gates = new Set([...bareGates, ...exprGates])
  const findings: ButtonActionFinding[] = []
  const observedKeys = new Set<string>()
  if (gates.size === 0) return { findings, observedKeys }
  const ranges = scanFunctionRanges(masked).filter(
    (r): r is { name: string; start: number; end: number } => typeof r.name === 'string' && r.name.length > 0
  )
  for (const gate of [...gates].sort()) {
    const claimPositions = new Set<number>()
    if (bareGates.has(gate)) {
      const claimRe = new RegExp(`\\b${escapeRe(gate)}\\.value\\s*=\\s*true`, 'g')
      for (const m of masked.matchAll(claimRe)) {
        if ((m.index ?? -1) >= 0) claimPositions.add(m.index as number)
      }
    }
    if (exprGates.has(gate)) {
      const assignRe = new RegExp(`\\b${escapeRe(gate)}\\.value\\s*=\\s*([^\\n;]+)`, 'g')
      for (const m of masked.matchAll(assignRe)) {
        const at = m.index ?? -1
        if (at < 0) continue
        const rhs = (m[1] ?? '').trim()
        if (EXPR_RESET_RHS_RE.test(rhs)) continue
        claimPositions.add(at)
      }
    }
    for (const at of [...claimPositions].sort((a, b) => a - b)) {
      const enclosing = ranges.filter((r) => at >= r.start && at < r.end).sort((a, b) => a.start - b.start)
      const outer = enclosing[0] // 最外层具名函数覆盖内部回调
      if (!outer) {
        findings.push({ file: rel, fn: '<anonymous>', gate })
        continue
      }
      const key = `${rel}#${outer.name}:${gate}`
      observedKeys.add(key)
      if (Object.prototype.hasOwnProperty.call(exempt, key)) continue
      const before = masked.slice(outer.start, at)
      const early = new RegExp(`if\\s*\\([^)]*\\b${escapeRe(gate)}\\.value\\b[^)]*\\)\\s*return`).exec(before)
      // 必须是**同步**早退：早退点之前若已经有 await，第二次触发会先停在同一 await 上，
      // 闸形同虚设（同 busyGateOrder.guard 的立据）。
      const syncEarly = early !== null && !/\bawait\b/.test(before.slice(0, early.index))
      if (!syncEarly) findings.push({ file: rel, fn: outer.name, gate })
    }
  }
  return { findings, observedKeys }
}

describe('按钮 :loading 动作处理器必须有同步早退闸（b606）', () => {
  it('合成双向：缺早退判红、有早退（含 ||）不误报、注释里的占闸点不算数', () => {
    const bad = `<template><el-button :loading="saving" @click="save">保存</el-button></template>
<script setup lang="ts">
const saving = ref(false)
async function save(): Promise<void> {
  saving.value = true
  await api.save()
  saving.value = false
}
</script>`
    const good = `<template><el-button :loading="saving" @click="save">保存</el-button></template>
<script setup lang="ts">
const saving = ref(false)
async function save(): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    await api.save()
  } finally {
    saving.value = false
  }
}
</script>`
    const compound = `<template><el-button :loading="saving" @click="save">保存</el-button></template>
<script setup lang="ts">
const saving = ref(false)
async function save(): Promise<void> {
  if (saving.value || !loaded.value) return
  saving.value = true
  await api.save()
  saving.value = false
}
</script>`
    const commentOnly = `<template><el-button :loading="saving" @click="save">保存</el-button></template>
<script setup lang="ts">
const saving = ref(false)
async function save(): Promise<void> {
  // if (saving.value) return  —— 注释里的闸不是闸
  saving.value = true
  await api.save()
  saving.value = false
}
</script>`
    const afterAwait = `<template><el-button :loading="saving" @click="save">保存</el-button></template>
<script setup lang="ts">
const saving = ref(false)
async function save(): Promise<void> {
  await validate()
  if (saving.value) return
  saving.value = true
  await api.save()
  saving.value = false
}
</script>`
    expect(auditButtonActionGates(bad, 'bad.vue').findings).toEqual([{ file: 'bad.vue', fn: 'save', gate: 'saving' }])
    expect(auditButtonActionGates(good, 'good.vue').findings).toEqual([])
    expect(auditButtonActionGates(compound, 'compound.vue').findings).toEqual([])
    expect(auditButtonActionGates(commentOnly, 'commentOnly.vue').findings).toHaveLength(1)
    expect(auditButtonActionGates(afterAwait, 'afterAwait.vue').findings).toEqual([
      { file: 'afterAwait.vue', fn: 'save', gate: 'saving' }
    ])
  })

  it('合成：豁免键命中时放行，且被观测到；未命中豁免的键不会被静默放过', () => {
    const raw = `<template><el-button :loading="busy" @click="go">执行</el-button></template>
<script setup>
const busy = ref(false)
function go() {
  busy.value = true
  api.go()
  busy.value = false
}
</script>`
    const key = 'x.vue#go:busy'
    const exempted = auditButtonActionGates(raw, 'x.vue', { [key]: 'read only' })
    expect(exempted.findings).toEqual([])
    expect(exempted.observedKeys.has(key)).toBe(true)
    expect(auditButtonActionGates(raw, 'x.vue').findings).toHaveLength(1)
  })

  it('合成：表达式型 :loading 绑定中的直接赋值闸同样必须同步早退，清理赋值与派生 runningIds 不误报', () => {
    const badExpr = `<template><el-button :loading="busyId === row.id" @click="go(row)">执行</el-button></template>
<script setup lang="ts">
const busyId = ref<number | null>(null)
async function go(row: { id: number }): Promise<void> {
  busyId.value = row.id
  await api.go(row.id)
  busyId.value = null
}
</script>`
    const goodExpr = `<template><el-button :loading="busyId === row.id" @click="go(row)">执行</el-button></template>
<script setup lang="ts">
const busyId = ref<number | null>(null)
async function go(row: { id: number }): Promise<void> {
  if (busyId.value !== null) return
  busyId.value = row.id
  try {
    await api.go(row.id)
  } finally {
    busyId.value = null
  }
}
</script>`
    const derived = `<template><el-button :loading="runningIds.includes(row.id)" @click="go(row)">执行</el-button></template>
<script setup lang="ts">
const { runningIds, guarded } = useRowActionGuard<number>()
function go(row: { id: number }): void {
  void guarded(row.id, async () => true, async () => api.go(row.id))
}
</script>`
    const cleanupOnly = `<template><el-button :loading="busyId === row.id" @click="reset">清理</el-button></template>
<script setup lang="ts">
const busyId = ref<number | null>(null)
function reset(): void {
  busyId.value = null
}
</script>`
    expect(auditButtonActionGates(badExpr, 'badExpr.vue').findings).toEqual([
      { file: 'badExpr.vue', fn: 'go', gate: 'busyId' }
    ])
    expect(auditButtonActionGates(goodExpr, 'goodExpr.vue').findings).toEqual([])
    expect(auditButtonActionGates(derived, 'derived.vue').findings).toEqual([])
    expect(auditButtonActionGates(cleanupOnly, 'cleanupOnly.vue').findings).toEqual([])
  })

  it('真实树：所有按钮 :loading 动作处理器都有同步早退闸，且豁免表逐条有源码依据', () => {
    const files = collectVue(SRC_DIR)
    expect(files.length).toBeGreaterThanOrEqual(180) // 采集面自证
    const findings: ButtonActionFinding[] = []
    const observed = new Set<string>()
    for (const f of files) {
      const rel = f.slice(VUE_ROOT.length + 1).replace(/\\/g, '/')
      const res = auditButtonActionGates(readFileSync(f, 'utf8'), rel, BUTTON_ACTION_GATE_EXEMPT)
      findings.push(...res.findings)
      for (const k of res.observedKeys) observed.add(k)
    }
    expect(observed.size).toBeGreaterThanOrEqual(35)
    expect(
      findings,
      `缺同步早退闸的按钮动作：${findings.map((f) => `${f.file}#${f.fn}(${f.gate})`).join(', ')}`
    ).toEqual([])
    const stale = Object.keys(BUTTON_ACTION_GATE_EXEMPT).filter((k) => !observed.has(k))
    expect(stale, `豁免表里已观测不到（过期豁免会掩盖新缺陷）：${stale.join(', ')}`).toEqual([])
  })
})
