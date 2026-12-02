<template>
  <!--
    全透传包装：props（defineProps 捕获后必须显式转发）+ 事件（声明 emits 后 Vue 摘出
    attrs，逐个 reemit；rest 参数透传保多参数事件签名不变）+ 其余 attrs（class/style 等；
    onHeaderDragend 由 handleHeaderDragend 接管后转发）+ 插槽（含作用域插槽）按名透传。
    <ElTable> 是上方显式 import 的 EP 本体——改回模板 kebab 标签会被 resolver
    递归解析回本组件（形状锁第 1 条纪律）。
  -->
  <ElTable
    ref="tableRef"
    v-bind="{ ...props, ...passthroughAttrs }"
    @header-dragend="handleHeaderDragend"
    @select="(...a: unknown[]) => reemit('select', a)"
    @select-all="(...a: unknown[]) => reemit('select-all', a)"
    @selection-change="(...a: unknown[]) => reemit('selection-change', a)"
    @cell-mouse-enter="(...a: unknown[]) => reemit('cell-mouse-enter', a)"
    @cell-mouse-leave="(...a: unknown[]) => reemit('cell-mouse-leave', a)"
    @cell-dblclick="(...a: unknown[]) => reemit('cell-dblclick', a)"
    @cell-contextmenu="(...a: unknown[]) => reemit('cell-contextmenu', a)"
    @cell-click="(...a: unknown[]) => reemit('cell-click', a)"
    @row-dblclick="(...a: unknown[]) => reemit('row-dblclick', a)"
    @row-click="(...a: unknown[]) => reemit('row-click', a)"
    @row-contextmenu="(...a: unknown[]) => reemit('row-contextmenu', a)"
    @header-click="(...a: unknown[]) => reemit('header-click', a)"
    @header-contextmenu="(...a: unknown[]) => reemit('header-contextmenu', a)"
    @sort-change="(...a: unknown[]) => reemit('sort-change', a)"
    @filter-change="(...a: unknown[]) => reemit('filter-change', a)"
    @current-change="(...a: unknown[]) => reemit('current-change', a)"
    @expand-change="(...a: unknown[]) => reemit('expand-change', a)"
    @scroll="(...a: unknown[]) => reemit('scroll', a)"
  >
    <template v-for="(_, name) in slots" :key="name" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps ?? {}" />
    </template>
  </ElTable>
</template>

<script setup lang="ts" generic="T extends Record<PropertyKey, any>">
/**
 * StepTable（b391-1）：EP 表格组件（el-table）的全局透明包装。
 *
 * 为什么存在：全仓 67 个视图的表格用户拖完列宽刷新即丢。逐页接
 * `@header-dragend` 必漏（新页面不会记得接），故在 `vite/plugins/components.ts`
 * 的 resolver 里把编译期 `ElTable` 全量指向本组件——所有页面零改动获得
 * 「拖宽即存、进页即恢复」。
 *
 * 三条纪律（形状锁 `shape.test.ts` 逐条钉住）：
 * 1. **EP 组件本体必须显式 import**（下方 `import { ElTable } from 'element-plus'`）
 *    ——script setup 的本地绑定优先于 resolver，模板用 `<ElTable>`（PascalCase）
 *    不会再次被解析到本组件，避免递归。禁止改回模板 kebab 标签写法。
 * 2. **表格样式必须在本文件导入**——resolver 接管后 ElementPlusResolver 不再为
 *    ElTable 注入样式，漏了全仓表格样式裸奔。
 * 3. **页面自己绑定的 `@header-dragend` 必须被转发**——接管事件不得吞掉页面处理器。
 *
 * 透明性契约（本包装是"隐身"的，页面不应感知到它的存在）：
 * - **props**：声明 `TableProps<T>` 并全量转发（props 被 defineProps 捕获后不再进 attrs）。
 * - **事件**：声明 emits 后 Vue 会把这些监听器从 attrs 摘除 ⇒ 每个事件必须显式 reemit。
 *   `header-dragend` 刻意不进 emits（留在 attrs 由 handleHeaderDragend 接管）。
 * - **实例方法**：页面大量 `tableRef.value?.clearSelection()` / `.sort()` 调用——
 *   模板 ref 现在指向本组件，不转发 = 这些调用运行时全部静默失效。
 *   显式方法对象转发到内部 EP 实例，expose 类型断言为 TableInstance，
 *   使页面 `ref<TableInstance>` 的既有写法类型与运行时都成立。
 *
 * 恢复时机：watch EP 内部 `store.states.columns`（TableColumnCtx 列表）幂等重放——
 * 动态列（v-if/权限/字典驱动的列）晚于 mounted 注册也能恢复；写值幂等，重放无害。
 * store 形状是 EP 2.x 多年稳定的内部契约；若升级破坏，`getColumns` 返回 undefined
 * 功能静默退化（不崩），同时 shape.test.ts 的产物形状锁会红并指路。
 */
