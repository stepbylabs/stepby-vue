/**
 * 录制导出文件名的 slug 安全化（单源）——与后端
 * `stepby-axum/src/service/op_recording.rs::sanitize_filename` **逐输入同语义**：
 *
 * 1. 保留 Unicode 字母/数字字符（Rust `char::is_alphanumeric` ≙ JS `/\p{Alphabetic}|\p{N}/u`，
 *    其中 Other_Alphabetic 组合记号如梵文元音符 U+093F 在两端都保留），
 *    其余字符折叠成单个 `-`（首尾 `-` 由 trim 去掉）；
 * 2. 折叠结果为空 ⇒ 兜底 `"recording"`（后端同款——此前前端兜底是"省略 slug 段"，
 *    下载名 `recording-7.sh` ≠ 后端 Content-Disposition 名 `recording-7-recording.sh`）；
 * 3. 上限 **60 个 UTF-8 字节**（后端 `truncate_bytes(.., 60)`），按码点整装截断，
 *    绝不切半个字符/代理对（后端 `is_char_boundary` 回退同语义）；截断若落在分隔符上，
 *    两端都在截断后再去掉尾部 `-`，不留悬挂连字符。
 *
 * b304 横查坐实的历史漂移（注释声称"同语义"但三处不一致）：
 * - 前端按 UTF-16 code unit `slice(0, 60)` 截断，后端按 UTF-8 字节——中文一个字符
 *   3 字节，21 字起两端文件名分叉（后端截到 20 字、前端不截）；
 * - 前端空 slug 兜底省略整段，后端写死 `"recording"`；
 * - 前端 code unit 截断可能切在增补平面字母字符（如 CJK 扩展 B `𠀀`）的
 *   代理对中间，产生乱码字符。
 *
 * 实际落盘名由前端 `saveBlob(blob, filename)` 决定（下载走 blob 通道，
 * 后端 Content-Disposition 的文件名不参与），因此两端口径必须一致，
 * 否则用户保存的名字与后端认为的名字（日志/归档口径）永久分叉。
 */
const ENCODER = new TextEncoder()

/** slug 的 UTF-8 字节上限（与后端 `truncate_bytes(&trimmed, 60)` 对齐） */
export const SLUG_MAX_BYTES = 60

/** 折叠后为空时的兜底名（与后端 `sanitize_filename` 对齐） */
export const SLUG_FALLBACK = 'recording'

function utf8ByteLength(text: string): number {
  return ENCODER.encode(text).length
}

/** 按 UTF-8 字节上限截断，按码点整装（不切半个字符），对齐后端 `truncate_bytes` */
function truncateUtf8Bytes(text: string, max: number): string {
  if (utf8ByteLength(text) <= max) return text
  let out = ''
  let bytes = 0
  for (const ch of text) {
    const w = utf8ByteLength(ch)
    if (bytes + w > max) break
    out += ch
    bytes += w
  }
  return out
}

export function slugifyFilename(raw: string): string {
  let out = ''
  let lastDash = false
  for (const ch of raw) {
    if (/\p{Alphabetic}|\p{N}/u.test(ch)) {
      out += ch
      lastDash = false
    } else if (!lastDash) {
      out += '-'
      lastDash = true
    }
  }
  const trimmed = out.replace(/^-+|-+$/g, '')
  if (!trimmed) return SLUG_FALLBACK
  const truncated = truncateUtf8Bytes(trimmed, SLUG_MAX_BYTES).replace(/-+$/, '')
  return truncated || SLUG_FALLBACK
}
