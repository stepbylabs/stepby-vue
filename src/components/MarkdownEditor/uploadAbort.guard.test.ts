/**
 * MarkdownEditor 批量插图上传的生命周期取消接线锁（b496）。
 *
 * 该组件当前不在生产视图挂载面上，但它是公开组件且会逐张上传多文件；
 * 静态锁住 signal 与取消判据，避免后续接入页面时重新出现“关页面仍在后台传图”。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE = readFileSync(resolve(__dirname, 'index.vue'), 'utf-8')

describe('MarkdownEditor 上传取消接线（b496）', () => {
  it('批量上传建 controller、signal 透传、取消不提示失败', () => {
    expect(SOURCE).toContain('useUploadAbort()')
    expect(SOURCE).toContain('const controller = uploads.begin()')
    expect(SOURCE, 'uploadFile 必须拿到生命周期 signal').toContain('uploadFile(formData, controller.signal)')
    expect(SOURCE, '取消判据必须存在').toContain('isRequestAborted(err)')
    expect(SOURCE, 'controller 必须在 finally 归还').toContain('uploads.finish(controller)')
  })
})
