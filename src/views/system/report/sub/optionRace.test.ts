/**
 * 订阅表单「报表候选补齐」的身份竞态（b224 解 b211 挂账）。
 *
 * 立的案：`ensureReportOption` 先 `await searchReports('')`，再 `await getReport(id)`，
 * 然后把结果**插到候选头**。快速关开对话框（先 A 后 B）时有两条在飞：
 * 先发的 `getReport(A)` 后到时会把 A 的报表插进 B 的候选——下拉标签指向另一份报表，
 * 用户按"看着的名字"提交，存的却是 B。
 *
 * 判据：① 旧响应晚到不得插进候选；② 新响应正常落地（正控，守卫不是"全丢"）；
 * ③ 单次打开且报表不在首页时仍能补齐标签（原能力不被竞态修复砍掉）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listReport: vi.fn(),
  getReport: vi.fn()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})
vi.mock('@/utils/dict', () => ({ useDict: () => ({ sys_normal_disable: { value: [] } }) }))
vi.mock('@/composables/useMobileFilter', () => ({
  useMobileFilter: () => ({ isMobileFilter: { value: false } })
}))
vi.mock('@/composables/useRowActionGuard', () => ({
  useRowActionGuard: () => ({ guarded: (fn: unknown) => fn })
}))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: vi.fn(), msgError: vi.fn(), msgWarning: vi.fn(), msgInfo: vi.fn() }
}))
vi.mock('@/api/system/report', () => ({
  listSub: vi.fn(),
  getSub: vi.fn(),
  getReport: (...a: unknown[]) => hoisted.getReport(...a),
  delSub: vi.fn(),
  addSub: vi.fn(),
  updateSub: vi.fn(),
  changeSubStatus: vi.fn(),
  runSub: vi.fn(),
  listReport: (...a: unknown[]) => hoisted.listReport(...a)
}))
// 只保留"打开对话框 + 表单"这条线：form 必须是页面自己那个 reactive 对象，
// 这样 ensureReportOption 读到的 reportId 与真实组件一致
vi.mock('@/composables/useCrudTable', async () => {
  const { ref } = await import('vue')
  type FormLike = { reportId?: number }
  return {
    // 每次调用一份 open：模块级会让第二个 mount 复用"已打开"的 open，watcher 不再触发
    useCrudTable: (opts: { form: { value: FormLike } }) => {
      // 页面传进来的是 `toRefs(data).form`（Ref），必须写 `.value` 才落在真表单上
      const formRef = opts.form
      const open = ref(false)
      return {
        dataList: ref([]),
        open,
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
        handleAdd: () => {
          formRef.value.reportId = undefined
          open.value = true
        },
        handleUpdate: (row: { reportId: number }) => {
          formRef.value.reportId = row.reportId
          open.value = true
        },
        submitForm: vi.fn(),
        handleDelete: vi.fn()
      }
    }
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
  'el-checkbox-group': { template: '<div><slot /></div>' },
  'el-checkbox': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-pagination': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'list-empty': { template: '<div />' },
  'right-toolbar': { template: '<div />' },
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
  reportOptions: { reportId: number; reportName?: string }[]
  handleUpdate: (row: { reportId: number }) => void
  handleAdd: () => void
}

function mountPage() {
  const w = shallowMount(Index, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
  // `setupState` 是 proxyRefs 代理：写布尔会回写到 open 的 ref.value
  const state = (w.vm.$ as unknown as { setupState: { open: boolean } }).setupState
  return { w, state }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listReport.mockResolvedValue({ rows: [], total: 0 })
})

describe('订阅表单：报表候选补齐的竞态（b211 挂账）', () => {
  it('先 A 后 B：A 的详情晚到不得插进 B 的候选', async () => {
    const slowA = deferred<{ data: { reportId: number; reportName: string } }>()
    const fastB = deferred<{ data: { reportId: number; reportName: string } }>()
    hoisted.getReport.mockImplementation((id: number) => (id === 1 ? slowA.promise : fastB.promise))

    const { w, state } = mountPage()
    const vm = w.vm as unknown as Vm

    vm.handleUpdate({ reportId: 1 })
    await flushPromises()
    // 关掉再打开另一条：这才是"快速关开"的真实形态（open 不变时 watcher 不会触发）
    state.open = false
    await flushPromises()
    vm.handleUpdate({ reportId: 2 })
    await flushPromises()
    expect(hoisted.getReport).toHaveBeenCalledTimes(2)

    // 新请求先回：正常落地（正控）
    fastB.resolve({ data: { reportId: 2, reportName: 'B' } })
    await flushPromises()
    expect(vm.reportOptions.map((o) => o.reportId)).toEqual([2])

    // 旧请求后回：不得插进候选，更不得清掉 B
    slowA.resolve({ data: { reportId: 1, reportName: 'A' } })
    await flushPromises()
    expect(
      vm.reportOptions.map((o) => o.reportId),
      '过期的 getReport 结果不得插进当前候选（否则下拉标签指向另一份报表）'
    ).toEqual([2])
  })

  it('单次打开且报表不在首页时仍补齐标签（原能力保留）', async () => {
    hoisted.getReport.mockResolvedValue({ data: { reportId: 9, reportName: '九号' } })
    const { w } = mountPage()
    const vm = w.vm as unknown as Vm
    vm.handleUpdate({ reportId: 9 })
    await flushPromises()
    expect(vm.reportOptions.map((o) => o.reportId)).toEqual([9])
  })

  it('关闭对话框让在飞请求失去写权', async () => {
    const slow = deferred<{ data: { reportId: number } }>()
    hoisted.getReport.mockReturnValue(slow.promise)
    const { w, state } = mountPage()
    const vm = w.vm as unknown as Vm
    vm.handleUpdate({ reportId: 5 })
    await flushPromises()
    // 关掉再打开另一条：前一条的在飞结果不得落进新候选
    state.open = false
    await flushPromises()
    vm.handleUpdate({ reportId: 6 })
    await flushPromises()
    slow.resolve({ data: { reportId: 5 } })
    await flushPromises()
    expect(vm.reportOptions.some((o) => o.reportId === 5)).toBe(false)
  })
})