import { computed, onMounted, ref, useAttrs, useSlots, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElTable } from 'element-plus'
import type { TableInstance, TableProps } from 'element-plus'
// ElementPlusResolver 不再为 ElTable 注入样式（模板 kebab 标签编译期解析到本组件），
// 表格样式由本文件接管——见 shape.test.ts 第 3 条纪律。
import 'element-plus/es/components/table/style/css'
import useSettingsStore from '@/store/modules/settings'
import {
  columnId,
  columnPersistKey,
  mergeColumnWidth,
  migrateWidths,
  pageStorageKey,
  sanitizeColumnWidths,
  siblingKeys,
  tableSubKey
} from '@/utils/tableColumnPersist'

/** header-dragend 事件里的列对象——EP 未公开导出 TableColumnCtx，按结构收窄。 */
interface DraggedColumn {
  property?: string
  label?: string
}

/** EP 表格实例上恢复列宽所需的最小结构面（内部 store；升级破坏时全部可选化降级）。 */
interface EpTableLike {
  store?: { states?: { columns?: { value?: unknown } } }
  doLayout?: () => void
}

/**
 * EP 表格事件全集（取自 EP defaults.d.ts 的 TableEmits；EP 升级新增事件时补这里——
 * 漏了的事件监听器会因未声明而留在 attrs，经 passthroughAttrs 转发仍然工作，
 * 所以这里的清单是"类型完备性"需求而非"运行时可达性"需求）。
 * `header-dragend` 刻意不在清单里：它由本组件接管（持久化 + 转发页面处理器）。
 * 注意：defineEmits 的参数会被 compiler-sfc 提升到 setup 之外，**只能内联字面量**，
 * 不能引用下方任何局部常量（编译期报错，不是运行时）。
 */

// 关键：关闭自动 fallthrough。StepTable 对 attrs 走**显式** v-bind 转发——若保留
// 默认的自动 fallthrough，页面传的每个 attr 会经「显式转发 + 自动落到根节点」两条
// 通道到达 EP 表格，同名事件监听被 Vue 合并成数组 ⇒ @row-click 等处理器**触发两次**
// （提交类操作翻倍、埋点翻倍）。关闭后 attrs 只走 passthroughAttrs 这一条受控通道。
defineOptions({ name: 'StepTable', inheritAttrs: false })

const attrs = useAttrs()
const slots = useSlots()
const route = useRoute()
const tableRef = ref<EpTableLike | null>(null)

// 声明并转发 TableProps：unplugin 的 dts 会把全仓 components.d.ts 里的 ElTable 指向
// 本组件——vue-tsc 按本组件的 props 类型检查 67 个文件的 :data/:border 等绑定。
// 不声明 = 这些绑定全部类型报错；声明了就必须转发（props 被 defineProps 捕获后
// 不再进 attrs，漏转发 = 所有 props 功能静默失效）。
// generic="T"（与 EP DefaultRow 同约束）：泛型透传是页面逆变的关键——页面的
// (row: SysAlertRule) => string 格式化器赋给 (row: DefaultRow) => string 会 TS2322，
// 只有让 T 从 :data 具体类型推断才能保住页面既有类型面。
//
// ⚠ b442（严重回归修复）：**必须用 `withDefaults` 补回 EP 那 4 个「默认 true」的
// 布尔 prop**。`TableProps<T>` 只是**类型**——它不含运行时默认值，而 Vue 的
// props 解析对 `type: Boolean` 且未传的项取 `false`（Boolean 类型转换规则）。
// 于是页面不写 `show-header` 时，本组件 `props.showHeader` 是 `false`，
// 经 `v-bind="{...props}"` 转发给 ElTable 后**覆盖**了 EP 自己的 `default: true`
// ⇒ ElTable 认为"作者要求隐藏表头"，`header-wrapper` 整个不渲染：
// 全站 67 个页面的表格都没有表头，而数据行照常显示（用户只看到一堆不知含义的列）。
//
// EP 里「Boolean 且 default: true」的恰好四项（`defaults.mjs` 实测）：
// `fit`、`showHeader`、`selectOnIndeterminate`、`allowDragLastColumn`——
// 前两项坏掉的表现是"无表头 / 列宽不自适应"，后两项是"全选半选不联动 / 末列不可拖"。
// 结论：包装组件转发 props 时，**类型默认值不等于运行时默认值**；凡 EP 声明了
// `default` 的 prop，包装层都必须显式补同值，否则一律被 Vue 的类型转换规则降级。
const props = withDefaults(defineProps<TableProps<T>>(), {
  fit: true,
  showHeader: true,
  selectOnIndeterminate: true,
  allowDragLastColumn: true
})

