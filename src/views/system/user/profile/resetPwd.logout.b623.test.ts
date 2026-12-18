/**
 * b623：改密成功后的登出必须与本次改密处于同一条 Promise 链。
 *
 * 立的案：原实现 `setTimeout(logOut, 1500)` + `onBeforeUnmount(clearTimeout)`。
 * 后端在改密成功时已经递增 `pwd_ver`（旧 token 立即失效），用户若在 1.5s 内切
 * 路由/关页签，定时器被卸载清掉——登出不会发生，前端仍按登录态渲染且
 * `mustChangePassword` 仍为 true，形成一个"后端已登出、前端不知道"的半登出态。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  updateUserPwd: vi.fn(),
  logOut: vi.fn(),
  closePage: vi.fn(),
  msgSuccess: vi.fn(),
  goLogin: vi.fn()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('@/api/system/user', () => ({
  updateUserPwd: (...a: unknown[]) => hoisted.updateUserPwd(...a)
}))

vi.mock('@/utils/passwordRule', () => ({
  usePasswordRule: () => ({ infoPwdValidator: [] })
}))

vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a), msgError: vi.fn() }
}))

vi.mock('@/plugins/tab', () => ({
  default: { closePage: (...a: unknown[]) => hoisted.closePage(...a) }
}))

vi.mock('@/store/modules/user', () => ({
  default: () => ({ logOut: (...a: unknown[]) => hoisted.logOut(...a) })
}))

vi.mock('@/utils/navigation', () => ({
  goLogin: (...a: unknown[]) => hoisted.goLogin(...a)
}))

vi.mock('element-plus', () => ({
  ElLoading: { service: () => ({ close: vi.fn() }) }
}))

import ResetPwd from './resetPwd.vue'

const FormStub = defineComponent({
  name: 'ElFormStub',
  setup(_props, { slots, expose }) {
    expose({ validate: (cb: (valid: boolean) => void) => cb(true), resetFields: () => undefined })
    return () => h('div', { class: 'form-stub' }, slots.default?.())
  }
})

const InputStub = defineComponent({
  name: 'ElInputStub',
  props: { modelValue: String },
  emits: ['update:modelValue'],
  setup(_props, { emit }) {
    return () =>
      h('input', {
        class: 'input-stub',
        onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value)
      })
  }
})

const ButtonStub = defineComponent({
  name: 'ElButtonStub',
  props: { loading: Boolean },
  emits: ['click'],
  setup(_props, { slots, emit }) {
    return () => h('button', { class: 'btn-stub', onClick: () => emit('click') }, slots.default?.())
  }
})

const stubs = {
  'el-form': FormStub,
  'el-form-item': FormStub,
  'el-input': InputStub,
  'el-button': ButtonStub,
  PasswordStrength: { template: '<div />' }
}

function mountReset() {
  return mount(ResetPwd, { global: { stubs } })
}

async function fillAndSubmit(w: ReturnType<typeof mountReset>) {
  const inputs = w.findAllComponents(InputStub)
  await inputs[0].setValue('OldPass@123')
  await inputs[1].setValue('NewPass@456')
  await inputs[2].setValue('NewPass@456')
  const save = w.findAllComponents(ButtonStub).find((b) => b.text().includes('common.save'))!
  await save.trigger('click')
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('个人改密成功后的登出可靠性（b623）', () => {
  it('改密响应后立即在 Promise 链内登出：组件在响应返回前卸载也不丢登出', async () => {
    hoisted.updateUserPwd.mockResolvedValue(undefined)
    hoisted.logOut.mockResolvedValue(undefined)
    const w = mountReset()

    await fillAndSubmit(w)
    // 模拟用户在 1.5s 窗口内切走：旧实现会在这里 clearTimeout，登出永不发生。
    w.unmount()
    await flushPromises()

    expect(hoisted.updateUserPwd).toHaveBeenCalledWith('OldPass@123', 'NewPass@456')
    expect(hoisted.msgSuccess).toHaveBeenCalledWith('profile.tip.modifyPwdSuccess')
    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    expect(hoisted.goLogin).toHaveBeenCalledTimes(1)
  })

  it('远程登出失败也要回登录页（本地收场不被网络错误阻断）', async () => {
    hoisted.updateUserPwd.mockResolvedValue(undefined)
    hoisted.logOut.mockRejectedValue(new Error('network down'))
    const w = mountReset()

    await fillAndSubmit(w)
    await flushPromises()

    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    expect(hoisted.goLogin).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('改密请求失败不触发登出，按钮回到可再次提交状态', async () => {
    hoisted.updateUserPwd.mockRejectedValue(new Error('bad old password'))
    const w = mountReset()

    await fillAndSubmit(w)
    await flushPromises()

    expect(hoisted.logOut).not.toHaveBeenCalled()
    expect(hoisted.goLogin).not.toHaveBeenCalled()
    const save = w.findAllComponents(ButtonStub).find((b) => b.text().includes('common.save'))!
    expect(save.props('loading')).toBe(false)
    w.unmount()
  })
})
