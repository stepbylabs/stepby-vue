/**
 * 上传策略判定的单一实现（b555）。
 *
 * 工具链里 FileUpload / ImageUpload / Editor 各自写了一份「MB → `/ 1024 / 1024 < limit`」
 * 与扩展名比较，结果出现三处分叉：
 * - 上限边界：提示文案是「不超过」（闭区间），实现却用 `<` 把恰好等于上限的文件拒掉；
 *   Editor 粘贴分支又用 `>` 成为唯一放行等号的分支；
 * - `fileSize = 0` 在 FileUpload 表示「不限制」，Editor 粘贴分支没有这层判断，
 *   会按 0MB 上限把所有图片拒掉；
 * - 扩展名校验大小写敏感（`.PDF` 被拒），且无点裸文件名会被当成扩展名本身。
 *
 * 这里把两条判据收敛为纯函数，所有上传入口共用。
 */

/**
 * 文件体积是否超过声明上限（单位 MB）。
 *
 * - `maxMb` 为 `0`/负数/空值 ⇒ 语义是「不限制」；
 * - 上限为**闭区间**（恰好等于 `maxMb` MB 放行），与 UI 文案「不超过」一致；
 * - 用字节直接比较，避免 MB 换算的浮点误差。
 */
export function isFileTooLarge(sizeBytes: number, maxMb: number | null | undefined): boolean {
  if (!maxMb || maxMb <= 0) return false
  return sizeBytes > maxMb * 1024 * 1024
}

/**
 * 文件名扩展名是否命中白名单。
 *
 * - `allowedTypes` 为空 ⇒ 不限制；
 * - 比较时大小写不敏感，配置项可带前导点（`pdf` 与 `.PDF` 等价）；
 * - 必须存在真实扩展名：裸文件名（无点）、隐藏文件（`.bashrc`，点在开头）、
 *   以点结尾的文件一律不命中（不能把整个文件名当扩展名）。
 */
export function isAllowedFileExtension(fileName: string, allowedTypes: string[]): boolean {
  if (allowedTypes.length === 0) return true
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) return false
  const ext = fileName.slice(dot + 1).toLowerCase()
  return allowedTypes.some((type) => type.trim().replace(/^\./, '').toLowerCase() === ext)
}
