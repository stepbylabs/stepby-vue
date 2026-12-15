/**
 * 表头点击的方向裁定（唯一实现，b140 立）。
 *
 * 缺陷形状（真机取证，台账 `docs/optimization/quality-batch-140-2026-10-30.md`）：
 * 列表页统一是 `<SkeletonTable v-if="loading">` + `<el-table v-else>`，**每次取数表格都重新挂载**
 * （探针实测三连点后 `.el-table` 的 DOM 实例每次都换）。Element Plus 的排序状态存在表格实例里
 * （`states.sort` / 列的 `order`），重挂载即退回 `default-sort`（没绑就退回"无方向"），
 * 于是 `handleSortClick` 的 `toggleOrder()` 每次都从同一个起点轮转 ⇒ **同一个表头点 N 次，
 * 下发给后端的 `isAsc` 一次都不变**（实测三连点全为 `ascending`，`aria-sort` 还停在 `descending`
 * ——箭头与数据同时说谎）。用户由此**点不出反方向**，而排序是这些页面的既有能力。
 *
 * 裁定权因此交回页面：页面自己记着"上一次真正下发了什么"（`queryParams.orderByColumn/isAsc`），
 * 那才是事实。规则（只做必要的事，不改任何既有语义）：
 * 1. `order` 为空（EP 的"取消排序"第三态）或没有 `prop` ⇒ 清空两个参数，后端回退默认排序；
 * 2. 换了列 ⇒ 照 EP 给的方向走（新列没有"上一次"可言）；
 * 3. **同一列且 EP 给的方向与当前参数相同** ⇒ 这正是重挂载把状态洗回去的那一次，取反方向；
 * 4. 其余 ⇒ 照 EP 给的方向走。
 *
 * 两种 `isAsc` 风格都在仓内存在（`ascending|descending` 直传，与 `asc|desc` 映射），
 * 所以归一化两侧都要认——否则"URL 恢复出的当前方向"会被判成"没有方向"，规则 3 失效。
 */

/** 后端参数里方向的写法：`ep` = 直传 Element Plus 的原值，`short` = 三字母风格 */
export type SortStyle = 'ep' | 'short'

export type SortDirection = 'ascending' | 'descending'

/**
 * 一组**完整**的排序规格（列 + 方向）。三个用途共用这一个形状，因为它们问的是同一件事
 * （"当前按哪列、朝哪个方向排"）：
 * - `resolveSortChange` / `applySortChange` 的裁定结局（`null` = 取消排序）；
 * - 页面声明的默认排序常量（`defaultSort`）；
 * - `useSortArrow` 派生出的箭头值，它要直接交给 `<el-table :default-sort>`。
 *
 * 为什么两个键都必须必填：EP 把这个 prop 声明成 `Sort`（`prop`/`order` 都必填，
 * `node_modules/element-plus/es/components/table/src/table/defaults.d.ts:279`），
 * 而"半个规格"（有列没方向）在 EP 侧什么都画不出来、在后端侧是无效入参。
 * "没有排序"因此不由 `{}` 表达，而由**缺席**（`undefined` / `null`）表达。
 */
export interface SortEffect {
  prop: string
  order: SortDirection
}

/** 把任意来源的方向值（EP 原值 / `asc|desc` / URL 里的字符串）归一成 EP 风格；认不出返回 `undefined` */
export function normalizeSortOrder(value: unknown): SortDirection | undefined {
  // 只接受字符串：重复 query key 在 vue-router 里是 string[]，旧实现对数组做
  // String(['asc','desc']) 得到 'asc,desc' 并命中 asc 前缀，会把非法输入误判成
  // 当前方向，进而在同列点击时错误地取反。
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text) return undefined
  if (/^(asc|ascending)$/i.test(text)) return 'ascending'
  if (/^(desc|descending)$/i.test(text)) return 'descending'
  return undefined
}

const flip = (order: SortDirection): SortDirection => (order === 'ascending' ? 'descending' : 'ascending')

/**
 * 按上面四条规则裁定这一次点击应该下发的方向。
 *
 * `currentProp` / `currentOrder` 取页面**当前**的 `orderByColumn` / `isAsc`（任意风格）。
 */
