/**
 * b706：语言切换进度条的 token 记账与竞态判据。
 *
 * 旧实现直接操作全局单例 NProgress 并在成功分支 `setTimeout(done, 300)`：
 * 连续切换时被取代的旧调用仍会 `done()` 或旧定时器到点，提前关掉新调用的进度条；
 * 直接 `NProgress.configure` 还会覆盖共享进度管理的配置，且定时器无卸载清理。
 * 现在统一走 `@/utils/progress` 的 `startProgress`/`doneProgress(token)`。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { muteComments } from '@/utils/e2eSuiteScanKit'

const hoisted = vi.hoisted(() => ({
  setLanguage: vi.fn(),
  startProgress: vi.fn(),
  doneProgress: vi.fn(),
  messageError: vi.fn(),
  messageSuccess: vi.fn(),
  messageWarning: vi.fn(),
  locale: { value: 'zh-CN' }
}))

vi.mock('@/i18n', async (orig) => {
  const actual = await orig<typeof import('@/i18n')>()
  return {
    ...actual,
    setLanguage: (...args: Parameters<typeof actual.setLanguage>) => hoisted.setLanguage(...args)
  }
})
vi.mock('@/utils/progress', () => ({
  startProgress: (...args: unknown[]) => hoisted.startProgress(...args),
  doneProgress: (...args: unknown[]) => hoisted.doneProgress(...args)
}))
vi.mock('element-plus', () => ({
  ElMessage: {
    error: hoisted.messageError,
    success: hoisted.messageSuccess,
    warning: hoisted.messageWarning
  }
}))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (k: string) => k, locale: hoisted.locale })
  }
})

import LangSelect from './index.vue'

type Outcome = { ok: boolean; applied: boolean; persisted: boolean }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface LangVm {
  handleSetLang: (lang: 'zh-CN' | 'en-US') => Promise<void>
}

const globalOptions = {
  stubs: {
    'el-dropdown': { template: '<div><slot /><slot name="dropdown" /></div>' },
    'el-dropdown-menu': { template: '<div><slot /></div>' },
    'el-dropdown-item': { template: '<div><slot /></div>' },
    'svg-icon': true
  }
}

let tokenSeq = 0

beforeEach(() => {
  vi.clearAllMocks()
  tokenSeq = 0
  hoisted.startProgress.mockImplementation(() => ++tokenSeq)
  hoisted.locale.value = 'zh-CN'
})

describe('LangSelect 语言切换进度条（b706）', () => {
  it('连续切换：被取代的旧调用只归还自己的票据，不提前结束新调用的进度条也不弹提示', async () => {
    const first = deferred<Outcome>()
    const second = deferred<Outcome>()
    hoisted.setLanguage.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const w = shallowMount(LangSelect, { global: globalOptions })
    const vm = w.vm as unknown as LangVm

    const p1 = vm.handleSetLang('en-US')
    const p2 = vm.handleSetLang('en-US')
    expect(hoisted.startProgress).toHaveBeenCalledTimes(2)
    expect(hoisted.startProgress).toHaveBeenNthCalledWith(1, 15_000)
    expect(hoisted.startProgress).toHaveBeenNthCalledWith(2, 15_000)
    expect(hoisted.setLanguage).toHaveBeenCalledTimes(2)

    first.resolve({ ok: true, applied: false, persisted: false })
    await p1
    expect(hoisted.doneProgress).toHaveBeenCalledTimes(1)
    expect(hoisted.doneProgress).toHaveBeenCalledWith(1)
    expect(hoisted.doneProgress).not.toHaveBeenCalledWith(2)
    expect(hoisted.messageError).not.toHaveBeenCalled()
    expect(hoisted.messageSuccess).not.toHaveBeenCalled()

    second.resolve({ ok: true, applied: true, persisted: true })
    await p2
    expect(hoisted.doneProgress).toHaveBeenCalledTimes(2)
    expect(hoisted.doneProgress).toHaveBeenLastCalledWith(2)
    expect(hoisted.messageSuccess).toHaveBeenCalledTimes(1)
    expect(hoisted.messageSuccess).toHaveBeenCalledWith('langSelect.switchSuccess')
  })

  it('加载失败：提示错误并归还本次票据', async () => {
    hoisted.setLanguage.mockResolvedValueOnce({ ok: false, applied: false, persisted: false })
    const w = shallowMount(LangSelect, { global: globalOptions })
    const vm = w.vm as unknown as LangVm

    await vm.handleSetLang('en-US')
    expect(hoisted.doneProgress).toHaveBeenCalledWith(1)
    expect(hoisted.messageError).toHaveBeenCalledWith('langSelect.switchFailed')
    expect(hoisted.messageSuccess).not.toHaveBeenCalled()
  })

  it('持久化失败：提示偏好未保存并归还票据', async () => {
    hoisted.setLanguage.mockResolvedValueOnce({ ok: true, applied: true, persisted: false })
    const w = shallowMount(LangSelect, { global: globalOptions })
    const vm = w.vm as unknown as LangVm

    await vm.handleSetLang('en-US')
    expect(hoisted.doneProgress).toHaveBeenCalledWith(1)
    expect(hoisted.messageWarning).toHaveBeenCalledWith('langSelect.switchNotPersisted')
    expect(hoisted.messageSuccess).not.toHaveBeenCalled()
  })

  it('切到当前语言：直接返回，不启动进度条也不调用 setLanguage', async () => {
    const w = shallowMount(LangSelect, { global: globalOptions })
    const vm = w.vm as unknown as LangVm

    await vm.handleSetLang('zh-CN')
    expect(hoisted.startProgress).not.toHaveBeenCalled()
    expect(hoisted.setLanguage).not.toHaveBeenCalled()
  })

  it('接线形状：不得直接 import/操作 NProgress 或使用未清理的 setTimeout', () => {
    const src = muteComments(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue'), 'utf8'))
    expect(src).not.toMatch(/from\s+['"]nprogress['"]/)
    expect(src).not.toContain('NProgress.')
    expect(src).not.toContain('window.setTimeout')
    expect(src).toContain('startProgress(')
    expect(src).toContain('doneProgress(')
  })
})
