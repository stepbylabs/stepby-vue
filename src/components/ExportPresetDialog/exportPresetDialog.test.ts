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
  permissionState,
  listTplMock,
  saveTplMock,
  delTplMock,
  listSubMock,
  saveSubMock,
  delSubMock,
  runSubMock,
  listSharedTplMock,
  listSharedSubMock,
  listShareOptionsMock,
  submitExportMock,
  msgSuccessMock,
  msgWarningMock,
  msgErrorMock,
  confirmMock,
  reportMock
} = vi.hoisted(() => ({
  permissionState: { permissions: ['*:*:*'] as string[] },
  listTplMock: vi.fn(),
  saveTplMock: vi.fn(),
  delTplMock: vi.fn(),
  listSubMock: vi.fn(),
  saveSubMock: vi.fn(),
  delSubMock: vi.fn(),
  runSubMock: vi.fn(),
  listSharedTplMock: vi.fn(),
  listSharedSubMock: vi.fn(),
  listShareOptionsMock: vi.fn(),
  submitExportMock: vi.fn(),
  msgSuccessMock: vi.fn(),
  msgWarningMock: vi.fn(),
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
  runExportSubscription: runSubMock,
  listSharedExportTemplates: listSharedTplMock,
  listSharedExportSubscriptions: listSharedSubMock,
  listExportPresetShareOptions: listShareOptionsMock
}))
vi.mock('@/api/system/asyncExport', () => ({ submitAsyncExport: submitExportMock }))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: msgSuccessMock, msgWarning: msgWarningMock, msgError: msgErrorMock, confirm: confirmMock }
}))
vi.mock('@/utils/errorHub', () => ({ errorHub: { report: reportMock } }))
vi.mock('@/utils/permission', () => ({
  checkPermi: (keys: string[]) => permissionState.permissions.some((p) => p === '*:*:*' || keys.includes(p))
}))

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
  sharedTemplates: (typeof template)[]
  sharedSubscriptions: (typeof subscription)[]
  templateFormOpen: boolean
  templateFiltersError: string
  templateName: string
  templateFiltersText: string
  templateModule: string
  templateFields: string[]
  editingTemplateId: string | null
  templateShare: {
    shared: boolean
    shareScope: 'tenant' | 'department' | 'custom'
    includeSubDepts: boolean
    sharedUserIds: number[]
    sharedRoleIds: number[]
  }
  subscriptionFormOpen: boolean
  subscriptionName: string
  subscriptionFiltersText: string
  subscriptionCron: string
  subscriptionEnabled: boolean
  subscriptionNotifyChannels: string[]
  subscriptionFields: string[]
  subscriptionModule: string
  editingSubscriptionId: string | null
  startCreateTemplate: () => void
  startCreateSubscription: () => void
  startEditSubscription: (row: typeof subscription) => void
  copySharedTemplate: (row: object) => void
  copySharedSubscription: (row: object) => void
  handleSaveTemplate: () => Promise<void>
  handleSaveSubscription: () => Promise<void>
  handleRunTemplate: (row: typeof template) => Promise<void>
  handleRunSubscription: (row: typeof subscription) => Promise<void>
  handleToggleSubscription: (row: typeof subscription, enabled: boolean) => Promise<void>
}

