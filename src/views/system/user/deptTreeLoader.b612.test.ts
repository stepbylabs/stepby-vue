/**
 * b612：用户管理页左侧部门树支路加载器单飞与失败收口。
 *
 * 立项：getDeptTree 同时被首屏 onMounted、TreePanel 刷新按钮与失败重试按钮触发。
 * 此前没有同步闸/票据：刷新连点并发多轮请求，旧失败迟到会在新成功之后把 treeError
 * 重新置 true（树区域被「加载失败」盖掉）；刷新按钮/树区域也没有加载中状态。
 * 本文件钉：在途期间刷新/重试不重复发请求；失败可见；重试成功后错误清除并落地新树。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const hoisted = vi.hoisted(() => ({
  listUser: vi.fn(),
  deptTreeSelect: vi.fn(),
  refreshDeptTreeSelect: vi.fn(),
  getFieldHidden: vi.fn(),
  getConfigKey: vi.fn(),
  route: { query: {}, path: '/system/user', fullPath: '/system/user' }
}))

vi.mock('vue-router', () => ({
  useRoute: () => hoisted.route,
  useRouter: () => ({ replace: vi.fn(() => Promise.resolve()), push: vi.fn(() => Promise.resolve()) })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('@/api/system/user', () => ({
  listUser: (...a: unknown[]) => hoisted.listUser(...a),
  deptTreeSelect: (...a: unknown[]) => hoisted.deptTreeSelect(...a),
  refreshDeptTreeSelect: (...a: unknown[]) => hoisted.refreshDeptTreeSelect(...a),
  changeUserStatus: vi.fn(),
  resetUserPwd: vi.fn(),
  delUser: vi.fn(),
  getUser: vi.fn(),
  anonymizeUserPrecheck: vi.fn(),
  anonymizeUser: vi.fn()
}))

vi.mock('@/api/system/fieldPerm', () => ({
  getFieldHidden: (...a: unknown[]) => hoisted.getFieldHidden(...a)
}))

vi.mock('@/api/system/config', () => ({
  getConfigKey: (...a: unknown[]) => hoisted.getConfigKey(...a)
}))

vi.mock('@/utils/dict', () => ({
  useDict: () => ({ sys_normal_disable: ref([]) })
}))

vi.mock('@/composables/useMobileFilter', () => ({
  useMobileFilter: () => ({ isMobile: ref(false) })
}))

vi.mock('@/utils/passwordRule', () => ({
  usePasswordRule: () => ({ pwdPromptValidator: vi.fn() })
}))

vi.mock('@/composables/useTableColumns', () => ({
  useTableColumns: () => ({
    visibleKeys: ref([
      'userId',
      'userName',
      'nickName',
      'deptName',
      'phonenumber',
      'status',
      'loginIp',
      'loginDate',
      'createTime'
    ]),
    toggle: vi.fn(),
    bindLabels: vi.fn()
  })
}))

vi.mock('@/composables/useSearchPersistence', () => ({
  useSearchPersistence: () => ({
    savedQuery: ref(null),
    saveQuery: vi.fn(),
    clearQuery: vi.fn()
  })
}))

vi.mock('@/composables/queryUrlAuthority', () => ({
  useQueryUrlAuthority: () => ({ markWritten: vi.fn() })
}))

vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    userPrefs: { tableColumns: {} },
    updateUserPrefs: vi.fn()
  })
}))

vi.mock('@/store/modules/user', () => ({
  default: () => ({ userId: 1, roles: ['admin'], permissions: [] })
}))

vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: vi.fn(), msgError: vi.fn(), confirm: vi.fn() }
}))

vi.mock('@/utils/request', () => ({ download: vi.fn() }))

import UserPage from './index.vue'

type Vm = {
  deptTreeLoading: boolean
  treeError: boolean
  deptOptions: Array<{ id: number; label: string; children?: unknown[] }> | undefined
  refreshDeptTree: () => void
  getDeptTree: () => void
}

function mountPage() {
  return shallowMount(UserPage, {
    global: {
      stubs: {
        'el-table': {
          props: ['data'],
          template: '<div><slot v-if="!data || data.length === 0" name="empty" /></div>'
        },
        'el-table-column': { template: '<div />' },
        'el-form': { template: '<div><slot /></div>' },
        'el-form-item': { template: '<div><slot /></div>' },
        'el-row': { template: '<div><slot /></div>' },
        'el-col': { template: '<div><slot /></div>' },
        'el-select': { template: '<div><slot /></div>' },
        'el-option': { template: '<div />' },
        'el-input': { template: '<input />' },
        'el-date-picker': { template: '<div />' },
        'el-switch': { template: '<span />' },
        'el-tag': { template: '<span><slot /></span>' },
        'el-tooltip': { template: '<span><slot /></span>' },
        'el-alert': { template: '<div><slot /></div>' },
        'el-button': { template: '<button><slot /></button>' },
        'list-empty': { template: '<div />' },
        pagination: { template: '<div />' },
        'right-toolbar': { template: '<div />' },
        EmptyState: { template: '<div />' }
      },
      directives: { hasPermi: {}, loading: {}, desensitize: {} }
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

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listUser.mockReset().mockResolvedValue({ rows: [], total: 0 })
  hoisted.deptTreeSelect.mockReset()
  hoisted.refreshDeptTreeSelect.mockReset()
  hoisted.getFieldHidden.mockReset().mockResolvedValue({ data: [] })
  hoisted.getConfigKey.mockReset().mockResolvedValue({ data: '123456' })
})

describe('用户管理页部门树加载器单飞（b612）', () => {
  it('首屏加载在途时刷新被忽略，完成后落地树并复位 loading', async () => {
    const first = deferred<{ data: Array<{ id: number; label: string }> }>()
    hoisted.deptTreeSelect.mockReturnValue(first.promise)
    const w = mountPage()
    await flushPromises()
    const vm = w.vm as unknown as Vm

    expect(hoisted.deptTreeSelect).toHaveBeenCalledTimes(1)
    expect(vm.deptTreeLoading).toBe(true)
    expect(vm.treeError).toBe(false)

    vm.refreshDeptTree()
    vm.refreshDeptTree()
    await flushPromises()
    // 初始请求仍在飞：刷新连点不得再发请求或失效缓存
    expect(hoisted.deptTreeSelect).toHaveBeenCalledTimes(1)
    expect(hoisted.refreshDeptTreeSelect).not.toHaveBeenCalled()

    first.resolve({ data: [{ id: 1, label: '总部' }] })
    await flushPromises()
    expect(vm.deptTreeLoading).toBe(false)
    expect(vm.treeError).toBe(false)
    expect(vm.deptOptions).toEqual([{ id: 1, label: '总部' }])
    w.unmount()
  })

  it('刷新请求失败显示 treeError；在途连点不重复请求；重试成功后清错误并更新树', async () => {
    hoisted.deptTreeSelect.mockResolvedValueOnce({ data: [{ id: 1, label: '旧树' }] })
    const w = mountPage()
    await flushPromises()
    const vm = w.vm as unknown as Vm
    expect(vm.deptOptions).toEqual([{ id: 1, label: '旧树' }])

    const fail = deferred<{ data: unknown }>()
    hoisted.deptTreeSelect.mockReturnValueOnce(fail.promise)
    vm.refreshDeptTree()
    vm.refreshDeptTree()
    await flushPromises()
    expect(hoisted.deptTreeSelect).toHaveBeenCalledTimes(2)
    expect(hoisted.refreshDeptTreeSelect).toHaveBeenCalledTimes(1)
    expect(vm.deptTreeLoading).toBe(true)

    fail.reject(new Error('tree 500'))
    await flushPromises()
    expect(vm.deptTreeLoading).toBe(false)
    expect(vm.treeError).toBe(true)

    const retry = deferred<{ data: Array<{ id: number; label: string }> }>()
    hoisted.deptTreeSelect.mockReturnValueOnce(retry.promise)
    vm.refreshDeptTree()
    vm.refreshDeptTree()
    await flushPromises()
    expect(hoisted.deptTreeSelect).toHaveBeenCalledTimes(3)
    expect(hoisted.refreshDeptTreeSelect).toHaveBeenCalledTimes(2)
    expect(vm.deptTreeLoading).toBe(true)

    retry.resolve({ data: [{ id: 2, label: '新树' }] })
    await flushPromises()
    expect(vm.deptTreeLoading).toBe(false)
    expect(vm.treeError).toBe(false)
    expect(vm.deptOptions).toEqual([{ id: 2, label: '新树' }])
    w.unmount()
  })
})