// 声明 emits：模板 @select 等事件绑定的类型合法性由此而来；声明后这些监听器
// 从 attrs 摘除，必须经模板里的逐事件转发到达 EP 表格（见模板区的 reemit）。
const emit = defineEmits([
  'select',
  'select-all',
  'selection-change',
  'cell-mouse-enter',
  'cell-mouse-leave',
  'cell-dblclick',
  'cell-contextmenu',
  'cell-click',
  'row-dblclick',
  'row-click',
  'row-contextmenu',
  'header-click',
  'header-contextmenu',
  'sort-change',
  'filter-change',
  'current-change',
  'expand-change',
  'scroll'
])

/**
 * 当前页面的持久化键（route.path，如 /system/user）：无名路由/空 path 返回 null
 * ⇒ 整个功能静默跳过（不持久化也不恢复）。
 */
const persistKey = columnPersistKey(route.path)

/**
 * 本表格的存档键（b443）= `route.path` + 列集合签名。
 *
 * 单表格页面签名为空串 ⇒ 键与原形态**一字节不差**，b391 起的既有存档无缝继续
 * 可用（不迁移、不丢用户已拖的宽度）。多表格页面（`system/flow` 4 个、
 * `tool/recording` 5 个）落成 `path#sig`，各表独立——修掉「在待办表拖宽 title，
 * 我发起/已办/全部三张表的 title 一起变宽」（一页里 title 重名 4 次、days 3 次）。
 *
 * 签名来自**列列表**，是响应式的：列是动态注册的（v-if/权限/字典驱动），
 * 初次算出来可能是空、列注册完后变成真签名。故 storageKey 用 computed，
 * 读写都取当前值——列注册完后的拖宽与恢复都落在正确子键上。
 */
const columnIds = computed<string[]>(() => {
  const cols = tableRef.value?.store?.states?.columns?.value
  if (!Array.isArray(cols)) return []
  return cols
    .map((col) => {
      if (!col || typeof col !== 'object') return null
      const c = col as { property?: string; label?: string }
      return columnId(c.property, c.label)
    })
    .filter((x): x is string => typeof x === 'string')
})

const storageKey = computed(() => {
  if (!persistKey) return null
  return pageStorageKey(persistKey, tableSubKey(columnIds.value))
})

/**
 * 存储面 = settingsStore.userPrefs.tableColumnWidths（与列显隐 tableColumns 同族同面）：
 * 登出复位（b326）/存储失败口径（b141 reportPersistWrite）/单键容量管理自动继承。
 * 读：sanitizeColumnWidths 消毒（值域外/坏形状按"没存过"处理）。
 * 写：合并写保留其它页面键；updateUserPrefs 的写失败经 reportPersistWrite 唯一出口留痕。
 */
const settings = useSettingsStore()

