import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'

// —— 真实加载 element-plus 会让 vitest worker 超时（与项目既有测试一致：mock 重依赖）。
// 桩 ElTable 只需复刻 StepTable 依赖的最小结构面：模板 ref 暴露 { store, doLayout,
// clearSelection, sort }、捕获 onHeaderDragend 供测试触发、透传 attrs 供断言。
// 表格样式副作用在测试里为空（vitest 对 css 默认空转换，但显式 mock 掉更稳）。
const routeState = vi.hoisted(() => ({ path: '/system/user' as unknown }))

vi.mock('vue-router', () => ({
  useRoute: () => ({ path: routeState.path })
}))

// settingsStore 的桩：StepTable 的存储面 = userPrefs.tableColumnWidths。
//
// ⚠ b443：`userPrefs` 必须是**响应式**的（`reactive`），否则「迁移自激循环」这类
// 缺陷在单测里**根本复现不出来**——初版用普通对象，`updateUserPrefs` 改它不触发
// 任何 watch，而真机上 store 是 Pinia reactive 的：`migrateIfNeeded` 里
// `updateUserPrefs({tableColumnWidths: {...all}})` 每次换一个新对象引用 ⇒ 其它
// 实例的迁移条件重新成立 ⇒ 无限往返，真机把 `system/flow` 页面卡死 2 分半、
// 一条 `th` 都没渲染。桩不同构 = 判据测的是另一套语义。
// `reactive` 可在 hoisted 之外创建后赋进去（hoisted 只承载容器）。
const prefsState = vi.hoisted(() => {
  return {
    userPrefs: { tableColumnWidths: {} as Record<string, Record<string, number>> },
    updateUserPrefsCalls: 0
  }
})

vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    userPrefs: prefsState.userPrefs,
    updateUserPrefs(prefs: Record<string, unknown>) {
      Object.assign(prefsState.userPrefs, prefs)
      prefsState.updateUserPrefsCalls += 1
    }
  })
}))

// b443：`userPrefs` 必须**真响应式**，否则「迁移自激循环」在单测里复现不出来。
// 事故机理：`migrateIfNeeded` 里 `updateUserPrefs({tableColumnWidths:{...all}})`
// 每次换一个**新对象引用** ⇒ 其它实例（读 `settings.userPrefs.tableColumnWidths`
// 的那些）依赖变化 ⇒ 再次迁移 ⇒ 无限往返。真机把 `system/flow` 卡死 2 分半，
// 一条 `th` 都没渲染。初版桩用普通对象，`Object.assign` 不触发任何 watch ——
// 判据测的是另一套语义，变异（删掉收敛刹车片）实测**照样绿**。
// `reactive` 只能在 hoisted 之后创建，所以用「初始化时把普通对象换成 reactive 代理」
// 的方式接线：mock 工厂每次调用都返回**当前**的 `prefsState.userPrefs`。
function makeReactivePrefs(): void {
  prefsState.userPrefs = reactive({
    tableColumnWidths: {} as Record<string, Record<string, number>>
  }) as unknown as typeof prefsState.userPrefs
}

// store 容器必须 hoisted（vi.mock 工厂提升后引用外部变量受限）；
// columns 本体在 beforeEach 里换成 Vue ref——真实 EP 的 states.columns 是响应式 ref
// （原生数组 push 不触发 watch），桩必须同构，否则「动态列晚注册重放」永远测不到。
const stubState = vi.hoisted(() => {
  return {
    store: null as null | {
      states: { columns: { value: Array<Record<string, unknown>> } }
    },
    doLayoutCalls: 0,
    lastAttrs: {} as Record<string, unknown>
  }
})

vi.mock('element-plus', () => ({
  ElTable: defineComponent({
    name: 'ElTableStub',
    inheritAttrs: false,
    props: { data: { type: Array, default: undefined } },
    setup(_, { attrs, expose }) {
      expose({
        get store() {
          return stubState.store
        },
        doLayout: () => {
          stubState.doLayoutCalls += 1
        },
        clearSelection: stubClearSelection,
        sort: stubSort
      })
      stubState.lastAttrs = attrs
      return () => h('div', { class: 'stub-table' })
    }
  })
}))

