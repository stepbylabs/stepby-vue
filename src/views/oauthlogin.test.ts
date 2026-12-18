/**
 * OAuth 回调登录落地（b619）。
 *
 * 立的案：`/oauth-login?token=...` 此前绕过 `userStore.applyLoginToken()` 直接 `setToken`
 * 并只初始化通知/锁屏：漏掉 SW 会话缓存清理、密码复杂度档位复位；若当前页已有另一账号
 * 的会话（白名单允许直达），旧用户态/动态路由/菜单/偏好全部留在新 token 下继续渲染。
 * 本文件钉住三条：
 * ① 新 token 且存在不同旧 token ⇒ 先 clearLocalSession 再 applyLoginToken；
 * ② 无旧 token 或同 token ⇒ 不误清场，但一律走 applyLoginToken；
 * ③ 落地后按 redirect 参数跳转并带上 oauthWelcome。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'

const h = vi.hoisted(() => ({
  getToken: vi.fn(),
  clearLocalSession: vi.fn(),
  applyLoginToken: vi.fn(),
  bindOauth: vi.fn(() => Promise.resolve()),
  stashPendingHandoff: vi.fn(() => true),
  isSafeRedirect: vi.fn(() => true),
  readUrlQueryScalar: vi.fn((value: unknown) =>
    Array.isArray(value) ? value[0] : typeof value === 'string' ? value : undefined
  )
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})
vi.mock('element-plus', async (orig) => {
  const actual = await orig<typeof import('element-plus')>()
  return { ...actual, ElMessage: { success: vi.fn(), error: vi.fn() } }
})
vi.mock('@/utils/auth', () => ({ getToken: h.getToken }))
vi.mock('@/api/oauth', () => ({ bindOauth: h.bindOauth }))
vi.mock('@/store/modules/user', () => ({
  default: () => ({ clearLocalSession: h.clearLocalSession, applyLoginToken: h.applyLoginToken })
}))
vi.mock('@/settings', () => ({ default: { footerContent: '' } }))
vi.mock('@/utils/oauth', () => ({ stashPendingHandoff: h.stashPendingHandoff }))
vi.mock('@/utils/redirect', () => ({ isSafeRedirect: h.isSafeRedirect }))
vi.mock('@/utils/queryUrl', () => ({ readUrlQueryScalar: h.readUrlQueryScalar }))

import { createRouter, createMemoryHistory } from 'vue-router'
import OAuthLogin from './oauthlogin.vue'

async function mountAt(url: string): Promise<{ wrapper: VueWrapper; router: ReturnType<typeof createRouter> }> {
  const Page = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/oauth-login', component: Page },
      { path: '/dashboard', component: Page },
      { path: '/:pathMatch(.*)*', component: Page }
    ]
  })
  await router.push(url)
  await router.isReady()
  const wrapper = mount(OAuthLogin, {
    global: {
      plugins: [router],
      stubs: {
        'el-icon': true,
        'el-button': true,
        'el-login-footer': true,
        Loading: true
      }
    }
  })
  await flushPromises()
  return { wrapper, router }
}

describe('views/oauthlogin 登录落地（b619）', () => {
  beforeEach(() => {
    h.getToken.mockReset()
    h.clearLocalSession.mockClear()
    h.applyLoginToken.mockClear()
    h.bindOauth.mockClear()
    h.stashPendingHandoff.mockClear()
    h.isSafeRedirect.mockReset().mockReturnValue(true)
  })

  it('换账号 token：先清上一会话，再走统一 applyLoginToken，并跳回目标页', async () => {
    h.getToken.mockReturnValue('old-token')
    const { wrapper, router } = await mountAt('/oauth-login?token=new-token&username=bob&redirect=/dashboard')
    expect(h.clearLocalSession).toHaveBeenCalledTimes(1)
    expect(h.applyLoginToken).toHaveBeenCalledTimes(1)
    expect(h.applyLoginToken).toHaveBeenCalledWith('new-token')
    expect(h.clearLocalSession.mock.invocationCallOrder[0]).toBeLessThan(h.applyLoginToken.mock.invocationCallOrder[0])
    expect(router.currentRoute.value.path).toBe('/dashboard')
    expect(router.currentRoute.value.query.oauthWelcome).toBe('bob')
    wrapper.unmount()
  })

  it('无旧会话：只调用 applyLoginToken，不误清偏好', async () => {
    h.getToken.mockReturnValue(undefined)
    const { wrapper } = await mountAt('/oauth-login?token=fresh-token')
    expect(h.clearLocalSession).not.toHaveBeenCalled()
    expect(h.applyLoginToken).toHaveBeenCalledTimes(1)
    expect(h.applyLoginToken).toHaveBeenCalledWith('fresh-token')
    wrapper.unmount()
  })

  it('旧 token 与新 token 相同：不重置当前本地偏好，但仍经统一落地通道', async () => {
    h.getToken.mockReturnValue('same-token')
    const { wrapper } = await mountAt('/oauth-login?token=same-token')
    expect(h.clearLocalSession).not.toHaveBeenCalled()
    expect(h.applyLoginToken).toHaveBeenCalledWith('same-token')
    wrapper.unmount()
  })
})
