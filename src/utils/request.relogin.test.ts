/**
 * 401「重新登录」对话框的登出注入契约（b124）
 *
 * request 不再 import user store（原循环 `user -> api/login -> request -> user`）。
 * 这条测试锁的是**替换实现后的真实行为**，而不是"注册函数存在"：
 * ① 用户确认 ⇒ 执行已注册的登出动作，然后去登录页；
 * ② 登出动作失败 ⇒ 仍去登录页（会话无论如何都要收场）；
 * ③ 未注册 ⇒ 直接去登录页，不得崩、不得静默留在原页。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'

const h = vi.hoisted(() => ({
  confirm: vi.fn(),
  goLogin: vi.fn(),
  msg: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() })
}))

vi.mock('element-plus', () => ({
  ElMessageBox: { confirm: h.confirm },
  ElMessage: h.msg,
  ElLoading: { service: () => ({ close: () => {} }) }
}))
vi.mock('@/utils/navigation', () => ({ goLogin: h.goLogin }))

import service, { isRelogin, notifySessionExpired, __testables } from '@/utils/request'
import { registerReloginHandler } from '@/utils/reloginHandler'
import { errorHub } from '@/utils/errorHub'
import i18n from '@/i18n'

type TracedErr = Error & { httpStatus?: number; traceId?: string }

/** 让一次请求以 HTTP 401 结束（走错误拦截器的"其他页面重新登录"分支） */
async function request401(headers: Record<string, string> = {}): Promise<TracedErr> {
  const prev = service.defaults.adapter
  service.defaults.adapter = async (config) => {
    const response = {
      status: 401,
      statusText: 'Unauthorized',
      headers,
      config,
      request: {},
      data: { code: 401, msg: '会话已过期' }
    } as unknown as AxiosResponse
    throw new AxiosError('Request failed with status code 401', AxiosError.ERR_BAD_REQUEST, config, {}, response)
  }
  try {
    await service.get('/__relogin_probe__')
    throw new Error('unreachable: 401 must reject')
  } catch (e) {
    return e as TracedErr
  } finally {
    service.defaults.adapter = prev
  }
}

beforeEach(() => {
  h.confirm.mockReset()
  h.goLogin.mockReset()
  // b186：401 队列是模块级状态，跨用例必须复位，否则上一例挂起的 reloginPromise
  // 会让下一例的 waitFor(show) 恒假（半成品两例连坐超时的第二个根因）。
  __testables.resetReloginState()
  isRelogin.show = false
  errorHub.clear()
  errorHub.setToastHandler(() => {})
})
afterEach(() => {
  registerReloginHandler(null)
  errorHub.clear()
  errorHub.setToastHandler(null)
})

