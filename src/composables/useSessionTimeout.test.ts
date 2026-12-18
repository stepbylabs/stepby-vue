import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

// Shared, mutable mocks (vi.hoisted so vi.mock factories can reference them)
const mocks = vi.hoisted(() => {
  const userStore = {
    token: 'test-token' as string | '',
    logOut: vi.fn(async () => {})
  }
  const settingsStore = {
    userPrefs: { sessionTimeout: 2 as number | null | undefined }
  }
  const peerState: { listener: ((at: number) => void) | null } = { listener: null }
  return {
    userStore,
    settingsStore,
    peerState,
    announceSessionActivity: vi.fn(),
    setPeerSessionActivityListener: vi.fn((fn: (at: number) => void) => {
      peerState.listener = fn
      return () => {
        if (peerState.listener === fn) peerState.listener = null
      }
    }),
    useRouter: vi.fn(() => ({ currentRoute: { value: { fullPath: '/dashboard' } } })),
    goLogin: vi.fn(),
    confirm: vi.fn(),
    close: vi.fn(), // b179：登出时显式关闭警告框
    t: vi.fn((key: string) => `T:${key}`)
  }
})

// Heavy / side-effectful deps must be mocked to avoid the real i18n + element-plus
// "fork worker init timeout" chain when these modules load.
vi.mock('vue-router', () => ({ useRouter: mocks.useRouter }))
vi.mock('@/store/modules/user', () => ({ default: () => mocks.userStore }))
vi.mock('@/store/modules/settings', () => ({ default: () => mocks.settingsStore }))
vi.mock('@/utils/navigation', () => ({ goLogin: mocks.goLogin }))
vi.mock('element-plus', () => ({ ElMessageBox: { confirm: mocks.confirm, close: mocks.close } }))
vi.mock('@/i18n', () => ({ default: { global: { t: mocks.t } } }))
vi.mock('@/utils/crossTab', () => ({ announceSessionActivity: mocks.announceSessionActivity }))
vi.mock('@/utils/sessionActivity', () => ({
  setPeerSessionActivityListener: mocks.setPeerSessionActivityListener
}))

import { useSessionTimeout } from './useSessionTimeout'

// Track the mounted component so lifecycle hooks (onMounted/onBeforeUnmount) fire.
let wrapper: ReturnType<typeof mount> | null = null

function mountComposable(): void {
  wrapper = mount({
    setup() {
      useSessionTimeout()
      return () => null
    }
  })
}

const DEFAULT_MS = 2 * 60 * 1000 // sessionTimeout = 2 minutes
const WARNING_MS = DEFAULT_MS - 60 * 1000 // 60s warning window -> fires at 60_000ms

