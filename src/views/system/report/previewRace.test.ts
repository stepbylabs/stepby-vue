/**
 * 报表快照预览的取数竞态（b477）。
 *
 * 立的案（与 report/dataset 的 b476 previewGuard 同族，但本页此前漏了）：
 * `loadPreview` 是"点行 → 发请求 → 写 snapshot/previewError/loading"的取数，
 * 没有任何作废机制。慢网下先点报表 A 再点报表 B，A 的响应后到时会把 A 的快照
 * 写进 B 的预览框——用户拿 B 的报表名核对 A 的数据，且标题、生成时间全是 A 的。
 *
 * 三条判据：
 * 1. 旧响应晚到不得写快照（负控）；
 * 2. 新响应正常落地（正控，守卫不是"全丢"）；
 * 3. 旧响应不得关掉新请求的 loading（finally 判票，同族另一半）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  previewReport: vi.fn()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})
vi.mock('@/utils/dict', () => ({ useDict: () => ({ sys_normal_disable: { value: [] } }) }))
vi.mock('@/composables/useMobileFilter', () => ({
  useMobileFilter: () => ({ isMobileFilter: { value: false } })
}))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: vi.fn(), msgError: vi.fn(), msgWarning: vi.fn(), msgInfo: vi.fn() }
}))
vi.mock('@/api/system/report', () => ({
  listReport: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
  getReport: vi.fn(),
  delReport: vi.fn(),
  addReport: vi.fn(),
  updateReport: vi.fn(),
  changeReportStatus: vi.fn(),
  previewReport: (...a: unknown[]) => hoisted.previewReport(...a)
}))
vi.mock('@/composables/useCrudTable', async () => {
  const { ref } = await import('vue')
  return {
    useCrudTable: () => ({
      dataList: ref([]),
      open: ref(false),
      loading: ref(false),
      submitLoading: ref(false),
      showSearch: ref(true),
      single: ref(true),
      multiple: ref(false),
      total: ref(0),
      title: ref(''),
      getList: vi.fn(),
      loadError: ref(false),
      retryLoad: vi.fn(),
      beforeDialogClose: vi.fn(),
      cancel: vi.fn(),
      handleQuery: vi.fn(),
      resetQuery: vi.fn(),
      handleSelectionChange: vi.fn(),
      handleAdd: vi.fn(),
      handleUpdate: vi.fn(),
      submitForm: vi.fn(),
      handleDelete: vi.fn(),
      handleExport: vi.fn(),
      handleSortChange: vi.fn()
    })
  }
})

import Index from './index.vue'

const stubs = {
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-switch': { template: '<button />' },
  'el-button': { template: '<button><slot /></button>' },
  'el-pagination': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-descriptions': { template: '<div><slot /></div>' },
  'el-descriptions-item': { template: '<div><slot /></div>' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-empty': { template: '<div />' },
  'list-empty': { template: '<div />' },
  'right-toolbar': { template: '<div />' },
  'sub-report-section': { template: '<div />' },
  'dict-tag': { template: '<span />' }
}

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

type Vm = {
  handlePreview: (row: { reportId: number; reportName: string }) => void
  snapshot: { reportName?: string } | null
  previewLoading: boolean
  previewError: boolean
}

function mountPage() {
  const w = shallowMount(Index, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
  return { w, vm: w.vm as unknown as Vm }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('报表快照预览的取数竞态（b477）', () => {
  it('先 A 后 B：A 的迟到响应不得覆盖 B 的快照', async () => {
    const slowA = deferred<{ data: { reportName: string } }>()
    const fastB = deferred<{ data: { reportName: string } }>()
    hoisted.previewReport.mockImplementation((id: number) => (id === 1 ? slowA.promise : fastB.promise))

    const { vm } = mountPage()
    vm.handlePreview({ reportId: 1, reportName: 'A' })
    vm.handlePreview({ reportId: 2, reportName: 'B' })
    await flushPromises()
    expect(hoisted.previewReport).toHaveBeenCalledTimes(2)

    // 新请求先回：正常落地（正控）
    fastB.resolve({ data: { reportName: 'B' } })
    await flushPromises()
    expect(vm.snapshot?.reportName, '新响应的快照必须落地').toBe('B')
    expect(vm.previewLoading, '新请求落地后 loading 必须关闭').toBe(false)

    // 旧请求后回：不得覆盖 B
    slowA.resolve({ data: { reportName: 'A' } })
    await flushPromises()
    expect(vm.snapshot?.reportName, '过期的 A 快照不得覆盖 B').toBe('B')
  })

  it('旧响应不得关掉新请求的 loading，也不得写入失败态', async () => {
    const slowA = deferred<{ data: { reportName: string } }>()
    const fastB = deferred<{ data: { reportName: string } }>()
    hoisted.previewReport.mockImplementation((id: number) => (id === 1 ? slowA.promise : fastB.promise))

    const { vm } = mountPage()
    vm.handlePreview({ reportId: 1, reportName: 'A' })
    vm.handlePreview({ reportId: 2, reportName: 'B' })
    await flushPromises()
    expect(vm.previewLoading, '新请求在飞时 loading 为真').toBe(true)

    slowA.resolve({ data: { reportName: 'A' } })
    await flushPromises()
    expect(vm.previewLoading, '旧请求的 finally 不得关闭新请求的 loading').toBe(true)
    expect(vm.previewError, '旧请求不得把新请求标成失败').toBe(false)

    fastB.resolve({ data: { reportName: 'B' } })
    await flushPromises()
    expect(vm.previewLoading).toBe(false)
    expect(vm.snapshot?.reportName).toBe('B')
  })
})
