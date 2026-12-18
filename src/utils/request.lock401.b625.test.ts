/**
 * b625 契约测试：锁屏页 `/lock` 上的两类失败必须分得清、看得见。
 *
 * 立案（实测，非推断）：
 * ① 后端 `/unlockscreen` 错误口令此前返回 401（与 handler OpenAPI 的 `400 密码错误`、
 *    前端 /lock 分支"401 恒=会话失效"的注释都矛盾），导致错误口令弹
 *    "登录已过期，请重新登录"——与事实相反；
 * ② 锁屏覆盖层写死 `z-[9999]`，高于 EP 弹层池（ElMessage 实测 z=2014），
 *    锁屏页的提示被压在覆盖层下面完全不可见；`body.code=401` 通道还会弹
 *    不可见的"重新登录"对话框。
 *
 * 本文件锁前端侧三条契约：
 * A. `/lock` 上的 HTTP 200 + body.code=401：与 HTTP 401 同口径（提示登录已过期、
 *    带 httpStatus=401），**不得**弹重登录对话框（ElMessageBox.confirm 0 次）；
 * B. `/lock` 上的 HTTP 401：同上（对照，防止只改了一条通道）；
 * C. `/lock` 上的错误口令 400（`用户名或密码错误`）：不带 httpStatus=401、
 *    经单一提示通道给出后端文案、不弹重登录对话框。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'

const h = vi.hoisted(() => ({
  confirm: vi.fn(),
  close: vi.fn(),
  msg: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() })
}))

vi.mock('element-plus', () => ({
  ElMessageBox: { confirm: h.confirm, close: h.close },
  ElMessage: h.msg,
  ElLoading: { service: () => ({ close: () => {} }) }
}))

import service, { isRelogin, __testables } from '@/utils/request'
import { errorHub } from '@/utils/errorHub'
import i18n from '@/i18n'

type TracedErr = Error & { httpStatus?: number; traceId?: string }

let seq = 0

const t = i18n.global.t

/** 在 /lock 路径下执行（拦截器读 window.location.pathname 分派文案） */
async function atLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = window.location.pathname
  window.history.pushState({}, '', '/lock')
  try {
    return await fn()
  } finally {
    window.history.pushState({}, '', prev)
  }
}

/** 用桩适配器把一次请求真跑一遍「适配器 → 响应拦截器」 */
async function requestAtLock(kind: 'body-401' | 'http-401' | 'http-400' | 'body-400'): Promise<TracedErr> {
  const prev = service.defaults.adapter
  service.defaults.adapter = async (config) => {
    const body =
      kind === 'http-400' || kind === 'body-400'
        ? { code: 400, msg: '用户名或密码错误' }
        : { code: 401, msg: '会话已失效' }
    const status = kind === 'body-401' || kind === 'body-400' ? 200 : kind === 'http-401' ? 401 : 400
    const response = {
      status,
      statusText: 'OK',
      headers: {},
      config,
      request: {},
      data: body
    } as unknown as AxiosResponse
    if (status !== 200) {
      throw new AxiosError(
        `Request failed with status code ${status}`,
        AxiosError.ERR_BAD_REQUEST,
        config,
        {},
        response
      )
    }
    return response
  }
  try {
    // 载荷每次不同：request.ts 有同载荷防重复提交闸（1s 内同 URL 同 body 会被拦成
    // "数据正在处理，请勿重复提交"），那会把本次要测的拦截器分支顶掉。
    seq += 1
    await service.post('/unlockscreen', { password: `wrong-${kind}-${seq}-${Date.now()}` })
    throw new Error('unreachable: 失败响应必须 reject')
  } catch (e) {
    return e as TracedErr
  } finally {
    service.defaults.adapter = prev
  }
}

beforeEach(() => {
  h.confirm.mockReset()
  h.close.mockReset()
  h.msg.mockReset()
  __testables.resetReloginState()
  isRelogin.show = false
  errorHub.clear()
  errorHub.setToastHandler(() => {})
})
afterEach(() => {
  __testables.resetReloginState()
  isRelogin.show = false
  errorHub.clear()
  errorHub.setToastHandler(null)
})

describe('b625：/lock 锁屏页的 401 两条通道不得弹重登录对话框', () => {
  it('HTTP 200 + body.code=401：提示登录已过期 + httpStatus=401，不触发重新登录框', async () => {
    const e = await atLock(() => requestAtLock('body-401'))
    expect(e.httpStatus).toBe(401)
    expect(e.message).toBe(t('common.loginExpired'))
    expect(h.confirm, '锁屏页不得弹重新登录对话框（会在覆盖层下不可见且点不到）').not.toHaveBeenCalled()
    expect(isRelogin.show).toBe(false)
    const warn = h.msg.mock.calls.find((c) => c[0] && c[0].type === 'warning')
    expect(warn?.[0]?.message).toContain(t('common.loginExpired'))
  })

  it('HTTP 401（对照）：同口径收场，不触发重新登录框', async () => {
    const e = await atLock(() => requestAtLock('http-401'))
    expect(e.httpStatus).toBe(401)
    expect(e.message).toBe(t('common.loginExpired'))
    expect(h.confirm).not.toHaveBeenCalled()
    const warn = h.msg.mock.calls.find((c) => c[0] && c[0].type === 'warning')
    expect(warn?.[0]?.message).toContain(t('common.loginExpired'))
  })
})

describe('b625：/lock 错误口令 400 必须给出"用户名或密码错误"且不冒充会话过期', () => {
  const cases: Array<['http-400' | 'body-400', string]> = [
    ['http-400', 'HTTP 400'],
    ['body-400', 'HTTP 200 + body.code=400']
  ]
  it.each(cases)('%s：文案是后端 msg、无 httpStatus=401、不弹重新登录框', async (kind) => {
    const toasts: Array<{ level: string; message: string }> = []
    errorHub.setToastHandler((level, _source, _count, message) => {
      toasts.push({ level, message })
    })
    const e = await atLock(() => requestAtLock(kind))
    expect(e.message).toContain('用户名或密码错误')
    expect(e.httpStatus, '错误口令不是会话失效，不得带 401 标记').toBeUndefined()
    expect(h.confirm).not.toHaveBeenCalled()
    // errorHub.report 走防抖缓冲（FLUSH_MS 后才弹），等它真正落到 toast 通道
    await vi.waitFor(() => {
      expect(toasts.some((x) => x.message.includes('用户名或密码错误'))).toBe(true)
    })
    const hit = toasts.find((x) => x.message.includes('用户名或密码错误'))
    expect(hit?.level).toBe('warning')
  })
})
