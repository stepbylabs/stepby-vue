/**
 * 头像上传的取消信号契约（b496）。
 *
 * `uploadAvatar` 是 `request` 直连的第五条生产上传链；调用方（userAvatar.vue）
 * 在弹窗关闭时需要中止。这里锁住 signal 原样透传，避免 API 层退化成“参数存在但没人用”。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const requestMock = vi.fn()
vi.mock('@/utils/request', () => ({ default: (...args: unknown[]) => requestMock(...args) }))

import { uploadAvatar } from './user'

describe('api/system/user · uploadAvatar', () => {
  beforeEach(() => requestMock.mockReset())

  it('b496：把调用方的 AbortSignal 透传给请求层', async () => {
    requestMock.mockResolvedValue({ code: 200, imgUrl: '/avatar.png' })
    const controller = new AbortController()
    const form = new FormData()

    await uploadAvatar(form, controller.signal)

    expect(requestMock).toHaveBeenCalledTimes(1)
    const config = requestMock.mock.calls[0][0] as { url: string; method: string; data: FormData; signal?: AbortSignal }
    expect(config.url).toBe('/system/user/profile/avatar')
    expect(config.method).toBe('post')
    expect(config.data).toBe(form)
    expect(config.signal).toBe(controller.signal)
  })
})
