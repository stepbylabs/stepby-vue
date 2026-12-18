import { describe, it, expect, vi } from 'vitest'
import { notifyPeerSessionActivity, setPeerSessionActivityListener } from './sessionActivity'

describe('utils/sessionActivity 跨标签页活动桥（b619）', () => {
  it('登记后把合法活动时刻交给监听器，解绑后不再分发', () => {
    const listener = vi.fn()
    const stop = setPeerSessionActivityListener(listener)
    notifyPeerSessionActivity(12345)
    expect(listener).toHaveBeenCalledWith(12345)
    stop()
    notifyPeerSessionActivity(23456)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('未登记监听器时是空操作；非法时间戳一律忽略', () => {
    const listener = vi.fn()
    const stop = setPeerSessionActivityListener(listener)
    expect(() => notifyPeerSessionActivity(0)).not.toThrow()
    notifyPeerSessionActivity(-1)
    notifyPeerSessionActivity(Number.NaN)
    notifyPeerSessionActivity(Number.POSITIVE_INFINITY)
    notifyPeerSessionActivity('123' as unknown as number)
    expect(listener).not.toHaveBeenCalled()
    stop()
    stop() // 重复解绑幂等
    notifyPeerSessionActivity(99)
    expect(listener).not.toHaveBeenCalled()
  })
})
