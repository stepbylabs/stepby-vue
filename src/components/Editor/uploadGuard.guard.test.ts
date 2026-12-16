/**
 * Editor 图片上传两入口契约守卫（b315 F1 + F2）。
 *
 * F1（粘贴静默失败）：工具栏 `handleBeforeUpload` 的 magic bytes / size 校验失败都
 * modal.msgError 可见提示；粘贴路径 `insertImage` 的同款校验此前直接 return，用户
 * Ctrl+V 一张图编辑器毫无反应、无任何提示。两入口必须同口径。
 *
 * F2（b274 W-5 同族漏网）：FileUpload 断言过 `res.fileName` 是 200 分支必要字段，
 * 缺省会拼出 `base_api/undefined` 坏图；Editor (handleUploadSuccess) 是同一契约的
 * 另一个调用方，b274 台账只点名 FileUpload/ImageUpload，漏了它。
 *
 * 静态守卫（不 mount quill）：定位函数体，钉住"校验失败分支必带提示 / 拼 URL 前必有
 * fileName 断言"。合成双向夹具证明判据能红（改回缺陷形状即报），不是恒真锁。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SRC_PATH = resolve(__dirname, 'index.vue')
const SOURCE = readFileSync(SRC_PATH, 'utf-8')

/** 取 `function NAME(` 起的花括号配平函数体（容忍嵌套，止于函数结束）。 */
function fnBody(src: string, name: string): string {
  const at = src.indexOf(`function ${name}(`)
  if (at < 0) return ''
  const open = src.indexOf('{', at)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return ''
}

/** 校验失败分支：从 needle 起 3 行内必须有可见提示。 */
function branchHasFeedback(body: string, needle: string): boolean {
  const at = body.indexOf(needle)
  if (at < 0) return false
  const window = body.slice(at, at + 160)
  return /modal\.msgError\s*\(/.test(window)
}

describe('Editor 图片上传两入口契约（b315 F1+F2）', () => {
  it('F1 正控：粘贴路径 magic bytes / size 两处失败都可见提示（b555 两入口共用 uploadPolicy）', () => {
    const pasteBody = fnBody(SOURCE, 'insertImage')
    const toolbarBody = fnBody(SOURCE, 'handleBeforeUpload')
    expect(pasteBody, 'insertImage 函数体必须存在（承诺站点消失，本轮不作数）').not.toBe('')
    expect(toolbarBody, 'handleBeforeUpload 函数体必须存在').not.toBe('')
    expect(branchHasFeedback(pasteBody, 'if (!isValid)'), 'magic bytes 失败必须提示 imageFormatError').toBe(true)
    expect(branchHasFeedback(pasteBody, 'if (isFileTooLarge(file.size, fileSize))'), 'size 超限必须提示').toBe(true)
    expect(
      branchHasFeedback(toolbarBody, 'if (isFileTooLarge(file.size, fileSize))'),
      '工具栏入口必须与粘贴共用同一 size 判据'
    ).toBe(true)
  })

  it('F2 正控：handleUploadSuccess 拼 URL 前必须断言 fileName', () => {
    const body = fnBody(SOURCE, 'handleUploadSuccess')
    expect(body, 'handleUploadSuccess 函数体必须存在').not.toBe('')
    const insertAt = body.indexOf('insertEmbed')
    const guardAt = body.indexOf('typeof res.fileName')
    expect(insertAt, '必须保留插图动作（承诺站点消失）').toBeGreaterThan(0)
    expect(guardAt, '拼 URL/插图前必须有 b274 契约断言').toBeGreaterThan(0)
    expect(guardAt, '断言必须排在插图之前').toBeLessThan(insertAt)
  })

  it('合成双向：改回缺陷形状（去掉提示 / 去掉断言）逐条判红', () => {
    // 坏形状 1：校验失败直接 return（无提示）
    const badPaste = `async function insertImage(file) {
      const isValid = await verifyImageMagicBytes(file, ['jpeg'])
      if (!isValid) { return }
      if (file.size > 10) { return }
      handleUploadSuccess(await uploadImage(file), file)
    }`
    expect(fnBody(badPaste, 'insertImage'), '夹具函数体必须可定位').not.toBe('')
    expect(branchHasFeedback(fnBody(badPaste, 'insertImage'), 'if (!isValid)')).toBe(false)

    // 坏形状 2：无 fileName 断言直接插图
    const badSuccess = `function handleUploadSuccess(res) {
      const quill = quillInstance
      quill.insertEmbed(0, 'image', base + res.fileName)
    }`
    expect(fnBody(badSuccess, 'handleUploadSuccess').indexOf('typeof res.fileName')).toBe(-1)

    // 好形状对照：证明不是恒真锁
    const goodPaste = `async function insertImage(file) {
      if (!isValid) { modal.msgError(t('editor.imageFormatError')); return }
      if (file.size > 10) { modal.msgError(t('editor.fileSizeExceeded')); return }
    }`
    expect(branchHasFeedback(fnBody(goodPaste, 'insertImage'), 'if (!isValid)')).toBe(true)
  })

  it('b496：工具栏与粘贴两条上传链都接入生命周期取消域', () => {
    expect(SOURCE).toContain('useUploadAbort()')
    const http = fnBody(SOURCE, 'handleHttpRequest')
    expect(http, 'handleHttpRequest 必须存在').not.toBe('')
    expect(http).toContain('uploads.begin()')
    expect(http, '工具栏上传必须把 signal 交给 uploadViaRequest').toContain('signal: controller.signal')
    expect(http, 'controller 必须在 finally 归还').toContain('uploads.finish(controller)')

    const paste = fnBody(SOURCE, 'insertImage')
    expect(paste, 'insertImage 必须存在').not.toBe('')
    expect(paste).toContain('uploads.begin()')
    expect(paste, '粘贴上传必须把 signal 交给 uploadImage').toContain('uploadImage(file, controller.signal)')
    expect(paste, '响应回来先判 abort，不得在卸载后写 Quill').toContain('controller.signal.aborted')
    expect(paste, 'controller 必须在 finally 归还').toContain('uploads.finish(controller)')
  })
})
