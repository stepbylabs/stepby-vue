/**
 * `useIdleTourTrigger` 的判据（b435）。
 *
 * 失效形态都很安静：引导要么在用户操作时弹出来（挡住页面，福哥真机截图），
 * 要么该弹的时候永远不弹（引导形同删除）。所以四条出口逐条钉。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOUR_IDLE_DELAY_MS, useIdleTourTrigger } from './idleTourTrigger'

const fakeWin = () => {
  const target = new EventTarget() as unknown as Window & typeof globalThis
  // 只补被测代码用到的成员，避免把 jsdom 整个 window 当宿主（隐藏态不可控）
  target.setTimeout = globalThis.setTimeout as never
  target.clearTimeout = globalThis.clearTimeout as never
  // document 也要是 EventTarget：可见性顺延靠 visibilitychange 事件驱动
  const doc = new EventTarget() as unknown as Document
  ;(doc as unknown as { hidden: boolean }).hidden = false
  ;(target as unknown as { document: Document }).document = doc
  return target
}

describe('引导的不打扰触发闸（b435）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('静候到点且无交互 ⇒ 触发一次（且只一次）', () => {
    const win = fakeWin()
    const onTrigger = vi.fn()
    useIdleTourTrigger({ onTrigger, win })
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS - 1)
    expect(onTrigger).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onTrigger).toHaveBeenCalledTimes(1)
    // 触发后再怎么推进也不再重放
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS * 3)
    expect(onTrigger).toHaveBeenCalledTimes(1)
  })

  it('静候期间有真实交互 ⇒ 永不触发（引导不该打断正在干活的人）', () => {
    for (const evt of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      const win = fakeWin()
      const onTrigger = vi.fn()
      const handle = useIdleTourTrigger({ onTrigger, win })
      win.dispatchEvent(new Event(evt))
      expect(handle.isCancelled(), `${evt} 必须取消本轮`).toBe(true)
      vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS * 2)
      expect(onTrigger, `${evt} 之后不得再弹`).not.toHaveBeenCalled()
      handle.dispose()
    }
  })

  it('已看过（alreadyDone）⇒ 不注册监听、不排定时器、不触发', () => {
    const win = fakeWin()
    const onTrigger = vi.fn()
    const handle = useIdleTourTrigger({ onTrigger, alreadyDone: true, win })
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS * 2)
    expect(onTrigger).not.toHaveBeenCalled()
    // 不注册监听的自证：交互前后 cancelled 都不该被置位（noop 恒 false）
    win.dispatchEvent(new Event('pointerdown'))
    expect(handle.isCancelled()).toBe(false)
  })

  it('dispose 之后不再触发（卸载/热更新不留悬空定时器）', () => {
    const win = fakeWin()
    const onTrigger = vi.fn()
    const handle = useIdleTourTrigger({ onTrigger, win })
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS / 2)
    handle.dispose()
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS * 2)
    expect(onTrigger).not.toHaveBeenCalled()
  })

  it('到点时页面在后台 ⇒ 不弹，回到前台才弹（不拿过期弹层盖住刚打开的内容）', () => {
    const win = fakeWin()
    const doc = win.document as unknown as { hidden: boolean }
    doc.hidden = true
    const onTrigger = vi.fn()
    useIdleTourTrigger({ onTrigger, win })
    vi.advanceTimersByTime(TOUR_IDLE_DELAY_MS)
    expect(onTrigger).not.toHaveBeenCalled()
    // 回到前台：visibilitychange 触发后立即补弹
    doc.hidden = false
    win.document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(0)
    expect(onTrigger).toHaveBeenCalledTimes(1)
  })
})
