/**
 * 录制快捷命令的右键作用域判定（可证伪纯函数）
 *
 * scope 规则：
 * - `*`（默认）或空白 → 所有界面可见
 * - 逗号分隔的路由前缀 → 当前路由 path 命中任一前缀即可见
 *
 * 例：`/tool/recording,/system/task` 只在这两个界面右键出现；
 * `/system` 在所有 /system/* 界面出现。前缀按段边界匹配，避免
 * `/tool` 误命中 `/toolbox`。
 */
export function commandMatchesScope(scope: string | null | undefined, routePath: string): boolean {
  const raw = (scope ?? '').trim()
  if (raw === '' || raw === '*') return true
  const path = (routePath ?? '').trim()
  if (path === '') return false
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .some((prefix) => {
      if (prefix === '*') return true
      if (path === prefix) return true
      // 段边界：前缀后必须是 `/`，防止 /tool 命中 /toolbox
      return path.startsWith(prefix.endsWith('/') ? prefix : prefix + '/')
    })
}
