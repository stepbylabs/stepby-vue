import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { stashPendingHandoff, takePendingHandoff, clearPendingHandoff, PENDING_HANDOFF_TTL_MS } from '@/utils/oauth'

const KEY = 'oauth_pending_handoff'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('OAuth handoff 一次性存取、时窗与登出清理（b511 / b621）', () => {
  it('正常路径：取出后 sessionStorage 中不再保留，二次调用返回 null', () => {
    expect(stashPendingHandoff('handoff-ok', 1_000)).toBe(true)
    expect(takePendingHandoff(1_000 + PENDING_HANDOFF_TTL_MS)).toBe('handoff-ok')
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
    expect(takePendingHandoff()).toBeNull()
  })

  it('无待处理 handoff 时返回 null', () => {
    expect(takePendingHandoff()).toBeNull()
  })

  it('删除抛错时不得交出一次性凭据（返回 null）', () => {
    expect(stashPendingHandoff('handoff-throw')).toBe(true)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    expect(takePendingHandoff()).toBeNull()
  })

  it('删除被静默忽略时二次读取兜底发现残留，同样返回 null', () => {
    expect(stashPendingHandoff('handoff-stale')).toBe(true)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {})
    expect(takePendingHandoff()).toBeNull()
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull()
  })

  it('超过 TTL 的待绑定 handoff 作废并删除（防止共享浏览器残留跨账号误绑）', () => {
    const savedAt = 1_000
    expect(stashPendingHandoff('handoff-expired', savedAt)).toBe(true)
    expect(takePendingHandoff(savedAt + PENDING_HANDOFF_TTL_MS + 1)).toBeNull()
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
  })

  it('系统时钟回拨导致负年龄时同样拒绝（不能把陈旧凭据当新的用）', () => {
    expect(stashPendingHandoff('handoff-clock', 10_000)).toBe(true)
    expect(takePendingHandoff(9_000)).toBeNull()
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
    // 同 age=0 边界仍正常可用（避免所有合法条目被误拒）
    expect(stashPendingHandoff('handoff-edge', 10_000)).toBe(true)
    expect(takePendingHandoff(10_000)).toBe('handoff-edge')
  })

  it('旧版本裸字符串 handoff 无时间戳，按失效处理并清除', () => {
    window.sessionStorage.setItem(KEY, 'handoff-legacy-raw')
    expect(takePendingHandoff()).toBeNull()
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
  })

  it('损坏 JSON 或空字段的 handoff 按失效处理，不抛异常', () => {
    window.sessionStorage.setItem(KEY, '{broken')
    expect(takePendingHandoff()).toBeNull()
    window.sessionStorage.setItem(KEY, JSON.stringify({ handoff: '', savedAt: Date.now() }))
    expect(takePendingHandoff()).toBeNull()
    window.sessionStorage.setItem(KEY, JSON.stringify({ handoff: 'x', savedAt: 'not-a-number' }))
    expect(takePendingHandoff()).toBeNull()
  })

  it('空 handoff 不写入存储', () => {
    expect(stashPendingHandoff('')).toBe(false)
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
  })

  it('clearPendingHandoff 在登出等会话边界清掉待绑定凭据', () => {
    expect(stashPendingHandoff('handoff-clear')).toBe(true)
    clearPendingHandoff()
    expect(window.sessionStorage.getItem(KEY)).toBeNull()
    expect(takePendingHandoff()).toBeNull()
  })
})
