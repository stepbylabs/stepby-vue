/**
 * b623：锁屏解锁失败锁定（429 + Retry-After）必须真正成为闸门。
 *
 * 锁屏解锁与登录共用 `login_fail:{user}` 失败计数：5 次错误后进入 10 分钟锁定，
 * 期间**即使密码正确**也返回 429。此前 lock.vue 只做抖动 + 清空密码，按钮仍可
 * 无限提交——用户看到的是"密码对了也解不开"，且每次重试都再换一条 429。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, params?: Record<string, unknown>) => (params ? `${k}:${String(params.seconds)}` : k)
    })
  }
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

afterEach(() => {
  vi.useRealTimers()
})

describe('锁屏解锁失败计数锁定（b623）', () => {
  it('429 带 42 秒 Retry-After：按钮与输入框禁用、显示剩余秒数，锁定期内不再发请求', async () => {
    vi.useFakeTimers()
    hoisted.unlockScreenApi.mockRejectedValue(Object.assign(new Error('locked'), { retryAfterSeconds: 42 }))
    const w = mountLock()
    await flushPromises()

    const input = w.find('input')
    await input.setValue('secret')
    await w.find('.unlock-btn').trigger('click')
    await flushPromises()

    expect(hoisted.unlockScreenApi).toHaveBeenCalledTimes(1)
    const btn = w.find('.unlock-btn')
    expect((btn.element as HTMLButtonElement).disabled).toBe(true)
    expect((input.element as HTMLInputElement).disabled).toBe(true)
    expect(w.find('.lock-retry').text()).toContain('common.retryAfterSeconds:42')

    // 锁定期内即使输入密码再点（含回车）也不得再发请求
    await input.setValue('secret-again')
    await w.find('.unlock-btn').trigger('click')
    await input.trigger('keyup.enter')
    await flushPromises()
    expect(hoisted.unlockScreenApi).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(42_000)
    await flushPromises()
    expect((w.find('.unlock-btn').element as HTMLButtonElement).disabled).toBe(false)
    expect((w.find('input').element as HTMLInputElement).disabled).toBe(false)
    expect(w.find('.lock-retry').exists()).toBe(false)
    w.unmount()
  })

  it('普通密码错误（无 Retry-After）保持原行为：不禁用、不显示倒计时', async () => {
    hoisted.unlockScreenApi.mockRejectedValue(new Error('wrong password'))
    const w = mountLock()
    await flushPromises()

    await w.find('input').setValue('bad')
    await w.find('.unlock-btn').trigger('click')
    await flushPromises()

    expect((w.find('.unlock-btn').element as HTMLButtonElement).disabled).toBe(false)
    expect(w.find('.lock-retry').exists()).toBe(false)
    w.unmount()
  })
})
