/**
 * b607：租户域名面板与租户自建导航的行级写动作闸。
 *
 * 立的案：`confirmAction` 只在确认框停留期间通过全局互斥挡住双击，确认通过后请求在途时
 * 再次点击会重新弹框并重复执行；验证接口没有确认框，双击直接发两次外部 DNS 校验。
 * 两页的删除/设主/验证/启停必须共享 `useRowActionGuard` 的行级同步闸与 loading 态。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listTenantDomain: vi.fn(),
  verifyTenantDomain: vi.fn(),
  setPrimaryTenantDomain: vi.fn(),
  delTenantDomain: vi.fn(),
  changeTenantDomainStatus: vi.fn(),
  listTenantNav: vi.fn(),
  tenantNavOptions: vi.fn(),
  delTenantNav: vi.fn(),
  listTenant: vi.fn(),
  confirmAction: vi.fn(async () => true)
}))

vi.mock('@/api/system/tenantDomain', () => ({
  listTenantDomain: (...a: unknown[]) => hoisted.listTenantDomain(...a),
  addTenantDomain: vi.fn(),
  verifyTenantDomain: (...a: unknown[]) => hoisted.verifyTenantDomain(...a),
  setPrimaryTenantDomain: (...a: unknown[]) => hoisted.setPrimaryTenantDomain(...a),
  changeTenantDomainStatus: (...a: unknown[]) => hoisted.changeTenantDomainStatus(...a),
  delTenantDomain: (...a: unknown[]) => hoisted.delTenantDomain(...a)
}))
vi.mock('@/api/system/tenantNav', () => ({
  listTenantNav: (...a: unknown[]) => hoisted.listTenantNav(...a),
  tenantNavOptions: (...a: unknown[]) => hoisted.tenantNavOptions(...a),
  addTenantNav: vi.fn(),
  updateTenantNav: vi.fn(),
  delTenantNav: (...a: unknown[]) => hoisted.delTenantNav(...a)
}))
vi.mock('@/api/system/tenant', () => ({
  listTenant: (...a: unknown[]) => hoisted.listTenant(...a)
}))
vi.mock('@/store/modules/user', () => ({ default: () => ({ tenantId: 0 }) }))
vi.mock('@/utils/permission', () => ({ checkPermi: () => true }))
vi.mock('@/utils/confirm', () => ({ confirmAction: () => hoisted.confirmAction() }))
vi.mock('@/utils/dict', () => ({ useDict: () => ({ sys_normal_disable: { value: [] } }) }))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import TenantDomainPanel from './TenantDomainPanel.vue'
import TenantNav from './nav/index.vue'

const stubs = {
  'el-alert': true,
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-table': true,
  'el-table-column': true,
  'el-dialog': true,
  'el-form': true,
  'el-form-item': true,
  'el-input': true,
  'el-input-number': true,
  'el-select': true,
  'el-option': true,
  'el-radio-group': true,
  'el-radio': true,
  'el-switch': true,
  'el-tag': true,
  'el-tooltip': true,
  'el-empty': true,
  'el-card': { template: '<div><slot /></div>' },
  'el-result': true,
  'el-descriptions': true,
  'el-descriptions-item': true
}
const globalOptions = {
  stubs,
  directives: { hasPermi: () => {}, loading: () => {} },
  mocks: {
    $modal: { msgSuccess: vi.fn(), msgError: vi.fn(), msgWarning: vi.fn() }
  }
}

type DomainVm = {
  rows: unknown[]
  statusLoadingIds: number[]
  handleVerify: (row: Record<string, unknown>) => Promise<void>
  handleSetPrimary: (row: Record<string, unknown>) => Promise<void>
  handleDelete: (row: Record<string, unknown>) => Promise<void>
}
type NavVm = {
  deletingIds: number[]
  handleDelete: (row: Record<string, unknown>) => Promise<void>
}

const domainRow = {
  domainId: 101,
  domain: 'x.example.com',
  domainType: '1',
  verifyStatus: '0',
  isPrimary: '1',
  status: '0'
}
const navRow = { l3Id: 55, refMenuName: 'Menu' }

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listTenantDomain.mockResolvedValue({ data: [] })
  hoisted.listTenantNav.mockResolvedValue({ data: [] })
  hoisted.tenantNavOptions.mockResolvedValue({ data: [] })
  hoisted.listTenant.mockResolvedValue({ data: [] })
})

describe('TenantDomainPanel 行级写动作闸（b607）', () => {
  it('验证接口无确认框：双击只发一次校验，请求在途期间该行显示 loading', async () => {
    let resolveVerify: ((v: unknown) => void) | undefined
    hoisted.verifyTenantDomain.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveVerify = r
        })
    )
    const w = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: globalOptions
    })
    await flushPromises()
    const vm = w.vm as unknown as DomainVm
    const p1 = vm.handleVerify(domainRow)
    const p2 = vm.handleVerify(domainRow)
    await flushPromises()

    expect(hoisted.verifyTenantDomain).toHaveBeenCalledTimes(1)
    expect(vm.statusLoadingIds).toContain(101)
    resolveVerify?.({ data: { verified: false, txtRecord: '_verify', txtValue: 'v' } })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vm.statusLoadingIds).not.toContain(101)
  })

  it('设主双击：确认框只弹一次，确认后请求在途时再次点击不再弹框也不重复写入', async () => {
    let resolveSet: ((v: unknown) => void) | undefined
    hoisted.setPrimaryTenantDomain.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveSet = r
        })
    )
    const w = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: globalOptions
    })
    await flushPromises()
    const vm = w.vm as unknown as DomainVm
    const p1 = vm.handleSetPrimary(domainRow)
    const p2 = vm.handleSetPrimary(domainRow)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.setPrimaryTenantDomain).toHaveBeenCalledTimes(1)
    expect(vm.statusLoadingIds).toContain(101)
    resolveSet?.({ data: null })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vm.statusLoadingIds).not.toContain(101)
  })

  it('删除双击：与设主/验证共享同一行闸，只确认并删除一次', async () => {
    let resolveDel: ((v: unknown) => void) | undefined
    hoisted.delTenantDomain.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveDel = r
        })
    )
    const w = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: globalOptions
    })
    await flushPromises()
    const vm = w.vm as unknown as DomainVm
    const p1 = vm.handleDelete(domainRow)
    const p2 = vm.handleDelete(domainRow)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.delTenantDomain).toHaveBeenCalledTimes(1)
    resolveDel?.({ data: null })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vm.statusLoadingIds).not.toContain(101)
  })
})

describe('租户自建导航删除行级闸（b607）', () => {
  it('删除双击：确认与删除在途时第二次点击被同步闸挡住', async () => {
    let resolveDel: ((v: unknown) => void) | undefined
    hoisted.delTenantNav.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveDel = r
        })
    )
    const w = shallowMount(TenantNav, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as NavVm
    const p1 = vm.handleDelete(navRow)
    const p2 = vm.handleDelete(navRow)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.delTenantNav).toHaveBeenCalledTimes(1)
    expect(vm.deletingIds).toContain(55)
    resolveDel?.({ data: null })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vm.deletingIds).not.toContain(55)
  })
})
