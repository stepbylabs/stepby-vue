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
import { columnId, columnPersistKey, mergeColumnWidth, sanitizeColumnWidths } from '@/utils/tableColumnPersist'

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
 * 存储面 = settingsStore.userPrefs.tableColumnWidths（与列显隐 tableColumns 同族同面）：
 * 登出复位（b326）/存储失败口径（b141 reportPersistWrite）/单键容量管理自动继承。
 * 读：sanitizeColumnWidths 消毒（值域外/坏形状按"没存过"处理）。
 * 写：合并写保留其它页面键；updateUserPrefs 的写失败经 reportPersistWrite 唯一出口留痕。
 */
const settings = useSettingsStore()

function loadPageWidths(): ReturnType<typeof sanitizeColumnWidths> {
  if (!persistKey) return {}
  return sanitizeColumnWidths(settings.userPrefs.tableColumnWidths?.[persistKey])
}

function savePageWidth(id: string, width: number): void {
  if (!persistKey) return
  settings.updateUserPrefs({
    tableColumnWidths: {
      ...settings.userPrefs.tableColumnWidths,
      [persistKey]: mergeColumnWidth(settings.userPrefs.tableColumnWidths?.[persistKey], id, width)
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
defineExpose({
  clearSelection: () => inner()?.clearSelection(),
  toggleRowSelection: (row: unknown, selected?: boolean) => inner()?.toggleRowSelection(row as never, selected),
  toggleAllSelection: () => inner()?.toggleAllSelection(),
  toggleRowExpansion: (row: unknown, expanded?: boolean) => inner()?.toggleRowExpansion(row as never, expanded),
  setCurrentRow: (row?: unknown) => inner()?.setCurrentRow(row as never),
  clearSort: () => inner()?.clearSort(),
  clearFilter: (columnKeys?: unknown) => inner()?.clearFilter(columnKeys as never),
  doLayout: () => inner()?.doLayout(),
  sort: (...a: Parameters<TableInstance['sort']>) => (inner()?.sort as (...p: unknown[]) => void)(...a),
  scrollTo: (...a: Parameters<TableInstance['scrollTo']>) => (inner()?.scrollTo as (...p: unknown[]) => void)(...a),
  setScrollTop: (top?: number) => inner()?.setScrollTop(top),
  setScrollLeft: (left?: number) => inner()?.setScrollLeft(left)
} as unknown as TableInstance)

/** 从 EP 内部 store 取列列表；形状变了返回 undefined（恢复静默降级）。 */
function getColumns(): unknown[] | undefined {
  const cols = tableRef.value?.store?.states?.columns?.value
  return Array.isArray(cols) ? cols : undefined
}

/**
 * 把持久化的宽度写进列定义。**每次调用都从存储重读最新存档**——重放可能发生在
 * 用户本次拖宽之后（EP 内部改列宽会触发下面的 watch），用 mount 时闭包里的旧值
 * 会把用户刚拖的新宽度覆盖回去；重读后写回的是最新存档（= 用户拖的新值），幂等无害。
 */
function applySavedWidths(): void {
  const saved = loadPageWidths()
  if (Object.keys(saved).length === 0) return
  const cols = getColumns()
  if (!cols) return
  let touched = false
  for (const col of cols) {
    if (!col || typeof col !== 'object') continue
    const c = col as { property?: string; label?: string; width?: number; realWidth?: number }
    const id = columnId(c.property, c.label)
    const w = id ? saved[id] : undefined
    if (typeof w === 'number' && w > 0) {
      c.width = w
      c.realWidth = w
      touched = true
    }
  }
  if (touched) tableRef.value?.doLayout?.()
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

onMounted(() => {
  applySavedWidths()
})
</script>