const stubClearSelection = vi.hoisted(() => vi.fn())
const stubSort = vi.hoisted(() => vi.fn())

vi.mock('element-plus/es/components/table/style/css', () => ({}))

import StepTable from './index.vue'
import { columnPersistKey, pageStorageKey, tableSubKey } from '@/utils/tableColumnPersist'

/**
 * 存档键 = `route.path` + 列集合签名（b443）。
 *
 * 用例里必须**按同一规则**算出期望键，不能写死裸 path：改动前这些用例 mock 的是
 * `tableColumnWidths['/system/user']`，实现改签名后全部红——这是"判据跟着实现变"，
 * 正确做法是把键的推导拉到用例侧复用同一份纯函数（`pageStorageKey`/`tableSubKey`），
 * 而不是把实现的签名逻辑放宽或从断言里删掉。
 *
 * 注意：签名由**列集合**决定，所以每条用例的键取决于它 seed 了哪些列。
 */
function keyFor(...columns: [string | undefined, string?][]): string {
  const ids = columns.map(([prop, label]) => prop ?? label ?? null)
  return pageStorageKey(columnPersistKey('/system/user') as string, tableSubKey(ids))
}

/** 本文件绝大多数用例 seed 的两列（property + 纯 label 操作列）。 */
const KEY_TWO_COLS = keyFor(['userName', '用户名称'], [undefined, '操作'])

/** 当前桩 store 的响应式列列表（beforeEach 重建）。 */
let columnsRef: { value: Array<Record<string, unknown>> }

/** 把一列塞进桩 store（模拟 el-table-column 注册进 EP 内部列列表）。 */
function seedColumn(prop?: string, label?: string): Record<string, unknown> {
  const col: Record<string, unknown> = {}
  if (prop !== undefined) col.property = prop
  if (label !== undefined) col.label = label
  columnsRef.value.push(col)
  return col
}

beforeEach(() => {
  columnsRef = ref<Array<Record<string, unknown>>>([])
  stubState.store = { states: { columns: columnsRef } }
  stubState.doLayoutCalls = 0
  stubState.lastAttrs = {}
  stubClearSelection.mockClear()
  stubSort.mockClear()
  // 每个用例都换一份**全新的 reactive** 偏好对象：普通对象恢复不了真机的
  // 响应式语义（b443 事故：迁移换对象引用触发其它实例重跑，只有 reactive 才复现）
  makeReactivePrefs()
  prefsState.updateUserPrefsCalls = 0
  routeState.path = '/system/user'
})

