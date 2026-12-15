import { describe, expect, it } from 'vitest'
import { readBlobErrorBody } from './blobError'

function jsonBlob(value: unknown): Blob {
  return new Blob([JSON.stringify(value)], { type: 'application/json' })
}

describe('readBlobErrorBody', () => {
  it('后端 msg 优先于 RFC 7807 detail/title', async () => {
    await expect(
      readBlobErrorBody(jsonBlob({ msg: '导出任务繁忙', detail: 'detail', title: 'title' }))
    ).resolves.toEqual({
      msg: '导出任务繁忙'
    })
  })

  it('没有 msg 时接受 detail（RFC 7807 的具体理由）', async () => {
    await expect(
      readBlobErrorBody(jsonBlob({ detail: 'upstream unavailable', title: 'Bad Gateway' }))
    ).resolves.toEqual({
      msg: 'upstream unavailable'
    })
  })

  it('没有 msg/detail 时接受 title，空串不算理由', async () => {
    await expect(readBlobErrorBody(jsonBlob({ title: 'Bad Gateway' }))).resolves.toEqual({ msg: 'Bad Gateway' })
    await expect(readBlobErrorBody(jsonBlob({ title: '   ' }))).resolves.toBeUndefined()
  })

  it('非 JSON（HTML 错误页）返回 undefined，不伪造空消息', async () => {
    await expect(readBlobErrorBody(new Blob(['<html>502</html>'], { type: 'text/html' }))).resolves.toBeUndefined()
  })
})
