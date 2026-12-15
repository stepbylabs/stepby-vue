/**
 * 用户偏好（UserPrefs）纯逻辑工具
 *
 * 将 sanitizeUserPrefs 等纯函数从 Pinia store 模块中抽离，便于独立单测，
 * 避免导入 store 时触发的浏览器副作用（useDark / localStorage / 主题样式等）。
 */
import { sanitizeColumnWidths } from '@/utils/tableColumnPersist'

/**
 * 用户偏好的存储键（b150：唯一出口，别处不得再写字面量）。
 *
 * 读写都在 `store/modules/settings.ts`，但键名由本模块给 —— 它同时是 `UserPrefs`
 * 形状与白名单的属主；键与形状分家，改名时就只有一侧会跟着改。
 */
export const USER_PREFS_KEY = 'user-prefs'

/** 自动刷新间隔上限（秒），与偏好对话框输入控件同源 */
export const AUTO_REFRESH_MAX_SECONDS = 600

/** 会话超时上限（分钟），与偏好对话框输入控件同源 */
export const SESSION_TIMEOUT_MAX_MINUTES = 240

/** 用户偏好设置结构 */
export interface UserPrefs {
  /** 列表自动刷新间隔（秒），0 表示禁用 */
  autoRefreshInterval: number
  /** 是否跟随系统暗色模式 */
  followSystemDark: boolean
  /** 表格密度 */
  tableDensity: 'comfortable' | 'default' | 'compact'
  /** 自定义快捷键映射 */
  customHotkeys: Record<string, string>
  /** TierS-4: 是否启用水印（全局叠加用户名+时间水印，防截图泄露） */
  watermarkEnabled: boolean
  /** TierB-2: 会话超时阈值（分钟），0 表示禁用，默认 30 分钟 */
  sessionTimeout: number
  /** UX-7: 列显隐偏好 —— 页面标识 → 可见列 key 列表（未记录的页面用列定义默认值） */
  tableColumns: Record<string, string[]>
  /**
   * b391-1: 列宽偏好 —— 页面标识（route.path）→ 列标识（property/label）→ 宽度 px。
   * 与 tableColumns 同族同面：经 StepTable 包装全局接线（拖宽即存、进页即恢复），
   * 登出复位（b326）/写失败口径（b141）/单键容量管理自动继承。
   */
  tableColumnWidths: Record<string, Record<string, number>>
  /** D8（UX-RESPONSIVE-PLAN 阶段三）：移动端表格卡片模式（手机档表格由横滚切换为逐行卡片；默认关=横滚） */
  mobileTableCards: boolean
}

/** 列表列定义（列显隐偏好的输入） */
export interface TableColumnDef {
  /** 列唯一标识（与模板中的列一一对应） */
  key: string
  /** 默认是否可见 */
  defaultVisible?: boolean
}

/**
 * 解析某页的可见列（纯函数，便于单测）
 *
 * 规则：
 * - 无存档 → 取列定义中 `defaultVisible !== false` 的列
 * - 有存档 → 仅保留「存档 ∩ 现有列定义」且按列定义顺序返回（列被改名/删除时自动失效，不残留脏 key）
 * - 存档为空数组 → 视为"全部隐藏"，但至少保留第一列，避免出现完全无列的空表格
 *
 * @param saved 存档的可见列 key 列表（可能 undefined）
 * @param columns 当前列定义（按显示顺序）
 */
export function resolveTableColumns(saved: string[] | undefined, columns: TableColumnDef[]): string[] {
  const allKeys = columns.map((c) => c.key)
  if (!saved) {
    const defaults = columns.filter((c) => c.defaultVisible !== false).map((c) => c.key)
    return defaults.length ? defaults : allKeys.slice(0, 1)
  }
  const visible = allKeys.filter((k) => saved.includes(k))
  return visible.length ? visible : allKeys.slice(0, 1)
}

/** 用户偏好白名单键（sanitize 时只保留这些已知字段） */
export const USER_PREFS_KEYS: (keyof UserPrefs)[] = [
  'autoRefreshInterval',
  'followSystemDark',
  'tableDensity',
  'customHotkeys',
  'watermarkEnabled',
  'sessionTimeout',
  'tableColumns',
  'tableColumnWidths',
  'mobileTableCards'
]

/** 用户偏好默认值 */
export const DEFAULT_USER_PREFS: UserPrefs = {
  autoRefreshInterval: 0,
  // 真机核查修复：默认跟随系统暗色——页面自适配暗色后，国产浏览器夜间模式检测到
  // 页面已适配即不再强制反色（亮色页面被 vivo 夜间模式反色成异常蓝黑，实锤）。
  // 现代应用标准行为（GitHub/VSCode 均默认跟随系统）。
  followSystemDark: true,
  tableDensity: 'default',
  customHotkeys: {},
  watermarkEnabled: false,
  sessionTimeout: 30,
  tableColumns: {},
  tableColumnWidths: {},
  mobileTableCards: false
}

const TABLE_DENSITIES = new Set<UserPrefs['tableDensity']>(['comfortable', 'default', 'compact'])

/**
 * 禁止作为自有键写入的对象名。
 *
 * 存档是用户可改的外部输入，`{"__proto__": …}` 若被当成普通键赋值会改到原型而不是
 * 落成数据项；这里在**每一层**记录（快捷键表 / 页面列显隐 / 页面列宽）都做拦截。
 */