/**
 * 键漂移迁移（b443）：列集合变化 ⇒ 签名变化 ⇒ 旧键的宽度必须跟过来。
 *
 * 这是签名方案的**必配对策**，不是锦上添花：本仓 11 个页面含 `v-if` 列
 * （权限列、租户列、条件列），签名一变键就变，不迁移等于用户"拖好的宽度
 * 因为换了权限就丢了"——比修复前的多表污染更糟。
 *
 * 只在**本表自己**的候选键里找（`siblingKeys`）：`path` 与 `path#…` 同族，
 * 绝不跨页搬。旧键搬完即删（防止孤儿键无声堆积）。
 *
 * ⚠ b443 真机抓到的**自激循环**（本函数初版把页面卡死 2 分半，一条 th 都没渲染）：
 * 初版在 `watch(storageKey)` 与 `onMounted` 里都无条件调用，而本函数会
 * `settings.updateUserPrefs(...)` —— 它**整体替换** `tableColumnWidths` 对象。
 * 同页若有 N 个 StepTable（`system/flow` 4 个、`tool/recording` 5 个），
 * 每个实例的 `migrateIfNeeded` 都读到"裸 path 有数据、我的键空着"，
 * 于是**依次**搬 + 删、每搬一次就换一次对象引用 ⇒ 其它实例的迁移条件重新成立
 * ⇒ 无限往返。这不是"多跑几次也无害"的幂等操作，它**改写自己的输入**。
 *
 * 两条对策缺一不可：
 * 1. **同一签名下只迁移一次**（`migratedFor` 记住上次迁移对应的 `storageKey`）：
 *    签名变了（列增减/晚注册）要重新迁移——那是真实需求，永久封顶会让
 *    "动态列晚注册"这一整类场景永远拿不到旧存档（b443 单测当场抓出）。
 * 2. **写入前先判"真的会变"**：`migrateWidths` 只在目标为空时才搬，
 *    搬完目标非空 ⇒ 同一 `from` 下一轮不再命中，天然收敛。这一条让 N 个实例
 *    里只有**第一个**真正写盘，其余直接 no-op。
 */
let migratedFor: string | null = null

function migrateIfNeeded(): void {
  const key = storageKey.value
  if (!key || !persistKey) return
  // 同一签名下不重复迁移（自激循环的刹车片）；签名变了才放行
  if (migratedFor === key) return
  migratedFor = key
  const all = settings.userPrefs.tableColumnWidths ?? {}
  const siblings = siblingKeys(Object.keys(all), persistKey).filter((k) => k !== key)
  if (siblings.length === 0) return
  // 只搬"有数据且目标键还空着"的那一个；多个候选时取第一个非空的
  // （正常只会有一个：从 path 迁到 path#sig，或从旧 sig 迁到新 sig）
  for (const from of siblings) {
    const migrated = migrateWidths(all[from], all[key])
    if (!migrated.deleteFrom || !migrated.widths) continue
    const next = { ...all, [key]: migrated.widths }
    delete next[from]
    settings.updateUserPrefs({ tableColumnWidths: next })
    return
  }
}

function loadPageWidths(): ReturnType<typeof sanitizeColumnWidths> {
  const key = storageKey.value
  if (!key) return {}
  return sanitizeColumnWidths(settings.userPrefs.tableColumnWidths?.[key])
}

function savePageWidth(id: string, width: number): void {
  const key = storageKey.value
  if (!key) return
  settings.updateUserPrefs({
    tableColumnWidths: {
      ...settings.userPrefs.tableColumnWidths,
      [key]: mergeColumnWidth(settings.userPrefs.tableColumnWidths?.[key], id, width)
    }
  })
}

function handleHeaderDragend(newWidth: number, _oldWidth: number, column: DraggedColumn): void {
  if (persistKey) {
    const id = columnId(column.property, column.label)
    if (id) savePageWidth(id, newWidth)
  }
  // 页面自己的处理器（attrs 键为事件回调名）必须照常收到——接管 ≠ 吞事件
  const userHandler = attrs.onHeaderDragend
  if (typeof userHandler === 'function') {
    ;(userHandler as (...args: unknown[]) => void)(newWidth, _oldWidth, column)
  }
}

/** 模板区逐事件转发用的 reemit（参数原样透传，不折算不改写）。 */
function reemit(event: string, args: unknown[]): void {
  ;(emit as (e: string, ...a: unknown[]) => void)(event, ...args)
}

/** 剔除被接管的 onHeaderDragend，其余 attrs（class/style 等）原样透传。
 *  已声明 emits 的事件监听器不再出现在 attrs（Vue 摘除），走模板区的显式转发。 */
const passthroughAttrs = computed(() => {
  const rest: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(attrs)) {
    if (k !== 'onHeaderDragend') rest[k] = v
  }
  return rest
})

/**
 * 实例方法显式转发：页面的 `tableRef.value?.clearSelection()` / `.sort()` 等调用经
 * 模板 ref 落到本组件实例——不转发即运行时静默失效（no-op）。
 * 取**显式方法对象**而不是 Proxy：defineExpose 后 Vue 的 exposeProxy 依赖 `in` 探测，
 * Proxy 的 has trap 与 Vue 内部探测链有交互坑（`Cannot read exposeProxy of undefined`
 * 实测）；显式对象的每个键都是真实键，`in` 天然成立。
 * 方法在**调用时**才解引用内部 EP 实例（未挂载时内部方法不存在，optional-chain no-op），
 * 与此前"ref 未挂载时调用无效"的语义一致。
 * `as unknown as TableInstance`：让页面既有 `ref<TableInstance>()` 写法类型不变
 * （EP 的内部契约面，shape.test.ts 产物锁钉住其结构存在性）。
 */
