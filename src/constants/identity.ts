/**
 * 身份/租户哨兵常量（单一事实源）
 *
 * 背景（b274，V'-1/V'-2）：与后端契约耦合的哨兵值此前散落多处且出现写法漂移——
 * `tenantId === 0` 平台判断 6 处两种写法（有/无 `?? 0`）；超管角色 `'admin'` 与
 * 全权限 `'*:*:*'` 4 处重复定义（模块内 const / 局部 const / 裸字符串）。后端调整
 * 哨兵语义时漏改任意一处即产生判定漂移（平台入口误显/隐藏、权限按钮错判）。
 *
 * 本模块零依赖（不 import store/router），任何层引用都不构成循环依赖。
 */

/** 平台租户 ID（平台层专属数据/能力的哨兵；user store 已把 tenantId 归一为 number） */
export const PLATFORM_TENANT_ID = 0

/** 超管角色 key（后端 sys_role.role_key 种子值；v-hasRole 与路由过滤共用） */
export const SUPER_ADMIN_ROLE = 'admin'

/** 全权限通配（后端 sys_menu.perms 的通配哨兵；v-hasPermi 与路由过滤共用） */
export const ALL_PERMISSION = '*:*:*'

/**
 * 是否平台租户操作者。
 *
 * 统一此前 6 处 `tenantId === 0` 的两种写法：user store 在 getInfo 时已做
 * `Number(user.tenantId ?? 0)` 归一，但登出前/初始化前字段可能短暂为
 * undefined/null —— 这里再做一次归一兜底，调用方无需关心字段时态。
 */
export function isPlatformTenant(tenantId: number | null | undefined): boolean {
  return Number(tenantId ?? PLATFORM_TENANT_ID) === PLATFORM_TENANT_ID
}
