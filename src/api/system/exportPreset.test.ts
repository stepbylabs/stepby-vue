/**
 * 导出模板与定时订阅 API 契约（b642）：路径挂 `/system/profile/*`（仅登录白名单），
 * 删除/运行路径参数必须 encodeURIComponent，保存体原样透传。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock } = vi.hoisted(() => ({
  requestMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: requestMock }))

import {
  deleteExportSubscription,
  deleteExportTemplate,
  listExportPresetShareOptions,
  listExportSubscriptions,
  listExportTemplates,
  listSharedExportSubscriptions,
  listSharedExportTemplates,
  runExportSubscription,
  saveExportSubscription,
  saveExportTemplate
} from '@/api/system/exportPreset'

describe('exportPreset api', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: [] })
  })

  it('模板列表/保存/删除走 /system/profile/export-templates', async () => {
    await listExportTemplates()
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-templates',
      method: 'get'
    })

    const payload = {
      name: '日志模板',
      module: 'operlog' as const,
      filters: { status: '0' },
      fields: ['operId', 'title']
    }
    await saveExportTemplate(payload)
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-templates',
      method: 'post',
      data: payload
    })

    await deleteExportTemplate('et/1 2')
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-templates/et%2F1%202',
      method: 'delete'
    })
  })

  it('订阅列表/保存/删除/运行走 /system/profile/export-subscriptions', async () => {
    await listExportSubscriptions()
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-subscriptions',
      method: 'get'
    })

    const payload = {
      name: '每日用户',
      module: 'user' as const,
      filters: { userName: 'alice' },
      fields: null,
      cron: '0 0 9 * * *',
      enabled: true,
      notifyChannels: ['site', 'email'] as ('site' | 'email')[]
    }
    await saveExportSubscription(payload)
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-subscriptions',
      method: 'post',
      data: payload
    })

    await deleteExportSubscription('es 1')
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-subscriptions/es%201',
      method: 'delete'
    })

    requestMock.mockResolvedValueOnce({
      code: 200,
      msg: 'ok',
      data: { taskId: 91, subscription: { id: 'es_1' } }
    })
    await expect(runExportSubscription('es/1')).resolves.toMatchObject({
      data: { taskId: 91 }
    })
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-subscriptions/es%2F1/run',
      method: 'post'
    })
  })

  it('b644 共享列表与自定义共享候选走 profile 下独立只读接口', async () => {
    await listSharedExportTemplates()
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-templates/shared',
      method: 'get'
    })

    await listSharedExportSubscriptions()
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-subscriptions/shared',
      method: 'get'
    })

    await listExportPresetShareOptions()
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-presets/share-options',
      method: 'get'
    })
  })

  it('b644 保存共享设置字段原样透传（省略/保留由后端 Option 语义处理）', async () => {
    const payload = {
      id: 'et_1',
      name: '团队模板',
      module: 'operlog' as const,
      filters: {},
      fields: null,
      shared: true,
      shareScope: 'department' as const,
      includeSubDepts: true
    }
    await saveExportTemplate(payload)
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/export-templates',
      method: 'post',
      data: payload
    })
  })
})
