/**
 * 任务中心人工控制契约（b640）：
 * - 取消/重试都走 POST `/system/task/{taskId}/cancel|retry`；
 * - 返回体透传 `{ taskId, status }`（重试返回新建或幂等命中的子任务）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock } = vi.hoisted(() => ({
  requestMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: requestMock }))

import { cancelTask, createDownloadShare, listDownloadShares, retryTask, revokeDownloadShare } from '@/api/system/task'

describe('task control api (b640)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('cancelTask 发送 POST 取消端点并透传任务状态', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 51, status: 'cancelled' } })
    await expect(cancelTask(51)).resolves.toEqual({
      code: 200,
      msg: 'ok',
      data: { taskId: 51, status: 'cancelled' }
    })
    expect(requestMock).toHaveBeenCalledTimes(1)
    const config = requestMock.mock.calls[0]?.[0] as { url: string; method: string }
    expect(config.url).toBe('/system/task/51/cancel')
    expect(config.method).toBe('post')
  })

  it('retryTask 发送 POST 重试端点并透传新任务 ID', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 77, status: 'pending' } })
    await expect(retryTask(61)).resolves.toEqual({
      code: 200,
      msg: 'ok',
      data: { taskId: 77, status: 'pending' }
    })
    expect(requestMock).toHaveBeenCalledTimes(1)
    const config = requestMock.mock.calls[0]?.[0] as { url: string; method: string }
    expect(config.url).toBe('/system/task/61/retry')
    expect(config.method).toBe('post')
  })

  it('listDownloadShares 按 taskId 过滤查询本人分享链接（GET，不携带令牌）', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: [] })
    await listDownloadShares(51)
    const config = requestMock.mock.calls[0]?.[0] as {
      url: string
      method: string
      params: Record<string, unknown>
    }
    expect(config.url).toBe('/system/profile/download-shares')
    expect(config.method).toBe('get')
    expect(config.params).toEqual({ taskId: 51 })
    await listDownloadShares()
    expect((requestMock.mock.calls[1]?.[0] as { params: Record<string, unknown> }).params).toEqual({})
  })

  it('createDownloadShare 提交 POST 与有效期/次数，并透传一次性令牌', async () => {
    const data = { taskId: 51, expireMinutes: 60, maxDownloads: 1 }
    requestMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: {
        share: { id: 'dl_0123456789abcdef' },
        token: 'sbdl.1.dl_0123456789abcdef.x',
        sharePath: '/public/async-download/x'
      }
    })
    const res = await createDownloadShare(data)
    expect(res.data?.token).toBe('sbdl.1.dl_0123456789abcdef.x')
    const config = requestMock.mock.calls[0]?.[0] as { url: string; method: string; data: unknown }
    expect(config.url).toBe('/system/profile/download-shares')
    expect(config.method).toBe('post')
    expect(config.data).toEqual(data)
  })

  it('revokeDownloadShare 发送 DELETE 并返回更新后的列表', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: [{ id: 'dl_0123456789abcdef', status: 'revoked' }] })
    const res = await revokeDownloadShare('dl_0123456789abcdef')
    expect(res.data?.[0]?.status).toBe('revoked')
    const config = requestMock.mock.calls[0]?.[0] as { url: string; method: string }
    expect(config.url).toBe('/system/profile/download-shares/dl_0123456789abcdef')
    expect(config.method).toBe('delete')
  })
})
