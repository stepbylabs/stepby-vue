/**
 * 任务页「查看录制」引用解析：同步单飞闸 + 存活守卫（b609）。
 *
 * 立的案：按钮 `:loading="refLoadingId === row.taskId"` 是表达式型绑定，
 * 旧按钮闸只认裸标识符；`handleViewRecording` 直接 `refLoadingId.value = row.taskId`
 * 后 await，同拍双击/连点两行会发两次 GET 且旧响应可把用户带到错行；
 * 离页后迟到的响应还会 `router.push` 把用户强行拉回录制页。
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listTask: vi.fn(),
  delTask: vi.fn(),
  getTaskReplayRef: vi.fn(),
  cancelTask: vi.fn(),
  retryTask: vi.fn(),
  asyncExport: vi.fn(),
  asyncImportReport: vi.fn(),
  push: vi.fn(),
  confirm: vi.fn(),
  msgSuccess: vi.fn()
}))

vi.mock('@/api/system/task', () => ({
  listTask: (...a: unknown[]) => hoisted.listTask(...a),
  delTask: (...a: unknown[]) => hoisted.delTask(...a),
  getTaskReplayRef: (...a: unknown[]) => hoisted.getTaskReplayRef(...a),
  cancelTask: (...a: unknown[]) => hoisted.cancelTask(...a),
  retryTask: (...a: unknown[]) => hoisted.retryTask(...a)
}))
vi.mock('@/plugins/modal', () => ({
  default: {
    confirm: (...a: unknown[]) => hoisted.confirm(...a),
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a)
  }
}))
vi.mock('@/plugins/download', () => ({
  default: {
    asyncExport: (...a: unknown[]) => hoisted.asyncExport(...a),
    asyncImportReport: (...a: unknown[]) => hoisted.asyncImportReport(...a)
  }
}))
vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    userPrefs: { tableColumns: {} },
    updateUserPrefs: vi.fn()
  })
}))
vi.mock('@/store/modules/user', () => ({
  default: () => ({
    id: 1,
    roles: ['admin'],
    permissions: ['*:*:*']
  })
}))
vi.mock('@/composables/useVisiblePolling', () => ({
  useVisiblePolling: () => ({ start: vi.fn(), stop: vi.fn() })
}))
vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push: (...a: unknown[]) => hoisted.push(...a) }),
    useRoute: () => ({ query: {}, path: '/system/task' })
  }
})
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (k: string) => k, locale: { value: 'zh-CN' } })
  }
})

import TaskPage from './index.vue'

const passthrough = { template: '<div><slot /></div>' }

function mountPage() {
  return mount(TaskPage, {
    shallow: true,
    global: {
      directives: { hasPermi: {}, loading: {} },
      stubs: {
        'el-form': passthrough,
        'el-form-item': passthrough,
        'el-row': passthrough,
        'el-col': passthrough,
        'el-input': passthrough,
        'el-select': passthrough,
        'el-option': { template: '<div />' },
        'el-date-picker': { template: '<div />' },
        'el-table': passthrough,
        'el-table-column': { template: '<div />' },
        'el-tag': passthrough,
        'el-button': passthrough,
        'el-progress': passthrough,
        'list-empty': passthrough,
        'right-toolbar': passthrough,
        pagination: { template: '<div />' }
      }
    }
  })
}

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

type Vm = {
  handleViewRecording: (row: { taskId: number }) => Promise<void>
  refLoadingId: number | null
  handleDownloadExport: (row: { taskId: number; taskName?: string }) => Promise<void>
  exportDownloadingId: number | null
  handleDownloadImportReport: (row: { taskId: number; taskName?: string }) => Promise<void>
  importReportDownloadingId: number | null
  handleCancelTask: (row: { taskId: number; taskType: string; status: string; taskName?: string }) => Promise<void>
  handleRetryTask: (row: { taskId: number; taskType: string; status: string; taskName?: string }) => Promise<void>
  taskActionId: number | null
  taskActionKind: string | null
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listTask.mockResolvedValue({ rows: [], total: 0 })
})

describe('task 查看录制引用解析（b609）', () => {
  it('在途双击与连点不同行只发一次请求；响应后跳转到对应录制且复位 loading', async () => {
    const pending = deferred<{ data: { recordingId: number } }>()
    hoisted.getTaskReplayRef.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    void vm.handleViewRecording({ taskId: 11 })
    void vm.handleViewRecording({ taskId: 11 })
    void vm.handleViewRecording({ taskId: 12 })
    expect(hoisted.getTaskReplayRef).toHaveBeenCalledTimes(1)
    expect(hoisted.getTaskReplayRef).toHaveBeenCalledWith(11)
    expect(vm.refLoadingId).toBe(11)

    pending.resolve({ data: { recordingId: 88 } })
    await flushPromises()
    expect(hoisted.push).toHaveBeenCalledTimes(1)
    expect(hoisted.push).toHaveBeenCalledWith({
      path: '/tool/recording',
      query: { recordingId: '88' }
    })
    expect(vm.refLoadingId).toBeNull()
  })

  it('请求失败复位闸允许再试；组件卸载后迟到的响应不得再导航', async () => {
    const failed = deferred<{ data: { recordingId: number } }>()
    const late = deferred<{ data: { recordingId: number } }>()
    hoisted.getTaskReplayRef.mockReturnValueOnce(failed.promise).mockReturnValueOnce(late.promise)
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    void vm.handleViewRecording({ taskId: 21 })
    failed.reject(new Error('404'))
    await flushPromises()
    expect(vm.refLoadingId).toBeNull()

    void vm.handleViewRecording({ taskId: 22 })
    expect(vm.refLoadingId).toBe(22)
    wrapper.unmount()
    late.resolve({ data: { recordingId: 99 } })
    await flushPromises()
    expect(hoisted.push).not.toHaveBeenCalled()
  })

  // b632：异步大导出产物下载——同步单飞闸防同拍双击；fallback 名带任务名与 taskId，
  // 下载通道返回（无论成功失败）后必须复位闸，否则按钮永久转圈且无法重试。
  it('异步导出下载：在途双击只发一次，完成后复位下载闸', async () => {
    const pending = deferred<boolean>()
    hoisted.asyncExport.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    void vm.handleDownloadExport({ taskId: 31, taskName: '操作日志导出' })
    void vm.handleDownloadExport({ taskId: 31, taskName: '操作日志导出' })
    expect(hoisted.asyncExport).toHaveBeenCalledTimes(1)
    expect(hoisted.asyncExport).toHaveBeenCalledWith(31, '操作日志导出_31')
    expect(vm.exportDownloadingId).toBe(31)

    pending.resolve(true)
    await flushPromises()
    expect(vm.exportDownloadingId).toBeNull()
  })

  // b638：异步导入失败行报告下载——同步单飞闸防同拍双击；fallback 名带任务名与 taskId；
  // 无论成功失败都复位闸。任务页按钮 v-hasPermi 已覆盖全部导入模块基础权限（后端按任务模块精确校验归属）。
  it('异步导入报告下载：在途双击只发一次，完成后复位下载闸', async () => {
    const pending = deferred<boolean>()
    hoisted.asyncImportReport.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm

    const first = vm.handleDownloadImportReport({ taskId: 41, taskName: '部门数据导入' })
    void vm.handleDownloadImportReport({ taskId: 42, taskName: '角色数据导入' })
    expect(hoisted.asyncImportReport).toHaveBeenCalledTimes(1)
    expect(hoisted.asyncImportReport).toHaveBeenCalledWith(41, '部门数据导入_41_report.xlsx')
    expect(vm.importReportDownloadingId).toBe(41)

    pending.reject(new Error('403'))
    await expect(first).rejects.toThrow('403')
    await flushPromises()
    expect(vm.importReportDownloadingId).toBeNull()
  })

  // b640：异步任务取消——确认框取消不发请求；确认后在途双击只发一次，完成后刷新列表并复位闸。
  it('取消排队任务：确认前取消不发请求；确认后单飞调用 cancelTask 并刷新', async () => {
    hoisted.confirm.mockRejectedValueOnce('cancel')
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm
    await vm.handleCancelTask({ taskId: 51, taskType: 'async_export', status: 'pending' })
    expect(hoisted.cancelTask).not.toHaveBeenCalled()

    const pending = deferred<{ data: { taskId: number; status: string } }>()
    hoisted.confirm.mockResolvedValueOnce(undefined)
    hoisted.cancelTask.mockReturnValueOnce(pending.promise)
    const first = vm.handleCancelTask({ taskId: 51, taskType: 'async_export', status: 'pending' })
    await flushPromises()
    void vm.handleCancelTask({ taskId: 51, taskType: 'async_export', status: 'pending' })
    expect(hoisted.cancelTask).toHaveBeenCalledTimes(1)
    expect(hoisted.cancelTask).toHaveBeenCalledWith(51)
    expect(vm.taskActionId).toBe(51)
    expect(vm.taskActionKind).toBe('cancel')

    pending.resolve({ data: { taskId: 51, status: 'cancelled' } })
    await first
    await flushPromises()
    expect(hoisted.msgSuccess).toHaveBeenCalled()
    expect(vm.taskActionId).toBeNull()
    expect(vm.taskActionKind).toBeNull()
    expect(hoisted.listTask).toHaveBeenCalledTimes(2) // 页面初始加载 + 操作后刷新
  })

  // b640：重试失败/已取消任务——返回新任务 ID 并提示；在途双击只发一次，失败也复位闸。
  it('重试任务：单飞调用 retryTask，成功提示新任务 ID 并复位', async () => {
    const pending = deferred<{ data: { taskId: number; status: string } }>()
    hoisted.retryTask.mockReturnValueOnce(pending.promise)
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as Vm
    const row = { taskId: 61, taskType: 'async_import', status: 'failed', taskName: '用户导入' }
    const first = vm.handleRetryTask(row)
    void vm.handleRetryTask(row)
    expect(hoisted.retryTask).toHaveBeenCalledTimes(1)
    expect(hoisted.retryTask).toHaveBeenCalledWith(61)
    expect(vm.taskActionId).toBe(61)
    expect(vm.taskActionKind).toBe('retry')

    pending.resolve({ data: { taskId: 77, status: 'pending' } })
    await first
    await flushPromises()
    expect(hoisted.msgSuccess).toHaveBeenCalled()
    expect(vm.taskActionId).toBeNull()
    expect(vm.taskActionKind).toBeNull()
  })
})
