import { afterEach, describe, expect, it, vi } from 'vitest'

const originalRaf = window.requestAnimationFrame
let frames: FrameRequestCallback[] = []

function installRafQueue(): void {
  frames = []
  window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    frames.push(cb)
    return frames.length
  }) as typeof window.requestAnimationFrame
}

function drainFrames(limit = 100): void {
  let guard = 0
  while (frames.length > 0 && guard < limit) {
    const next = frames.shift()
    next?.(16 * (guard + 1))
    guard += 1
  }
}

async function loadScrollTo(): Promise<(to: number, duration?: number, callback?: () => void) => void> {
  vi.resetModules()
  return (await import('./scroll-to')).scrollTo
}

afterEach(() => {
  window.requestAnimationFrame = originalRaf
  document.documentElement.scrollTop = 0
  document.body.scrollTop = 0
  vi.restoreAllMocks()
})

describe('scrollTo（b508 边界与收尾）', () => {
  it('duration=0 立即到位并回调一次，不排动画帧（旧实现会除零写 NaN）', async () => {
    installRafQueue()
    const scrollTo = await loadScrollTo()
    const cb = vi.fn()
    document.documentElement.scrollTop = 40
    scrollTo(160, 0, cb)
    expect(document.documentElement.scrollTop).toBe(160)
    expect(document.body.scrollTop).toBe(160)
    expect(cb).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(0)
  })

  it('duration 非 20 整数倍（30ms）最终精确落到目标且回调一次', async () => {
    installRafQueue()
    const scrollTo = await loadScrollTo()
    const cb = vi.fn()
    scrollTo(100, 30, cb)
    expect(frames.length).toBeGreaterThan(0)
    expect(cb).not.toHaveBeenCalled()
    drainFrames()
    expect(document.documentElement.scrollTop).toBe(100)
    expect(document.body.scrollTop).toBe(100)
    expect(cb).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(0)
  })

  it('duration=150ms 中途进度不越过终点，最后一帧精确到位', async () => {
    installRafQueue()
    const scrollTo = await loadScrollTo()
    const cb = vi.fn()
    scrollTo(100, 150, cb)
    let sawIntermediate = false
    let guard = 0
    while (frames.length > 0 && guard < 20) {
      const next = frames.shift()
      next?.(16 * (guard + 1))
      guard += 1
      const current = document.documentElement.scrollTop
      if (current > 0 && current < 100) sawIntermediate = true
      expect(current).toBeLessThanOrEqual(100)
    }
    expect(sawIntermediate).toBe(true)
    expect(document.documentElement.scrollTop).toBe(100)
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('非法目标值不写 NaN，且回调仍只触发一次', async () => {
    installRafQueue()
    const scrollTo = await loadScrollTo()
    const cb = vi.fn()
    document.documentElement.scrollTop = 25
    scrollTo(Number.NaN, 0, cb)
    expect(document.documentElement.scrollTop).toBe(25)
    expect(cb).toHaveBeenCalledTimes(1)
  })
})
