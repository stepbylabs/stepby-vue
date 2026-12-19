/**
 * 异步大导出提交契约（b632）：POST `/system/async-task/submit` 原样透传 module/filters/fields，
 * 并把后端任务 ID 返回给页面；路径必须避开同步导出 `/export` 前缀（否则会被同步导出闸拦截）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock } = vi.hoisted(() => ({
  requestMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: requestMock }))

import { submitAsyncExport } from '@/api/system/asyncExport'

describe('submitAsyncExport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('向 /system/async-task/submit 发送 POST JSON 并透传 taskId', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 77 } })
    const payload = {
      module: 'operlog' as const,
      filters: { operName: 'alice', params: { beginTime: '2026-12-01', endTime: '2026-12-18' } },
      fields: ['operId', 'title']
    }

    await expect(submitAsyncExport(payload)).resolves.toEqual({
      code: 200,
      msg: 'ok',
      data: { taskId: 77 }
    })
    expect(requestMock).toHaveBeenCalledTimes(1)
    expect(requestMock).toHaveBeenCalledWith({
      url: '/system/async-task/submit',
      method: 'post',
      data: payload
    })
    const url = String(requestMock.mock.calls[0]?.[0]?.url ?? '')
    expect(url.endsWith('/export')).toBe(false)
  })

  it('透传 b634 新增模块与字段选择（审批单据）', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 78 } })
    const payload = {
      module: 'flow_doc' as const,
      filters: { status: 'submitted' },
      fields: ['docId', 'title']
    }
    await expect(submitAsyncExport(payload)).resolves.toMatchObject({
      code: 200,
      data: { taskId: 78 }
    })
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/async-task/submit',
      method: 'post',
      data: payload
    })
  })
})
