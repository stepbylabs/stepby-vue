/**
 * b251 回归：401「重新登录」对话框确认后，logout 撞自身 401 的死锁。
 *
 * 机理：token 已过期 → 弹对话框（reloginPromise 非 null）→ 用户点确认 →
 * triggerReloginDialog 内 `await logout()`（/logout 带过期 Bearer，后端 401）→
 * 通用 401 分支因 reloginPromise 非空把该请求 enqueue → 队列要等 flush401Queue
 * 才收场，而 flush 又卡在同一个 `await logout()` 上 ⇒ 互等到 60s 队列超时。
 *
 * 修法：/logout 打 X-Relogin-Internal 标记，401 拦截器识别后立即 reject，
 * 交给 logOut() 的 catch/finally 清理并跳转。本文件锁两件事：
 *  ① 带标记的 401 在对话框挂起期间立即 reject、不进等待队列（行为回归）；
 *  ② api/login.ts 的 logout() 确实带该标记（单一事实源，防未来删标记回归）。
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'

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

import service, { isRelogin, __testables, RELOGIN_INTERNAL_HEADER } from '@/utils/request'
import { registerReloginHandler } from '@/utils/reloginHandler'

type TracedErr = Error & { httpStatus?: number; traceId?: string }

function err401(config: InternalAxiosRequestConfig): AxiosError {
  const response = {
    status: 401,
    statusText: 'Unauthorized',
    headers: {},
    config,
    request: {},
    data: { code: 401, msg: '会话已过期' }
  } as unknown as AxiosResponse
  return new AxiosError('401', AxiosError.ERR_BAD_REQUEST, config, {}, response)
}

beforeEach(() => {
  h.confirm.mockReset()
  h.goLogin.mockReset()
  __testables.resetReloginState()
  isRelogin.show = false
})
afterEach(() => registerReloginHandler(null))

describe('b251：重登录确认后 logout 撞 401 不得死锁', () => {
  it('对话框挂起期间，带内部标记的 401 立即 reject 且不入队', async () => {
    let release!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((_res, rej) => {
          release = rej
        })
    )
    registerReloginHandler(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })

    const prev = service.defaults.adapter
    service.defaults.adapter = async (config) => {
      throw err401(config)
    }
    const first = service.get('/probe').catch((e) => e as TracedErr)
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))

    // reloginPromise 非 null（对话框挂起）。发一个带标记的 401（模拟重登录内的 /logout）
    const countBefore = __testables.pending401Count()
    let settled = false
    const probe = service
      .post('/logout', {}, { headers: { [RELOGIN_INTERNAL_HEADER]: true } })
      .catch(() => {})
      .finally(() => {
        settled = true
      })
    await new Promise((r) => setTimeout(r, 100))
    const countAfter = __testables.pending401Count()
    service.defaults.adapter = prev
    release('cancel')
    await Promise.all([first, probe])

    expect(settled, '带标记的 401 必须立即 reject，不能挂起等队列').toBe(true)
    expect(countAfter, '带标记的 401 不得进入 401 等待队列').toBe(countBefore)
  })

  it('负控：不带标记的同形态 401 仍会入队（证明队列机制在、测试非恒真）', async () => {
    let release!: (v: unknown) => void
    h.confirm.mockImplementation(
      () =>
        new Promise((_res, rej) => {
          release = rej
        })
    )
    registerReloginHandler(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })

    const prev = service.defaults.adapter
    service.defaults.adapter = async (config) => {
      throw err401(config)
    }
    const first = service.get('/probe').catch(() => {})
    await vi.waitFor(() => expect(isRelogin.show).toBe(true))
    const countBefore = __testables.pending401Count()
    service.post('/logout').catch(() => {}) // 无标记 ⇒ 通用 401 分支入队
    await new Promise((r) => setTimeout(r, 100))
    const countAfter = __testables.pending401Count()
    service.defaults.adapter = prev
    release('cancel')
    await first

    expect(countAfter, '无标记的 401 必须照常入队').toBe(countBefore + 1)
  })

  it('api/login.ts 的 logout() 带内部标记（单一事实源锁）', () => {
    const src = readFileSync(resolve(__dirname, '../api/login.ts'), 'utf8')
    const fn = /export function logout\(\)[^{]*\{([\s\S]*?)\n\}/.exec(src)?.[1] ?? ''
    expect(fn, '必须取到 logout() 函数体').not.toBe('')
    expect(fn).toContain('RELOGIN_INTERNAL_HEADER')
    // 标记常量本身与 request.ts 同源（引用导入，不得写字面量副本）
    expect(src).toMatch(/import[^\n]*RELOGIN_INTERNAL_HEADER[^\n]*from '@\/utils\/request'/)
  })
})
