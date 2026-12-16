/**
 * 上传策略判定的边界回归（b555）。
 *
 * 钉住三条契约：
 * 1. 声明上限是闭区间（提示「不超过 5MB」⇒ 恰好 5MB 必须放行），比较按字节避免浮点误差；
 * 2. `maxMb = 0/负数/空` 是「不限制」（与 FileUpload 既有 `fileSize=0` 语义一致）；
 * 3. 扩展名大小写不敏感、允许配置带点，且裸文件名/隐藏文件不得把文件名本身当扩展名。
 */
import { describe, it, expect } from 'vitest'
import { isFileTooLarge, isAllowedFileExtension, fileExtensionOf, isMimeTypeCompatible } from './uploadPolicy'

const MB = 1024 * 1024

describe('isFileTooLarge（b555）', () => {
  it('闭区间：恰好等于上限放行，超过 1 字节即拒绝', () => {
    expect(isFileTooLarge(5 * MB, 5)).toBe(false)
    expect(isFileTooLarge(5 * MB + 1, 5)).toBe(true)
    expect(isFileTooLarge(0.5 * MB, 0.5)).toBe(false)
    expect(isFileTooLarge(0.5 * MB + 1, 0.5)).toBe(true)
  })

  it('上限 0 / 负数 / 空值都表示不限制（防止 Editor 粘贴分支把 0 当 0MB 全拒）', () => {
    for (const unlimited of [0, -1, null, undefined, Number.NaN]) {
      expect(isFileTooLarge(1024 * MB, unlimited), `maxMb=${String(unlimited)} 应不限制`).toBe(false)
    }
  })
})

describe('isAllowedFileExtension（b555）', () => {
  it('大小写不敏感且配置项可带点', () => {
    expect(isAllowedFileExtension('REPORT.PDF', ['pdf'])).toBe(true)
    expect(isAllowedFileExtension('photo.JPG', ['.jpg', '.jpeg'])).toBe(true)
    expect(isAllowedFileExtension('archive.tar.GZ', ['gz'])).toBe(true)
    expect(isAllowedFileExtension('photo.png', ['jpg', 'jpeg'])).toBe(false)
  })

  it('无点裸文件名 / 隐藏文件 / 尾点不得命中白名单', () => {
    expect(isAllowedFileExtension('pdf', ['pdf'])).toBe(false)
    expect(isAllowedFileExtension('.pdf', ['pdf'])).toBe(false)
    expect(isAllowedFileExtension('report.', ['pdf', ''])).toBe(false)
    expect(isAllowedFileExtension('noext', ['pdf'])).toBe(false)
  })

  it('空白名单表示不限制类型', () => {
    expect(isAllowedFileExtension('anything', [])).toBe(true)
  })
})

describe('fileExtensionOf / isMimeTypeCompatible（b556）', () => {
  const map = {
    pdf: 'application/pdf',
    png: 'image/png',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }

  it('真实扩展名：大小写归一，裸名/隐藏/尾点返回空串', () => {
    expect(fileExtensionOf('REPORT.PDF')).toBe('pdf')
    expect(fileExtensionOf('archive.tar.GZ')).toBe('gz')
    expect(fileExtensionOf('pdf')).toBe('')
    expect(fileExtensionOf('.pdf')).toBe('')
    expect(fileExtensionOf('report.')).toBe('')
  })

  it('MIME 必须与扩展名期望精确一致，不能只命中任意允许值', () => {
    expect(isMimeTypeCompatible('report.pdf', 'application/pdf', map)).toBe(true)
    expect(isMimeTypeCompatible('report.PDF', 'application/pdf; charset=binary', map)).toBe(true)
    expect(
      isMimeTypeCompatible(
        'report.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document;charset=utf-8',
        map
      )
    ).toBe(true)
    expect(isMimeTypeCompatible('evil.pdf', 'image/png', map)).toBe(false)
    expect(isMimeTypeCompatible('photo.png', 'application/pdf', map)).toBe(false)
  })

  it('浏览器未提供 MIME 时放行；未知扩展名或裸名即使带 MIME 也拒绝', () => {
    expect(isMimeTypeCompatible('report.pdf', '', map)).toBe(true)
    expect(isMimeTypeCompatible('report.pdf', undefined, map)).toBe(true)
    expect(isMimeTypeCompatible('report.exe', 'application/pdf', map)).toBe(false)
    expect(isMimeTypeCompatible('pdf', 'application/pdf', map)).toBe(false)
  })
})