describe('401 重新登录对话框：登出动作由 user store 注入', () => {
  it('用户确认 ⇒ 先执行注册的登出，再去登录页', async () => {
    const order: string[] = []
    h.confirm.mockResolvedValue('confirm')
    registerReloginHandler(async () => {
      order.push('logout')
    })
    h.goLogin.mockImplementation(() => order.push('goLogin'))

    await request401()
    await vi.waitFor(() => expect(h.goLogin).toHaveBeenCalledTimes(1))
    expect(order).toEqual(['logout', 'goLogin'])
  })

  it('登出动作失败 ⇒ 仍去登录页（会话必须收场）', async () => {
    h.confirm.mockResolvedValue('confirm')
    registerReloginHandler(async () => {
      throw new Error('logout failed')
    })

    await request401()
    await vi.waitFor(() => expect(h.goLogin).toHaveBeenCalledTimes(1))
  })

  it('未注册（store 尚未加载）⇒ 直接去登录页，不崩不静默', async () => {
    h.confirm.mockResolvedValue('confirm')
    registerReloginHandler(null)

    await request401()
    await vi.waitFor(() => expect(h.goLogin).toHaveBeenCalledTimes(1))
  })

  it('用户取消 ⇒ 既不登出也不跳转（保持当前页）', async () => {
    const logout = vi.fn(async () => {})
    h.confirm.mockRejectedValue('cancel')
    registerReloginHandler(logout)

    await request401()
    // 取消分支是异步收尾的，给它一个明确的可观测窗口再断言"没有发生"
    await new Promise((r) => setTimeout(r, 20))
    expect(logout).not.toHaveBeenCalled()
    expect(h.goLogin).not.toHaveBeenCalled()
  })

  // ---- b186 401 并发队列两个契约（取消语义 + 追踪号）的证伪测试 ----

  it('并发 401 + 用户取消 ⇒ 排队请求以 reloginCanceled 拒绝，不得冒充会话已过期(b186)', async () => {
    // getReloginHandler 存在、confirm 取消；用可延迟的 confirm 让第二个请求先入队
    let release!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((_res, rej) => {
          release = rej
        })
    )
    registerReloginHandler(async () => {})

    const first = request401() // 第一个：触发对话框
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    const second = request401() // 第二个：进入队列
    // release 早于入队会触发二次对话框（旧半成品两例超时的根因）——两个 401 都会入队，
    // 等到队列实际有 2 项（错误拦截器有 await readBlobErrorBody 微任务边界）再释放。
    await vi.waitFor(() => expect(__testables.pending401Count()).toBe(2))

    release('cancel') // 用户取消
    const [e1, e2] = await Promise.all([first, second])
    const msg = (e: TracedErr) => e?.message ?? ''
    // 核心：两个错误都必须是"取消"语义，不是"会话已过期"（用译文比较，避免绑定具体语言）
    const canceledText = i18n.global.t('common.reloginCanceled')
    const expiredText = i18n.global.t('common.sessionExpired')
    expect(msg(e1)).toBe(canceledText)
    expect(msg(e2)).toBe(canceledText)
    expect(msg(e1)).not.toBe(expiredText)
    // 取消不是会话失效：不得带 httpStatus=401（否则 permission.ts 会强制登出）
    expect(e1?.httpStatus).toBeUndefined()
    expect(e2?.httpStatus).toBeUndefined()
  })

  it('并发 401 ⇒ 排队请求各保留自己的 traceId，不串项(b186)', async () => {
    // 两项用**不同** traceId：这正是"共享 error 对象原地 attach"缺陷的证伪点——
    // 若复用同一个 error，两个 reject 都会读到最后一项的 traceId。
    const TRACE1 = 'b186-queued-trace-ONE'
    const TRACE2 = 'b186-queued-trace-TWO'
    let release!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((res) => {
          release = res
        })
    )
    registerReloginHandler(async () => {})

    const first = request401({ 'X-Request-Id': TRACE1 })
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    const second = request401({ 'X-Request-Id': TRACE2 })
    await vi.waitFor(() => expect(__testables.pending401Count()).toBe(2))

    release('confirm')
    const [e1, e2] = await Promise.all([first, second])
    // 各自带各自的追踪号（第一项 TRACE1、排队项 TRACE2），不得串成同一个
    expect(e1?.traceId).toBe(TRACE1)
    expect(e2?.traceId).toBe(TRACE2)
  })

  it('blobRequest/分片入口先触发对话框时，排队的 axios 401 也必须收口(b497)', async () => {
    // b497 立案：`notifySessionExpired()`（blobRequest 下载 / 分片上传 401）只负责弹框，
    // 旧实现把「flush 队列」放在 axios 拦截器的 `.then` 里。若对话框由非 axios 入口先触发，
    // 随后入队的 axios 401 没有任何时机被 flush，只能等 60s 兜底超时——页面 loading
    // 卡住、用户已经确认重登却还要等一分钟。
    let release!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((_res, rej) => {
          release = rej
        })
    )
    registerReloginHandler(async () => {})

    const dialog = notifySessionExpired()
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    const queued = request401()
    await vi.waitFor(() => expect(__testables.pending401Count()).toBe(1))
    // b499：入队时挂 60s 兜底；正常收口后必须清掉，不能把闭包和 timer 句柄留到一分钟。
    expect(__testables.pending401TimerCount()).toBe(1)

    release('cancel')
    await dialog
    // 旧实现此处仍是 1，直到 60s 超时才会 reject；新的单一收口应在对话框落定同拍清空。
    await vi.waitFor(() => expect(__testables.pending401Count()).toBe(0), { timeout: 500 })
    expect(__testables.pending401TimerCount()).toBe(0)
    const err = await queued
    expect(err.message).toBe(i18n.global.t('common.reloginCanceled'))
    expect(h.confirm).toHaveBeenCalledTimes(1)
  })
})
