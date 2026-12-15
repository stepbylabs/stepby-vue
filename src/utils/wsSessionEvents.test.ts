/**
 * utils/wsSessionEvents：全局 WS 会话生命周期事件的注册与单飞收口。
 *
 * 覆盖：重复推送 forceLogout 只执行一次提示/登出/跳转；跳转后闸复位，
 * 下一次强制下线仍能执行；registerWsSessionEvents 幂等。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => {
  const handlers = new Map<string, (msg?: unknown) => void>()
  return {
    handlers,
    report: vi.fn(),
    safeT: vi.fn((key: string) => `T:${key}`),
    goLogin: vi.fn(),
    handleSessionExpired: vi.fn(),
    logOut: vi.fn(),
    on: vi.fn((type: string, handler: (msg?: unknown) => void) => {
      handlers.set(type, handler)
    })
  }
})

vi.mock('@/utils/errorHub', () => ({ errorHub: { report: hoisted.report } }))
vi.mock('@/utils/safeI18n', () => ({ safeT: hoisted.safeT }))
vi.mock('@/utils/navigation', () => ({ goLogin: hoisted.goLogin }))
vi.mock('@/utils/sessionExpiry', () => ({ handleSessionExpired: hoisted.handleSessionExpired }))
vi.mock('@/utils/websocket', () => ({ wsService: { on: hoisted.on } }))
vi.mock('@/store/modules/user', () => ({ default: () => ({ logOut: hoisted.logOut }) }))

describe('utils/wsSessionEvents（全局会话事件）', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    hoisted.handlers.clear()
    hoisted.report.mockReset()
    hoisted.goLogin.mockReset()
    hoisted.handleSessionExpired.mockReset()
    hoisted.logOut.mockReset()
    hoisted.on.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('forceLogout 重复推送只提示/登出/跳转一次，跳转完成后闸复位可再次执行', async () => {
    let release: (() => void) | undefined
    hoisted.logOut.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        })
    )
    hoisted.logOut.mockResolvedValue(undefined)
    const { registerWsSessionEvents } = await import('@/utils/wsSessionEvents')
    registerWsSessionEvents()
    const handler = hoisted.handlers.get('forceLogout')
    expect(handler).toBeTypeOf('function')

    handler?.()
    handler?.()
    handler?.()
    expect(hoisted.report).toHaveBeenCalledTimes(1)
    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    expect(hoisted.goLogin).not.toHaveBeenCalled()

    release?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(hoisted.goLogin).not.toHaveBeenCalled()
    handler?.()
    expect(hoisted.logOut).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(499)
    expect(hoisted.goLogin).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(hoisted.goLogin).toHaveBeenCalledTimes(1)

    // 闸已复位：同一 SPA 生命周期内下一次被强制下线仍要生效
    handler?.()
    await vi.advanceTimersByTimeAsync(500)
    expect(hoisted.report).toHaveBeenCalledTimes(2)
    expect(hoisted.logOut).toHaveBeenCalledTimes(2)
    expect(hoisted.goLogin).toHaveBeenCalledTimes(2)
  })

  it('logOut 抛错仍回登录页；register 幂等只注册一组监听', async () => {
    hoisted.logOut.mockRejectedValue(new Error('network down'))
    const { registerWsSessionEvents } = await import('@/utils/wsSessionEvents')
    registerWsSessionEvents()
    registerWsSessionEvents()
    expect(hoisted.on).toHaveBeenCalledTimes(2)
    expect(hoisted.handlers.has('forceLogout')).toBe(true)
    expect(hoisted.handlers.has('sessionExpired')).toBe(true)

    hoisted.handlers.get('forceLogout')?.()
    await vi.advanceTimersByTimeAsync(500)
    expect(hoisted.goLogin).toHaveBeenCalledTimes(1)
  })
})
