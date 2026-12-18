/**
 * 登录页验证码读取失败的结局（b142）。
 *
 * 立的案：`getCode()` 的 catch 把 `captchaEnabled = false` —— 一次网络故障被读成
 * 「后端关闭了验证码」，于是**验证码输入框整个消失**，用户在看起来不需要验证码的
 * 表单上提交；后端仍要校验 ⇒ 必然失败，且界面上没有任何解释。
 *
 * 本文件钉三件事：
 * ① 读取失败时验证码输入框仍在、失败条可见、有重试入口；
 * ② 重试成功后图片出现、失败条消失；
 * ③ 提交闸：uuid 缺失时点击登录不得打出 /login（对照组：uuid 就绪时照常提交）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { VNode } from 'vue'
import type { VueWrapper } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  getCodeImg: vi.fn(),
  login: vi.fn(() => Promise.resolve()),
  applyLoginToken: vi.fn(),
  push: vi.fn(() => Promise.resolve()),
  warning: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  confirm: vi.fn(),
  bindOauth: vi.fn<(handoff: string) => Promise<unknown>>(() => Promise.resolve({})),
  takePendingHandoff: vi.fn<() => string | null>(() => null),
  startRetryLock: vi.fn(),
  webauthnSupported: false,
  webauthnLoginStart: vi.fn(),
  webauthnLoginFinish: vi.fn(),
  assertionToDto: vi.fn((...args: unknown[]) => ({ args })),
  classifyWebauthnFailure: vi.fn((..._args: unknown[]) => 'unknown')
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})
vi.mock('element-plus', async (orig) => {
  const actual = await orig<typeof import('element-plus')>()
  return {
    ...actual,
    ElMessage: {
      warning: hoisted.warning,
      error: hoisted.error,
      success: hoisted.success,
      info: hoisted.info
    },
    ElMessageBox: { ...(actual.ElMessageBox || {}), confirm: hoisted.confirm }
  }
})
vi.mock('@/api/login', () => ({ getCodeImg: (...a: unknown[]) => hoisted.getCodeImg(...a) }))
vi.mock('@/api/oauth', () => ({
  listEnabledProviders: () => Promise.resolve({ data: [] }),
  getAuthorizeUrl: vi.fn(),
  bindOauth: hoisted.bindOauth
}))
vi.mock('@/api/webauthn', () => ({
  webauthnLoginStart: (...a: unknown[]) => hoisted.webauthnLoginStart(...a),
  webauthnLoginFinish: (...a: unknown[]) => hoisted.webauthnLoginFinish(...a)
}))
vi.mock('@/store/modules/user', () => ({
  default: () => ({ login: hoisted.login, applyLoginToken: hoisted.applyLoginToken })
}))
vi.mock('js-cookie', () => ({
  default: { get: () => undefined, set: vi.fn(), remove: vi.fn() }
}))
vi.mock('@/utils/oauth', () => ({ takePendingHandoff: hoisted.takePendingHandoff }))
vi.mock('@/utils/webauthn', () => ({
  isWebauthnSupported: () => hoisted.webauthnSupported,
  isUserCancelled: () => false,
  classifyWebauthnFailure: (...a: unknown[]) => hoisted.classifyWebauthnFailure(...a),
  toRequestOptions: (x: unknown) => x,
  assertionToDto: (...a: unknown[]) => hoisted.assertionToDto(...a)
}))
vi.mock('@/utils/redirect', () => ({ resolveLoginTarget: () => ({ kind: 'spa', target: '/' }) }))
vi.mock('@/composables/useRetryAfterLock', async () => {
  const { ref } = await import('vue')
  return {
    useRetryAfterLock: () => ({
      remaining: ref(0),
      locked: ref(false),
      startFrom: (...a: unknown[]) => hoisted.startRetryLock(...a),
      stop: vi.fn()
    })
  }
})
vi.mock('@/settings', () => ({ default: { footerContent: '' } }))
vi.mock('@element-plus/icons-vue', () => {
  const stub = { name: 'IconStub', render: () => null }
  return { View: stub, Hide: stub, Loading: stub }
})

import { createRouter, createMemoryHistory } from 'vue-router'
import Login from './login.vue'

// 用真实 memory router 而不是 mock 'vue-router'：登录页通过 auto-import 取 useRoute，
// mock 模块在 SFC 侧不生效（实测 route 为 undefined），而真实 router 的注入才是生产形态。
async function makeRouter() {
  const Page = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Page },
      { path: '/:pathMatch(.*)*', component: Page }
    ]
  })
  await router.push('/')
  await router.isReady()
  return router
}

const ElFormStub = defineComponent({
  name: 'ElFormStub',
  setup(
    _p: Record<string, unknown>,
    {
      expose,
      slots
    }: {
      expose: (e: { validate: (cb: (ok: boolean) => void) => void }) => void
      slots: { default?: () => VNode[] | undefined }
    }
  ) {
    expose({ validate: (cb: (ok: boolean) => void) => cb(true) })
    return () => h('form', slots.default?.())
  }
})

const stubs = {
  transition: true,
  View: { template: '<i />' },
  Hide: { template: '<i />' },
  Loading: { template: '<i />' },
  'el-form': ElFormStub,
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': {
    props: ['name', 'placeholder', 'modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input :name="name" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  // 必须把原生事件透出去：模板里用了 `@click.prevent`，组件事件不携带 $event 时
  // withModifiers 会在 preventDefault 上抛错（处理器根本不会执行）
  'el-button': { template: '<button @click="$emit(\'click\', $event)"><slot /></button>' },
  'el-checkbox': { template: '<label><slot /></label>' },
  'el-divider': { template: '<div><slot /></div>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}</div>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-tooltip': { template: '<span><slot /></span>' },
  'svg-icon': { template: '<i />' },
  'router-link': { template: '<a><slot /></a>' }
}

async function mountLogin() {
  const router = await makeRouter()
  return mount(Login, {
    global: { plugins: [router], stubs, directives: { loading: {} } }
  })
}

function signInButton(w: VueWrapper) {
  // loading 态按钮文案切换为 common.logging，提交闸用例需要仍能再次点击同一个按钮
  return w.findAll('button').find((b) => b.text().includes('common.login') || b.text().includes('common.logging'))
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.getCodeImg.mockReset()
  hoisted.login.mockReset()
  hoisted.login.mockResolvedValue(undefined)
  hoisted.info.mockClear()
  hoisted.confirm.mockReset().mockResolvedValue(undefined)
  hoisted.bindOauth.mockReset().mockResolvedValue({})
  hoisted.takePendingHandoff.mockReset().mockReturnValue(null)
  hoisted.startRetryLock.mockClear()
  hoisted.webauthnSupported = false
  hoisted.webauthnLoginStart.mockReset()
  hoisted.webauthnLoginFinish.mockReset()
  hoisted.assertionToDto.mockClear()
  hoisted.classifyWebauthnFailure.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('login 验证码读取失败', () => {
  it('读取失败：验证码输入框仍在、失败条可见、可重试', async () => {
    hoisted.getCodeImg.mockRejectedValueOnce(new Error('network down'))
    const w = await mountLogin()
    await flushPromises()

    expect(w.find('input[name="captcha"]').exists(), '失败不得把验证码输入框一起隐藏').toBe(true)
    const alert = w.find('[role="alert"]')
    expect(alert.exists(), '失败必须可见').toBe(true)
    expect(alert.text()).toContain('login.captchaLoadFailed')
    expect(w.findAll('button').some((b) => b.text() === 'common.retry')).toBe(true)
    // 反向：不得伪装成"后端关闭了验证码"
    expect(w.text()).not.toContain('login.code')
  })

  it('重试成功：图片出现、失败条消失', async () => {
    hoisted.getCodeImg.mockRejectedValueOnce(new Error('network down'))
    const w = await mountLogin()
    await flushPromises()

    hoisted.getCodeImg.mockResolvedValueOnce({
      captchaEnabled: true,
      img: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      uuid: 'u-1'
    })
    const retry = w.findAll('button').find((b) => b.text() === 'common.retry')
    await retry!.trigger('click')
    await flushPromises()

    expect(hoisted.getCodeImg).toHaveBeenCalledTimes(2)
    expect(w.find('[role="alert"]').exists(), '成功之后失败条必须消失').toBe(false)
    expect(w.find('img').exists()).toBe(true)
  })

  it('提交闸：uuid 缺失时点登录不得发 /login；uuid 就绪时照常提交（对照组）', async () => {
    hoisted.getCodeImg.mockRejectedValueOnce(new Error('network down'))
    const w = await mountLogin()
    await flushPromises()

    // 闸门会顺带自动重取一次验证码；让它也失败，保持 uuid 缺失的断面
    hoisted.getCodeImg.mockRejectedValueOnce(new Error('still down'))
    await signInButton(w)!.trigger('click')
    await flushPromises()
    expect(hoisted.login, 'uuid 缺失时登录必然失败，不得打出去').not.toHaveBeenCalled()
    expect(hoisted.warning).toHaveBeenCalled()

    // 重试成功 ⇒ uuid 就绪，同一按钮必须真的能提交（证明闸门不是"永远拦住"）
    hoisted.getCodeImg.mockResolvedValueOnce({ captchaEnabled: true, img: 'AAAA', uuid: 'u-2' })
    await w
      .findAll('button')
      .find((b) => b.text() === 'common.retry')!
      .trigger('click')
    await flushPromises()
    await signInButton(w)!.trigger('click')
    await flushPromises()
    expect(hoisted.login).toHaveBeenCalledTimes(1)
  })
})

describe('login 待绑定第三方身份确认（b621）', () => {
  async function submitLoginAndFlush(): Promise<void> {
    hoisted.getCodeImg.mockResolvedValueOnce({ captchaEnabled: false, uuid: '' })
    const w = await mountLogin()
    await flushPromises()
    await signInButton(w)!.trigger('click')
    await flushPromises()
    await flushPromises()
  }

  it('登录成功存在待绑定 handoff：先弹确认，确认后才调用 bindOauth', async () => {
    hoisted.takePendingHandoff.mockReturnValueOnce('handoff-ok')
    await submitLoginAndFlush()

    expect(hoisted.confirm).toHaveBeenCalledTimes(1)
    expect(hoisted.confirm.mock.calls[0][0]).toBe('oauth.tip.pendingBindConfirm')
    expect(hoisted.confirm.mock.calls[0][1]).toBe('oauth.tip.pendingBindConfirmTitle')
    expect(hoisted.bindOauth).toHaveBeenCalledWith('handoff-ok')
  })

  it('用户取消确认：丢弃 handoff，绝不绑定到当前账号，仍正常完成登录导航', async () => {
    hoisted.takePendingHandoff.mockReturnValueOnce('handoff-other-user')
    hoisted.confirm.mockRejectedValueOnce(new Error('cancel'))
    await submitLoginAndFlush()

    expect(hoisted.bindOauth).not.toHaveBeenCalled()
    expect(hoisted.info).toHaveBeenCalledWith('oauth.tip.pendingBindDiscarded')
    expect(hoisted.takePendingHandoff).toHaveBeenCalledTimes(1)
  })

  it('确认框未关闭期间保持 loading 占位：重复点击登录不会再次发起 /login', async () => {
    let resolveConfirm!: () => void
    hoisted.takePendingHandoff.mockReturnValueOnce('handoff-pending')
    hoisted.confirm.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveConfirm = resolve
      })
    )
    hoisted.getCodeImg.mockResolvedValueOnce({ captchaEnabled: false, uuid: '' })
    const w = await mountLogin()
    await flushPromises()
    await signInButton(w)!.trigger('click')
    await flushPromises()

    await signInButton(w)!.trigger('click')
    await flushPromises()
    expect(hoisted.login).toHaveBeenCalledTimes(1)

    resolveConfirm()
    await flushPromises()
    await flushPromises()
    expect(hoisted.bindOauth).toHaveBeenCalledWith('handoff-pending')
  })
})

describe('login Passkey 第二因素与锁定（b622）', () => {
  async function mountPasskeyLogin() {
    hoisted.webauthnSupported = true
    hoisted.getCodeImg.mockResolvedValueOnce({
      captchaEnabled: false,
      uuid: '',
      webauthnEnabled: true,
      registerEnabled: false
    })
    const w = await mountLogin()
    await flushPromises()
    await w.find('input[name="username"]').setValue('alice')
    hoisted.webauthnLoginStart.mockResolvedValue({ data: { challenge: 'c' } })
    vi.stubGlobal('navigator', { credentials: { get: vi.fn().mockResolvedValue({ id: 'cred' }) } })
    return w
  }
  function passkeyButton(w: VueWrapper) {
    return w.findAll('button').find((b) => b.text().includes('login.passkeyLogin'))
  }

  it('finish 返回 1003：进入 TOTP 输入步骤，第二次携带验证码可完成登录', async () => {
    const totpErr = Object.assign(new Error('totp required'), { code: 1003 })
    hoisted.webauthnLoginFinish.mockRejectedValueOnce(totpErr)
    const w = await mountPasskeyLogin()
    await passkeyButton(w)!.trigger('click')
    await flushPromises()

    expect(hoisted.startRetryLock, '1003 同样要经过 Retry-After 锁定入口（无头时不锁）').toHaveBeenCalledWith(totpErr)
    expect(w.find('input[placeholder="login.totpCode"]').exists(), '必须显示 TOTP 输入框').toBe(true)
    expect(hoisted.applyLoginToken).not.toHaveBeenCalled()

    await w.find('input[placeholder="login.totpCode"]').setValue('123456')
    hoisted.webauthnLoginFinish.mockResolvedValueOnce({ token: 'tok-after-totp' })
    await passkeyButton(w)!.trigger('click')
    await flushPromises()

    expect(hoisted.assertionToDto).toHaveBeenLastCalledWith({ id: 'cred' }, 'alice', '123456')
    expect(hoisted.applyLoginToken).toHaveBeenCalledWith('tok-after-totp')
  })

  it('finish 返回 429 Retry-After：交给统一锁定闸（与密码登录同口径）且不误报其它浏览器错误', async () => {
    const lockedErr = Object.assign(new Error('locked'), {
      response: { status: 429 },
      retryAfterSeconds: 30
    })
    hoisted.webauthnLoginFinish.mockRejectedValueOnce(lockedErr)
    const w = await mountPasskeyLogin()
    await passkeyButton(w)!.trigger('click')
    await flushPromises()

    expect(hoisted.startRetryLock).toHaveBeenCalledWith(lockedErr)
    expect(hoisted.error).not.toHaveBeenCalled()
    expect(w.find('input[placeholder="login.totpCode"]').exists()).toBe(false)
  })
})
