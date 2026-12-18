/**
 * 代码生成编辑页：详情加载就绪闸与重试单飞（b609）。
 *
 * 立的案：
 * 1. 初始/重试请求在飞时 `loadFailed=false` 且模板 `v-else` 直接渲染可编辑表单——
 *    用户在真实详情回来前看到空表并能在其上点「保存」，把垃圾配置写库；
 * 2. 失败态「重试」按钮没有 loading/同步早退闸，同拍双击会发两次 `getGenTable`；
 *    先回成功、后回失败时旧失败把 `loadFailed` 置真，刚加载好的表单被错误态盖掉。
 *
 * 行为断言走真实挂载：未就绪不渲染表单/不发出保存；重试双击只发一次；失败可重试且成功后就绪。
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  getGenTable: vi.fn(),
  updateGenTable: vi.fn(),
  getDictOptionselect: vi.fn(),
  closeOpenPage: vi.fn(),
  msgSuccess: vi.fn(),
  msgError: vi.fn()
}))

vi.mock('@/api/tool/gen', () => ({
  getGenTable: (...a: unknown[]) => hoisted.getGenTable(...a),
  updateGenTable: (...a: unknown[]) => hoisted.updateGenTable(...a)
}))
vi.mock('@/api/system/dict/type', () => ({
  optionselect: (...a: unknown[]) => hoisted.getDictOptionselect(...a)
}))
vi.mock('@/plugins/tab', () => ({
  default: { closeOpenPage: (...a: unknown[]) => hoisted.closeOpenPage(...a) }
}))
vi.mock('@/plugins/modal', () => ({
  default: {
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))
vi.mock('@/composables/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: vi.fn() }))
vi.mock('sortablejs', () => ({ default: { create: vi.fn(() => ({ destroy: vi.fn() })) } }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { tableId: '5' }, query: {} }) }))
vi.mock('./basicInfoForm.vue', () => ({ default: { name: 'BasicInfoForm', template: '<div />' } }))
vi.mock('./genInfoForm.vue', () => ({ default: { name: 'GenInfoForm', template: '<div />' } }))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (k: string) => k })
  }
})

import EditTable from './editTable.vue'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const DETAIL = {
  code: 200,
  data: {
    info: { tableId: 5, tableName: 'sys_demo' },
    rows: [{ columnId: 1, columnName: 'id' }],
    tables: []
  }
}

type Vm = {
  loadDetail: () => void
  submitForm: () => Promise<void>
  detailLoading: boolean
  detailLoaded: boolean
  loadFailed: boolean
  submitLoading: boolean
  info: Record<string, unknown>
}

const passthrough = { template: '<div><slot /></div>' }

function mountPage() {
  return mount(EditTable, {
    shallow: true,
    global: {
      directives: { loading: {}, hasPermi: {} },
      stubs: {
        'el-card': passthrough,
        'el-result': passthrough,
        'el-button': passthrough,
        'el-form': passthrough,
        'el-form-item': passthrough,
        'el-row': passthrough,
        'el-col': passthrough,
        'el-input': passthrough,
        'el-input-number': passthrough,
        'el-select': passthrough,
        'el-option': { template: '<div />' },
        'el-tabs': passthrough,
        'el-tab-pane': passthrough,
        'el-table': passthrough,
        // 不消费 default slot：避免未注册的表格桩把作用域参数当 undefined 传入模板
        'el-table-column': { template: '<div />' },
        'el-checkbox': passthrough,
        'el-switch': passthrough,
        'el-empty': passthrough
      }
    }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.getDictOptionselect.mockResolvedValue({ data: [] })
})

describe('gen/editTable 详情加载就绪闸与重试单飞（b609）', () => {
  it('首屏详情未回来前不可保存、表单不渲染；同拍重复 loadDetail 只发一次请求', async () => {
    const first = deferred<unknown>()
    hoisted.getGenTable.mockReturnValueOnce(first.promise)
    const wrapper = mountPage()
    const vm = wrapper.vm as unknown as Vm

    expect(hoisted.getGenTable).toHaveBeenCalledTimes(1)
    expect(vm.detailLoading).toBe(true)
    expect(vm.detailLoaded).toBe(false)
    expect(wrapper.find('basic-info-form').exists(), '未就绪不得渲染可编辑表单').toBe(false)

    vm.loadDetail()
    vm.loadDetail()
    expect(hoisted.getGenTable, '同步单飞闸应挡住同拍重入').toHaveBeenCalledTimes(1)

    await vm.submitForm()
    expect(hoisted.updateGenTable, '详情未就绪禁止提交保存').not.toHaveBeenCalled()
    expect(vm.submitLoading).toBe(false)

    first.resolve(DETAIL)
    await flushPromises()
    expect(vm.detailLoaded).toBe(true)
    expect(vm.loadFailed).toBe(false)
    expect(vm.detailLoading).toBe(false)
    expect(vm.info.tableName).toBe('sys_demo')
  })

  it('首屏失败进失败态；重试同拍双击只发一次；成功后清失败态并就绪', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    hoisted.getGenTable.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountPage()
    const vm = wrapper.vm as unknown as Vm
    await flushPromises()

    expect(vm.loadFailed).toBe(true)
    expect(vm.detailLoaded).toBe(false)
    expect(vm.detailLoading).toBe(false)

    const retry = deferred<unknown>()
    hoisted.getGenTable.mockReturnValueOnce(retry.promise)
    vm.loadDetail()
    vm.loadDetail()
    expect(hoisted.getGenTable).toHaveBeenCalledTimes(2)
    expect(vm.detailLoading).toBe(true)
    expect(vm.detailLoaded, '重试在飞时仍不得露出空表单').toBe(false)

    retry.resolve(DETAIL)
    await flushPromises()
    expect(vm.loadFailed).toBe(false)
    expect(vm.detailLoaded).toBe(true)
    expect(vm.detailLoading).toBe(false)
    errorSpy.mockRestore()
  })
})
