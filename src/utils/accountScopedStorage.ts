/**
 * 账号作用域的本地存储键（b620）——同浏览器多账号隔离的唯一实现。
 *
 * 立案：`stepby-vue` 的多数本地状态已经按账号隔离——搜索条件 / 用户偏好 / 布局快照 /
 * 仪表盘布局 / 录制状态在 `clearLocalSession()` 中清理，最近访问 / 菜单收藏按 `userId`
 * 分键。但引导本地镜像（`stepby-layout-tour`）与公告关闭记录（`announcement-banner-dismissed`）
 * 仍是"整个浏览器一份"：共用电脑上账号 A 看过引导后，账号 B 登录时服务端 `tourSeenVersion`
 * 为空却回落到 A 的本地镜像，引导永远不再自动出现；A 关闭的公告在 B 登录后同样被隐藏。
 *
 * 为什么不在登出时直接删这两个键：
 * - 账号 A 的"已看过引导"本地兜底在服务端偏好读失败时仍应生效（否则断网登录会重复弹）；
 * - 删除时机与 `clearLocalSession()` 的其它偏好清理一样不可能覆盖"直接新开页登录 B"
 *   的路径（没有登出动作）。
 * 分区是结构性保证：键里带账号标识，账号 B 从结构上读不到账号 A 的记录。
 *
 * 编码与回退：账号标识经 `encodeURIComponent` 防冒号/换行等字符破坏键空间；`id` 缺失时
 * 归入 `anonymous` 分区（布局与公告横幅只在已登录布局渲染，正常不会落在该分区；单测与
 * 骨架屏期间不会误读其它账号）。历史无分区的旧键不迁移、也不读取——旧键可能属于上一个
 * 账号，把它迁给当前账号正是要修的缺陷；服务端偏好仍是引导的权威事实源。
 */
export function accountScopedKey(base: string, userId: unknown): string {
  const raw = typeof userId === 'string' || typeof userId === 'number' ? String(userId).trim() : ''
  return `${base}:${encodeURIComponent(raw || 'anonymous')}`
}

/** 引导本地镜像键基名（布局、帮助中心重看入口与守卫共用，禁止各自再写字面量）。 */
export const TOUR_LOCAL_STORAGE_BASE = 'stepby-layout-tour'

/** 公告横幅关闭记录的键基名。 */
export const ANNOUNCEMENT_DISMISS_STORAGE_BASE = 'announcement-banner-dismissed'
