/**
 * b624：个人改密的 429 锁定窗必须被前端消费。
 *
 * 立的案：后端把 `/system/user/profile/updatePwd` 的旧口令校验纳入 `login_fail:`
 * 账号锁定族（与登录、锁屏解锁共用 5 次/5 分钟配额），并在 429 上回 `Retry-After`。
 * 前端若只把 429 当普通错误弹一下，按钮立刻恢复可点——用户会继续点、继续换回 429，
 * 同时把"再试一次"误当成有效动作。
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
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, params?: Record<string, unknown>) =>
        params && 'seconds' in params ? `${k}:${String(params.seconds)}` : k
    })
  }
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
  props: { loading: Boolean, disabled: Boolean },
  emits: ['click'],
  setup(props, { slots, emit }) {
    return () =>
      h('button', { class: 'btn-stub', disabled: props.disabled, onClick: () => emit('click') }, slots.default?.())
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

function saveButton(w: ReturnType<typeof mountReset>) {
  return w.findAllComponents(ButtonStub).find((b) => b.text().includes('common.save'))!
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('个人改密的 429 锁定窗（b624）', () => {
  it('429 带 Retry-After：按钮禁用并显示剩余秒数，再点不会发第二次请求', async () => {
    const err = Object.assign(new Error('Too many failed password attempts'), {
      retryAfterSeconds: 42
    })
    hoisted.updateUserPwd.mockRejectedValue(err)
    const w = mountReset()

    await fillAndSubmit(w)
    await flushPromises()

    expect(hoisted.updateUserPwd).toHaveBeenCalledTimes(1)
    expect(saveButton(w).props('disabled')).toBe(true)
    expect(w.find('.pwd-retry').text()).toContain('common.retryAfterSeconds:42')

    await saveButton(w).trigger('click')
    await flushPromises()
    expect(hoisted.updateUserPwd).toHaveBeenCalledTimes(1)

    expect(hoisted.logOut).not.toHaveBeenCalled()
    w.unmount()
  })

  it('普通 400（无 Retry-After）：不禁用按钮，仍可改正后重试', async () => {
    hoisted.updateUserPwd.mockRejectedValue(new Error('old password wrong'))
    const w = mountReset()

    await fillAndSubmit(w)
    await flushPromises()

    expect(saveButton(w).props('disabled')).toBeFalsy()
    expect(w.find('.pwd-retry').exists()).toBe(false)

    hoisted.updateUserPwd.mockResolvedValue(undefined)
    hoisted.logOut.mockResolvedValue(undefined)
    await fillAndSubmit(w)
    await flushPromises()
    expect(hoisted.updateUserPwd).toHaveBeenCalledTimes(2)
    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    w.unmount()
  })
})
