/**
 * TreePanel 本地宽度偏好解析（b558）
 *
 * 写入端使用 `number.toString()`，但 localStorage 是用户可改输入面：旧实现用
 * `parseInt(savedWidth, 10)` 会接受 `"120abc"`、`"1e2"` 等前缀数字（部分解析），
 * 把非规范存档洗成合法宽度。这里与全仓持久化偏好同一口径——只收 trim 后纯十进制
 * 数字串，且结果必须是落在 [minWidth, maxWidth] 的安全整数。
 */
export function parseSavedTreeWidth(raw: string | null | undefined, minWidth: number, maxWidth: number): number | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!/^\d+$/.test(text)) return null
  const width = Number(text)
  if (!Number.isSafeInteger(width) || width < minWidth || width > maxWidth) return null
  return width
}
