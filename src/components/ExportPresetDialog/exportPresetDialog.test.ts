/**
 * ExportPresetDialog 接线回归锁（b642）：
 * - 打开弹窗并行加载模板与订阅列表；
 * - 新建模板：空白名拒绝；JSON 筛选解析失败提示；全选字段归一为 null；成功调用 saveExportTemplate 并刷新列表；
 * - 模板立即导出调用 submitAsyncExport 并 emit(submitted)；
 * - 订阅启停调用 saveExportSubscription 并保留定义字段；
 * - 订阅立即运行回写本地订阅运行态并 emit(submitted)。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'

const {
  listTplMock,
  saveTplMock,
  delTplMock,
  listSubMock,
  saveSubMock,
  delSubMock,
  runSubMock,
  submitExportMock,
  msgSuccessMock,
  msgErrorMock,
  confirmMock,
  reportMock
} = vi.hoisted(() => ({
  listTplMock: vi.fn(),
  saveTplMock: vi.fn(),
  delTplMock: vi.fn(),
  listSubMock: vi.fn(),
  saveSubMock: vi.fn(),
  delSubMock: vi.fn(),
  runSubMock: vi.fn(),
  submitExportMock: vi.fn(),
  msgSuccessMock: vi.fn(),
  msgErrorMock: vi.fn(),
  confirmMock: vi.fn(),
  reportMock: vi.fn()
}))

vi.mock('@/api/system/exportPreset', () => ({
  listExportTemplates: listTplMock,
  saveExportTemplate: saveTplMock,
  deleteExportTemplate: delTplMock,
  listExportSubscriptions: listSubMock,
  saveExportSubscription: saveSubMock,
  deleteExportSubscription: delSubMock,
  runExportSubscription: runSubMock
}))
vi.mock('@/api/system/asyncExport', () => ({ submitAsyncExport: submitExportMock }))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: msgSuccessMock, msgError: msgErrorMock, confirm: confirmMock }
}))
vi.mock('@/utils/errorHub', () => ({ errorHub: { report: reportMock } }))

import ExportPresetDialog from './index.vue'

const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })

const template = {
  id: 'et_1',
  name: '日志模板',
  module: 'operlog',
  filters: { status: '0' },
  fields: ['operId', 'title'],
  createdAt: 1,
  updatedAt: 2
}
const subscription = {
  id: 'es_1',
  name: '每日订阅',
  module: 'user',
  filters: { userName: 'alice' },
  fields: ['userName'],
  cron: '0 0 9 * * *',
  enabled: true,
  createdAt: 1,
  updatedAt: 2,
  lastRunAt: null,
  lastTaskId: null,
  lastStatus: null,
  lastError: null,
  notifyChannels: ['site'],
  lastNotifyTaskId: null,
  lastNotifyStatus: null,
  lastNotifyError: null,
  lastNotifyAt: null
}

const stubs = {
  transition: false,
  'el-dialog': { props: ['modelValue'], template: '<div v-if="modelValue"><slot /></div>' },
  'el-tabs': { template: '<div><slot /></div>' },
  'el-tab-pane': { template: '<div><slot /></div>' },
  'el-form': { template: '<form><slot /></form>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': {
    props: ['modelValue'],
    emits: ['update:modelValue', 'input'],
    template:
      '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value); $emit(\'input\', $event)" />'
  },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-checkbox-group': { template: '<div><slot /></div>' },
  'el-checkbox': { template: '<span><slot /></span>' },
  'el-button': {
    props: ['loading', 'type', 'size', 'link'],
    emits: ['click'],
    template: '<button type="button" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-switch': { template: '<span />' },
  'el-tooltip': { template: '<span><slot /></span>' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' }
}

type DialogVm = {
  templates: (typeof template)[]
  subscriptions: (typeof subscription)[]
  templateFormOpen: boolean
  templateFiltersError: string
  templateName: string
  templateFiltersText: string
  subscriptionFormOpen: boolean
  subscriptionName: string
  subscriptionFiltersText: string
  subscriptionCron: string
  subscriptionNotifyChannels: string[]
  editingTemplateId: string | null
  startCreateTemplate: () => void
  startCreateSubscription: () => void
  startEditSubscription: (row: typeof subscription) => void
  handleSaveTemplate: () => Promise<void>
  handleSaveSubscription: () => Promise<void>
  handleRunTemplate: (row: typeof template) => Promise<void>
  handleRunSubscription: (row: typeof subscription) => Promise<void>
  handleToggleSubscription: (row: typeof subscription, enabled: boolean) => Promise<void>
}

function factory() {
  return mount(ExportPresetDialog, {
    props: { modelValue: false },
    global: { plugins: [i18n], stubs, directives: { loading: () => {} } }
  })
}

async function openDialog(w: ReturnType<typeof factory>) {
  await w.setProps({ modelValue: true })
  await flushPromises()
  await flushPromises()
}

describe('ExportPresetDialog 导出模板与定时订阅（b642）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listTplMock.mockResolvedValue({ code: 200, data: [template] })
    listSubMock.mockResolvedValue({ code: 200, data: [subscription] })
    saveTplMock.mockResolvedValue({ code: 200, data: [template] })
    saveSubMock.mockResolvedValue({ code: 200, data: [subscription] })
    submitExportMock.mockResolvedValue({ code: 200, data: { taskId: 88 } })
    runSubMock.mockResolvedValue({
      code: 200,
      data: { taskId: 77, subscription: { ...subscription, lastTaskId: 77, lastStatus: 'submitted', lastRunAt: 3 } }
    })
    confirmMock.mockResolvedValue(undefined)
  })

  it('打开弹窗并行加载模板与订阅', async () => {
    const w = factory()
    await openDialog(w)
    expect(listTplMock).toHaveBeenCalledTimes(1)
    expect(listSubMock).toHaveBeenCalledTimes(1)
    const vm = w.vm as unknown as DialogVm
    expect(vm.templates).toHaveLength(1)
    expect(vm.subscriptions).toHaveLength(1)
  })

  it('新建模板校验名称与筛选 JSON，归一字段为 null 后保存', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    vm.startCreateTemplate()
    vm.templateName = '   '
    await vm.handleSaveTemplate()
    expect(saveTplMock).not.toHaveBeenCalled()
    expect(reportMock).toHaveBeenCalled()

    vm.templateName = '我的模板'
    vm.templateFiltersText = '[1,2]'
    await vm.handleSaveTemplate()
    expect(saveTplMock).not.toHaveBeenCalled()
    expect(vm.templateFiltersError).toBeTruthy()

    vm.templateFiltersText = '{"status":"0"}'
    await vm.handleSaveTemplate()
    expect(saveTplMock).toHaveBeenCalledWith({
      name: '我的模板',
      module: 'operlog',
      filters: { status: '0' },
      fields: null
    })
    expect(msgSuccessMock).toHaveBeenCalled()
    expect(vm.templateFormOpen).toBe(false)
  })

  it('模板立即导出提交异步任务并发出 submitted 事件', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    await vm.handleRunTemplate(template)
    expect(submitExportMock).toHaveBeenCalledWith({
      module: 'operlog',
      filters: { status: '0' },
      fields: ['operId', 'title']
    })
    expect(w.emitted('submitted')?.[0]).toEqual([88])
  })

  it('订阅保存校验 cron 且启停/立即运行回写订阅运行态', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    vm.startCreateSubscription()
    vm.subscriptionName = '订阅A'
    vm.subscriptionCron = '  '
    await vm.handleSaveSubscription()
    expect(saveSubMock).not.toHaveBeenCalled()
    vm.subscriptionCron = '0 0 9 * * *'
    vm.subscriptionFiltersText = '{}'
    vm.subscriptionNotifyChannels = ['site', 'email']
    await vm.handleSaveSubscription()
    expect(saveSubMock).toHaveBeenCalledWith({
      name: '订阅A',
      module: 'operlog',
      filters: {},
      fields: null,
      cron: '0 0 9 * * *',
      enabled: true,
      notifyChannels: ['site', 'email']
    })

    // b643：启停重存必须保留既有通知渠道，避免切开关把通知配置清空。
    await vm.handleToggleSubscription(subscription, false)
    expect(saveSubMock).toHaveBeenLastCalledWith({
      id: 'es_1',
      name: '每日订阅',
      module: 'user',
      filters: { userName: 'alice' },
      fields: ['userName'],
      cron: '0 0 9 * * *',
      enabled: false,
      notifyChannels: ['site']
    })

    // 编辑回填通知渠道（异常值过滤）。
    vm.startEditSubscription({ ...subscription, notifyChannels: ['email', 'sms' as never] })
    expect(vm.subscriptionNotifyChannels).toEqual(['email'])

    await vm.handleRunSubscription(subscription)
    expect(runSubMock).toHaveBeenCalledWith('es_1')
    expect(vm.subscriptions[0]!.lastTaskId).toBe(77)
    expect(w.emitted('submitted')?.[0]).toEqual([77])
  })
})
