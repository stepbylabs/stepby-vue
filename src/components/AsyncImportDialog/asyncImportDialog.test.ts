/**
 * AsyncImportDialog 模板字段自定义接线回归锁（b641）：
 * - 打开弹窗加载模块字段元数据与用户已保存偏好，合法偏好按自定义顺序生效；
 * - 下载模板把当前字段顺序作为 `fields` 传给后端；
 * - 必填列不可取消/移除（UI 禁用 + 处理函数兜底）；
 * - 保存/恢复默认走偏好接口，恢复默认传空数组并回到全部字段；
 * - 元数据加载失败时仍可下载默认模板（不阻断原有导入流程）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const { fieldsMock, prefsMock, savePrefMock, precheckMock, submitMock, downloadMock, msgSuccessMock } = vi.hoisted(
  () => ({
    fieldsMock: vi.fn(),
    prefsMock: vi.fn(),
    savePrefMock: vi.fn(),
    precheckMock: vi.fn(),
    submitMock: vi.fn(),
    downloadMock: vi.fn(),
    msgSuccessMock: vi.fn()
  })
)

vi.mock('@/api/system/asyncImport', () => ({
  getImportTemplateFields: fieldsMock,
  getImportTemplatePrefs: prefsMock,
  saveImportTemplatePref: savePrefMock,
  precheckAsyncImport: precheckMock,
  submitAsyncImport: submitMock
}))
vi.mock('@/utils/request', () => ({ download: downloadMock }))
vi.mock('@/plugins/modal', () => ({
  default: {
    msgSuccess: msgSuccessMock,
    msgError: vi.fn(),
    msgWarning: vi.fn()
  }
}))
vi.mock('@/composables/useDialogDirtyGuard', () => ({
  useDialogDirtyGuard: () => ({ beforeClose: vi.fn(), cancel: vi.fn() })
}))

import AsyncImportDialog from './index.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  messages: {
    'zh-CN': {
      excelImport: { dragText: '拖拽', clickUpload: '点击上传', tip: '提示' },
      asyncImport: {
        title: '异步导入',
        tip: '提示',
        updateSupportLabel: '覆盖更新',
        updateSupportDenied: '无权覆盖',
        precheck: '结构预检',
        submit: '提交后台导入',
        downloadTemplate: '下载模板',
        close: '关闭',
        fileTypeError: '文件类型错误',
        precheckSummary: '共 {total} 行',
        precheckAllValid: '全部通过',
        precheckHasInvalid: '有失败',
        precheckNoRows: '无数据',
        submitted: '已提交 {taskId}',
        column: { rowNum: '行号', error: '错误原因' },
        templateFields: {
          title: '自定义模板字段',
          summary: '已选 {selected} / {total} 列',
          loading: '加载中',
          loadFailed: '模板字段加载失败',
          required: '必填',
          sensitive: '报告脱敏',
          orderHint: '按顺序生成列',
          moveUp: '上移字段',
          moveDown: '下移字段',
          remove: '移除字段',
          save: '保存模板字段',
          reset: '恢复默认',
          saved: '模板字段偏好已保存',
          resetDone: '已恢复默认模板字段'
        }
      }
    }
  }
})

const stubs = {
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
  'el-upload': {
    template: '<div><slot /><slot name="tip" /></div>',
    methods: { clearFiles: vi.fn() }
  },
  'el-icon': { template: '<i><slot /></i>' },
  'upload-filled': { template: '<i />' },
  'el-collapse': { template: '<div><slot /></div>' },
  'el-collapse-item': {
    template: '<div><div class="collapse-title"><slot name="title" /></div><slot /></div>'
  },
  'el-checkbox': {
    name: 'ElCheckbox',
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template:
      '<label><input class="field-check" type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" /><slot /></label>'
  },
  'el-tag': { template: '<span><slot /></span>' },
  'el-button': {
    name: 'ElButton',
    props: ['disabled', 'loading', 'type', 'size', 'link'],
    emits: ['click'],
    template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': { props: ['title', 'type'], template: '<div class="alert">{{ title }}</div>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' }
}

const fields = [
  { key: 'loginName', labelZh: '登录名称', labelEn: 'Login Name', required: true, sensitive: false },
  { key: 'nickName', labelZh: '用户姓名', labelEn: 'Nickname', required: true, sensitive: false },
  { key: 'email', labelZh: '邮箱', labelEn: 'Email', required: false, sensitive: true },
  { key: 'remark', labelZh: '备注', labelEn: 'Remark', required: false, sensitive: false }
]

function factory() {
  return mount(AsyncImportDialog, {
    props: { module: 'user' },
    global: { plugins: [i18n], stubs }
  })
}

async function openDialog(w: ReturnType<typeof factory>): Promise<void> {
  ;(w.vm as unknown as { open: () => void }).open()
  await flushPromises()
  await flushPromises()
}

function selectedFieldTexts(w: ReturnType<typeof factory>): string[] {
  return w.findAll('[data-testid="selected-template-field"]').map((row) => row.find('span').text().trim())
}

function findButton(w: ReturnType<typeof factory>, text: string) {
  const btn = w.findAll('button').find((item) => item.text().trim() === text)
  if (!btn) throw new Error(`button not found: ${text}`)
  return btn
}

describe('AsyncImportDialog 模板字段自定义（b641）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fieldsMock.mockResolvedValue({ code: 200, msg: 'ok', data: { module: 'user', fields } })
    prefsMock.mockResolvedValue({ code: 200, msg: 'ok', data: { prefs: {} } })
    savePrefMock.mockResolvedValue({ code: 200, msg: 'ok', data: { prefs: {} } })
    downloadMock.mockResolvedValue(true)
  })

  it('加载元数据与偏好并按已保存顺序下载模板', async () => {
    prefsMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { prefs: { user: ['email', 'nickName', 'loginName'] } }
    })
    const w = factory()
    await openDialog(w)

    expect(fieldsMock).toHaveBeenCalledWith('user')
    expect(prefsMock).toHaveBeenCalledTimes(1)
    expect(selectedFieldTexts(w)).toEqual(['邮箱', '用户姓名', '登录名称'])

    await findButton(w, '下载模板').trigger('click')
    await flushPromises()
    expect(downloadMock).toHaveBeenCalledWith(
      '/system/async-import/user/template',
      { fields: 'email,nickName,loginName' },
      expect.stringMatching(/^import_template_\d+\.xlsx$/)
    )
  })

  it('必填列在 UI 禁用且无法通过事件取消；恢复默认传空数组并回到全部字段', async () => {
    prefsMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { prefs: { user: ['loginName', 'nickName', 'remark'] } }
    })
    savePrefMock.mockResolvedValue({ code: 200, msg: 'ok', data: { prefs: {} } })
    const w = factory()
    await openDialog(w)

    const checks = w.findAll('[data-testid="template-field-options"] input.field-check')
    expect(checks).toHaveLength(4)
    expect((checks[0]!.element as HTMLInputElement).disabled).toBe(true)
    expect((checks[1]!.element as HTMLInputElement).disabled).toBe(true)
    expect((checks[3]!.element as HTMLInputElement).disabled).toBe(false)

    // 即使绕过 disabled 直接触发 update:modelValue，处理函数也拒绝移除必填列
    const requiredCheckbox = w
      .findAllComponents({ name: 'ElCheckbox' })
      .find((item) => item.text().includes('登录名称'))
    requiredCheckbox!.vm.$emit('update:modelValue', false)
    await flushPromises()
    expect(selectedFieldTexts(w)).toEqual(['登录名称', '用户姓名', '备注'])

    await findButton(w, '恢复默认').trigger('click')
    await flushPromises()
    expect(savePrefMock).toHaveBeenCalledWith('user', [])
    expect(selectedFieldTexts(w)).toEqual(['登录名称', '用户姓名', '邮箱', '备注'])
    expect(msgSuccessMock).toHaveBeenCalled()
  })

  it('取消可选列、上移字段后保存偏好提交当前有序数组', async () => {
    savePrefMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { prefs: { user: ['loginName', 'email', 'nickName'] } }
    })
    const w = factory()
    await openDialog(w)
    expect(selectedFieldTexts(w)).toEqual(['登录名称', '用户姓名', '邮箱', '备注'])

    const checks = w.findAll('[data-testid="template-field-options"] input.field-check')
    await checks[3]!.setValue(false)
    // 第 3 个选中行是「邮箱」，点击其上移按钮
    const rows = w.findAll('[data-testid="selected-template-field"]')
    await rows[2]!.findAll('button')[0]!.trigger('click')
    expect(selectedFieldTexts(w)).toEqual(['登录名称', '邮箱', '用户姓名'])

    await findButton(w, '保存模板字段').trigger('click')
    await flushPromises()
    expect(savePrefMock).toHaveBeenCalledWith('user', ['loginName', 'email', 'nickName'])
    expect(msgSuccessMock).toHaveBeenCalledWith('模板字段偏好已保存')
  })

  it('字段元数据加载失败时仍可下载默认模板（不阻断原有流程）', async () => {
    fieldsMock.mockRejectedValue(new Error('network'))
    const w = factory()
    await openDialog(w)
    expect(w.text()).toContain('模板字段加载失败')

    await findButton(w, '下载模板').trigger('click')
    await flushPromises()
    expect(downloadMock).toHaveBeenCalledWith(
      '/system/async-import/user/template',
      {},
      expect.stringMatching(/^import_template_\d+\.xlsx$/)
    )
  })
})
