import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { saveAsMock } = vi.hoisted(() => ({ saveAsMock: vi.fn() }))

vi.mock('file-saver', () => ({ saveAs: saveAsMock }))
vi.mock('@/i18n', () => ({ default: { global: { t: (key: string) => key } } }))

import { saveHttpBlob } from './saveHttpBlob'
import { errorHub } from '@/utils/errorHub'

function blobOf(text: string, type = 'text/csv'): Blob {
  return new Blob([text], { type })
}

beforeEach(() => {
  saveAsMock.mockReset()
  errorHub.clear()
  errorHub.setToastHandler(() => {})
})

afterAll(() => {
  errorHub.clear()
  errorHub.setToastHandler(null)
})

describe('saveHttpBlob', () => {
  it('表格载荷交给保存通道并返回 true', async () => {
    const blob = blobOf('a,b\r\n1,2\r\n')

    await expect(saveHttpBlob(blob, 'audit.csv')).resolves.toBe(true)

    expect(saveAsMock).toHaveBeenCalledWith(blob, 'audit.csv')
    expect(errorHub.issues).toHaveLength(0)
  })

  it('JSON 内容但 MIME 为 octet-stream 时按合法文件保存（备份 .json 包）', async () => {
    const blob = blobOf('{"tenant":7,"tables":[]}', 'application/octet-stream')

    await expect(saveHttpBlob(blob, 'tenant-7.json')).resolves.toBe(true)

    expect(saveAsMock).toHaveBeenCalledWith(blob, 'tenant-7.json')
    expect(errorHub.issues).toHaveLength(0)
  })

  it('HTTP 200 + text/html 网关错误页不得落盘，且只报一次通用失败', async () => {
    const blob = blobOf('<!doctype html><html><body>502 Bad Gateway</body></html>', 'text/html')

    await expect(saveHttpBlob(blob, 'audit.csv')).resolves.toBe(false)

    expect(saveAsMock, 'HTML 错误页绝不能变成 .csv').not.toHaveBeenCalled()
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0]).toMatchObject({
      level: 'error',
      source: 'download',
      message: 'common.downloadError'
    })
  })

  it('XHTML 或带 charset 的 HTML MIME 都要按 essence 拦截', async () => {
    const html = blobOf('<html><body>error</body></html>', 'text/html; charset=UTF-8')
    const xhtml = blobOf('<html xmlns="http://www.w3.org/1999/xhtml"></html>', 'application/xhtml+xml')

    await expect(saveHttpBlob(html, 'ai_history.xlsx')).resolves.toBe(false)
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0]?.message).toBe('common.downloadError')

    // errorHub 会按指纹合并同一失败；分两次清空以分别验证两个 MIME 分支。
    errorHub.clear()
    await expect(saveHttpBlob(xhtml, 'backup-1.sql')).resolves.toBe(false)
    expect(saveAsMock).not.toHaveBeenCalled()
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0]?.message).toBe('common.downloadError')
  })

  it('HTTP 200 + JSON 错误体不得落盘，理由与追踪号进入监控', async () => {
    const blob = blobOf(
      JSON.stringify({ code: 500, msg: '导出任务失败（export:excel）', trace_id: 'trace-490' }),
      'application/json'
    )

    await expect(saveHttpBlob(blob, 'audit.csv')).resolves.toBe(false)

    expect(saveAsMock, '错误体一旦落盘就是一份打不开的 .csv').not.toHaveBeenCalled()
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0]).toMatchObject({
      level: 'error',
      source: 'download',
      message: '导出任务失败（export:excel）',
      traceId: 'trace-490'
    })
  })

  it('HTTP 200 + application/problem+json 错误体同样不得落盘（b493）', async () => {
    const blob = blobOf(
      JSON.stringify({ title: 'Bad Gateway', detail: 'upstream unavailable', trace_id: 'trace-493' }),
      'application/problem+json; charset=utf-8'
    )

    await expect(saveHttpBlob(blob, 'anchor_1_9.jsonl')).resolves.toBe(false)

    expect(saveAsMock, 'RFC 7807 错误体不能存成 .jsonl').not.toHaveBeenCalled()
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0]?.message).toBe('upstream unavailable')
    expect(errorHub.issues[0]?.traceId).toBe('trace-493')
  })

  it('JSON 错误体没有 msg 时按业务码映射，不得报空理由', async () => {
    const blob = blobOf(JSON.stringify({ code: 500 }), 'application/json')

    await expect(saveHttpBlob(blob, 'audit.csv')).resolves.toBe(false)

    expect(errorHub.issues[0]?.message).toBe('errorCode.500')
  })

  it('JSON 体里只有 trace_id 时回落通用下载失败文案', async () => {
    const blob = blobOf(JSON.stringify({ trace_id: 'trace-only' }), 'application/json')

    await expect(saveHttpBlob(blob, 'audit.csv')).resolves.toBe(false)

    expect(errorHub.issues[0]?.message).toBe('common.downloadError')
    expect(errorHub.issues[0]?.traceId).toBe('trace-only')
  })

  it('0 字节载荷判失败并上报（saveBlob 的既有语义，不得被本函数吞掉）', async () => {
    await expect(saveHttpBlob(new Blob([], { type: 'text/csv' }), 'audit.csv')).resolves.toBe(false)

    expect(saveAsMock).not.toHaveBeenCalled()
    expect(errorHub.issues[0]?.message).toBe('common.downloadError')
  })

  it('保存通道抛错折算为 false 并上报，不向调用点抛异常', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    saveAsMock.mockImplementation(() => {
      throw new Error('blocked')
    })

    await expect(saveHttpBlob(blobOf('a,b\r\n'), 'audit.csv')).resolves.toBe(false)

    expect(errorHub.issues[0]?.message).toBe('common.downloadError')
    consoleError.mockRestore()
  })
})
