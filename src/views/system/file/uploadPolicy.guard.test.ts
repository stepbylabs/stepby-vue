/**
 * 文件管理页上传校验接线守卫（b556）。
 *
 * 页面此前用 `file.name.split('.').pop()` 判扩展名（裸文件名 `pdf` / 隐藏文件 `.pdf` 会被当成合法），
 * 且 MIME 校验只看「是否属于任意允许 MIME」而非与该扩展名映射精确一致（`evil.pdf` 报 `image/png` 也放行）。
 * 这里钉住两个分支都走共用判据并保留可见错误提示，防止页面回退成各自手写。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE = readFileSync(resolve(__dirname, 'index.vue'), 'utf-8')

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

describe('文件管理页上传校验（b556）', () => {
  const body = fnBody(SOURCE, 'beforeUpload')

  it("扩展名校验必须走共用 helper，且不得保留 split('.').pop()", () => {
    expect(body, 'beforeUpload 必须存在').not.toBe('')
    expect(body).toContain('isAllowedFileExtension(file.name, extOptions)')
    expect(body).not.toContain(".split('.').pop()")
    expect(body).not.toContain('acceptMimeSet.has(')
  })

  it('MIME 校验必须与该扩展名映射精确一致，两个拒绝分支都有可见提示', () => {
    expect(body).toContain('isMimeTypeCompatible(file.name, file.type, extToMime)')
    const extBranch = body.slice(body.indexOf('isAllowedFileExtension'), body.indexOf('isMimeTypeCompatible'))
    const mimeBranch = body.slice(body.indexOf('isMimeTypeCompatible'))
    expect(extBranch).toContain('modal.msgError')
    expect(mimeBranch).toContain('modal.msgError')
  })
})
