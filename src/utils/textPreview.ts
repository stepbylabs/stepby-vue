/**
 * 文本文件在线预览的截断工具（b590）。
 *
 * 文件管理页允许上传 `.txt`（常见上限可达数 MB），整段渲染会让长文本页面卡顿；
 * 截断必须在**字符边界**上做，不能按 UTF-16 code unit 直接 slice：那样会把 emoji
 * 等代理对从中间切开，渲染出替换符。这里按 code point 计数，最多返回 maxChars 个
 * 完整字符，并显式返回 truncated 让页面提示用户下载查看全文。
 */
export const TEXT_PREVIEW_MAX_CHARS = 200_000

export interface TextPreviewResult {
  text: string
  truncated: boolean
}

export function buildTextPreview(raw: string, maxChars: number = TEXT_PREVIEW_MAX_CHARS): TextPreviewResult {
  if (maxChars <= 0) return { text: '', truncated: raw.length > 0 }
  if (raw.length <= maxChars) return { text: raw, truncated: false }

  // 先扫描出不超过 maxChars 个 code point 的 UTF-16 结束下标；只有确需截断时才走这段。
  let end = 0
  let count = 0
  while (end < raw.length && count < maxChars) {
    const codePoint = raw.codePointAt(end) as number
    end += codePoint > 0xffff ? 2 : 1
    count += 1
  }
  return { text: raw.slice(0, end), truncated: end < raw.length }
}
