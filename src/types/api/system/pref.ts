/**
 * 个人中心消息偏好 / 免打扰 类型
 * 对应后端 PrefVo（camelCase）与 PrefUpdateDto。
 */

/** 消息偏好 / 免打扰 出参（PrefVo） */
export interface MessagePref {
  userId: number
  /** 是否接收公告邮件：'1' 是（默认）'0' 否 */
  emailNotify: '0' | '1'
  /** 是否接收站内信通知：'1' 是（默认）'0' 否 */
  sysmsgNotify: '0' | '1'
  /** 是否接收通知公告：'1' 是（默认）'0' 否 */
  announceNotify: '0' | '1'
  /** 是否启用免打扰：'0' 否（默认）'1' 是 */
  dndEnabled: '0' | '1'
  /** 免打扰开始时间（HH:MM） */
  dndStart: string
  /** 免打扰结束时间（HH:MM） */
  dndEnd: string
  /**
   * 已看过的新手引导版本（后端 `extra` 扩展列承载）。
   * `null` = 从没看过；与前端 `TOUR_VERSION` 不等 = 有新内容需要再提示一次。
   */
  tourSeenVersion: string | null
}

/** 消息偏好 / 免打扰 更新参数（PrefUpdateDto，全部可选，传字段仅覆盖） */
export interface MessagePrefForm {
  emailNotify?: '0' | '1'
  sysmsgNotify?: '0' | '1'
  announceNotify?: '0' | '1'
  dndEnabled?: '0' | '1'
  dndStart?: string
  dndEnd?: string
  /** 引导版本（**展示成功后**回写；空串表示清除） */
  tourSeenVersion?: string
}

/** 筛选方案可保存的标量条件值（与 URL query 同步口径一致） */
export type FilterSchemeQueryValue = string | number | boolean

/** b635：筛选方案共享范围（tenant=全租户，department=本部门可含子部门，custom=指定用户/角色） */
export type FilterSchemeShareScope = 'tenant' | 'department' | 'custom'

/** b635：自定义共享候选用户（仅 ID 与展示名，不含联系方式） */
export interface FilterSchemeShareUserOption {
  userId: number
  userName: string
  nickName: string
}

/** b635：自定义共享候选角色 */
export interface FilterSchemeShareRoleOption {
  roleId: number
  roleName: string
  roleKey: string
}

/** b635：自定义共享候选集合（同租户启用用户/角色，用户已排除当前登录人） */
export interface FilterSchemeShareOptions {
  users: FilterSchemeShareUserOption[]
  roles: FilterSchemeShareRoleOption[]
}

/** 已保存的列表筛选方案（后端 SavedFilterScheme，camelCase） */
export interface SavedFilterScheme {
  id: string
  /** 页面路由 path（不含 query），如 /system/user */
  pageKey: string
  name: string
  query: Record<string, FilterSchemeQueryValue>
  /** 最近更新时间（Unix 毫秒） */
  updatedAt: number
  /** 是否分享给同租户团队成员（旧数据缺省按 false 展示） */
  shared?: boolean
  /** 共享范围（旧数据缺省按 tenant 展示，仅 shared=true 时有意义） */
  shareScope?: FilterSchemeShareScope
  /** b635：department 范围是否同时覆盖子部门成员 */
  includeSubDepts?: boolean
  /** b635：custom 范围显式授权用户 ID 列表 */
  sharedUserIds?: number[]
  /** b635：custom 范围显式授权角色 ID 列表 */
  sharedRoleIds?: number[]
  /** 共享方案的分享人展示名（仅共享方案返回，用户名为快照） */
  ownerName?: string
}

/** 保存 / 覆盖筛选方案入参 */
export interface FilterSchemeSaveForm {
  /** 为空=新建（同页同名覆盖）；提供=按 id 更新 */
  id?: string
  pageKey: string
  name: string
  query: Record<string, FilterSchemeQueryValue>
  /** 是否分享给同租户团队成员；省略时新建默认 false、更新保留原状态 */
  shared?: boolean
  /** 共享范围；省略时新建/原未共享默认 tenant，更新已共享方案沿用原范围 */
  shareScope?: FilterSchemeShareScope
  /** b635：department 范围是否包含子部门；省略时沿用原值 */
  includeSubDepts?: boolean
  /** b635：custom 范围授权用户 ID；省略时沿用原有列表 */
  sharedUserIds?: number[]
  /** b635：custom 范围授权角色 ID；省略时沿用原有列表 */
  sharedRoleIds?: number[]
}

/** b635：筛选方案所有权转移入参 */
export interface FilterSchemeTransferForm {
  schemeId: string
  targetUserId: number
}
