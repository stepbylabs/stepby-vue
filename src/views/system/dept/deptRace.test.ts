/**
 * dept「修改/新增」详情身份竞态的回归锁（b195）。
 *
 * 立的案：dept 的 handleUpdate/handleAdd 先 `await loadDeptOptions()` 取父部门树，
 * 树加载完成后才调 crudHandleUpdate/crudHandleAdd（后者内部才 detailGuard.begin()）。
 * 取票顺序于是退化成"树到达顺序"而非"点击顺序"：先点 A（树慢）再点 B（树快）时，
 * B 先开详情，随后 A 的旧树返回再开一次 ⇒ 最终表单写入 A 的 deptId，保存即改错对象；
 * 旧树还会覆盖 B 弹窗里的下拉选项。
 *
 * 本文件用可手动 resolve 的 Promise 模拟"旧响应晚于新响应到达"，断言：
 * ① 最终只打开最新那次点击（B）的详情；② 旧树（A）不得覆盖下拉选项；
 * ③ 树加载失败时不开弹窗（b134）；④ 正控：单次点击正常打开。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const hoisted = vi.hoisted(() => ({
  listDept: vi.fn(),
  listDeptExcludeChild: vi.fn(),
  getDept: vi.fn(),
  crudHandleAdd: vi.fn(),
  crudHandleUpdate: vi.fn(),
  msgError: vi.fn()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})
vi.mock('@/utils/dict', () => ({
  useDict: () => ({ sys_normal_disable: ref([]) })
}))
vi.mock('@/composables/useMobileFilter', () => ({ useMobileFilter: () => ({ isMobile: ref(false) }) }))
vi.mock('@/composables/useTreeTableSort', () => ({
  useTreeTableSort: () => ({
    isExpandAll: ref(true),
    refreshTable: vi.fn(),
    toggleExpandAll: vi.fn(),
    recordOriginalOrders: vi.fn(),
    sortLoading: ref(false),
    handleSaveSort: vi.fn()
  })
}))
vi.mock('@/composables/useRowActionGuard', () => ({
  useRowActionGuard: () => ({ guarded: (fn: unknown) => fn })
}))
vi.mock('@/composables/useCrudTable', () => ({
  resetQueryDefaults: vi.fn(),
  useCrudTable: () => ({
    dataList: ref([]),
    open: ref(false),
    loading: ref(false),
    submitLoading: ref(false),
    showSearch: ref(true),
    title: ref(''),
    getList: vi.fn(),
    loadError: ref(false),
    retryLoad: vi.fn(),
    beforeDialogClose: vi.fn(),
    cancel: vi.fn(),
    handleAdd: hoisted.crudHandleAdd,
    handleUpdate: hoisted.crudHandleUpdate,
    submitForm: vi.fn()
  })
}))
vi.mock('@/api/system/dept', () => ({
  listDept: (...a: unknown[]) => hoisted.listDept(...a),
  listDeptExcludeChild: (...a: unknown[]) => hoisted.listDeptExcludeChild(...a),
  getDept: (...a: unknown[]) => hoisted.getDept(...a),
  delDept: vi.fn(),
  addDept: vi.fn(),
  updateDept: vi.fn(),
  updateDeptSort: vi.fn()
}))
vi.mock('@/api/system/user', () => ({ refreshDeptTreeSelect: vi.fn() }))
vi.mock('@/plugins/modal', () => ({
  default: {
    msgSuccess: vi.fn(),
    msgError: hoisted.msgError,
    msgWarning: vi.fn(),
    msgInfo: vi.fn()
  }
}))
vi.mock('@/utils/stepby', () => ({ handleTree: (rows: unknown) => rows }))
vi.mock('@/utils/permission', () => ({
  checkPermi: () => true,
  checkRole: () => true
}))

import Dept from './index.vue'

const stubs = {
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-tree': { template: '<div />' },
  'el-pagination': { template: '<div />' },
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>', props: ['modelValue'] },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio-button': { template: '<div><slot /></div>' },
  'el-button': { template: '<button @click="$emit(\'click\')"><slot /></button>', emits: ['click'] },
  'el-tree-select': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-radio': { template: '<div><slot /></div>' },
  'el-input-number': { template: '<input />' },
  'dict-tag': { template: '<span />' },
  'list-empty': { template: '<div />' },
  'right-toolbar': { template: '<div />' }
}

type Deferred<T> = { resolve: (v: T) => void; reject: (e: unknown) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  ;(promise as Promise<T> & Deferred<T>).resolve = resolve
  ;(promise as Promise<T> & Deferred<T>).reject = reject
  return promise as Promise<T> & Deferred<T>
}

function mountPage() {
  return shallowMount(Dept, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('dept 详情身份竞态（b195）', () => {
  it('旧树（A）晚于新树（B）到达：只打开 B 的详情，且下拉选项是 B 的树', async () => {
    const trees: Array<Deferred<{ data: unknown[] }>> = []
    hoisted.listDeptExcludeChild.mockImplementation(() => {
      const d = deferred<{ data: unknown[] }>()
      trees.push(d)
      return d
    })

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      handleUpdate: (row: { deptId: number }) => Promise<void>
      deptOptions: Array<{ deptId: number }>
    }

    const pA = vm.handleUpdate({ deptId: 1 })
    const pB = vm.handleUpdate({ deptId: 2 })
    await flushPromises()
    expect(trees).toHaveLength(2)

    // 新点击（B，tree[1]）先返回
    trees[1].resolve({ data: [{ deptId: 20 }] })
    await pB
    expect(hoisted.crudHandleUpdate).toHaveBeenCalledTimes(1)
    expect(vm.deptOptions.map((d) => d.deptId)).toEqual([20])

    // 旧点击（A，tree[0]）后返回——旧票不得再落地，也不得覆盖 B 的下拉选项
    trees[0].resolve({ data: [{ deptId: 10 }] })
    await pA
    expect(hoisted.crudHandleUpdate).toHaveBeenCalledTimes(1)
    expect(vm.deptOptions.map((d) => d.deptId)).toEqual([20])
  })

  it('树加载失败时不打开表单（b134）', async () => {
    hoisted.listDeptExcludeChild.mockRejectedValue(new Error('network'))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as { handleUpdate: (row: { deptId: number }) => Promise<void> }

    await vm.handleUpdate({ deptId: 3 })
    expect(hoisted.crudHandleUpdate).not.toHaveBeenCalled()
    expect(hoisted.msgError).toHaveBeenCalledWith('dept.tip.parentTreeLoadFailed')
  })

  it('正控：单次点击正常打开详情', async () => {
    hoisted.listDeptExcludeChild.mockResolvedValue({ data: [{ deptId: 30 }] })
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      handleUpdate: (row: { deptId: number }) => Promise<void>
      deptOptions: Array<{ deptId: number }>
    }

    await vm.handleUpdate({ deptId: 4 })
    expect(hoisted.crudHandleUpdate).toHaveBeenCalledTimes(1)
    expect(vm.deptOptions.map((d) => d.deptId)).toEqual([30])
  })
})
