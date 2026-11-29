/**
 * 表格列宽个性化持久化（b391-1）——纯逻辑层。
 *
 * 立案：全仓 67 个视图使用 el-table，此前零处 `header-dragend` 接线——用户拖完列宽
 * 刷新即丢，每次进页都要重拖。这是中后台高频 UX 痛点。
 *
 * 接管方式（结构上不可漏）：`vite/plugins/components.ts` 里自定义 resolver 把编译期的
 * `ElTable` 全量指向 `components/StepTable` 包装组件——所有 `<el-table>` 模板（含
 * components/ 下嵌套用法）自动获得"拖宽即存、进页即恢复"，业务页面零改动。
 * 本模块只承载可独立测试的纯逻辑；**存储面**由组件层经 settingsStore 的
 * `userPrefs.tableColumnWidths` 承载（与列显隐偏好 tableColumns 同族同面——
 * 登出复位/写失败口径/单键容量管理自动继承，不另开独立存储键）。
 */
import type { UserPrefs } from '@/utils/userPrefs'

/** 一页的列宽表：列标识 → 宽度（px）。 */
export type ColumnWidthMap = Record<string, number>

/** userPrefs 里列宽偏好记录的形状别名（页键 → 列宽表）。 */
export type ColumnWidthsPrefs = NonNullable<UserPrefs['tableColumnWidths']>

/**
 * 单列宽度防御区间。EP 拖拽产出的合法宽度远在此区间内；区间挡的是
 * 偏好存档里的离谱值（0 / 负数 / 1e9——手改或旧版本残留）进 layout 引发表格崩坏。
 */
const MIN_WIDTH = 40
const MAX_WIDTH = 2000

/**
 * 页面持久化键。路由 `path`（如 `/system/user`）由 useRoute 天然给出、跨页面唯一、
 * 不随 query/语言变化——列宽偏好不需要页面手写常量（这正是全局接线"结构不可漏"
 * 的一部分：67 页零配置）。route.name 在本仓是 PascalCase 组件名且部分路由无名，
 * path 更稳。
 *
 * 返回 `null` = 无法生成稳定键（空 path/测试环境），调用方跳过持久化——
 * 跳过是安全的（功能退化为"不记忆"），绝不抛错打断表格渲染。
 */
export function columnPersistKey(routePath: unknown): string | null {
  if (typeof routePath !== 'string' || routePath.length === 0) return null
  return routePath
}

/** 宽度值防御：只收区间内的有限正数（整数化），其余一律丢弃。 */
function sanitizeWidth(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return null
  const w = Math.round(n)
  if (w < MIN_WIDTH || w > MAX_WIDTH) return null
  return w
}

/**
 * 读一页的列宽表（从偏好存档消毒）。任何异常形态（undefined/坏形状/值域外）
 * 一律返回空表——读失败退化成"没存过"：列宽丢失是体验退化而非数据损坏，
 * 不得让偏好读取打断页面。写盘路径的失败口径由 settingsStore 的
 * updateUserPrefs → reportPersistWrite 统一负责，本层不重复。
 */
export function sanitizeColumnWidths(raw: unknown): ColumnWidthMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ColumnWidthMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const w = sanitizeWidth(v)
    if (w !== null && k.length > 0 && k.length <= 128) out[k] = w
  }
  return out
}

/**
 * 合并一列的新宽度到整页列宽表（纯函数，返回新表——调用方拿去写 settingsStore）。
 * 值域外的宽度不写入（返回的表不含）。
 */
export function mergeColumnWidth(pageWidths: ColumnWidthMap | undefined, id: string, width: number): ColumnWidthMap {
  const merged: ColumnWidthMap = { ...(pageWidths ?? {}) }
  const w = sanitizeWidth(width)
  if (w !== null) merged[id] = w
  return merged
}

/**
 * 列标识：`property` 优先（数据字段，最稳），无 property 用 `label`
 * （操作列/序号列通常无 property）。两者皆无（编程式渲染的空列）返回 null 跳过。
 */
export function columnId(property: unknown, label: unknown): string | null {
  if (typeof property === 'string' && property.length > 0 && property.length <= 128) {
    return property
  }
  if (typeof label === 'string' && label.length > 0 && label.length <= 128) {
    return label
  }
  return null
}
