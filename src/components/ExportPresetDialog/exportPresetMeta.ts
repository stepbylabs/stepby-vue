import type { AsyncExportModule } from '@/api/system/asyncExport'

/** 导出模块下拉顺序（与后端 AsyncExportModule 枚举一致） */
export const EXPORT_PRESET_MODULES: AsyncExportModule[] = [
  'operlog',
  'logininfor',
  'audit_change',
  'user',
  'job_log',
  'web_hook_log',
  'flow_doc'
]

/** 支持自选导出字段的模块（与后端 AsyncExportModule::supports_fields 一致） */
const FIELDS_BY_MODULE: Partial<Record<AsyncExportModule, string[]>> = {
  operlog: [
    'operId',
    'title',
    'businessType',
    'requestMethod',
    'operName',
    'operUrl',
    'operIp',
    'status',
    'errorMsg',
    'operTime',
    'costTime'
  ],
  flow_doc: [
    'docId',
    'title',
    'applicantName',
    'leaveType',
    'days',
    'flowMode',
    'status',
    'currentRound',
    'submittedAt',
    'finishedAt'
  ]
}

/**
 * b654：导出模块 → 后端导出权限键单一映射（与 stepby-axum `AsyncExportModule::permission`
 * 逐项一致）。共享预设列表/运行/复制/新建模块选项都按当前用户有效权限过滤，
 * 避免展示后端必然 403 的入口。
 */
const MODULE_PERMISSION_BY_MODULE: Record<AsyncExportModule, string> = {
  operlog: 'monitor:operlog:export',
  logininfor: 'monitor:logininfor:export',
  audit_change: 'system:audit-change:export',
  user: 'system:user:export',
  job_log: 'monitor:job:export',
  web_hook_log: 'system:webHook:log:query',
  flow_doc: 'system:flow:list'
}

/** 返回某导出模块对应的权限键；未知模块返回空串（调用方按无权限拒绝） */
export function exportPresetModulePermission(module: AsyncExportModule): string {
  return MODULE_PERMISSION_BY_MODULE[module] ?? ''
}

/** 返回某模块可选导出字段 key 列表（不支持字段选择的模块返回空数组） */
export function exportPresetFields(module: AsyncExportModule): string[] {
  return FIELDS_BY_MODULE[module] ?? []
}

/** 常用 cron 预设（6 字段含秒；执行时区由后端 `[scheduler].timezone` 决定） */
export const EXPORT_CRON_PRESETS: { key: string; cron: string }[] = [
  { key: 'hourly', cron: '0 0 * * * *' },
  { key: 'daily9', cron: '0 0 9 * * *' },
  { key: 'weeklyMon9', cron: '0 0 9 * * 1' },
  { key: 'monthly1st9', cron: '0 0 9 1 * *' }
]

export type FiltersParseResult =
  { ok: true; value: Record<string, unknown> } | { ok: false; reason: 'invalid_json' | 'not_object' }

/**
 * 解析筛选条件 JSON 文本：留空 = 空对象；非 JSON 对象（数组/标量/null）拒绝。
 * 校验在提交前做，避免把语法错误发给后端再弹笼统 400。
 */
export function parseFiltersText(text: string): FiltersParseResult {
  const trimmed = text.trim()
  if (!trimmed) return { ok: true, value: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, reason: 'invalid_json' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'not_object' }
  }
  return { ok: true, value: parsed as Record<string, unknown> }
}

/** 回填筛选条件文本框：空对象显示为空串 */
export function stringifyFilters(filters: Record<string, unknown> | null | undefined): string {
  if (!filters || typeof filters !== 'object' || Object.keys(filters).length === 0) return ''
  return JSON.stringify(filters, null, 2)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 本地时区 `YYYY-MM-DD HH:mm:ss` 展示 Unix 毫秒时间；空/非法返回 `—` */
export function formatPresetTime(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—'
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(
    d.getMinutes()
  )}:${pad2(d.getSeconds())}`
}

/**
 * b644：复制共享模板/订阅为个人副本时生成不冲突名称。
 * 后端名称上限 30 字符（按 Unicode 字符计），同模块同名会覆盖，因此截断原名称并追加副本后缀。
 */
export function nextCopyName(
  baseName: string,
  existingNames: Iterable<string>,
  suffix = '（副本）',
  maxChars = 30
): string {
  const taken = new Set(Array.from(existingNames, (n) => n.trim()))
  const cleanBase = baseName.trim() || '未命名'
  const limit = Math.max(1, maxChars)
  for (let i = 1; i <= 100; i += 1) {
    const tag = i === 1 ? suffix : `${suffix}${i}`
    const tagChars = Array.from(tag)
    const baseChars = Array.from(cleanBase)
    const keep = Math.max(0, limit - tagChars.length)
    const candidate = `${baseChars.slice(0, keep).join('')}${tagChars.join('')}`
    if (!taken.has(candidate)) return candidate
  }
  return Array.from(cleanBase).slice(0, limit).join('')
}