export function resolveSortChange(
  column: { prop?: string | null; order?: string | null },
  current: { prop?: unknown; order?: unknown }
): SortEffect | null {
  const prop = typeof column.prop === 'string' ? column.prop : ''
  const order = normalizeSortOrder(column.order)
  if (!prop || !order) return null

  const sameColumn = typeof current.prop === 'string' && current.prop === prop
  const currentOrder = normalizeSortOrder(current.order)
  // 规则 3：重挂载洗掉了 EP 的状态，它报回来的方向与页面已在用的相同 ⇒ 用户这一次就是要反过来
  if (sameColumn && currentOrder === order) return { prop, order: flip(order) }
  return { prop, order }
}

/**
 * 把一次表头点击落成查询参数（写进调用方已有的 `target`，不新建对象，保持既有响应式引用）。
 *
 * 返回值是裁定后的方向，调用方绑了 `:default-sort` 的页面应当把它回灌给那个 ref ——
 * 否则重挂载后的箭头会继续显示旧方向，而数据显示的是另一个方向。
 */
export interface SortQueryTarget {
  orderByColumn?: string | null
  isAsc?: string | null
  /**
   * b317 F2：排序变更后页码必须回到第 1 页（行业惯例）。
   *
   * 此前只有 `useCrudTable` 一处写了 `queryParams.value.pageNum = 1`，12 个手写列表页
   * 各自 `applySortChange(...); getList()` 却漏了——在第 5 页点排序照旧请求第 5 页，
   * 新排序下该页常常是空集，用户看到"排序后列表空了"却不知要手动翻回第一页。
   * 收敛到本函数（所有排序入口的唯一实现），新增列表页自动获得此语义，结构上不再能漏。
   *
   * 可选 + `in` 判定：`resolveSortChange` 的纯方向测试用的是只有两个排序键的轻量对象，
   * 它们没有分页语义；只有真正携带 `pageNum` 的查询对象才重置，且不凭类型假设事实。
   */
  pageNum?: number
}

/**
 * **读**侧契约（`useSortArrow` 用它），与上面的写侧刻意不同：
 *
 * `restoreQueryFromUrl` 的最后一句是 `target[k] = v`（`useCrudTable.ts:412`），而 `v` 取自
 * `route.query`——vue-router 对**重复查询键**给的是 `string[]`（`?isAsc=asc&isAsc=desc`）。
 * 所以查询对象里这两个键在运行时真的可能不是字符串。写侧声明 `string | null` 是对的
 * （我们自己只会写入这两种），把读侧也声明成同一种就等于把那条 `typeof` 守卫说成"防御性冗余"——
 * 下一个读者会把它删掉，于是数组形态的 `isAsc` 直接进箭头判定。
 * 用 `unknown` 是**如实声明**：读侧必须自己裁定（AGENTS：不得凭类型假设事实）。
 */
export interface SortQuerySource {
  orderByColumn?: unknown
  isAsc?: unknown
}

export function applySortChange(
  target: SortQueryTarget,
  column: { prop?: string | null; order?: string | null },
  style: SortStyle = 'ep'
): SortEffect | null {
  const effect = resolveSortChange(column, { prop: target.orderByColumn, order: target.isAsc })
  if (!effect) {
    target.orderByColumn = undefined
    target.isAsc = undefined
    // b317 F2：取消排序回默认排序，停留旧页码同样会空集——一并归第 1 页。
    if ('pageNum' in target) target.pageNum = 1
    return null
  }
  target.orderByColumn = effect.prop
  target.isAsc = style === 'short' ? (effect.order === 'ascending' ? 'asc' : 'desc') : effect.order
  // b317 F2：分页查询对象排序后归第 1 页。用 `in` 而非赋值保护纯方向用例；
  // 即使"取消排序"（effect=null 的分支在上面提前 return）也归位——取消后回默认排序，
  // 停留旧页码同样会空集，故清空分支也要重置。
  if ('pageNum' in target) target.pageNum = 1
  return effect
}
