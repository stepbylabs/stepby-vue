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
  close: vi.fn(),
  goLogin: vi.fn(),
  msg: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() })
}))

vi.mock('element-plus', () => ({
  ElMessageBox: { confirm: h.confirm, close: h.close },
  ElMessage: h.msg,
  ElLoading: { service: () => ({ close: () => {} }) }
}))
vi.mock('@/utils/navigation', () => ({ goLogin: h.goLogin }))

import service, { isRelogin, notifySessionExpired, resetSessionRequestState, __testables } from '@/utils/request'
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
  h.close.mockReset()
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

  // ---- b618 会话结束收口：旧对话框/排队请求不得跨会话存活 ----

  it('会话结束收口：挂起对话框被关闭、排队 401 按会话过期结清，迟到确认不登出/不跳转/不误清闸(b618)', async () => {
    let releaseOld!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((res) => {
          releaseOld = res
        })
    )
    const logout = vi.fn(async () => {})
    registerReloginHandler(logout)

    const first = request401({ 'X-Request-Id': 'b618-old-ONE' })
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    const second = request401({ 'X-Request-Id': 'b618-old-TWO' })
    await vi.waitFor(() => expect(__testables.pending401Count()).toBe(2))
    expect(__testables.pending401TimerCount()).toBe(2)

    // 跨页签 session-ended / WS 强退 / 超时登出统一走 clearLocalSession -> 此收口函数
    resetSessionRequestState()

    expect(h.close).toHaveBeenCalledTimes(1)
    expect(__testables.pending401Count()).toBe(0)
    expect(__testables.pending401TimerCount()).toBe(0)
    // 会话已结束闸为 true：到新会话建权完成前，迟到 401 不得再弹对话框
    expect(isRelogin.show).toBe(true)

    const [e1, e2] = await Promise.all([first, second])
    const expiredText = i18n.global.t('common.sessionExpired')
    expect(e1?.message).toBe(expiredText)
    expect(e2?.message).toBe(expiredText)
    expect(e1?.httpStatus).toBe(401)
    expect(e2?.httpStatus).toBe(401)
    expect(e1?.traceId).toBe('b618-old-ONE')
    expect(e2?.traceId).toBe('b618-old-TWO')

    // 旧对话框迟到落定的"确认"：流程已作废，不得对当前/新会话执行登出或跳转
    releaseOld('confirm')
    await new Promise((r) => setTimeout(r, 20))
    expect(logout).not.toHaveBeenCalled()
    expect(h.goLogin).not.toHaveBeenCalled()
    // 旧 finally 也不得把结束闸清成 false
    expect(isRelogin.show).toBe(true)
  })

  it('旧流程迟到落定后，新会话重新打开 401 对话框仍可正常确认收场(b618)', async () => {
    let releaseOld!: (v: unknown) => void
    h.confirm.mockImplementationOnce(
      () =>
        new Promise((res) => {
          releaseOld = res
        })
    )
    const oldLogout = vi.fn(async () => {})
    registerReloginHandler(oldLogout)
    const oldReq = request401()
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    resetSessionRequestState()
    // 新会话建立时 permission.ts 会把结束闸复位
    isRelogin.show = false

    const newLogout = vi.fn(async () => {})
    registerReloginHandler(newLogout)
    h.confirm.mockResolvedValueOnce('confirm')
    const newReq = request401()
    await vi.waitFor(() => expect(h.goLogin).toHaveBeenCalledTimes(1))
    const newErr = await newReq
    expect(newErr.httpStatus).toBe(401)

    // 旧对话框此刻才以"取消"落定：不得清掉新流程状态、不影响新会话结局
    releaseOld('cancel')
    await oldReq
    await new Promise((r) => setTimeout(r, 20))
    expect(oldLogout).not.toHaveBeenCalled()
    expect(newLogout).toHaveBeenCalledTimes(1)
    expect(h.goLogin).toHaveBeenCalledTimes(1)
    expect(isRelogin.show).toBe(false)
    expect(__testables.pending401Count()).toBe(0)
    expect(__testables.pending401TimerCount()).toBe(0)
  })

  it('用户确认触发登出清理链时不误关全局弹窗，队列照常结清且仍跳登录页(b618)', async () => {
    h.confirm.mockResolvedValue('confirm')
    const logout = vi.fn(async () => {
      // 真实链：logOut().finally -> clearLocalSession() -> resetSessionRequestState()
      resetSessionRequestState()
    })
    registerReloginHandler(logout)

    // confirm 立即落定，入队与确认收口可能在同一轮微任务内完成——直接等请求结局
    const pending = request401()
    const err = await pending
    expect(logout).toHaveBeenCalledTimes(1)
    expect(h.goLogin).toHaveBeenCalledTimes(1)
    expect(err.message).toBe(i18n.global.t('common.sessionExpired'))
    expect(err.httpStatus).toBe(401)
    expect(__testables.pending401Count()).toBe(0)
    expect(__testables.pending401TimerCount()).toBe(0)
    // 确认框已由用户点掉，登出阶段不应再调用全局 close
    expect(h.close).not.toHaveBeenCalled()
  })

  it('会话结束闸为 true 且无流程时，直连通道迟到 401 不再弹对话框(b618)', async () => {
    resetSessionRequestState()
    await notifySessionExpired()
    expect(h.confirm).not.toHaveBeenCalled()
    expect(isRelogin.show).toBe(true)
  })

  it('会话结束复位每会话一次的分页钳制提示，新账号仍能收到提示(b618)', () => {
    resetSessionRequestState()
    isRelogin.show = false
    h.msg.warning.mockClear()
    __testables.attachPageNumClampNotice({ 'x-page-num-clamped': '1000' }, {})
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100' }, {})
    expect(h.msg.warning).toHaveBeenCalledTimes(2)
    // 同会话后续钳制不重复刷屏
    __testables.attachPageNumClampNotice({ 'x-page-num-clamped': '1000' }, {})
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100' }, {})
    expect(h.msg.warning).toHaveBeenCalledTimes(2)

    resetSessionRequestState()
    __testables.attachPageNumClampNotice({ 'x-page-num-clamped': '1000' }, {})
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100' }, {})
    expect(h.msg.warning).toHaveBeenCalledTimes(4)
  })

  it('会话结束清掉防重复提交账本 sessionObj，新账号首个同 URL/载荷请求不被误拒(b620)', () => {
    sessionStorage.setItem(
      'sessionObj',
      JSON.stringify({ url: '/system/user', data: '{"userName":"alice"}', time: Date.now() })
    )
    expect(sessionStorage.getItem('sessionObj')).not.toBeNull()
    resetSessionRequestState()
    expect(sessionStorage.getItem('sessionObj')).toBeNull()
  })
})
