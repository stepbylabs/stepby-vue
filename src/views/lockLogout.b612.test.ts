/**
 * b612：锁屏页退出登录与解锁互斥。
 *
 * 此前「退出登录」没有同步在途闸：连点会并发两次 userStore.logOut（两次远程登出 +
 * 两次跨标签页会话广播）；解锁请求在飞时点退出，迟到的解锁响应还会把页面 replace
 * 回锁屏路径。本文件钉：连点只走一次 logOut；解锁在飞时退出被拒且按钮禁用。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  logOut: vi.fn(),
  unlockScreenApi: vi.fn(),
  lockStoreUnlock: vi.fn(),
  push: vi.fn(() => Promise.resolve()),
  replace: vi.fn(() => Promise.resolve()),
  userStore: null as unknown as Record<string, unknown>,
  lockStore: null as unknown as Record<string, unknown>
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: hoisted.push, replace: hoisted.replace })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('@/store/modules/user', () => ({
  default: () => hoisted.userStore
}))

vi.mock('@/store/modules/lock', () => ({
  default: () => hoisted.lockStore
}))

vi.mock('@/api/login', () => ({
  unlockScreen: (...a: unknown[]) => hoisted.unlockScreenApi(...a)
}))

vi.mock('@/utils/avatarFallback', () => ({
  createAvatarErrorHandler: () => vi.fn()
}))

vi.mock('@/assets/images/profile.webp', () => ({ default: 'avatar.png' }))

import LockPage from './lock.vue'

const stubs = {
  'el-icon': { template: '<i><slot /></i>' },
  Lock: { template: '<span />' },
  Transition: { template: '<div><slot /></div>' },
  'el-button': {
    props: ['loading', 'disabled'],
    emits: ['click'],
    template:
      '<button class="logout-btn" :data-loading="String(!!loading)" :disabled="!!disabled" @click="$emit(\'click\')"><slot /></button>'
  }
}

function mountLock() {
  return mount(LockPage, { global: { stubs } })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.userStore = {
    avatar: '',
    nickName: 'tester',
    logOut: (...a: unknown[]) => hoisted.logOut(...a)
  }
  hoisted.lockStore = {
    storageOk: true,
    lockPath: '/dashboard',
    unlockScreen: (...a: unknown[]) => hoisted.lockStoreUnlock(...a)
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

describe('锁屏页退出登录闸（b612 / b623）', () => {
  it('连点退出登录只发一次 logOut；锁态保留到登出落定，完成后解锁并只跳转一次 /login', async () => {
    let release!: () => void
    hoisted.logOut.mockReturnValue(new Promise<void>((r) => (release = r)))
    const w = mountLock()
    await flushPromises()

    const btn = w.find('.logout-btn')
    await btn.trigger('click')
    await btn.trigger('click')
    await flushPromises()
    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    expect(btn.attributes('data-loading')).toBe('true')
    // b623：登出请求未落定前不得解屏——否则此刻刷新页面会绕过锁屏。
    expect(hoisted.lockStoreUnlock).not.toHaveBeenCalled()

    release()
    await flushPromises()
    expect(hoisted.lockStoreUnlock).toHaveBeenCalledTimes(1)
    expect(hoisted.push).toHaveBeenCalledTimes(1)
    expect(hoisted.push).toHaveBeenCalledWith('/login')
    expect(btn.attributes('data-loading')).toBe('false')
    w.unmount()
  })

  it('远程登出失败仍要在本地解屏并回登录页（不把用户困在锁屏页）', async () => {
    hoisted.logOut.mockRejectedValue(new Error('network down'))
    const w = mountLock()
    await flushPromises()

    await w.find('.logout-btn').trigger('click')
    await flushPromises()
    expect(hoisted.lockStoreUnlock).toHaveBeenCalledTimes(1)
    expect(hoisted.push).toHaveBeenCalledWith('/login')
    w.unmount()
  })

  it('解锁请求在飞时点退出：不发起 logOut，退出按钮 disabled 且处理函数直接早退', async () => {
    let releaseUnlock!: () => void
    hoisted.unlockScreenApi.mockReturnValue(new Promise<void>((r) => (releaseUnlock = r)))
    const w = mountLock()
    await flushPromises()

    await w.find('input').setValue('secret')
    await w.find('.unlock-btn').trigger('click')
    await flushPromises()
    expect(hoisted.unlockScreenApi).toHaveBeenCalledTimes(1)

    const btn = w.find('.logout-btn')
    expect((btn.element as HTMLButtonElement).disabled).toBe(true)
    await btn.trigger('click')
    const vm = w.vm as unknown as { goLogin: () => Promise<void> }
    await vm.goLogin()
    await flushPromises()
    expect(hoisted.logOut).not.toHaveBeenCalled()
    expect(hoisted.push).not.toHaveBeenCalled()

    releaseUnlock()
    await flushPromises()
    w.unmount()
  })
})