describe('StepTable（列宽持久化包装）', () => {
  it('进页恢复：userPrefs 已存宽度写回 store 列定义并触发布局', async () => {
    prefsState.userPrefs.tableColumnWidths[KEY_TWO_COLS] = { userName: 180, 操作: 120 }
    seedColumn('userName', '用户名称')
    seedColumn(undefined, '操作')
    const wrapper = mount(StepTable, { props: { data: [] } })
    await nextTick()
    const cols = columnsRef.value
    expect(cols[0].width).toBe(180)
    expect(cols[0].realWidth).toBe(180)
    expect(cols[1].width).toBe(120)
    // doLayout 至少一次（恢复真的生效了）。
    //
    // ⚠ b443 的**判据失败记录**（留着，防止下次有人以为这条在守死循环）：
    // 本想把这条改成「调用次数上界 <=3」来抓"恢复函数改写自己的触发源"那个真机死循环，
    // 但**变异实测三次全部假绿**——把实现改回无条件写 + 去掉 guard（= 完全还原缺陷），
    // 本文件照样 13 passed。原因：桩里的列对象经 `tableRef.value.store.states.columns.value`
    // 这条**穿过组件 expose getter** 的路径访问，deep watch 的依赖收集与 EP 内部写法不同构，
    // 写 `col.width` 不产生真机那样的同步重入。**桩复现不了 = 这条断言没有观测力**，
    // 写成上界只会给出"有判据保护"的错觉。
    // 该缺陷的判据落在真机探针（probe-b443-colwidth-isolation.mjs，属 gitignore 的 probe-* 惯例）
    // 断言"给定时间内页面能渲染出表头"（死循环时 2 分半一条 th 都没有）。
    expect(stubState.doLayoutCalls).toBeGreaterThanOrEqual(1)
    wrapper.unmount()
  })

  it('无存档时不写列、不触发布局', async () => {
    seedColumn('userName', '用户名称')
    const wrapper = mount(StepTable)
    await nextTick()
    expect(columnsRef.value[0].width).toBeUndefined()
    expect(stubState.doLayoutCalls).toBe(0)
    wrapper.unmount()
  })

  it('拖宽即存：header-dragend 写入 userPrefs（property 优先，无 property 用 label）', async () => {
    seedColumn('userName', '用户名称')
    seedColumn(undefined, '操作')
    const wrapper = mount(StepTable)
    await nextTick()
    // 经桩捕获的 attrs 触发包装层接管后的 handler
    const handler = stubState.lastAttrs.onHeaderDragend as ((w: number, o: number, col: unknown) => void) | undefined
    expect(typeof handler).toBe('function')
    handler?.(220, 180, { property: 'userName', label: '用户名称' })
    handler?.(130, 110, { property: undefined, label: '操作' })
    expect(prefsState.userPrefs.tableColumnWidths[KEY_TWO_COLS]).toEqual({ userName: 220, 操作: 130 })
    wrapper.unmount()
  })

  it('接管不吞事件：页面自己的 onHeaderDragend 照常收到全部实参', async () => {
    seedColumn('userName', '用户名称')
    const pageHandler = vi.fn()
    const wrapper = mount(StepTable, {
      attrs: { onHeaderDragend: pageHandler }
    })
    await nextTick()
    const handler = stubState.lastAttrs.onHeaderDragend as ((w: number, o: number, col: unknown) => void) | undefined
    const col = { property: 'userName', label: '用户名称' }
    handler?.(220, 180, col)
    expect(pageHandler).toHaveBeenCalledWith(220, 180, col)
    // 恰好一次：若 attrs 双通道（fallthrough + 显式转发）页面处理器会被合并成数组触发两次——
    // toHaveBeenCalledWith 对双触发仍绿，只有次数断言能抓（变异实证定位的判据缺口）。
    expect(pageHandler).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('无名路由 path：拖宽不写存储、挂载不恢复（功能静默退化，不抛错）', async () => {
    routeState.path = ''
    seedColumn('userName', '用户名称')
    const wrapper = mount(StepTable)
    await nextTick()
    const handler = stubState.lastAttrs.onHeaderDragend as ((w: number, o: number, col: unknown) => void) | undefined
    handler?.(220, 180, { property: 'userName', label: '用户名称' })
    expect(prefsState.userPrefs.tableColumnWidths).toEqual({})
    expect(prefsState.updateUserPrefsCalls).toBe(0)
    expect(columnsRef.value).toEqual([expect.objectContaining({ property: 'userName' })])
    wrapper.unmount()
  })

  it('动态列晚注册：store 列表变化后 watch 幂等重放恢复', async () => {
    prefsState.userPrefs.tableColumnWidths[keyFor(['early'], ['lateCol', '晚注册列'])] = { lateCol: 240 }
    seedColumn('early')
    const wrapper = mount(StepTable)
    await nextTick()
    expect(columnsRef.value[0].width).toBeUndefined()
    // 动态列（v-if 翻转/权限列挂载）晚于 mounted 才注册
    seedColumn('lateCol', '晚注册列')
    await nextTick()
    await nextTick()
    const late = columnsRef.value.find((c) => c.property === 'lateCol')
    expect(late?.width).toBe(240)
    wrapper.unmount()
  })

  it('透传：props/class 等直达 EP 表格；已声明 emits 的事件经转发链到达页面', async () => {
    const onRowClick = vi.fn()
    const onSelect = vi.fn()
    const wrapper = mount(StepTable, {
      attrs: { 'data-x': '1', onRowClick, onSelect }
    })
    await nextTick()
    expect(stubState.lastAttrs['data-x']).toBe('1')
    // 事件链：页面 onSelect/onRowClick 被 emits 摘除后经 reemit 转发——
    // 桩收到的 onRowClick/onSelect 是转发函数；调用它应触发页面处理器（参数原样）
    const forward = stubState.lastAttrs.onRowClick as (...a: unknown[]) => void
    expect(typeof forward).toBe('function')
    forward('row1', 'col1', 'cell1', 'evt1')
    expect(onRowClick).toHaveBeenCalledWith('row1', 'col1', 'cell1', 'evt1')
    expect(onRowClick).toHaveBeenCalledTimes(1)
    const forwardSelect = stubState.lastAttrs.onSelect as (...a: unknown[]) => void
    forwardSelect(['r1'], 'r1')
    expect(onSelect).toHaveBeenCalledWith(['r1'], 'r1')
    // 接管的 onHeaderDragend 是包装层 handler（存在，但不是页面传的那个）
    expect(typeof stubState.lastAttrs.onHeaderDragend).toBe('function')
    wrapper.unmount()
  })

  it('实例方法转发：页面对 tableRef 的方法调用透传到内部 EP 实例（bind 保 this）', async () => {
    const wrapper = mount(StepTable)
    await nextTick()
    const vm = wrapper.vm as unknown as {
      clearSelection: () => unknown
      sort: (...a: unknown[]) => unknown
    }
    vm.clearSelection()
    vm.sort('userName', 'ascending')
    expect(stubClearSelection).toHaveBeenCalledTimes(1)
    expect(stubSort).toHaveBeenCalledWith('userName', 'ascending')
    wrapper.unmount()
  })

  it('恢复是幂等重放：列变化重放读最新存档，不覆盖用户拖宽', async () => {
    // 列集合**从开始就固定成两列**——本条判的是"重放读最新存档"，不是"列增减迁移"
    // （后者有专门用例）。b443 加签名后若此处只 seed 一列再补第二列，会连带触发
    // 键迁移，把"重放"与"迁移"两件事混在一条断言里，红的时候分不清是哪条坏了。
    const KEY2 = keyFor(['userName', '用户名称'], ['another'])
    prefsState.userPrefs.tableColumnWidths[KEY2] = { userName: 180 }
    seedColumn('userName', '用户名称')
    seedColumn('another')
    const wrapper = mount(StepTable)
    await nextTick()
    // 用户拖宽 → 存档 220（EP 内存宽度也同步为 220；桩里由 handler 写存储代表该事实）
    const handler = stubState.lastAttrs.onHeaderDragend as ((w: number, o: number, col: unknown) => void) | undefined
    handler?.(220, 180, { property: 'userName', label: '用户名称' })
    expect(prefsState.userPrefs.tableColumnWidths[KEY2]).toEqual({ userName: 220 })
    // 再次触发 store 变化（如数据刷新导致的列重排）→ 重放写入的是**最新存档 220**（不是旧的 180）
    columnsRef.value.push({ property: 'third', label: '第三列' })
    columnsRef.value.pop()
    await nextTick()
    await nextTick()
    expect(columnsRef.value.find((c) => c.property === 'userName')?.width).toBe(220)
    wrapper.unmount()
  })

  it('b443 键漂移迁移：列集合变化后旧键的宽度搬到新键，旧键删除', async () => {
    // 场景：上次会话只有 userName 一列（签名空 ⇒ 键是裸 path），
    // 本次会话加了 another 列（签名非空 ⇒ 键变 path#sig）。
    // 不迁移 = 用户换权限/条件列后"拖好的宽度丢了"（比多表污染更糟）。
    const BARE = columnPersistKey('/system/user') as string
    prefsState.userPrefs.tableColumnWidths[BARE] = { userName: 300 }
    seedColumn('userName', '用户名称')
    seedColumn('another')
    const wrapper = mount(StepTable)
    await nextTick()
    await nextTick()
    const NEW_KEY = keyFor(['userName', '用户名称'], ['another'])
    // 宽度跟到了新键
    expect(prefsState.userPrefs.tableColumnWidths[NEW_KEY]).toEqual({ userName: 300 })
    // 旧键已删（不留孤儿键）
    expect(prefsState.userPrefs.tableColumnWidths[BARE]).toBeUndefined()
    // 并且真的恢复到了列上
    expect(columnsRef.value.find((c) => c.property === 'userName')?.width).toBe(300)
    wrapper.unmount()
  })

  it('b443 迁移不覆盖：新键已有值时不搬旧键（避免谁赢取决于搬的顺序）', async () => {
    const BARE = columnPersistKey('/system/user') as string
    const NEW_KEY = keyFor(['userName', '用户名称'], ['another'])
    prefsState.userPrefs.tableColumnWidths[BARE] = { userName: 300 }
    prefsState.userPrefs.tableColumnWidths[NEW_KEY] = { userName: 180 }
    seedColumn('userName', '用户名称')
    seedColumn('another')
    const wrapper = mount(StepTable)
    await nextTick()
    await nextTick()
    // 新键的值赢，旧键原样保留（不删——它可能属于另一张表）
    expect(prefsState.userPrefs.tableColumnWidths[NEW_KEY]).toEqual({ userName: 180 })
    expect(prefsState.userPrefs.tableColumnWidths[BARE]).toEqual({ userName: 300 })
    expect(columnsRef.value.find((c) => c.property === 'userName')?.width).toBe(180)
    wrapper.unmount()
  })
})

/** b443：迁移必须收敛（真机卡死 2 分半的那个自激循环）。 */
describe('StepTable 迁移收敛（b443 真机事故的回归锁）', () => {
  it('同页多个表格实例并存：迁移不会无限往返（写盘次数封顶）', async () => {
    // 事故现场：system/flow 一页 4 个 StepTable。裸 path 有旧存档、每个实例的
    // 签名键都空着 ⇒ 每个实例都"有得搬"，而每次搬都换一个全新的
    // `tableColumnWidths` 对象引用 ⇒ 其它实例的迁移条件重新成立 ⇒ 无限往返。
    // 真机表现：页面卡死、2 分半内一条 th 都没渲染出来（探针超时被杀）。
    //
    // 判据选"写盘次数"而不是"页面没卡"：次数是**可数的事实**，能直接证明收敛；
    // "页面没卡"要靠超时去猜，而超时既可能是收敛了、也可能只是慢。
    const BARE = columnPersistKey('/system/user') as string
    prefsState.userPrefs.tableColumnWidths[BARE] = { userName: 300 }
    seedColumn('userName', '用户名称')
    seedColumn('another')

    const a = mount(StepTable)
    const b = mount(StepTable)
    await nextTick()
    await nextTick()
    await nextTick()
    await nextTick()

    // 上界说明：4 次 nextTick 里，收敛实现只会写 1 次（首个实例搬完、目标非空后无人再命中）；
    // 不收敛实现会每拍都写，4 拍就 ≥4 次。取 2 做阈值（容忍首拍之外的零星重复）。
    expect(
      prefsState.updateUserPrefsCalls,
      `迁移没有收敛：4 次 tick 内写了 ${prefsState.updateUserPrefsCalls} 次 —— ` +
        `每次换新对象引用会让其它实例的迁移条件重新成立（真机表现为页面卡死）`
    ).toBeLessThanOrEqual(2)

    a.unmount()
    b.unmount()
  })

  it('签名变化后仍要能迁移（封顶不能变成"永久只搬一次"）', async () => {
    // 自激循环的刹车片不能错杀真实需求：动态列晚注册会让签名从空变成非空，
    // 那一次迁移是**必须发生**的（否则"晚注册的列"永远拿不到旧存档）。
    // b443 单测当场抓出：用模块级 `migratedOnce` 永久封顶时这条红。
    const BARE = columnPersistKey('/system/user') as string
    prefsState.userPrefs.tableColumnWidths[BARE] = { lateCol: 240 }
    seedColumn('early')
    const wrapper = mount(StepTable)
    await nextTick()
    // 晚注册列 → 签名从 '' 变成非空
    seedColumn('lateCol', '晚注册列')
    await nextTick()
    await nextTick()
    const late = columnsRef.value.find((c) => c.property === 'lateCol')
    expect(late?.width, '签名变化后的迁移没发生 ⇒ 晚注册的列拿不到旧存档').toBe(240)
    wrapper.unmount()
  })
})
