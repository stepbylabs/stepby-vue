import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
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
// 普通对象即可（vi.hoisted 里不能引用 reactive 等 Vue 导出——hoisted 先于 import 执行）；
// 恢复触发靠内部 store.columns 的 watch，不依赖偏好对象的响应式。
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
import { columnPersistKey } from '@/utils/tableColumnPersist'

const KEY = columnPersistKey('/system/user') as string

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
  prefsState.userPrefs.tableColumnWidths = {}
  prefsState.updateUserPrefsCalls = 0
  routeState.path = '/system/user'
})

describe('StepTable（列宽持久化包装）', () => {
  it('进页恢复：userPrefs 已存宽度写回 store 列定义并触发布局', async () => {
    prefsState.userPrefs.tableColumnWidths[KEY] = { userName: 180, 操作: 120 }
    seedColumn('userName', '用户名称')
    seedColumn(undefined, '操作')
    const wrapper = mount(StepTable, { props: { data: [] } })
    await nextTick()
    const cols = columnsRef.value
    expect(cols[0].width).toBe(180)
    expect(cols[0].realWidth).toBe(180)
    expect(cols[1].width).toBe(120)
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
    expect(prefsState.userPrefs.tableColumnWidths[KEY]).toEqual({ userName: 220, 操作: 130 })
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
    prefsState.userPrefs.tableColumnWidths[KEY] = { lateCol: 240 }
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
    prefsState.userPrefs.tableColumnWidths[KEY] = { userName: 180 }
    seedColumn('userName', '用户名称')
    const wrapper = mount(StepTable)
    await nextTick()
    // 用户拖宽 → 存档 220（EP 内存宽度也同步为 220；桩里由 handler 写存储代表该事实）
    const handler = stubState.lastAttrs.onHeaderDragend as ((w: number, o: number, col: unknown) => void) | undefined
    handler?.(220, 180, { property: 'userName', label: '用户名称' })
    expect(prefsState.userPrefs.tableColumnWidths[KEY]).toEqual({ userName: 220 })
    // 再次触发 store 变化（如数据刷新导致的列重排）→ 重放写入的是**最新存档 220**（不是旧的 180）
    seedColumn('another')
    await nextTick()
    await nextTick()
    expect(columnsRef.value.find((c) => c.property === 'userName')?.width).toBe(220)
    wrapper.unmount()
  })
})