describe('composables/useSessionTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0) // lastActivity anchors to Date.now() === 0
    mocks.userStore.token = 'test-token'
    mocks.userStore.logOut.mockClear().mockResolvedValue(undefined)
    mocks.settingsStore.userPrefs.sessionTimeout = 2
    mocks.goLogin.mockClear()
    mocks.confirm.mockReset().mockReturnValue(new Promise(() => {})) // dialog stays open
    mocks.close.mockReset() // b179
    mocks.announceSessionActivity.mockClear()
    mocks.peerState.listener = null
    mocks.setPeerSessionActivityListener.mockClear()
    mocks.t.mockClear()
  })

  afterEach(() => {
    if (wrapper) {
      wrapper.unmount()
      wrapper = null
    }
    vi.useRealTimers()
  })

  it('does nothing when the user is not logged in', async () => {
    mocks.userStore.token = ''
    mountComposable()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS + 10 * 60 * 1000)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    expect(mocks.goLogin).not.toHaveBeenCalled()
  })

  it('is disabled when sessionTimeout is 0', async () => {
    mocks.settingsStore.userPrefs.sessionTimeout = 0
    mountComposable()
    await vi.advanceTimersByTimeAsync(10 * 60 * 60 * 1000) // hours later
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
  })

  it('shows the warning dialog once the warning threshold is crossed', async () => {
    mountComposable()
    // Before the 60s warning window: nothing yet.
    await vi.advanceTimersByTimeAsync(WARNING_MS - 10 * 1000)
    expect(mocks.confirm).not.toHaveBeenCalled()
    // Cross into the warning window.
    await vi.advanceTimersByTimeAsync(20 * 1000)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    const message = mocks.confirm.mock.calls[0][0]
    expect(message).toBe('T:session.timeoutWarning')
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
  })

  it('warning dialog cannot be dismissed by overlay/ESC/close (那些路径会直接登出)', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    const opts = mocks.confirm.mock.calls[0][2] as Record<string, unknown>
    expect(opts.closeOnClickModal).toBe(false)
    expect(opts.closeOnPressEscape).toBe(false)
    expect(opts.showClose).toBe(false)
    expect(opts.type).toBe('warning')
    // `duration` 不是 `ElMessageBox` 的选项（它属于 `ElMessage`），消息框本来就不会自动关闭。
    // 改造前这里写的是 `expect(opts.duration).toBe(0)` —— 把一个**从不生效**的键签成"已实现"，
    // 而 `vue-tsc` 正因为这个键报 TS2769。判据换成"这个键不得再出现"，
    // 于是把它当"兜底"加回来的人会当场红在这里，而不是红在类型检查上。
    expect('duration' in opts).toBe(false)
  })

  it('logs out and redirects to login after full inactivity', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS + 1000)
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    // goLogin fires 300ms after logOut resolves.
    await vi.advanceTimersByTimeAsync(500)
    expect(mocks.goLogin).toHaveBeenCalledTimes(1)
    expect(mocks.goLogin).toHaveBeenCalledWith({ redirect: '/dashboard', reason: 'session-timeout' })
  })

  // b179：警告框仍开着时到点登出，必须显式关框，否则 MessageBox（append 到 body）在路由切换后残留。
  it('closes a still-open warning dialog when inactivity timeout logs out', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS) // warning shown, never answered
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    expect(mocks.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS - WARNING_MS + 1000) // full timeout reached
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })

  // b179：警告框显示期间的用户活动（点在框内会冒泡）不再偷清 warningShown —— 否则框还在、
  // 标志已清 ⇒ 下一拍 checkTimeout 会再弹一个（叠框）。标志只能由 handleWarning 的结局复位。
  it('does not clear the warning flag on activity while the dialog is open (no stacked dialogs)', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS) // warning shown (promise pending)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    // 点在对话框按钮上会冒泡 click/mousedown 到 window；这些事件不得把标志清掉
    window.dispatchEvent(new Event('mousedown'))
    window.dispatchEvent(new Event('click'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.confirm).toHaveBeenCalledTimes(1) // 没有第二个框
  })

  // b548：警告框显示期间鼠标移动/键盘事件仍在 window 上冒泡；若这些事件继续刷新
  // lastActivity，框上的倒计时文案不刷新且到点不再登出，弹框会悬挂到下一次完整超时。
  // 续期只允许经“继续操作”按钮确认。
  it('activity while the warning dialog is open does not silently extend the deadline', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS) // warning shown (promise pending)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('mousemove'))
    window.dispatchEvent(new Event('keydown'))
    window.dispatchEvent(new Event('click'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(DEFAULT_MS - WARNING_MS)
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })

  // b498：宿主（layout）因跨页签登出等原因卸载时，警告框 append 在 body 上不会自动消失；
  // 但关闭它会让 pending 的 confirm Promise 以 reject 结束——若不加 disposed 闸，
  // handleWarning 的 catch 会在卸载后再次 handleLogout，凭空多发一次登出并安排跳转。
  it('unmount closes an open warning without a late logout/redirect (b498)', async () => {
    let rejectWarning: ((reason?: unknown) => void) | null = null
    mocks.confirm.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectWarning = reject
        })
    )
    mocks.close.mockImplementation(() => {
      rejectWarning?.('close')
    })

    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    expect(mocks.close).not.toHaveBeenCalled()

    wrapper!.unmount()
    wrapper = null
    await flushPromises()

    expect(mocks.close).toHaveBeenCalledTimes(1)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    expect(mocks.goLogin).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    expect(mocks.goLogin).not.toHaveBeenCalled()
  })

  // b498：handleLogout 先 close() 再 await logOut()，而 close() 会让 pending 的 confirm
  // 以 reject 结束 ⇒ handleWarning 的 catch 又调一次 handleLogout。旧实现没有
  // “登出已开始”的闸，真实环境会发两次远程登出、排两次跳转。这里让 close 真的触发
  // reject，钉住“一次超时只允许一次登出/一次跳转”。
  it('timeout logout is not re-entered by closing its own warning dialog (b498)', async () => {
    let rejectWarning: ((reason?: unknown) => void) | null = null
    mocks.confirm.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectWarning = reject
        })
    )
    mocks.close.mockImplementation(() => {
      rejectWarning?.('close')
    })

    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(DEFAULT_MS - WARNING_MS + 1000)
    await flushPromises()

    expect(mocks.close).toHaveBeenCalled()
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(500)
    expect(mocks.goLogin).toHaveBeenCalledTimes(1)
  })

  it('resetting activity via a user event delays the timeout', async () => {
    mountComposable()
    // Advance most of the way to the warning threshold.
    await vi.advanceTimersByTimeAsync(WARNING_MS - 5 * 1000) // t = 55s
    window.dispatchEvent(new Event('keydown')) // activity -> lastActivity = 55s
    // Advance a bit more; elapsed is only 40s from the reset point (< 60s) -> no warning.
    await vi.advanceTimersByTimeAsync(40 * 1000) // t = 95s
    expect(mocks.confirm).not.toHaveBeenCalled()
    // Now cross the (re-based) warning threshold. First qualifying tick is t=120s
    // (elapsed 65s from the 55s reset).
    await vi.advanceTimersByTimeAsync(30 * 1000) // t = 125s
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  it('resets the clock when the user chooses to continue', async () => {
    mocks.confirm.mockResolvedValue('confirm') // user clicks continue
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS) // warning shown + continue resolved
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    // lastActivity reset to ~60s; original logout time (120s) is now only 60s away -> no logout.
    await vi.advanceTimersByTimeAsync(55 * 1000) // t = 115s, elapsed 55s
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    // Full timeout is now reached relative to the reset point.
    await vi.advanceTimersByTimeAsync(10 * 1000) // t = 125s -> elapsed 65s -> warning again
    expect(mocks.confirm).toHaveBeenCalledTimes(2)
  })

  it('logs out when the warning dialog is dismissed (cancel)', async () => {
    mocks.confirm.mockRejectedValue('cancel')
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS)
    // handleWarning catch -> handleLogout
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(mocks.goLogin).toHaveBeenCalledTimes(1)
  })

  it('tolerates a failing logOut() and still redirects', async () => {
    mocks.userStore.logOut.mockRejectedValueOnce(new Error('network'))
    mountComposable()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS + 1000)
    await vi.advanceTimersByTimeAsync(500)
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    expect(mocks.goLogin).toHaveBeenCalledTimes(1)
  })

  // b498：登出请求在飞时宿主卸载，onBeforeUnmount 清不到“尚未排期”的跳转；
  // handleLogout 恢复后必须再看一次 disposed，否则会在卸载后把用户强行送去登录页。
  it('does not schedule a redirect when the host unmounts during an in-flight logout (b498)', async () => {
    const gate: { resolve?: () => void } = {}
    mocks.userStore.logOut.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          gate.resolve = resolve
        })
    )

    mountComposable()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS + 1000)
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)

    wrapper!.unmount()
    wrapper = null
    gate.resolve?.()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.goLogin).not.toHaveBeenCalled()
  })

  it('uses the default 30-minute threshold when sessionTimeout is undefined', async () => {
    mocks.settingsStore.userPrefs.sessionTimeout = undefined
    mountComposable()
    // Just before the default warning window (30min - 60s = 1740s)
    await vi.advanceTimersByTimeAsync(1740 * 1000 - 10 * 1000)
    expect(mocks.confirm).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20 * 1000)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  // b499：非法阈值（NaN/Infinity/负数）在旧实现里算出 NaN 或负毫秒，两个比较都为 false
  // ⇒ 超时被静默禁用。禁用只允许显式的 0；不可计算的存档值必须回落默认阈值。
  it.each([Number.NaN, Number.POSITIVE_INFINITY, -5, '', false])(
    'falls back to the 30-minute default for invalid sessionTimeout=%s',
    async (value) => {
      mocks.settingsStore.userPrefs.sessionTimeout = value as unknown as number
      mountComposable()
      await vi.advanceTimersByTimeAsync(1740 * 1000 - 10 * 1000)
      expect(mocks.confirm).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(20 * 1000)
      expect(mocks.confirm).toHaveBeenCalledTimes(1)
    }
  )

  it('stops the interval after unmount (no warning/logout)', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(30 * 1000)
    wrapper!.unmount()
    wrapper = null
    await vi.advanceTimersByTimeAsync(10 * DEFAULT_MS)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
  })

  it('clears a pending logout redirect on unmount', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(DEFAULT_MS + 100) // logout triggered, 300ms redirect pending
    expect(mocks.userStore.logOut).toHaveBeenCalledTimes(1)
    wrapper!.unmount()
    wrapper = null
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.goLogin).not.toHaveBeenCalled()
  })

  // ---- b619：跨标签页活动共享 ----

  it('b619 用户活动向其它标签页广播（10s 节流，不写爆 localStorage）', async () => {
    mountComposable()
    window.dispatchEvent(new Event('mousemove'))
    expect(mocks.announceSessionActivity).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('mousemove'))
    window.dispatchEvent(new Event('keydown'))
    expect(mocks.announceSessionActivity).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10 * 1000)
    window.dispatchEvent(new Event('keydown'))
    expect(mocks.announceSessionActivity).toHaveBeenCalledTimes(2)
  })

  it('b619 其它标签页的活动会延后本页超时（后台标签不会按本地沉默误登出活跃会话）', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS - 5 * 1000) // t = 55s
    expect(mocks.peerState.listener, '挂载后必须登记跨标签页活动监听').toBeTypeOf('function')
    mocks.peerState.listener?.(Date.now())
    await vi.advanceTimersByTimeAsync(40 * 1000) // t = 95s，距 peer 活动 40s < 警告窗口 60s
    expect(mocks.confirm).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(30 * 1000) // t = 125s，距 peer 活动 70s -> 进入警告
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
  })

  it('b619 未来时间戳被钳到当前时刻，不能把超时无限推后', async () => {
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS - 5 * 1000) // t = 55s
    mocks.peerState.listener?.(Date.now() + 24 * 60 * 60 * 1000)
    await vi.advanceTimersByTimeAsync(10 * 1000) // t = 65s，elapsed=10s（只续到 55s，不是明天）
    expect(mocks.confirm).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(55 * 1000) // t = 120s，距 55s 为 65s -> 警告
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  it('b619 其它标签页活动到达时静默关闭本页旧警告框，不得触发登出', async () => {
    let rejectWarning: ((reason?: unknown) => void) | null = null
    mocks.confirm.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectWarning = reject
        })
    )
    mocks.close.mockImplementation(() => {
      rejectWarning?.('close')
    })
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS) // t = 60s, warning opened
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    mocks.peerState.listener?.(Date.now())
    await flushPromises()
    expect(mocks.close).toHaveBeenCalledTimes(1)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.userStore.logOut).not.toHaveBeenCalled()
    // 续期后重新计时：距离新的 lastActivity=60s 再过 60s（t=120s）才再次进入警告
    await vi.advanceTimersByTimeAsync(60 * 1000)
    expect(mocks.confirm).toHaveBeenCalledTimes(2)
  })

  it('b619 点击“继续操作”立即跨标签页广播续期', async () => {
    mocks.confirm.mockResolvedValue('confirm')
    mountComposable()
    await vi.advanceTimersByTimeAsync(WARNING_MS)
    expect(mocks.announceSessionActivity).toHaveBeenCalledTimes(1)
    expect(mocks.announceSessionActivity).toHaveBeenCalledWith(60_000)
  })

  it('b619 卸载时解绑跨标签页活动监听', () => {
    mountComposable()
    expect(mocks.peerState.listener).toBeTypeOf('function')
    wrapper!.unmount()
    wrapper = null
    expect(mocks.peerState.listener).toBeNull()
  })
})
