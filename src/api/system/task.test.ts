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

import { cancelTask, retryTask } from '@/api/system/task'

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
})
