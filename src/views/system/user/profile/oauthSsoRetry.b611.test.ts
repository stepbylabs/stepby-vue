/**
 * b611：个人中心 OAuth 绑定面板 / SSO 已授权应用面板的"加载失败重试"必须同步单飞。
 *
 * 立项：两页的 retry 由 ListEmpty 的 @retry 直接绑到 load()，原来是 loading=true 后
 * 立即 await，没有同步早退；失败空态下连点重试会并行发多轮请求，先发的旧失败迟到
 * 会把后发成功刚渲染的列表清空并重新点成"加载失败"。本文件钉：
 * 1. 首屏失败 → 失败态可见；
 * 2. 重试连点两次只补发一轮请求，成功后列表恢复且失败态消失。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listMyBindings: vi.fn(),
  listEnabledProviders: vi.fn(),
  getAuthorizeUrl: vi.fn(),
  unbindOauth: vi.fn(),
  listSsoGrants: vi.fn(),
  revokeSsoGrant: vi.fn()
}))

vi.mock('@/api/oauth', () => ({
  listMyBindings: (...a: unknown[]) => hoisted.listMyBindings(...a),
  listEnabledProviders: (...a: unknown[]) => hoisted.listEnabledProviders(...a),
  getAuthorizeUrl: (...a: unknown[]) => hoisted.getAuthorizeUrl(...a),
  unbindOauth: (...a: unknown[]) => hoisted.unbindOauth(...a)
}))

vi.mock('@/api/sso', () => ({
  listSsoGrants: (...a: unknown[]) => hoisted.listSsoGrants(...a),
  revokeSsoGrant: (...a: unknown[]) => hoisted.revokeSsoGrant(...a)
}))

vi.mock('@/composables/useRowActionGuard', () => ({
  useRowActionGuard: () => ({
    guarded: async (_id: unknown, _confirm: unknown, run: () => Promise<void>) => {
      await run()
    },
    runningIds: []
  })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import OauthBinding from './oauth.vue'
import SsoGrants from './ssoGrants.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-icon': { template: '<span><slot /></span>' },
  'el-tooltip': { template: '<div><slot /></div>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}</div>' },
  'el-divider': { template: '<div><slot /></div>' },
  'el-avatar': { template: '<span><slot /></span>' },
  'el-empty': { template: '<div />' },
  'svg-icon': { template: '<i />' },
  'el-button': {
    props: ['loading'],
    emits: ['click'],
    template: '<button class="btn-stub" @click="$emit(\'click\')"><slot /></button>'
  },
  ListEmpty: {
    props: ['loadError'],
    emits: ['retry'],
    template:
      '<div class="list-empty-stub" :data-error="String(loadError)"><button class="retry-stub" @click="$emit(\'retry\')">retry</button></div>'
  }
}

const globalOptions = { stubs, directives: { loading: {} } }

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listMyBindings.mockReset()
  hoisted.listEnabledProviders.mockReset()
  hoisted.listSsoGrants.mockReset()
})

describe('OAuth 绑定面板重试单飞（b611）', () => {
  it('首屏失败后重试连点只补发一轮，成功后渲染绑定列表', async () => {
    hoisted.listMyBindings.mockRejectedValueOnce(new Error('net down'))
    hoisted.listEnabledProviders.mockResolvedValueOnce({ data: [] })

    const wrapper = mount(OauthBinding, { global: globalOptions })
    await flushPromises()
    const empty = wrapper.find('.list-empty-stub')
    expect(empty.attributes('data-error')).toBe('true')
    expect(hoisted.listMyBindings).toHaveBeenCalledTimes(1)

    let release: (v: unknown) => void = () => {}
    hoisted.listMyBindings.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    hoisted.listEnabledProviders.mockResolvedValueOnce({ data: [] })
    await empty.find('.retry-stub').trigger('click')
    await empty.find('.retry-stub').trigger('click')
    await flushPromises()
    expect(hoisted.listMyBindings).toHaveBeenCalledTimes(2)
    expect(hoisted.listEnabledProviders).toHaveBeenCalledTimes(2)

    release({ data: [{ provider: 'github', providerName: 'GitHub' }] })
    await flushPromises()
    expect(wrapper.text()).toContain('GitHub')
    expect(wrapper.find('.list-empty-stub').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('SSO 已授权应用重试单飞（b611）', () => {
  it('首屏失败后重试连点只补发一轮，成功后渲染授权列表', async () => {
    hoisted.listSsoGrants.mockRejectedValueOnce(new Error('net down'))

    const wrapper = mount(SsoGrants, { global: globalOptions })
    await flushPromises()
    const empty = wrapper.find('.list-empty-stub')
    expect(empty.attributes('data-error')).toBe('true')
    expect(hoisted.listSsoGrants).toHaveBeenCalledTimes(1)

    let release: (v: unknown) => void = () => {}
    hoisted.listSsoGrants.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await empty.find('.retry-stub').trigger('click')
    await empty.find('.retry-stub').trigger('click')
    await flushPromises()
    expect(hoisted.listSsoGrants).toHaveBeenCalledTimes(2)

    release({ data: [{ clientId: 'app1', clientName: '演示应用', scopes: [] }] })
    await flushPromises()
    expect(wrapper.text()).toContain('演示应用')
    expect(wrapper.find('.list-empty-stub').exists()).toBe(false)
    wrapper.unmount()
  })
})
