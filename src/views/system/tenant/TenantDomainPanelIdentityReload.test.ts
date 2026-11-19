/**
 * 平台代管域名面板：切换目标租户（props.tenantId）必须重新取数（b212，写侧跨租户事故防回归）。
 *
 * 立的案：host（domain/index.vue）的租户下拉复用同一个 TenantDomainPanel 实例（无 :key、无 @change）。
 * 旧实现只有 onMounted(loadList)：切租户后 rows 停在旧租户的域名行，而验证/设主/启停/删除
 * 只按 row.domainId（后端按行归属执行）⇒ 操作者以为在管 B，实际改了 A 的域名（跨租户写错对象）。
 *
 * 判据：
 * ① 切换 props.tenantId A→B ⇒ listTenantDomain 必须以 B 再次被调用，rows 反映 B（不残留 A）；
 * ② 竞态：A 请求慢、B 请求快，A 后到不得覆盖 B（listGuard 判票）；
 * ③ 正控：同一 tenantId 不重复取数（watch 只在身份变化时触发一次，onMounted 首次）。
 *
 * 证伪：摘掉组件内 watch(() => props.tenantId, ...) 后，①②精确变红；还原后全绿。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listTenantDomain: vi.fn(),
  resolveSlowA: null as null | ((v: unknown) => void)
}))

vi.mock('@/api/system/tenantDomain', () => ({
  listTenantDomain: (...a: unknown[]) => hoisted.listTenantDomain(...a),
  addTenantDomain: vi.fn(),
  verifyTenantDomain: vi.fn(),
  setPrimaryTenantDomain: vi.fn(),
  changeTenantDomainStatus: vi.fn(),
  delTenantDomain: vi.fn()
}))

vi.mock('@/store/modules/user', () => ({ default: () => ({ tenantId: 0 }) }))
vi.mock('@/utils/permission', () => ({ checkPermi: () => true }))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import TenantDomainPanel from './TenantDomainPanel.vue'

const stubs = {
  'el-alert': true,
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': true,
  'el-dialog': { template: '<div><slot /></div>' },
  'el-form': { template: '<form><slot /></form>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': true,
  'el-select': { template: '<div><slot /></div>' },
  'el-option': true,
  'el-tag': true,
  'el-tooltip': { template: '<div><slot /></div>' }
}

function rowsFor(tenantId: number) {
  return [{ domainId: tenantId * 100 + 1, domain: `tenant-${tenantId}.example.com` }]
}

beforeEach(() => {
  hoisted.resolveSlowA = null
  hoisted.listTenantDomain.mockReset()
  hoisted.listTenantDomain.mockImplementation((tid: unknown) => Promise.resolve({ data: rowsFor(Number(tid)) }))
})

describe('平台代管域名面板：目标租户切换重载（b212）', () => {
  it('① 切换 tenantId A→B 必须以 B 重新取数，列表不残留 A', async () => {
    const wrapper = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: { stubs, directives: { hasPermi: () => {} } }
    })
    await flushPromises()
    expect(hoisted.listTenantDomain).toHaveBeenCalledWith(11)
    expect((wrapper.vm as unknown as { rows: unknown[] }).rows).toEqual(rowsFor(11))

    await wrapper.setProps({ tenantId: 22 })
    await flushPromises()

    expect(hoisted.listTenantDomain).toHaveBeenCalledWith(22)
    expect((wrapper.vm as unknown as { rows: unknown[] }).rows).toEqual(rowsFor(22))
    wrapper.unmount()
  })

  it('② 竞态：A 请求慢、B 请求快，A 后到不得覆盖 B', async () => {
    hoisted.listTenantDomain.mockImplementation((tid: unknown) => {
      if (tid === 11) {
        return new Promise((r) => {
          hoisted.resolveSlowA = r
        })
      }
      return Promise.resolve({ data: rowsFor(Number(tid)) })
    })
    const wrapper = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: { stubs, directives: { hasPermi: () => {} } }
    })
    await flushPromises()
    // A 在途时切到 B
    await wrapper.setProps({ tenantId: 22 })
    await flushPromises()
    expect((wrapper.vm as unknown as { rows: unknown[] }).rows).toEqual(rowsFor(22))
    // 放行慢的 A 响应
    hoisted.resolveSlowA?.({ data: rowsFor(11) })
    await flushPromises()
    expect((wrapper.vm as unknown as { rows: unknown[] }).rows).toEqual(rowsFor(22))
    wrapper.unmount()
  })

  it('③ 正控：同一 tenantId 不因无关更新重复取数', async () => {
    const wrapper = shallowMount(TenantDomainPanel, {
      props: { tenantId: 11 },
      global: { stubs, directives: { hasPermi: () => {} } }
    })
    await flushPromises()
    const callsAfterMount = hoisted.listTenantDomain.mock.calls.length
    await wrapper.setProps({ tenantName: 'changed-but-same-tenant' })
    await flushPromises()
    expect(hoisted.listTenantDomain.mock.calls.length).toBe(callsAfterMount)
    wrapper.unmount()
  })
})
