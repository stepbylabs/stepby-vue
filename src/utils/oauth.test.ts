import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { stashPendingHandoff, takePendingHandoff } from '@/utils/oauth'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('OAuth handoff 的一次性存取（b511）', () => {
  it('正常路径：取出后 sessionStorage 中不再保留，二次调用返回 null', () => {
    expect(stashPendingHandoff('handoff-ok')).toBe(true)
    expect(takePendingHandoff()).toBe('handoff-ok')
    expect(window.sessionStorage.getItem('oauth_pending_handoff')).toBeNull()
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
    expect(window.sessionStorage.getItem('oauth_pending_handoff')).toBe('handoff-stale')
  })
})
