/**
 * operlog 归档锚点列表 loadArchiveList 的「后发先回」竞态回归锁。
 *
 * 立的案：归档弹窗内快速翻页时，先发的旧响应后到会覆盖新页的 archiveRows/archiveTotal，
 * 而且旧响应的 `.then` 还会把 archiveVisible 重新置 true（即便用户已关框）。本文件用
 * 可手动 resolve 的 Promise 模拟"旧响应晚于新响应到达"，断言最终 state 是最新那次
 * 请求的数据，且旧响应不得重新打开弹窗。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const hoisted = vi.hoisted(() => ({
  listArchiveAnchors: vi.fn(),
  getComplianceReport: vi.fn(),
  list: vi.fn()
}))

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => ({ query: {}, params: {}, fullPath: '/monitor/operlog' }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
  }
})
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})
vi.mock('@/utils/dict', () => ({
  useDict: () => ({ sys_oper_type: ref([]), sys_common_status: ref([]) })
}))
vi.mock('@/composables/useAutoRefresh', () => ({ useAutoRefresh: vi.fn() }))
vi.mock('@/composables/useMobileFilter', () => ({ useMobileFilter: () => ({ isMobile: ref(false) }) }))
vi.mock('@/composables/useColumnPreferences', () => ({
  useColumnPreferences: () => ({ saved: () => [], save: vi.fn() })
}))
vi.mock('@/composables/useTableColumns', () => ({
  useTableColumns: () => ({ visibleKeys: ref([]), toggle: vi.fn(), bindLabels: vi.fn() })
}))
vi.mock('@/composables/useSortArrow', () => ({ useSortArrow: () => ref(undefined) }))
vi.mock('@/composables/useCrudTable', () => ({
  resetQueryDefaults: vi.fn(),
  useCrudTable: () => ({
    dataList: ref([]),
    loading: ref(false),
    showSearch: ref(true),
    multiple: ref(false),
    total: ref(0),
    getList: vi.fn(),
    loadError: ref(false),
    retryLoad: vi.fn(),
    handleQuery: vi.fn(),
    handleSelectionChange: vi.fn(),
    handleDelete: vi.fn()
  })
}))
vi.mock('@/api/monitor/operlog', () => ({
  list: (...a: unknown[]) => hoisted.list(...a),
  delOperlog: vi.fn(),
  cleanOperlog: vi.fn(),
  verifyChain: vi.fn(),
  getComplianceReport: (...a: unknown[]) => hoisted.getComplianceReport(...a),
  listArchiveAnchors: (...a: unknown[]) => hoisted.listArchiveAnchors(...a),
  downloadArchiveFile: vi.fn()
}))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: vi.fn(), msgError: vi.fn(), msgWarning: vi.fn(), msgInfo: vi.fn() }
}))
vi.mock('@/utils/request', () => ({ download: vi.fn() }))
vi.mock('@/utils/saveHttpBlob', () => ({ saveHttpBlob: vi.fn() }))
vi.mock('@/utils/stepby', () => ({ addDateRange: (p: unknown) => p }))
vi.mock('@/utils/operModuleTitle', () => ({ formatModuleTitle: (x: unknown) => x }))
vi.mock('@/utils/sortDirection', () => ({ applySortChange: vi.fn(), normalizeSortOrder: vi.fn() }))

import Operlog from './index.vue'
import { saveHttpBlob } from '@/utils/saveHttpBlob'
import { downloadArchiveFile } from '@/api/monitor/operlog'

const stubs = {
  // 不渲染默认 slot：归档列里有 `#default="{ row }"` 作用域插槽，透传会用 undefined 解构报错
  'el-table': {
    props: ['data'],
    template: '<div class="archive-table-stub" data-test="archive-rows">{{ JSON.stringify(data) }}</div>'
  },
  'el-table-column': { template: '<div />' },
  'el-pagination': { template: '<div class="pagination-stub" />' },
  'el-dialog': { template: '<div class="dialog-stub"><slot /><slot name="footer" /></div>', props: ['modelValue'] }
}

type Deferred<T = unknown> = { resolve: (v: T) => void }

function mountPage() {
  return shallowMount(Operlog, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.list.mockReset().mockResolvedValue({ rows: [], total: 0 })
  hoisted.listArchiveAnchors.mockReset()
  hoisted.getComplianceReport.mockReset()
})

describe('operlog 归档列表竞态（后发先回）', () => {
  it('旧页归档响应晚于新页到达：表格最终只渲染最新那次翻页的数据', async () => {
    const pending: Array<Deferred<{ rows: unknown[]; total: number }>> = []
    hoisted.listArchiveAnchors.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push({ resolve })
        })
    )

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      archivePage: number
      loadArchiveList: () => void
      archiveVisible: boolean
      archiveRows: Array<{ anchorId: number }>
    }
    expect(pending).toHaveLength(0)

    // 弹窗内快速连翻：先第 1 页（旧请求），再第 2 页（新请求）
    vm.archivePage = 1
    vm.loadArchiveList()
    vm.archivePage = 2
    vm.loadArchiveList()
    await flushPromises()
    expect(pending).toHaveLength(2)

    // 新请求（page=2）先返回
    pending[1].resolve({ rows: [{ anchorId: 200 }], total: 20 })
    await flushPromises()
    // 旧请求（page=1）后返回——当前无守卫实现会在这里把 archiveRows 改回旧数据
    pending[0].resolve({ rows: [{ anchorId: 100 }], total: 20 })
    await flushPromises()

    expect(vm.archiveRows.map((r) => r.anchorId)).toEqual([200])
  })

  it('旧响应晚到不得重新打开用户已关闭的归档弹窗', async () => {
    const pending: Array<Deferred<{ rows: unknown[]; total: number }>> = []
    hoisted.listArchiveAnchors.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push({ resolve })
        })
    )

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      archivePage: number
      archiveVisible: boolean
      loadArchiveList: () => void
    }

    // 先发旧请求（ticket A），再发新请求（ticket B）——A 立即作废
    vm.archivePage = 1
    vm.loadArchiveList()
    vm.archivePage = 2
    vm.loadArchiveList()
    await flushPromises()

    // 新请求先到：弹窗打开
    pending[1].resolve({ rows: [{ anchorId: 2 }], total: 20 })
    await flushPromises()
    expect(vm.archiveVisible).toBe(true)

    // 用户关闭弹窗
    vm.archiveVisible = false

    // 旧请求（ticket A）此时才到——无守卫实现会在 .then 里把 archiveVisible 重新置 true
    pending[0].resolve({ rows: [{ anchorId: 1 }], total: 20 })
    await flushPromises()
    expect(vm.archiveVisible).toBe(false)
  })

  it('正控：单次归档取数成功后正常渲染该页数据并打开弹窗', async () => {
    hoisted.listArchiveAnchors.mockResolvedValue({ rows: [{ anchorId: 999 }], total: 1 })

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      loadArchiveList: () => void
      archiveVisible: boolean
      archiveRows: Array<{ anchorId: number }>
    }
    vm.loadArchiveList()
    await flushPromises()

    expect(vm.archiveRows.map((r) => r.anchorId)).toEqual([999])
    expect(vm.archiveVisible).toBe(true)
  })

  it('归档下载把服务端 Blob 交给 saveHttpBlob，文件名由锚点区间构成（b493）', async () => {
    const blob = new Blob(['{"operId":1}\n'], { type: 'application/octet-stream' })
    vi.mocked(downloadArchiveFile).mockResolvedValue(blob)
    vi.mocked(saveHttpBlob).mockResolvedValue(true)

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      downloadArchive: (row: { anchorId: number; firstOperId: number; lastOperId: number }) => Promise<void>
    }

    await vm.downloadArchive({ anchorId: 7, firstOperId: 1, lastOperId: 9 })

    expect(downloadArchiveFile).toHaveBeenCalledWith(7)
    expect(saveHttpBlob).toHaveBeenCalledWith(blob, 'anchor_1_9.jsonl')
  })

  it('b608：同一归档锚点同拍双击只下载一次并保持行级 loading，结束后释放', async () => {
    const blob = new Blob(['jsonl'])
    let finishDownload!: (v: Blob) => void
    vi.mocked(downloadArchiveFile).mockReturnValue(new Promise<Blob>((resolve) => (finishDownload = resolve)))
    vi.mocked(saveHttpBlob).mockResolvedValue(true)

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      downloadArchive: (row: { anchorId: number; firstOperId: number; lastOperId: number }) => Promise<void>
      archiveDownloadingIds: number[]
    }
    const row = { anchorId: 7, firstOperId: 1, lastOperId: 9 }
    const first = vm.downloadArchive(row)
    const second = vm.downloadArchive(row)
    await flushPromises()

    expect(downloadArchiveFile).toHaveBeenCalledTimes(1)
    expect(vm.archiveDownloadingIds).toContain(7)

    finishDownload(blob)
    await Promise.all([first, second])
    await flushPromises()
    expect(saveHttpBlob).toHaveBeenCalledTimes(1)
    expect(vm.archiveDownloadingIds).not.toContain(7)
  })

  it('b608：归档下载失败时释放占键，不向外抛错', async () => {
    vi.mocked(downloadArchiveFile).mockRejectedValueOnce(new Error('archive failed'))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      downloadArchive: (row: { anchorId: number; firstOperId: number; lastOperId: number }) => Promise<void>
      archiveDownloadingIds: number[]
    }
    const row = { anchorId: 8, firstOperId: 2, lastOperId: 3 }
    await expect(vm.downloadArchive(row)).resolves.toBeUndefined()
    expect(vm.archiveDownloadingIds).not.toContain(8)
  })
})

function report(tag: string) {
  return {
    data: {
      summary: { total: 1, success: 1, fail: 0 },
      anomalies: [],
      generatedAt: tag,
      periodFrom: '2026-11-18T00:00:00Z',
      periodTo: '2026-12-18T00:00:00Z'
    }
  }
}

describe('b612 operlog 合规报告弹窗刷新/打开语义', () => {
  type Vm = {
    complianceVisible: boolean
    complianceLoading: boolean
    complianceReport: { generatedAt: string } | null
    handleComplianceReport: () => void
    refreshComplianceReport: () => void
  }

  it('工具栏连点只发一轮，成功后打开弹窗并复位 loading', async () => {
    let resolve!: (v: unknown) => void
    hoisted.getComplianceReport.mockReturnValue(new Promise((r) => (resolve = r)))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    vm.handleComplianceReport()
    vm.handleComplianceReport()
    await flushPromises()
    expect(hoisted.getComplianceReport).toHaveBeenCalledTimes(1)
    expect(vm.complianceLoading).toBe(true)
    expect(vm.complianceVisible).toBe(false)

    resolve(report('b612-first'))
    await flushPromises()
    expect(vm.complianceLoading).toBe(false)
    expect(vm.complianceVisible).toBe(true)
    expect(vm.complianceReport?.generatedAt).toBe('b612-first')
    wrapper.unmount()
  })

  it('弹窗内刷新期间关闭弹窗：迟到响应更新报告但不得重开弹窗', async () => {
    let resolveRefresh!: (v: unknown) => void
    hoisted.getComplianceReport
      .mockResolvedValueOnce(report('b612-open'))
      .mockReturnValueOnce(new Promise((r) => (resolveRefresh = r)))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    vm.handleComplianceReport()
    await flushPromises()
    expect(vm.complianceVisible).toBe(true)

    vm.refreshComplianceReport()
    vm.refreshComplianceReport()
    await flushPromises()
    expect(hoisted.getComplianceReport).toHaveBeenCalledTimes(2)
    expect(vm.complianceLoading).toBe(true)

    // 用户关闭弹窗后刷新响应才到达
    vm.complianceVisible = false
    resolveRefresh(report('b612-refreshed'))
    await flushPromises()
    expect(vm.complianceLoading).toBe(false)
    expect(vm.complianceVisible).toBe(false)
    expect(vm.complianceReport?.generatedAt).toBe('b612-refreshed')
    wrapper.unmount()
  })

  it('后台刷新在途时点工具栏：只复用当前轮，成功后补开弹窗', async () => {
    let resolveRefresh!: (v: unknown) => void
    hoisted.getComplianceReport.mockReturnValue(new Promise((r) => (resolveRefresh = r)))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    vm.refreshComplianceReport()
    vm.handleComplianceReport()
    await flushPromises()
    expect(hoisted.getComplianceReport).toHaveBeenCalledTimes(1)

    resolveRefresh(report('b612-pending-open'))
    await flushPromises()
    expect(vm.complianceVisible).toBe(true)
    expect(vm.complianceReport?.generatedAt).toBe('b612-pending-open')
    wrapper.unmount()
  })

  it('打开请求失败：不打开弹窗、loading 复位、再次点击可重新请求', async () => {
    hoisted.getComplianceReport.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    vm.handleComplianceReport()
    await flushPromises()
    expect(vm.complianceVisible).toBe(false)
    expect(vm.complianceLoading).toBe(false)

    hoisted.getComplianceReport.mockResolvedValueOnce(report('b612-retry'))
    vm.handleComplianceReport()
    await flushPromises()
    expect(hoisted.getComplianceReport).toHaveBeenCalledTimes(2)
    expect(vm.complianceVisible).toBe(true)
    expect(vm.complianceReport?.generatedAt).toBe('b612-retry')
    wrapper.unmount()
  })
})
