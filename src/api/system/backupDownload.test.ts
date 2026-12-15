/**
 * 备份下载出口：文件保存结局必须由 API 返回值给出。
 *
 * b491：`downloadBackup` 成功分支固定 `application/octet-stream`（后端 handler 显式设置，
 * 租户包 `.json` / `.zip` 也一样），所以不能按扩展名猜 JSON；统一交给 `saveHttpBlob`
 * 判错误体。这里只钉 API 层是否把 Blob/文件名原样交出去、是否透传保存结局；
 * 错误体解析由 `utils/saveHttpBlob.test.ts` 覆盖。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock, saveMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  saveMock: vi.fn()
}))

vi.mock('@/utils/request', () => ({
  default: requestMock,
  LONG_TASK_TIMEOUT: 300_000,
  FILE_DOWNLOAD_TIMEOUT: 600_000
}))
vi.mock('@/utils/saveHttpBlob', () => ({ saveHttpBlob: saveMock }))

import { downloadBackup } from '@/api/system/backup'

describe('downloadBackup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    saveMock.mockResolvedValue(true)
  })

  it('把服务端 Blob 与调用方文件名交给保存通道', async () => {
    const blob = new Blob(['-- dump'], { type: 'application/octet-stream' })
    requestMock.mockResolvedValue(blob)

    await expect(downloadBackup(9, 'tenant-9.zip')).resolves.toBe(true)

    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/system/backup/download/9',
        responseType: 'blob'
      })
    )
    expect(saveMock).toHaveBeenCalledWith(blob, 'tenant-9.zip')
  })

  it('未给文件名时回落到 backup-<id>.sql', async () => {
    const blob = new Blob(['-- dump'], { type: 'application/octet-stream' })
    requestMock.mockResolvedValue(blob)

    await expect(downloadBackup(12)).resolves.toBe(true)

    expect(saveMock).toHaveBeenCalledWith(blob, 'backup-12.sql')
  })

  it('保存通道判失败时透传 false（调用方不得再说“已开始下载”）', async () => {
    saveMock.mockResolvedValue(false)
    requestMock.mockResolvedValue(new Blob(['{}'], { type: 'application/json' }))

    await expect(downloadBackup(13, 'backup-13.sql')).resolves.toBe(false)

    expect(saveMock).toHaveBeenCalledTimes(1)
  })
})
