/**
 * TaskShareDialog 接线回归锁（b645）：
 * - 打开弹窗按 taskId 加载本人分享链接，只保留当前任务条目；
 * - 创建分享链接提交有效期/次数，拼出绝对链接并只展示本次明文，随后刷新列表；
 * - 复制走统一 clipboard 工具并按真实结果提示；
 * - 撤销需确认；撤销成功后用返回列表刷新当前任务，已撤销行不再显示撤销按钮；
 * - 关闭弹窗清空一次性链接，避免残留到下一次打开。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'

const { listMock, createMock, revokeMock, msgSuccessMock, msgErrorMock, confirmMock, copyMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  createMock: vi.fn(),
  revokeMock: vi.fn(),
  msgSuccessMock: vi.fn(),
  msgErrorMock: vi.fn(),
  confirmMock: vi.fn(),
  copyMock: vi.fn()
}))

vi.mock('@/api/system/task', () => ({
  listDownloadShares: listMock,
  createDownloadShare: createMock,
  revokeDownloadShare: revokeMock
}))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: msgSuccessMock, msgError: msgErrorMock, confirm: confirmMock }
}))
vi.mock('@/utils/clipboard', () => ({ copyText: copyMock }))

import TaskShareDialog from './index.vue'

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })

const stubs = {
  'el-dialog': { props: ['modelValue', 'title'], template: '<div v-if="modelValue"><slot /></div>' },
  'el-alert': { props: ['title'], template: '<div class="alert">{{ title }}</div>' },
  'el-form': { template: '<form><slot /></form>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-select': { props: ['modelValue'], template: '<div><slot /></div>' },
  'el-option': { props: ['label', 'value'], template: '<option :value="value">{{ label }}</option>' },
  'el-button': {
    props: ['loading', 'type', 'size', 'icon', 'link'],
    emits: ['click'],
    template: '<button type="button" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-input': {
    props: ['modelValue', 'size', 'readonly', 'type', 'placeholder'],
    template: '<input :value="modelValue" />'
  },
  'el-tag': { props: ['type'], template: '<span class="tag"><slot /></span>' },
  'el-table': { template: '<div><slot /></div>' },
  // 列作用域插槽依赖真实 el-table 注入 row，桩不渲插槽；列表数据经 vm.shares 断言
  'el-table-column': { template: '<div />' }
}

const activeShare = {
  id: 'dl_aaaaaaaaaaaaaaaa',
  taskId: 51,
  taskType: 'async_export',
  taskName: '操作日志导出',
  createdAt: 1_700_000_000_000,
  expiresAt: 1_700_003_600_000,
  maxDownloads: 5,
  downloadCount: 2,
  lastDownloadAt: 1_700_000_100_000,
  revokedAt: null,
  status: 'active' as const
}
const task = {
  taskId: 51,
  taskType: 'async_export',
  taskName: '操作日志导出',
  status: 'success',
  progress: 100,
  total: 10,
  current: 10
}

type DialogVm = {
  loading: boolean
  creating: boolean
  revokingId: string | null
  expireMinutes: number
  maxDownloads: number
  shares: (typeof activeShare)[]
  createdUrl: string
  handleCreate: () => Promise<void>
  handleCopyLink: () => Promise<void>
  handleRevoke: (row: typeof activeShare) => Promise<void>
}

function factory() {
  return mount(TaskShareDialog, {
    props: { modelValue: false, task: null },
    global: { plugins: [i18n], stubs, directives: { loading: () => {} } }
  })
}

async function openDialog(w: ReturnType<typeof factory>) {
  await w.setProps({ modelValue: true, task })
  await flushPromises()
}

describe('TaskShareDialog 公开下载分享链接（b645）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VITE_APP_BASE_API', '/prod-api')
    listMock.mockResolvedValue({ code: 200, data: [activeShare, { ...activeShare, id: 'dl_other', taskId: 99 }] })
    createMock.mockResolvedValue({
      code: 200,
      data: {
        share: activeShare,
        token: 'sbdl.7.dl_aaaaaaaaaaaaaaaa.secretsecretsecretsecretsecretsecretsec',
        sharePath: '/public/async-download/sbdl.7.dl_aaaaaaaaaaaaaaaa.secretsecretsecretsecretsecretsecretsec'
      }
    })
    revokeMock.mockResolvedValue({ code: 200, data: [{ ...activeShare, status: 'revoked', revokedAt: 1 }] })
    copyMock.mockResolvedValue(true)
    confirmMock.mockResolvedValue(undefined)
  })

  it('打开弹窗按 taskId 加载并只展示当前任务的链接', async () => {
    const w = factory()
    await openDialog(w)
    expect(listMock).toHaveBeenCalledWith(51)
    const vm = w.vm as unknown as DialogVm
    expect(vm.shares).toHaveLength(1)
    expect(vm.shares[0]?.id).toBe(activeShare.id)
  })

  it('创建默认提交 24 小时/不限次数，展示一次性链接并刷新列表', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    await vm.handleCreate()
    expect(createMock).toHaveBeenCalledWith({ taskId: 51, expireMinutes: 1440, maxDownloads: 0 })
    expect(vm.createdUrl).toContain('/prod-api/public/async-download/sbdl.7.')
    expect(vm.createdUrl.startsWith('http')).toBe(true)
    expect(msgSuccessMock).toHaveBeenCalled()
    expect(listMock).toHaveBeenCalledTimes(2)
  })

  it('选择自定义有效期与次数时按所选值提交', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    vm.expireMinutes = 60
    vm.maxDownloads = 1
    await vm.handleCreate()
    expect(createMock).toHaveBeenCalledWith({ taskId: 51, expireMinutes: 60, maxDownloads: 1 })
  })

  it('复制链接按 clipboard 真实结果提示成功/失败', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    await vm.handleCreate()
    await vm.handleCopyLink()
    expect(copyMock).toHaveBeenCalledWith(vm.createdUrl)
    expect(msgSuccessMock).toHaveBeenCalledWith('链接已复制')
    copyMock.mockResolvedValue(false)
    await vm.handleCopyLink()
    expect(msgErrorMock).toHaveBeenCalledWith('复制失败，请手动选中链接复制')
  })

  it('撤销需确认；确认后用返回列表刷新当前任务，取消不调用撤销', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    confirmMock.mockRejectedValueOnce(new Error('cancel'))
    await vm.handleRevoke(activeShare)
    expect(revokeMock).not.toHaveBeenCalled()

    await vm.handleRevoke(activeShare)
    expect(confirmMock).toHaveBeenCalledWith(expect.stringContaining('操作日志导出'))
    expect(revokeMock).toHaveBeenCalledWith(activeShare.id)
    expect(vm.shares[0]?.status).toBe('revoked')
    expect(vm.revokingId).toBeNull()
    expect(msgSuccessMock).toHaveBeenCalled()
  })

  it('关闭弹窗清空一次性链接与列表，避免残留到下一次打开', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    await vm.handleCreate()
    expect(vm.createdUrl).not.toBe('')
    await w.setProps({ modelValue: false })
    await flushPromises()
    expect(vm.createdUrl).toBe('')
    expect(vm.shares).toHaveLength(0)
  })
})