function factory(extraProps: Record<string, unknown> = {}) {
  return mount(ExportPresetDialog, {
    props: { modelValue: false, ...extraProps },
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
    permissionState.permissions = ['*:*:*']
    listTplMock.mockResolvedValue({ code: 200, data: [template] })
    listSubMock.mockResolvedValue({ code: 200, data: [subscription] })
    listSharedTplMock.mockResolvedValue({ code: 200, data: [] })
    listSharedSubMock.mockResolvedValue({ code: 200, data: [] })
    listShareOptionsMock.mockResolvedValue({
      code: 200,
      data: {
        users: [{ userId: 2, userName: 'bob', nickName: '鲍勃' }],
        roles: [{ roleId: 3, roleName: '审计', roleKey: 'auditor' }]
      }
    })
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

  it('b644 打开弹窗加载团队共享列表；共享模板/订阅可复制为我的私有对象', async () => {
    const sharedTemplate = {
      ...template,
      id: 'et_shared',
      name: '团队模板',
      shared: true,
      shareScope: 'department',
      includeSubDepts: true,
      ownerName: 'alice',
      ownerUserId: 7,
      updatedAt: 3
    }
    const sharedSubscription = {
      ...subscription,
      id: 'es_shared',
      name: '团队订阅',
      module: 'operlog',
      filters: { status: '0' },
      fields: ['operId', 'title'],
      cron: '0 0 8 * * *',
      enabled: true,
      notifyChannels: ['email'],
      shared: true,
      shareScope: 'custom',
      sharedUserIds: [2],
      sharedRoleIds: [3],
      ownerName: 'alice',
      ownerUserId: 7,
      updatedAt: 4
    }
    listSharedTplMock.mockResolvedValue({ code: 200, data: [sharedTemplate] })
    listSharedSubMock.mockResolvedValue({ code: 200, data: [sharedSubscription] })
    const w = factory()
    await openDialog(w)
    expect(listSharedTplMock).toHaveBeenCalledTimes(1)
    expect(listSharedSubMock).toHaveBeenCalledTimes(1)
    const vm = w.vm as unknown as DialogVm
    expect(vm.sharedTemplates).toHaveLength(1)
    expect(vm.sharedSubscriptions).toHaveLength(1)

    vm.copySharedTemplate(sharedTemplate)
    expect(vm.templateFormOpen).toBe(true)
    expect(vm.editingTemplateId).toBeNull()
    expect(vm.templateName).toBe('团队模板（副本）')
    expect(vm.templateModule).toBe('operlog')
    expect(vm.templateFields).toEqual(['operId', 'title'])
    expect(vm.templateShare.shared).toBe(false)
    expect(vm.templateFiltersText).toContain('"status": "0"')

    vm.copySharedSubscription(sharedSubscription)
    expect(vm.subscriptionFormOpen).toBe(true)
    expect(vm.editingSubscriptionId).toBeNull()
    expect(vm.subscriptionName).toBe('团队订阅（副本）')
    expect(vm.subscriptionModule).toBe('operlog')
    expect(vm.subscriptionCron).toBe('0 0 8 * * *')
    expect(vm.subscriptionEnabled).toBe(false)
    expect(vm.subscriptionNotifyChannels).toEqual([])
    expect(vm.subscriptionFields).toEqual(['operId', 'title'])
  })

  it('b644 共享设置按范围提交；custom 空目标拒绝，共享订阅启停保留共享字段', async () => {
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm

    vm.startCreateTemplate()
    vm.templateName = '团队模板'
    vm.templateFiltersText = '{}'
    vm.templateShare.shared = true
    vm.templateShare.shareScope = 'department'
    vm.templateShare.includeSubDepts = true
    await vm.handleSaveTemplate()
    expect(saveTplMock).toHaveBeenLastCalledWith({
      name: '团队模板',
      module: 'operlog',
      filters: {},
      fields: null,
      shared: true,
      shareScope: 'department',
      includeSubDepts: true
    })

    saveTplMock.mockClear()
    vm.startCreateTemplate()
    vm.templateName = '自定义共享'
    vm.templateFiltersText = '{}'
    vm.templateShare.shared = true
    vm.templateShare.shareScope = 'custom'
    await vm.handleSaveTemplate()
    expect(saveTplMock).not.toHaveBeenCalled()
    expect(msgWarningMock).toHaveBeenCalled()
    vm.templateShare.sharedUserIds = [2, 0, 2]
    vm.templateShare.sharedRoleIds = [3]
    await vm.handleSaveTemplate()
    expect(saveTplMock).toHaveBeenLastCalledWith({
      name: '自定义共享',
      module: 'operlog',
      filters: {},
      fields: null,
      shared: true,
      shareScope: 'custom',
      sharedUserIds: [2],
      sharedRoleIds: [3]
    })

    const sharedSub = {
      ...subscription,
      shared: true,
      shareScope: 'custom' as const,
      sharedUserIds: [2],
      sharedRoleIds: [3],
      includeSubDepts: false
    }
    await vm.handleToggleSubscription(sharedSub, false)
    expect(saveSubMock).toHaveBeenLastCalledWith({
      id: 'es_1',
      name: '每日订阅',
      module: 'user',
      filters: { userName: 'alice' },
      fields: ['userName'],
      cron: '0 0 9 * * *',
      enabled: false,
      notifyChannels: ['site'],
      shared: true,
      shareScope: 'custom',
      includeSubDepts: false,
      sharedUserIds: [2],
      sharedRoleIds: [3]
    })
  })

  it('b654 无模块导出权限时拒绝新建/运行/复制并回退到有权限模块', async () => {
    permissionState.permissions = []
    const w = factory()
    await openDialog(w)
    const vm = w.vm as unknown as DialogVm
    vm.startCreateTemplate()
    expect(vm.templateFormOpen).toBe(false)
    expect(msgWarningMock).toHaveBeenCalled()
    await vm.handleRunTemplate(template)
    expect(submitExportMock).not.toHaveBeenCalled()
    vm.startCreateSubscription()
    expect(vm.subscriptionFormOpen).toBe(false)
    await vm.handleRunSubscription(subscription)
    expect(runSubMock).not.toHaveBeenCalled()
    vm.copySharedTemplate({ ...template, shared: true })
    expect(vm.templateFormOpen).toBe(false)

    // 仅具备操作日志导出权限：从默认 user 模块新建时回退到 operlog；无权限模块的编辑/运行被拒绝。
    permissionState.permissions = ['monitor:operlog:export']
    const w2 = factory({ defaultModule: 'user' })
    await openDialog(w2)
    const vm2 = w2.vm as unknown as DialogVm
    vm2.startCreateTemplate()
    expect(vm2.templateFormOpen).toBe(true)
    expect(vm2.templateModule).toBe('operlog')
    vm2.startEditSubscription(subscription)
    expect(vm2.subscriptionFormOpen).toBe(false)
    await vm2.handleRunSubscription(subscription)
    expect(runSubMock).not.toHaveBeenCalled()
    vm2.copySharedSubscription({ ...subscription, shared: true })
    expect(vm2.subscriptionFormOpen).toBe(false)
  })
})