function inner(): TableInstance | null {
  return tableRef.value as unknown as TableInstance | null
}

/**
 * 带参数的转发：**不得**写成 `(inner()?.m as F)(...args)`（b443 实证）。
 *
 * 那个写法把「可选链」与「取方法引用」拆开了：`inner()` 为 null 时可选链返回
 * `undefined`，随后 `undefined(...args)` —— 抛 `TypeError: (intermediate value)
 * is not a function`。而 `inner()?.m(...)` 是**可选调用**（`?.` 紧跟调用括号），
 * null 时整条表达式短路成 `undefined`，是 no-op。
 *
 * 这不是理论风险：页面表格普遍 `v-if/v-else` 挂在骨架屏上（如
 * `views/monitor/job/log.vue:95` `SkeletonTable v-if="loading"` / `<el-table v-else>`），
 * 加载期间组件已渲染但内部 EP 表格还没挂载 ⇒ `inner()` 为 null。
 * 此时用户点「重置」触发页面 `resetQuery()` 里的 `tableRef.value?.sort(...)`：
 * 外层 `?.` 只挡住了「页面 ref 为 null」，挡不住「包装层内部 ref 为 null」，
 * 于是 12 个方法里只有这 2 个会抛错、其余 10 个静默 no-op ——
 * 同一份 defineExpose 里两种失败语义，页面侧无法区分。
 *
 * 统一走本 helper：`inner()?.[m]` 取到才是函数，再以可选调用兜住 null。
 */
function forward<K extends keyof TableInstance>(method: K, args: unknown[]): void {
  const target = inner() as Record<string, unknown> | null
  const fn = target?.[method as string]
  if (typeof fn === 'function') {
    ;(fn as (...p: unknown[]) => void).apply(target, args)
  }
}

/**
 * 实例方法转发面 = EP `TableInstance` 的**全部公开方法**（b443 补齐）。
 *
 * 补齐前只转了 12 个，EP 实际 expose 17 个公开方法（`table.vue.d.ts` 的 expose 块，
 * 剔除 onScroll/onSelect/handleHeaderFooterMousewheel/handleMouseLeave/setDragVisible
 * 这类模板内部绑定）：`getSelectionRows` / `getHalfSelectionRows` / `updateKeyChildren`
 * 三个公开 API 当时没有转发。本仓暂未调用，但包装是"隐身"的——任何页面按 EP 文档
 * 写 `tableRef.value?.getSelectionRows()` 都会拿到 `undefined` 而不是方法，
 * 调用点抛 `TypeError` 或静默失效，且**类型上完全合法**（`ref<TableInstance>` 断言）。
 * 判据 `shape.test.ts` ⑥ 从产物里解析公开方法清单逐个断言已转发，EP 升级新增时红。
 */
defineExpose({
  clearSelection: () => forward('clearSelection', []),
  toggleRowSelection: (row: unknown, selected?: boolean) => forward('toggleRowSelection', [row, selected]),
  toggleAllSelection: () => forward('toggleAllSelection', []),
  toggleRowExpansion: (row: unknown, expanded?: boolean) => forward('toggleRowExpansion', [row, expanded]),
  setCurrentRow: (row?: unknown) => forward('setCurrentRow', [row]),
  clearSort: () => forward('clearSort', []),
  clearFilter: (columnKeys?: unknown) => forward('clearFilter', [columnKeys]),
  doLayout: () => forward('doLayout', []),
  sort: (...a: Parameters<TableInstance['sort']>) => forward('sort', a),
  scrollTo: (...a: Parameters<TableInstance['scrollTo']>) => forward('scrollTo', a),
  setScrollTop: (top?: number) => forward('setScrollTop', [top]),
  setScrollLeft: (left?: number) => forward('setScrollLeft', [left]),
  // b443 补齐：EP 公开但此前未转发的三个
  getSelectionRows: () => (inner()?.getSelectionRows() ?? []) as never,
  getHalfSelectionRows: () => (inner()?.getHalfSelectionRows() ?? []) as never,
  updateKeyChildren: (key: string, data: unknown[]) => forward('updateKeyChildren', [key, data])
} as unknown as TableInstance)

