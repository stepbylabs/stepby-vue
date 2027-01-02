/**
 * 公告已读用户查询的取消信号契约（b707）。
 *
 * 查看器关闭时要求真正中止在途 HTTP，而不是只丢响应；这里锁住 API 层把
 * AbortSignal 原样透传给请求层（与头像上传 b496 同一口径）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const requestMock = vi.fn()
vi.mock('@/utils/request', () => ({ default: (...args: unknown[]) => requestMock(...args) }))

import { listNoticeReadUsers } from './notice'

describe('api/system/notice · listNoticeReadUsers', () => {
  beforeEach(() => requestMock.mockReset())

  it('b707：把调用方的 AbortSignal 透传给请求层', async () => {
    requestMock.mockResolvedValue({ rows: [], total: 0 })
    const controller = new AbortController()
    const query = { noticeId: 7, pageNum: 1, pageSize: 10 }

    await listNoticeReadUsers(query, controller.signal)

    expect(requestMock).toHaveBeenCalledTimes(1)
    const config = requestMock.mock.calls[0][0] as {
      url: string
      method: string
      params: Record<string, unknown>
      signal?: AbortSignal
    }
    expect(config.url).toBe('/system/notice/readUsers/list')
    expect(config.method).toBe('get')
    expect(config.params).toBe(query)
    expect(config.signal).toBe(controller.signal)
  })

  it('未传 signal 时请求配置不携带有效 signal', async () => {
    requestMock.mockResolvedValue({ rows: [], total: 0 })
    await listNoticeReadUsers({ noticeId: 1, pageNum: 1, pageSize: 10 })
    const config = requestMock.mock.calls[0][0] as { signal?: AbortSignal }
    expect(config.signal).toBeUndefined()
  })
})
