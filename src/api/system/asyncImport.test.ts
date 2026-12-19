/**
 * 通用异步导入前置契约（b636）：
 * - 预检 / 提交都向 `/system/async-import/{module}/precheck|submit` 发送 multipart POST，
 *   `file` 为 xlsx 文件、`updateSupport` 为 '1'/'0'；
 * - 路径不含 `/export`，不会被同步导出闸误拦；返回体透传任务 ID / 预检统计。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock } = vi.hoisted(() => ({
  requestMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: requestMock }))

import {
  getImportTemplateFields,
  getImportTemplatePrefs,
  precheckAsyncImport,
  saveImportTemplatePref,
  submitAsyncImport
} from '@/api/system/asyncImport'

describe('async import api', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('precheckAsyncImport 发送 multipart 到 precheck 端点并透传预检结果', async () => {
    requestMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { module: 'user', totalRows: 3, validRows: 1, invalidRows: 2, errorList: [] }
    })
    const file = new File(['xlsx'], 'users.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })
    await expect(precheckAsyncImport('user', file, true)).resolves.toMatchObject({
      code: 200,
      data: { totalRows: 3, validRows: 1, invalidRows: 2 }
    })
    expect(requestMock).toHaveBeenCalledTimes(1)
    const config = requestMock.mock.calls[0]?.[0] as {
      url: string
      method: string
      data: FormData
    }
    expect(config.url).toBe('/system/async-import/user/precheck')
    expect(config.method).toBe('post')
    expect(config.data).toBeInstanceOf(FormData)
    expect(config.data.get('file')).toBe(file)
    expect(config.data.get('updateSupport')).toBe('1')
  })

  it('submitAsyncImport 发送 multipart 到 submit 端点并透传 taskId', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 91 } })
    const file = new File(['xlsx'], 'users.xlsx')
    await expect(submitAsyncImport('user', file, false)).resolves.toEqual({
      code: 200,
      msg: 'ok',
      data: { taskId: 91 }
    })
    const config = requestMock.mock.calls[0]?.[0] as {
      url: string
      method: string
      data: FormData
    }
    expect(config.url).toBe('/system/async-import/user/submit')
    expect(config.method).toBe('post')
    expect(config.data.get('updateSupport')).toBe('0')
    expect(config.url.endsWith('/export')).toBe(false)
  })

  it.each(['user', 'post', 'dict_type', 'dict_data', 'dept', 'role', 'config'] as const)(
    'precheck/submit 路径按模块编码拼接（%s）',
    async (module) => {
      requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { taskId: 7, totalRows: 0 } })
      const file = new File(['xlsx'], `${module}.xlsx`)
      await precheckAsyncImport(module, file, false)
      await submitAsyncImport(module, file, true)
      const urls = requestMock.mock.calls.map((c) => (c[0] as { url: string }).url)
      expect(urls).toEqual([`/system/async-import/${module}/precheck`, `/system/async-import/${module}/submit`])
    }
  )

  it('getImportTemplateFields 查询指定模块的模板字段元数据', async () => {
    requestMock.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { module: 'config', fields: [] }
    })
    await getImportTemplateFields('config')
    expect(requestMock).toHaveBeenCalledWith({
      url: '/system/async-import/config/template-fields',
      method: 'get'
    })
  })

  it('getImportTemplatePrefs 查询当前用户模板字段偏好', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { prefs: {} } })
    await getImportTemplatePrefs()
    expect(requestMock).toHaveBeenCalledWith({
      url: '/system/profile/import-template-prefs',
      method: 'get'
    })
  })

  it('saveImportTemplatePref PUT 指定模块字段数组（空数组表示恢复默认）', async () => {
    requestMock.mockResolvedValue({ code: 200, msg: 'ok', data: { prefs: {} } })
    await saveImportTemplatePref('user', ['loginName', 'email'])
    expect(requestMock).toHaveBeenCalledWith({
      url: '/system/profile/import-template-prefs/user',
      method: 'put',
      data: { fields: ['loginName', 'email'] }
    })
    await saveImportTemplatePref('user', [])
    expect(requestMock).toHaveBeenLastCalledWith({
      url: '/system/profile/import-template-prefs/user',
      method: 'put',
      data: { fields: [] }
    })
  })
})
