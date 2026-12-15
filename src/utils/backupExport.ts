/**
 * 租户数据包导出截断提示的公共格式化（b486）。
 *
 * 平台侧「租户管理 → 导出数据包」与租户侧「备份管理 → 导出租户数据包」共用同一份
 * `BackupCreateVo.truncatedTables`。两处必须给出同一句话，否则同一个后端事实在两个
 * 入口会有两种解释。表名可能很多，只展示前 `max` 个并用省略号收尾；调用方另传
 * `count` 让文案说明总数，避免把省略误读成“只有这些表”。
 */
export function formatTruncatedTables(tables: readonly string[], max = 3): string {
  if (tables.length === 0) return ''
  // 非有限 max（NaN/Infinity）回落默认 3：`slice(0, NaN)` 会得到空数组，误显示成只剩省略号。
  const limit = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 3
  const visible = tables.slice(0, limit)
  return tables.length > visible.length ? `${visible.join(', ')}…` : visible.join(', ')
}
