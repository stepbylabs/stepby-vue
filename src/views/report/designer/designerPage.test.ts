/**
 * 报告设计器失败态与权限回归锁（b94）。
 *
 * 立的案：页面原先让 onMounted/watch 的 API 拒绝直接逸出（unhandledrejection），
 * 加载失败时画布/下拉静默为空；新增/保存/删除按钮全部挂在只读键
 * `report:dashboard:view` 下。本文件钉：
 * 1. 列表/数据集加载失败 ⇒ 两个错误条可见、页面不崩；
 * 2. 保存失败 ⇒ 不弹成功、saving 复位；
 * 3. 删除确认取消 ⇒ 不发请求、removing 复位（取消不得变成未处理拒绝）；
 * 4. 只有 view（无 edit/remove）时写处理器必须 no-op。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listDashboard: vi.fn(),
  getDashboard: vi.fn(),
  listDataset: vi.fn(),
  saveDashboard: vi.fn(),
  removeDashboard: vi.fn(),
  previewDataset: vi.fn(),
  confirm: vi.fn(),
  msgSuccess: vi.fn(),
  msgWarning: vi.fn(),
  allowed: new Set<string>(['report:dashboard:edit', 'report:dashboard:remove'])
}))

vi.mock('@/api/report', () => ({
  listDashboard: (...a: unknown[]) => hoisted.listDashboard(...a),
  getDashboard: (...a: unknown[]) => hoisted.getDashboard(...a),
  listDataset: (...a: unknown[]) => hoisted.listDataset(...a),
  saveDashboard: (...a: unknown[]) => hoisted.saveDashboard(...a),
  removeDashboard: (...a: unknown[]) => hoisted.removeDashboard(...a),
  previewDataset: (...a: unknown[]) => hoisted.previewDataset(...a)
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    confirm: (...a: unknown[]) => hoisted.confirm(...a),
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a),
    msgWarning: (...a: unknown[]) => hoisted.msgWarning(...a)
  }
}))

vi.mock('@/utils/permission', () => ({
  checkPermi: (keys: string[]) => keys.every((k) => hoisted.allowed.has(k))
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import Designer from './index.vue'

const stubs = {
  ChartCard: {
    template: '<div class="chart-card-stub"><slot name="tools" /></div>'
  },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-button': { emits: ['click'], template: '<button @click="$emit(\'click\')"><slot /></button>' },
  'el-divider': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-empty': { template: '<div class="empty-stub" />' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}<slot /></div>' },
  'el-drawer': { template: '<div><slot /></div>' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' }
}

const globalOptions = {
  stubs,
  directives: { hasPermi: {}, loading: {} }
}

interface DesignerVm {
  createForm: { dashboardCode: string; dashboardName: string }
  dashboardsError: boolean
  datasetsError: boolean
  dashboards: { dashboardId: number; dashboardName: string }[]
  datasets: { datasetId: number; datasetName: string }[]
  canEdit: boolean
  canRemove: boolean
  saving: boolean
  removing: boolean
  createOpen: boolean
  selectedId?: number
  selectedChartId?: string
  charts: unknown[]
  newChartDataset?: number
  loadDashboards: () => Promise<boolean>
  loadDatasets: () => Promise<boolean>
  requestSelect: (id?: number) => Promise<void>
  hasUnsavedChanges: () => boolean
  handleCreate: () => Promise<void>
  handleSave: () => Promise<void>
  handleRemove: () => Promise<void>
  handleAddChart: () => void
  editingParams: { name: string; type: string; required: boolean }[]
  missingRequiredParams: string[]
  setChartParam: (name: string, raw: string, type: string) => void
}

function vmOf(wrapper: ReturnType<typeof mount>): DesignerVm {
  return wrapper.vm as unknown as DesignerVm
}

describe('报告设计器（b94）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hoisted.allowed = new Set(['report:dashboard:edit', 'report:dashboard:remove'])
    hoisted.listDashboard.mockResolvedValue({ rows: [] })
    hoisted.listDataset.mockResolvedValue({ rows: [] })
    hoisted.getDashboard.mockResolvedValue({ data: { layoutJson: { schemaVersion: 2, charts: [] } } })
    hoisted.saveDashboard.mockResolvedValue({ data: { dashboardId: 1 } })
    hoisted.removeDashboard.mockResolvedValue({})
    hoisted.previewDataset.mockResolvedValue({ data: { columns: [] } })
    hoisted.confirm.mockResolvedValue('confirm')
  })

  it('列表/数据集加载失败时两个错误条可见，页面不崩', async () => {
    hoisted.listDashboard.mockRejectedValueOnce(new Error('list down'))
    hoisted.listDataset.mockRejectedValueOnce(new Error('datasets down'))
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(vm.dashboardsError).toBe(true)
    expect(vm.datasetsError).toBe(true)
    expect(wrapper.findAll('.alert-stub')).toHaveLength(2)
  })

  it('保存失败不弹成功，saving 复位', async () => {
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.selectedId = 1
    // 列表为空时 handleSave 会因找不到 current 提前返回；先让列表包含该看板
    hoisted.listDashboard.mockResolvedValueOnce({ rows: [{ dashboardId: 1, dashboardCode: 'b', dashboardName: 'B' }] })
    await vm.loadDashboards()
    vm.selectedId = 1
    hoisted.saveDashboard.mockRejectedValueOnce(new Error('save failed'))
    await vm.handleSave()
    expect(vm.saving).toBe(false)
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
  })

  it('删除确认取消 ⇒ 不发请求、removing 复位', async () => {
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.selectedId = 1
    hoisted.confirm.mockRejectedValueOnce('cancel')
    await vm.handleRemove()
    expect(hoisted.removeDashboard).not.toHaveBeenCalled()
    expect(vm.removing).toBe(false)
  })

  it('只有 view 权限时写处理器必须 no-op', async () => {
    hoisted.allowed = new Set(['report:dashboard:view'])
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    expect(vm.canEdit).toBe(false)
    expect(vm.canRemove).toBe(false)

    vm.newChartDataset = 1
    vm.handleAddChart()
    expect(vm.charts).toHaveLength(0)

    vm.selectedId = 1
    await vm.handleSave()
    expect(hoisted.saveDashboard).not.toHaveBeenCalled()

    await vm.handleCreate()
    expect(hoisted.saveDashboard).not.toHaveBeenCalled()
    expect(vm.createOpen).toBe(false)
  })

  // ==================== b113：未保存改动保护 ====================
  it('脏标记跟住落库：加卡片后为脏，保存成功后回落；加载失败不算脏', async () => {
    hoisted.listDashboard.mockResolvedValue({
      rows: [{ dashboardId: 1, dashboardCode: 'b', dashboardName: 'B' }]
    })
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)

    vm.selectedId = 1
    await flushPromises()
    expect(vm.hasUnsavedChanges(), '刚加载完不得算脏').toBe(false)

    vm.newChartDataset = 3
    vm.handleAddChart()
    await flushPromises()
    expect(vm.hasUnsavedChanges(), '加卡片必须算脏').toBe(true)

    await vm.handleSave()
    expect(hoisted.saveDashboard).toHaveBeenCalledTimes(1)
    expect(vm.hasUnsavedChanges(), '保存成功后必须回落').toBe(false)

    // 布局加载失败：屏上被清空，不得把"失败"冒充成"有未保存改动"（切大屏时的假警报）
    hoisted.getDashboard.mockRejectedValueOnce(new Error('layout down'))
    await vm.requestSelect(2)
    await flushPromises()
    expect(vm.selectedId).toBe(2)
    expect(vm.charts).toHaveLength(0)
    expect(vm.hasUnsavedChanges(), '加载失败不算脏').toBe(false)
  })

  it('切换大屏：脏了先确认，取消则不动；确认后才换', async () => {
    hoisted.listDashboard.mockResolvedValue({
      rows: [
        { dashboardId: 1, dashboardCode: 'b1', dashboardName: 'B1' },
        { dashboardId: 2, dashboardCode: 'b2', dashboardName: 'B2' }
      ]
    })
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.selectedId = 1
    await flushPromises()

    vm.newChartDataset = 3
    vm.handleAddChart()
    await flushPromises()
    expect(vm.hasUnsavedChanges()).toBe(true)

    hoisted.confirm.mockRejectedValueOnce('cancel')
    await vm.requestSelect(2)
    expect(hoisted.confirm).toHaveBeenCalledTimes(1)
    expect(vm.selectedId, '取消后必须停在大屏 1').toBe(1)
    expect(hoisted.getDashboard).not.toHaveBeenCalledWith(2)

    hoisted.confirm.mockResolvedValueOnce('confirm')
    await vm.requestSelect(2)
    await flushPromises()
    expect(vm.selectedId).toBe(2)
  })

  it('新建大屏：脏了先确认，取消则不得创建（否则当前画布的改动静默丢失）', async () => {
    hoisted.listDashboard.mockResolvedValue({
      rows: [{ dashboardId: 1, dashboardCode: 'b1', dashboardName: 'B1' }]
    })
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.selectedId = 1
    await flushPromises()
    vm.newChartDataset = 3
    vm.handleAddChart()
    await flushPromises()

    vm.createOpen = true
    vm.createForm = { dashboardCode: 'new_board', dashboardName: '新大屏' }
    hoisted.confirm.mockRejectedValueOnce('cancel')
    await vm.handleCreate()
    expect(hoisted.saveDashboard, '取消后不得创建大屏').not.toHaveBeenCalled()

    hoisted.confirm.mockResolvedValueOnce('confirm')
    await vm.handleCreate()
    expect(hoisted.saveDashboard).toHaveBeenCalledTimes(1)
  })

  it('参数化数据集：列探测带图表参数、改参数按 schema 归型并重探（b224）', async () => {
    hoisted.listDashboard.mockResolvedValue({
      rows: [{ dashboardId: 1, dashboardCode: 'b', dashboardName: 'B' }]
    })
    hoisted.listDataset.mockResolvedValue({
      rows: [
        {
          datasetId: 7,
          datasetName: '参数化',
          paramsSchema: [
            { name: 'days', type: 'number', required: true },
            { name: '__scope_tid', type: 'string', required: true }
          ]
        }
      ]
    })
    hoisted.getDashboard.mockResolvedValue({
      data: {
        layoutJson: {
          schemaVersion: 2,
          charts: [{ chartId: 'c1', chartType: 'bar', datasetId: 7, title: 'T', span: 12, params: { days: 7 } }]
        }
      }
    })
    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)
    vm.selectedId = 1
    await flushPromises()
    vm.selectedChartId = 'c1'
    await flushPromises()

    // 选中卡片 ⇒ 列探测必须带上它自己的参数（恒传 {} 时后端 400，字段下拉永远为空）
    expect(hoisted.previewDataset).toHaveBeenCalledWith(expect.objectContaining({ datasetId: 7, params: { days: 7 } }))
    // 参数区只展示业务参数：服务端保留参数不渲染（传了也会被覆盖）
    expect(vm.editingParams.map((p: { name: string }) => p.name)).toEqual(['days'])

    // 改参数：number 归型 + 重新探测
    vm.setChartParam('days', '30', 'number')
    await flushPromises()
    const charts = vm.charts as { params?: Record<string, unknown> }[]
    expect(charts[0].params).toEqual({ days: 30 })
    expect(hoisted.previewDataset).toHaveBeenLastCalledWith({ datasetId: 7, params: { days: 30 } })

    // 清空即删除该键；必填缺失要能提前提示（保存时后端同样会拦）
    vm.setChartParam('days', '', 'number')
    await flushPromises()
    expect(charts[0].params).toBeUndefined()
    expect(vm.missingRequiredParams).toEqual(['days'])
  })

  it('并发重载：旧列表/数据集迟到失败不覆盖新成功，旧布局不覆盖新布局（b611）', async () => {
    let resolveOldDashboards: (v: unknown) => void = () => {}
    let rejectOldDatasets: (e: unknown) => void = () => {}
    hoisted.listDashboard.mockImplementationOnce(() => new Promise((resolve) => (resolveOldDashboards = resolve)))
    hoisted.listDataset.mockImplementationOnce(() => new Promise((_, reject) => (rejectOldDatasets = reject)))
    hoisted.listDashboard.mockResolvedValueOnce({
      rows: [{ dashboardId: 2, dashboardCode: 'b', dashboardName: '新列表' }]
    })

    const wrapper = mount(Designer, { global: globalOptions })
    await flushPromises()
    const vm = vmOf(wrapper)

    hoisted.listDataset.mockResolvedValueOnce({
      rows: [{ datasetId: 9, datasetName: '新数据集' }]
    })
    await Promise.all([vm.loadDashboards(), vm.loadDatasets()])
    expect(vm.dashboards.map((d) => d.dashboardName)).toEqual(['新列表'])
    expect(vm.datasets.map((d) => d.datasetName)).toEqual(['新数据集'])

    // 第一轮迟到：晚到的旧列表/失败的数据集请求都不得写回错误或旧行集
    resolveOldDashboards({ rows: [{ dashboardId: 1, dashboardCode: 'a', dashboardName: '旧列表' }] })
    rejectOldDatasets(new Error('old dataset failed'))
    await flushPromises()
    expect(vm.dashboardsError).toBe(false)
    expect(vm.datasetsError).toBe(false)
    expect(vm.dashboards.map((d) => d.dashboardName)).toEqual(['新列表'])
    expect(vm.datasets.map((d) => d.datasetName)).toEqual(['新数据集'])

    // 同一大屏连点重试/快速切换：旧布局迟到不得覆盖新画布，也不得提前关掉新轮 loading
    let resolveOldLayout: (v: unknown) => void = () => {}
    hoisted.getDashboard.mockImplementationOnce(() => new Promise((resolve) => (resolveOldLayout = resolve)))
    vm.selectedId = 1
    await flushPromises()
    hoisted.getDashboard.mockResolvedValueOnce({
      data: {
        layoutJson: {
          schemaVersion: 2,
          charts: [{ chartId: 'new', chartType: 'bar', datasetId: 9, title: '新图', span: 12 }]
        }
      }
    })
    vm.selectedId = 2
    await flushPromises()
    expect((vm.charts[0] as { chartId: string }).chartId).toBe('new')

    resolveOldLayout({
      data: {
        layoutJson: {
          schemaVersion: 2,
          charts: [{ chartId: 'old', chartType: 'bar', datasetId: 9, title: '旧图', span: 12 }]
        }
      }
    })
    await flushPromises()
    expect((vm.charts[0] as { chartId: string }).chartId).toBe('new')
    expect((wrapper.vm as unknown as { loadingLayout: boolean }).loadingLayout).toBe(false)
    wrapper.unmount()
  })
})