/** 从 EP 内部 store 取列列表；形状变了返回 undefined（恢复静默降级）。 */
function getColumns(): unknown[] | undefined {
  const cols = tableRef.value?.store?.states?.columns?.value
  return Array.isArray(cols) ? cols : undefined
}

/**
 * 把持久化的宽度写进列定义。**每次调用都从存储重读最新存档**——重放可能发生在
 * 用户本次拖宽之后（EP 内部改列宽会触发下面的 watch），用 mount 时闭包里的旧值
 * 会把用户刚拖的新宽度覆盖回去；重读后写回的是最新存档（= 用户拖的新值）。
 *
 * ⚠ b443 真机抓到的**同步死循环**（页面主线程被占满，永不恢复；CDP `Profiler.stop`
 * 都超时，`system/flow` 2 分半内一条 `th` 都没渲染）：
 *
 * 本函数写 `c.width` / `c.realWidth`，而它自己挂在 `watch(columns, {deep:true})` 上
 * ——**改写自己的触发源**。初版还无条件写（值相同也写一次）+ 无条件 `doLayout()`，
 * 于是：
 *   写 width → deep watch 触发 → applySavedWidths → 写 width → …（无限）
 *   `doLayout()` 让 EP 重新布局、回写 `realWidth` → 又触发 → …
 *
 * 「写值幂等，重放无害」这句话当时只对**最终状态**成立（值确实不变），
 * 对**事件流**完全不成立。两条修法缺一不可：
 * 1. **只在值真的变化时才写**（比较后写）——值没变就不产生任何响应式触发；
 * 2. **`doLayout` 只在真的写过值时调**（`changed` 而非 `touched`），
 *    且用 `layoutGuard` 挡住 doLayout 引起的再入。
 */
let layoutGuard = false

function applySavedWidths(): void {
  if (layoutGuard) return
  const saved = loadPageWidths()
  if (Object.keys(saved).length === 0) return
  const cols = getColumns()
  if (!cols) return
  let changed = false
  for (const col of cols) {
    if (!col || typeof col !== 'object') continue
    const c = col as { property?: string; label?: string; width?: number; realWidth?: number }
    const id = columnId(c.property, c.label)
    const w = id ? saved[id] : undefined
    if (typeof w === 'number' && w > 0 && (c.width !== w || c.realWidth !== w)) {
      c.width = w
      c.realWidth = w
      changed = true
    }
  }
  if (changed) {
    // doLayout 会让 EP 回写 realWidth/布局，可能再次触发上面的 deep watch；
    // 这一次重放**没有新信息**（宽度刚写完），直接挡掉，否则仍是死循环。
    layoutGuard = true
    try {
      tableRef.value?.doLayout?.()
    } finally {
      // 同步释放：doLayout 的后续回写会走下一拍的 watch，那时 guard 已撤，
      // 但值已相等 ⇒ 首条判据（值没变不写）保证不会再改，收敛。
      layoutGuard = false
    }
  }
}

// 恢复 + 动态列兜底：动态列（v-if 翻转、权限/字典驱动的列）晚于 mounted 才注册进
// EP 内部列列表，且注册是原地 push（不换数组引用）⇒ watch 必须 deep 才看得见。
// 写值幂等（见上），重放无害；组件卸载 watch 自动停。挂在 setup 顶层：
// persistKey 为 null（无名路由）时 applySavedWidths 首行即返回，watch 每拍空转成本可忽略。
watch(
  () => tableRef.value?.store?.states?.columns?.value,
  () => applySavedWidths(),
  { deep: true }
)

// b443：签名变化本身也要触发一次「迁移 + 恢复」。列是动态注册的——初次挂载时列集合
// 可能还不全（v-if/权限/字典驱动），storageKey 从 `path` 变成 `path#sig` 后：
// ① 先把旧键的宽度搬到新键（migrateIfNeeded，否则换权限即丢宽度）；
// ② 再按新键读一次（多表格页面的后续表格在列注册完成时才拿得到自己的存档）。
// 只随**签名**变化触发（deep watch 已覆盖列宽本身的变更）。
watch(storageKey, () => {
  migrateIfNeeded()
  applySavedWidths()
})

onMounted(() => {
  // 挂载时列可能已注册完（同步列）——也走一次迁移，覆盖"上次会话末尾才加列"的场景
  migrateIfNeeded()
  applySavedWidths()
})
</script>
