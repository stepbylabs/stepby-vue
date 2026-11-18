/**
 * 报告运行态页面失败态与权限回归锁（b94）。
 *
 * 立的案：页面原先在列表/布局请求失败时静默显示空画布（用户以为"这块大屏没有图表"），
 * 且无编辑权限的人也能把模式切到设计态。本文件钉：
 * 1. 列表失败 ⇒ 错误条可见、页面不崩；
 * 2. 布局失败 ⇒ 清空上一块看板的旧卡片并置错误态（不得让旧数据冒充新看板）；
 * 3. 只有 view 时切 design 必须被强制回 view；
 * 4. 重试成功后错误态清除。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'

const hoisted = vi.hoisted(() => ({
  listDashboard: vi.fn(),
  getDashboard: vi.fn(),
  msgWarning: vi.fn(),
  confirm: vi.fn(),
  designerDirty: { value: false },
  allowed: new Set<string>(['report:dashboard:view'])
}))

vi.mock('@/api/report', () => ({
  listDashboard: (...a: unknown[]) => hoisted.listDashboard(...a),
  getDashboard: (...a: unknown[]) => hoisted.getDashboard(...a)
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    msgWarning: (...a: unknown[]) => hoisted.msgWarning(...a),
    confirm: (...a: unknown[]) => hoisted.confirm(...a)
  }
}))

vi.mock('@/utils/permission', () => ({
  checkPermi: (keys: string[]) => keys.every((k) => hoisted.allowed.has(k))
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import ViewPage from './index.vue'
import { defineComponent, h, type SetupContext } from 'vue'

const stubs = {
  // 设计器桩：暴露 hasUnsavedChanges 供"切模式前先问一句"的接线反查（b113）
  Designer: defineComponent({
    name: 'DesignerStub',
    setup(_props: Record<string, never>, ctx: SetupContext) {
      ctx.expose({ hasUnsavedChanges: () => hoisted.designerDirty.value })
      return () => h('div', { class: 'designer-stub' })
    }
  }),
  ChartCard: { template: '<div class="chart-card-stub" />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio-button': { template: '<div><slot /></div>' },
  'el-button': { emits: ['click'], template: '<button @click="$emit(\'click\')"><slot /></button>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}<slot /></div>' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-empty': { template: '<div class="empty-stub" />' }
}

const globalOptions = {
  stubs,
  directives: { loading: {} }
}

interface ViewVm {
  dashboards: { dashboardId: number; dashboardName: string }[]
  selectedId?: number
  charts: unknown[]
  mode: 'view' | 'design'
  loadError: boolean
  loading: boolean
  canEdit: boolean
  refreshInterval: number
  reloadTick: number
  refreshAll: () => Promise<boolean>
  loadSelected: (id: number) => Promise<boolean>
  onModeChange: (next: 'view' | 'design') => Promise<void>
}

function vmOf(wrapper: ReturnType<typeof mount>): ViewVm {
  return wrapper.vm as unknown as ViewVm
}

function dashboardFixture(): { rows: { dashboardId: number; dashboardName: string }[] } {
  return { rows: [{ dashboardId: 7, dashboardName: '销售看板' }] }
}

describe('报告运行态（b94）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hoisted.allowed = new Set(['report:dashboard:view'])
    hoisted.listDashboard.mockResolvedValue(dashboardFixture())
    hoisted.getDashboard.mockResolvedValue({ data: { layoutJson: { schemaVersion: 2, charts: [] } } })
    hoisted.confirm.mockResolvedValue('confirm')
    hoisted.designerDirty.value = false
  })

  it('列表加载失败时错误条可见，页面不崩', async () => {
    hoisted.listDashboard.mockRejectedValueOnce(new Error('list down'))
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(vm.loadError).toBe(true)
    expect(vm.loading).toBe(false)
    expect(wrapper.findAll('.alert-stub')).toHaveLength(1)
  })

  it('布局加载失败时清空上一块看板的旧卡片并置错误态', async () => {
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.charts = [{ chartId: 'stale', chartType: 'bar', datasetId: 1, title: '旧卡片', span: 12 }]
    hoisted.getDashboard.mockRejectedValueOnce(new Error('layout down'))
    const ok = await vm.loadSelected(7)
    expect(ok).toBe(false)
    expect(vm.charts).toEqual([])
    expect(vm.loadError).toBe(true)
  })

  it('只有 view 权限时把 mode 切成 design 会被强制回 view', async () => {
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(vm.canEdit).toBe(false)
    vm.mode = 'design'
    await nextTick()
    expect(vm.mode).toBe('view')
    expect(wrapper.find('.designer-stub').exists()).toBe(false)
  })

  it('重试成功后错误态清除并拿到看板列表', async () => {
    hoisted.listDashboard.mockRejectedValueOnce(new Error('list down'))
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(vm.loadError).toBe(true)
    hoisted.listDashboard.mockResolvedValueOnce(dashboardFixture())
    const ok = await vm.refreshAll()
    expect(ok).toBe(true)
    expect(vm.loadError).toBe(false)
    expect(vm.selectedId).toBe(7)
    expect(vm.dashboards).toHaveLength(1)
  })

  it('快速切换看板时，先发后到的过期响应不得覆盖当前画布', async () => {
    hoisted.listDashboard.mockResolvedValueOnce({ rows: [] })
    const pending = new Map<number, (v: unknown) => void>()
    hoisted.getDashboard.mockImplementation(
      (id: number) =>
        new Promise((resolve) => {
          pending.set(id, resolve)
        })
    )
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)

    vm.selectedId = 7
    await nextTick()
    vm.selectedId = 8
    await nextTick()

    const layoutOf = (datasetId: number) => ({
      data: {
        layoutJson: {
          schemaVersion: 2,
          charts: [{ chartId: `c${datasetId}`, chartType: 'bar', datasetId, title: `看板${datasetId}`, span: 12 }]
        }
      }
    })
    // 后选的先回、先选的后回：只有 8 的布局可以落到画布上
    pending.get(8)?.(layoutOf(8))
    await flushPromises()
    pending.get(7)?.(layoutOf(7))
    await flushPromises()

    expect(vm.charts).toHaveLength(1)
    expect((vm.charts[0] as { datasetId: number }).datasetId).toBe(8)
  })

  it('自动刷新：按间隔 tick；隐藏即停；回到前台立即补一次（b113）', async () => {
    vi.useFakeTimers()
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    const base = vm.reloadTick

    vm.refreshInterval = 10
    await nextTick()
    await vi.advanceTimersByTimeAsync(10000)
    expect(vm.reloadTick).toBe(base + 1)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(30000)
    expect(vm.reloadTick, '隐藏期间不得再刷新').toBe(base + 1)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(0)
    expect(vm.reloadTick, '回到前台必须立即刷新一次').toBe(base + 2)
    await vi.advanceTimersByTimeAsync(10000)
    expect(vm.reloadTick).toBe(base + 3)

    wrapper.unmount()
    vi.useRealTimers()
  })

  it('设计态切回运行态：设计器脏了必须先确认，取消则留在设计态（b113）', async () => {
    hoisted.allowed = new Set(['report:dashboard:view', 'report:dashboard:edit'])
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)

    await vm.onModeChange('design')
    await nextTick()
    expect(vm.mode).toBe('design')
    expect(wrapper.find('.designer-stub').exists()).toBe(true)

    // 脏了 + 取消：不得切走（切走会 v-if 卸载设计器，内存态画布随之丢失）
    hoisted.designerDirty.value = true
    hoisted.confirm.mockRejectedValueOnce('cancel')
    await vm.onModeChange('view')
    await nextTick()
    expect(hoisted.confirm).toHaveBeenCalledTimes(1)
    expect(vm.mode, '取消后必须留在设计态').toBe('design')
    expect(wrapper.find('.designer-stub').exists()).toBe(true)

    // 脏了 + 确认：切走并刷新布局
    const before = vm.reloadTick
    await vm.onModeChange('view')
    await nextTick()
    await flushPromises()
    expect(vm.mode).toBe('view')
    expect(wrapper.find('.designer-stub').exists()).toBe(false)
    expect(vm.reloadTick, '切回运行态必须重拉画布').toBeGreaterThan(before)
  })

  it('设计器干净时切回运行态不得打扰（不弹确认）', async () => {
    hoisted.allowed = new Set(['report:dashboard:view', 'report:dashboard:edit'])
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    await vm.onModeChange('design')
    await nextTick()

    await vm.onModeChange('view')
    await nextTick()
    expect(hoisted.confirm).not.toHaveBeenCalled()
    expect(vm.mode).toBe('view')
  })

  it('隐藏时设置间隔，回到前台后必须真的开始轮询（旧实现永远不再启动，b113）', async () => {
    vi.useFakeTimers()
    // 先把共享的可见性状态推到"可见"再推到"隐藏"：本文件其余用例没有卸载组件
    // （`useVisibilityPause` 的监听是模块级共享的），只改 document.hidden 不会让状态机换档。
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()

    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    const base = vm.reloadTick

    vm.refreshInterval = 10
    await nextTick()
    await vi.advanceTimersByTimeAsync(30000)
    expect(vm.reloadTick, '隐藏态下不得轮询').toBe(base)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(0)
    expect(vm.reloadTick, '恢复可见必须立刻补一次').toBe(base + 1)
    await vi.advanceTimersByTimeAsync(10000)
    expect(vm.reloadTick, '排期也必须真的恢复').toBe(base + 2)

    wrapper.unmount()
    vi.useRealTimers()
  })
})

describe('报告运行态列表竞态（b197）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hoisted.allowed = new Set(['report:dashboard:view'])
    hoisted.getDashboard.mockResolvedValue({ data: { layoutJson: { schemaVersion: 2, charts: [] } } })
    hoisted.confirm.mockResolvedValue('confirm')
    hoisted.designerDirty.value = false
  })

  it('列表在途时用户改选看板：过期列表不得清空新选择（否则画布空白）', async () => {
    // mount 发出的第 1 次 listDashboard 用可手动 resolve 的 Promise 挂住
    let resolveList!: (v: unknown) => void
    hoisted.listDashboard.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve
        })
    )
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)

    // 用户在列表在途时手动选了看板 8（不在随后到达的旧列表 [7] 里）
    vm.selectedId = 8
    await nextTick()

    // 旧列表返回，只含看板 7；过期响应若执行"选中项不在列表则清空"就会抹掉 8
    resolveList({ rows: [{ dashboardId: 7, dashboardName: '旧看板' }] })
    await flushPromises()

    expect(vm.selectedId, '用户新选的 8 不得被过期列表清空').toBe(8)
    expect(vm.dashboards.map((d) => d.dashboardId)).toEqual([7])
  })

  it('连点刷新：先发后到的旧列表/旧 finally 不得改写新结果与 loading', async () => {
    const resolvers: Array<(v: unknown) => void> = []
    hoisted.listDashboard.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve)
        })
    )
    const wrapper = mount(ViewPage, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(resolvers).toHaveLength(1) // mount → refreshAll#1

    // 手动再刷一次（refreshAll#2），此时 #1 仍在途
    const r2 = vm.refreshAll()
    await flushPromises()
    expect(resolvers).toHaveLength(2)

    // 新请求 #2 先回：[9]；旧请求 #1 后回：[7]
    resolvers[1]({ rows: [{ dashboardId: 9, dashboardName: '新看板' }] })
    await flushPromises()
    expect(vm.selectedId).toBe(9)
    expect(vm.dashboards.map((d) => d.dashboardId)).toEqual([9])

    resolvers[0]({ rows: [{ dashboardId: 7, dashboardName: '旧看板' }] })
    await flushPromises()
    await r2
    expect(vm.selectedId, '旧列表不得改写已落地的新选择').toBe(9)
    expect(vm.dashboards.map((d) => d.dashboardId)).toEqual([9])
    expect(vm.loading, '旧 finally 不得提前关掉新刷新的 loading').toBe(false)
  })
})
