/**
 * 头像上传生命周期取消的接线锁（b496）。
 *
 * 静态判据只锁“承诺站点”是否还在：上传必须建 controller、把 signal 交给 API、
 * 关闭弹窗必须 abortAll。运行时行为由 `useUploadAbort` 的组件级用例与
 * `uploadAvatar` 的 signal 透传用例共同覆盖。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE = readFileSync(resolve(__dirname, 'userAvatar.vue'), 'utf-8')

describe('userAvatar 上传取消接线（b496）', () => {
  it('上传建 controller、signal 透传、关闭即 abortAll', () => {
    expect(SOURCE).toContain('useUploadAbort()')
    expect(SOURCE).toContain('const controller = uploads.begin()')
    expect(SOURCE, '头像 API 必须拿到生命周期 signal').toContain('uploadAvatar(formData, controller.signal)')
    expect(SOURCE, '响应回来先判 abort，避免关闭后继续改 UI').toContain('controller.signal.aborted')
    expect(SOURCE, '关闭弹窗必须中止在途上传').toMatch(/function closeDialog\(\)[\s\S]*uploads\.abortAll\(\)/)
  })
})
