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

const UNSAFE_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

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

/**
 * 宽度值防御：只收区间内的有限正数（整数化），其余一律丢弃。
 * 仅接受 number 与数字串（b557）——布尔 / 数组 / 对象走 `Number()` 会静默变成
 * 0/1 或被解析成合法宽度（如 `[100]`），不能作为列宽存档来源。
 */
function sanitizeWidth(raw: unknown): number | null {
  let n: number
  if (typeof raw === 'number') {
    n = raw
  } else if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    n = Number(text)
  } else {
    return null
  }
  if (!Number.isFinite(n)) return null
  const w = Math.round(n)
  if (w < MIN_WIDTH || w > MAX_WIDTH) return null
  return w
}

function isSafeColumnKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= 128 && !UNSAFE_RECORD_KEYS.has(key)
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
    if (w !== null && isSafeColumnKey(k)) out[k] = w
  }
  return out
}

/**
 * 合并一列的新宽度到整页列宽表（纯函数，返回新表——调用方拿去写 settingsStore）。
 * 值域外的宽度不写入（返回的表不含）。
 */
export function mergeColumnWidth(pageWidths: ColumnWidthMap | undefined, id: string, width: number): ColumnWidthMap {
  const merged: ColumnWidthMap = { ...(pageWidths ?? {}) }
  if (!isSafeColumnKey(id)) return merged
  const w = sanitizeWidth(width)
  if (w !== null) merged[id] = w
  return merged
}

/**
 * 列标识：`property` 优先（数据字段，最稳），无 property 用 `label`
 * （操作列/序号列通常无 property）。两者皆无（编程式渲染的空列）返回 null 跳过。
 */
export function columnId(property: unknown, label: unknown): string | null {
  if (isSafeColumnKey(property)) return property
  if (isSafeColumnKey(label)) return label
  return null
}

/**
 * 单页多表格的存档子键（b443）。
 *
 * ## 立的案（缺陷本体）
 *
 * 存档键原先只有 `route.path` ⇒ **同页所有表格共用一份列宽表**。本仓真实存在
 * 12 个多表格页面，其中最重的两个：
 * - `views/system/flow/index.vue`：4 张表（待办/我发起/已办/全部），
 *   一页里 `title` 重名 **4 次**、`days` 3 次、`applicantName` 2 次；
 * - `views/tool/recording/index.vue`：5 张表，`seq`/`method` 在 3 张表里重名。
 *
 * 用户在「待办」把 `title` 拖到 300px，切到「我发起」「全部」——
 * 两张表的 `title` 也变 300（b443 用纯逻辑探针复现，逐表打印应用结果）。
 * 用户看到的是"我调好的列宽自己会变、而且改一张表影响别的表"。
 *
 * ## 为什么用列集合签名（四个候选逐个否掉的过程）
 *
 * - `tableId`（EP 的 `el-table_<全局自增>`）：**渲染顺序相关**。v-if 切换、
 *   并发加载、keep-alive 复活都会让同一张表拿到不同号，且它随整机渲染次数递增，
 *   跨会话不可比。**否决**。
 * - 页面手写 `:table-key`：67 页要逐页改，新页面必忘——这正是 b391 选择
 *   全局接管（而非逐页接入）的理由，退回去等于把 b391 的结论推翻。**否决**。
 * - 渲染序号（同页第 n 个表格）：v-if 让先渲染的那张表号位漂移（加载中第 1 张
 *   未挂载时第 2 张就是 0）。**否决**。
 * - 首列锚点：实测仍冲突——`system/flow` 的 4 张表首列全是 `title`。**否决**。
 * - **列集合签名**：由该表**自己的列**派生，与渲染顺序、挂载时机、其它表格全无关。
 *   选它。
 *
 * ## 它自身的代价与对策（不掩盖新缺陷）
 *
 * 签名随列集合变化 ⇒ 列增减（`v-if` 列、权限列）会让键漂移，用户已拖的宽度
 * 读不回来。本仓 11 个页面含 `v-if` 列，这是**必须处理**的，否则等于用
 * "多表污染"换"单表丢宽度"（更糟）。
 *
 * 对策 = `migrateWidths`（下方）：键漂移时把旧键的存档**整体搬到新键**。
 * 触发点只有一处（signature 变化），搬完旧键删掉，因此不会累积垃圾，
 * 也不会在"来回切权限"时反复搬（搬完即相等）。
 *
 * 单列表/空列返回空串 ⇒ 键与 b391 **一字节不差**，既有存档无缝可用（不迁移、不丢）。
 * 这也让 20 个单表页 + 12 个多表页里的单列表格完全不受影响。
 */
export function tableSubKey(ids: readonly (string | null)[]): string {
  const uniq = [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0))].sort()
  if (uniq.length <= 1) return ''
  return hash32(uniq.join('\u0001')).toString(36)
}

/**
 * 32 位 FNV-1a。只为生成稳定的短键，**不是**安全哈希——这里不需要抗碰撞：
 * 碰撞的后果是"两页两表共用列宽"，恰好等于修复前的行为，不会更差。
 */
function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** 存档里的完整页键：有签名时拼成 `path#sig`，无签名时与原形态一字节不差。 */
export function pageStorageKey(routePath: string, subKey: string): string {
  return subKey ? `${routePath}#${subKey}` : routePath
}

/** 一个页键的全部候选：`path` 本身 + 形态为 `path#…` 的所有同页子键。 */
export function siblingKeys(allKeys: readonly string[], routePath: string): string[] {
  const prefix = `${routePath}#`
  return allKeys.filter((k) => k === routePath || k.startsWith(prefix))
}

/**
 * 键漂移时迁移存档（列增减 ⇒ 签名变 ⇒ 旧键的宽度要跟过来）。
 *
 * 规则：`from` 存在、`to` 尚不存在时，把 `from` 的值整体搬到 `to`（返回 deletedFrom=true，
 * 调用方据此删除旧键）。`to` 已存在则**不动**（新键已有真实数据，用新键的）。
 *
 * 为什么必须删旧键：不删的话每次"切换权限列"都会在存档里留下一个孤儿键，
 * 64 页 × 多次切换会把 userPrefs 撑大（本仓 userPrefs 有单键容量管理，
 * 但孤儿键是无声增长，不会有任何提示）。
 *
 * 为什么"to 已存在则不动"而不是合并：合并会把"我已经在新键下调好的宽度"
 * 与"旧键里的历史值"混在一起，且谁赢取决于搬的顺序（不确定）。
 */
export function migrateWidths(
  from: Record<string, number> | undefined,
  to: Record<string, number> | undefined
): { widths: Record<string, number> | undefined; deleteFrom: boolean } {
  if (!from || Object.keys(from).length === 0) return { widths: to, deleteFrom: false }
  if (to && Object.keys(to).length > 0) return { widths: to, deleteFrom: false }
  return { widths: { ...from }, deleteFrom: true }
}
