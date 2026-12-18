/**
 * b612：录制快捷命令管理弹窗 onOpen 的加载收口。
 *
 * 此前 `await store.load(true)` 不在 try 内，命令列表失败会逸出 @open 成未处理拒绝并跳过
 * 录制列表加载；重复打开/重开时两次 onOpen 还会并发请求、旧响应覆盖新列表。
 * 本文件钉：同步单飞只发一轮；store 失败不影响录制下拉加载且 onOpen 自身不拒绝。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  loadCommands: vi.fn(),
  listRecording: vi.fn()
}))

vi.mock('@/store/modules/recordingCommand', () => ({
  default: () => ({
    commands: [],
    loading: false,
    load: (...a: unknown[]) => hoisted.loadCommands(...a)
  })
}))

vi.mock('@/api/tool/recording', () => ({
  listRecording: (...a: unknown[]) => hoisted.listRecording(...a)
}))

vi.mock('@/api/tool/recordingCommand', () => ({
  addRecordingCommand: vi.fn(),
  delRecordingCommand: vi.fn(),
  updateRecordingCommand: vi.fn(),
  parseCommandOptions: vi.fn(() => ({})),
  COMMAND_ICON_CHOICES: []
}))

vi.mock('@/composables/useDialogDirtyGuard', () => ({
  useDialogDirtyGuard: () => ({
    beforeClose: vi.fn(),
    cancel: vi.fn(),
    snapshot: vi.fn(),
    markSaved: vi.fn()
  })
}))

vi.mock('@/composables/useRowActionGuard', () => ({
  useRowActionGuard: () => ({ runningIds: [], guarded: vi.fn() })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import RecordingCommandManager from './index.vue'

const passthrough = { template: '<div><slot /></div>' }
const stubs = {
  'el-dialog': passthrough,
  'el-alert': { template: '<div />' },
  'el-button': passthrough,
  'el-table': { props: ['data'], template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-tag': passthrough,
  'el-form': passthrough,
  'el-form-item': passthrough,
  'el-input': { template: '<input />' },
  'el-input-number': { template: '<input />' },
  'el-select': passthrough,
  'el-option': { template: '<div />' },
  'el-switch': { template: '<span />' },
  'el-checkbox': passthrough
}

type Vm = {
  onOpen: () => Promise<void>
  recordings: Array<{ recordingId: number; name: string }>
  recordingsLoading: boolean
}

function mountManager() {
  return mount(RecordingCommandManager, {
    props: { modelValue: true },
    global: { stubs, directives: { loading: {} } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.loadCommands.mockReset().mockResolvedValue(undefined)
  hoisted.listRecording.mockReset()
})

describe('录制快捷命令管理弹窗加载（b612）', () => {
  it('重复触发 onOpen 只发一轮请求，完成后填充录制下拉并复位 loading', async () => {
    let release!: (v: unknown) => void
    hoisted.loadCommands.mockReturnValue(new Promise<void>((r) => (release = r as () => void)))
    hoisted.listRecording.mockResolvedValue({ rows: [{ recordingId: 9, name: '登录回放' }] })
    const w = mountManager()
    await flushPromises()
    const vm = w.vm as unknown as Vm

    const first = vm.onOpen()
    const second = vm.onOpen()
    await flushPromises()
    expect(hoisted.loadCommands).toHaveBeenCalledTimes(1)
    expect(hoisted.listRecording).toHaveBeenCalledTimes(1)
    expect(vm.recordingsLoading).toBe(true)
    // 首轮命令加载尚未完成：当前轮不得先把录制列表落地
    expect(vm.recordings).toEqual([])

    release(undefined)
    await Promise.all([first, second])
    await flushPromises()
    expect(vm.recordingsLoading).toBe(false)
    expect(vm.recordings).toEqual([{ recordingId: 9, name: '登录回放' }])
    w.unmount()
  })

  it('命令列表加载失败不逸出 onOpen，且录制下拉仍正常加载', async () => {
    hoisted.loadCommands.mockRejectedValueOnce(new Error('commands 500'))
    hoisted.listRecording.mockResolvedValue({ rows: [{ recordingId: 3, name: '导出回放' }] })
    const w = mountManager()
    await flushPromises()
    const vm = w.vm as unknown as Vm

    await expect(vm.onOpen()).resolves.toBeUndefined()
    expect(hoisted.listRecording).toHaveBeenCalledTimes(1)
    expect(vm.recordingsLoading).toBe(false)
    expect(vm.recordings).toEqual([{ recordingId: 3, name: '导出回放' }])
    w.unmount()
  })

  it('录制列表失败时清空旧下拉（不冒充旧录制），loading 正常复位', async () => {
    hoisted.listRecording.mockRejectedValueOnce(new Error('recordings 500'))
    const w = mountManager()
    await flushPromises()
    const vm = w.vm as unknown as Vm

    await vm.onOpen()
    await flushPromises()
    expect(vm.recordingsLoading).toBe(false)
    expect(vm.recordings).toEqual([])
    w.unmount()
  })
})
