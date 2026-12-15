/**
 * 审计留痕导出契约：截断必须可见，错误体不得落盘。
 *
 * 后端在行数触及 `EXPORT_MAX_ROWS` 时回 `X-Export-Truncated: true`，拦截器把它
 * 挂到 Blob 的 `_truncated` 上。本测试钉住"API 层真的消费了它"——只加响应头而
 * 前端不读，等于审计员拿到一份看起来完整的半份数据。
 *
 * b490：保存动作统一走 `saveHttpBlob`（HTTP 200 + JSON 错误体判失败），这里只测
 * API 层是否把 Blob/文件名交出去、是否按保存结局决定截断提示；错误体解析由
 * `utils/saveHttpBlob.test.ts` 覆盖。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock, saveMock, warningMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  saveMock: vi.fn(),
  warningMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: requestMock, FILE_DOWNLOAD_TIMEOUT: 600_000 }))
vi.mock('@/utils/saveHttpBlob', () => ({ saveHttpBlob: saveMock }))
vi.mock('element-plus', () => ({ ElMessage: { warning: warningMock } }))
vi.mock('@/i18n', () => ({ default: { global: { t: (k: string) => k } } }))

import { exportAuditChange } from '@/api/system/auditChange'

function blobWithTruncation(truncated: boolean): Blob {
  const blob = new Blob(['a,b\r\n1,2\r\n'], { type: 'text/csv' }) as Blob & { _truncated?: boolean }
  if (truncated) blob._truncated = true
  return blob
}

describe('exportAuditChange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    saveMock.mockResolvedValue(true)
  })

  it('截断标记存在时保存并提示用户', async () => {
    const blob = blobWithTruncation(true)
    requestMock.mockResolvedValue(blob)

    await expect(exportAuditChange({})).resolves.toBe(true)

    expect(saveMock).toHaveBeenCalledWith(blob, expect.stringMatching(/^audit_change_\d+\.csv$/))
    expect(warningMock).toHaveBeenCalledWith('common.exportTruncated')
  })

  it('无截断标记时不打扰用户（对照组：判据不得恒为真）', async () => {
    const blob = blobWithTruncation(false)
    requestMock.mockResolvedValue(blob)

    await expect(exportAuditChange({})).resolves.toBe(true)

    expect(saveMock).toHaveBeenCalledTimes(1)
    expect(warningMock).not.toHaveBeenCalled()
  })

  it('保存失败（含 HTTP 200 JSON 错误体）不提示"导出部分"', async () => {
    saveMock.mockResolvedValue(false)
    requestMock.mockResolvedValue(blobWithTruncation(true))

    await expect(exportAuditChange({})).resolves.toBe(false)

    expect(warningMock, '文件没交出去时再说"仅导出部分"是自相矛盾').not.toHaveBeenCalled()
  })
})
