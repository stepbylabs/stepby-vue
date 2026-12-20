import type { SysTask } from '@/api/system/task'

/**
 * 任务行人工操作（下载导出产物/导入报告、分享链接、取消、重试）的前端归属门控。
 *
 * 后端这些端点统一要求「任务创建者本人」或「平台超管（非 PAT、`*:*:*`）」，
 * 而同租户管理员能看到其他成员的任务行（列表按租户下发）。若按钮只按功能权限显示，
 * 点击后必然 403 —— 属于「菜单可见但请求被拒」的假入口（b653）。
 *
 * 判据与后端 `ensure_action_allowed` / `is_platform_superadmin` 对齐：
 * - 平台超管（权限含 `*:*:*`）放行；
 * - 其余仅当 `row.operatorId` 与当前登录用户 ID 相等（正整数）时放行；
 * - `operatorId` 缺失/为空（历史系统任务）对非超管一律隐藏。
 */
export function canOperateTask(
  row: Pick<SysTask, 'operatorId'>,
  currentUserId: string | number | null | undefined,
  isPlatformSuperadmin: boolean
): boolean {
  if (isPlatformSuperadmin) return true
  const uid = Number(currentUserId)
  if (!Number.isFinite(uid) || uid <= 0) return false
  if (row.operatorId === null || row.operatorId === undefined) return false
  const ownerId = Number(row.operatorId)
  return Number.isFinite(ownerId) && ownerId > 0 && ownerId === uid
}