const UNSAFE_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 记录键：非空、限长、不是原型相关名 */
function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && key.length <= 200 && !UNSAFE_RECORD_KEYS.has(key)
}

/** 数值字段：只收真实有限数值，四舍五入后钳到界面值域 */
function normalizeBoundedNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(max, Math.max(min, Math.round(value)))
}

/** 快捷键表：动作名与组合键都必须是字符串；空字符串保留（用于显式解绑） */
function sanitizeHotkeys(value: unknown): Record<string, string> | undefined {
  if (!isPlainRecord(value)) return undefined
  const entries = Object.entries(value)
  const out: Record<string, string> = {}
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim()
    if (!isSafeRecordKey(key) || key.length > 64) continue
    if (typeof rawValue !== 'string' || rawValue.length > 64) continue
    out[key] = rawValue
  }
  // 非空输入却没有一个合法项 ⇒ 整份快捷键表是脏的，按"没存过"处理
  return entries.length > 0 && Object.keys(out).length === 0 ? undefined : out
}

/** 列显隐表：页面键 → 去重后的非空列标识；空数组保留（表示该页明确清空） */
function sanitizeTableColumns(value: unknown): Record<string, string[]> | undefined {
  if (!isPlainRecord(value)) return undefined
  const entries = Object.entries(value)
  const out: Record<string, string[]> = {}
  for (const [rawPage, rawColumns] of entries) {
    const page = rawPage.trim()
    if (!isSafeRecordKey(page) || !Array.isArray(rawColumns)) continue
    const columns: string[] = []
    const seen = new Set<string>()
    for (const raw of rawColumns) {
      if (typeof raw !== 'string') continue
      const column = raw.trim()
      if (!column || column.length > 128 || seen.has(column)) continue
      seen.add(column)
      columns.push(column)
      if (columns.length >= 500) break
    }
    out[page] = columns
  }
  return entries.length > 0 && Object.keys(out).length === 0 ? undefined : out
}

/** 列宽表：页面键 → 复用 StepTable 的单表消毒器（值域 40–2000、整数） */
function sanitizeTableColumnWidths(value: unknown): Record<string, Record<string, number>> | undefined {
  if (!isPlainRecord(value)) return undefined
  const entries = Object.entries(value)
  const out: Record<string, Record<string, number>> = {}
  for (const [rawPage, rawWidths] of entries) {
    const page = rawPage.trim()
    if (!isSafeRecordKey(page)) continue
    const widths = sanitizeColumnWidths(rawWidths)
    if (Object.keys(widths).length > 0) out[page] = widths
  }
  return entries.length > 0 && Object.keys(out).length === 0 ? undefined : out
}

/**
 * 清洗用户偏好（P2 修复：字段白名单过滤；b503：字段级类型/值域校验）
 *
 * 从 localStorage 解析出的任意对象只保留 UserPrefs 已知字段，并逐字段验证形状：
 * 类型不符、枚举越界、数值非有限、嵌套记录脏项一律丢弃。这样 store 合并默认值后
 * 得到的永远是类型真实的 `UserPrefs`，而不是"TS 断言说它是 number，运行时却是字符串"。
 *
 * - 非对象或 null → 返回空对象 `{}`
 * - 嵌套对象为空对象时保留（"用户已清空"是有效状态）
 * - 页面键 / 快捷键动作名 / 列名中的原型相关键一律跳过
 *
 * @param raw 来自 localStorage / 接口的未知来源数据
 * @returns 仅含白名单字段且已通过字段级校验的部分偏好对象
 */
export function sanitizeUserPrefs(raw: unknown): Partial<UserPrefs> {
  if (!isPlainRecord(raw)) return {}
  const result: Partial<UserPrefs> = {}

  const autoRefreshInterval = normalizeBoundedNumber(raw.autoRefreshInterval, 0, AUTO_REFRESH_MAX_SECONDS)
  if (autoRefreshInterval !== undefined) result.autoRefreshInterval = autoRefreshInterval

  if (typeof raw.followSystemDark === 'boolean') result.followSystemDark = raw.followSystemDark

  if (typeof raw.tableDensity === 'string' && TABLE_DENSITIES.has(raw.tableDensity as UserPrefs['tableDensity'])) {
    result.tableDensity = raw.tableDensity as UserPrefs['tableDensity']
  }

  const customHotkeys = sanitizeHotkeys(raw.customHotkeys)
  if (customHotkeys !== undefined) result.customHotkeys = customHotkeys

  if (typeof raw.watermarkEnabled === 'boolean') result.watermarkEnabled = raw.watermarkEnabled

  const sessionTimeout = normalizeBoundedNumber(raw.sessionTimeout, 0, SESSION_TIMEOUT_MAX_MINUTES)
  if (sessionTimeout !== undefined) result.sessionTimeout = sessionTimeout

  const tableColumns = sanitizeTableColumns(raw.tableColumns)
  if (tableColumns !== undefined) result.tableColumns = tableColumns

  const tableColumnWidths = sanitizeTableColumnWidths(raw.tableColumnWidths)
  if (tableColumnWidths !== undefined) result.tableColumnWidths = tableColumnWidths

  if (typeof raw.mobileTableCards === 'boolean') result.mobileTableCards = raw.mobileTableCards

  return result
}
