import request from '@/utils/request'
import type { AjaxResult, FilterSchemeSaveForm, MessagePref, MessagePrefForm, SavedFilterScheme } from '@/types'

// ==================== 个人消息偏好 / 免打扰（仅登录，操作对象为当前用户） ====================

// 查询当前用户消息偏好 / 免打扰
export function getMessagePref(): Promise<AjaxResult<MessagePref>> {
  return request({
    url: '/system/profile/pref',
    method: 'get'
  })
}

// 更新当前用户消息偏好 / 免打扰（仅传入需要覆盖的字段）
export function updateMessagePref(data: MessagePrefForm): Promise<AjaxResult<MessagePref>> {
  return request({
    url: '/system/profile/pref',
    method: 'put',
    data
  })
}

// ==================== 个人列表筛选方案（仅登录，操作对象为当前用户） ====================

/** 查询当前用户已保存的全部列表筛选方案（按最近更新时间倒序） */
export function listFilterSchemes(): Promise<AjaxResult<SavedFilterScheme[]>> {
  return request({
    url: '/system/profile/filter-schemes',
    method: 'get'
  })
}

/** 查询同租户其他成员共享到指定页面的筛选方案（按更新时间倒序，排除自己） */
export function listSharedFilterSchemes(pageKey: string): Promise<AjaxResult<SavedFilterScheme[]>> {
  return request({
    url: '/system/profile/filter-schemes/shared',
    method: 'get',
    params: { pageKey }
  })
}

/** 保存 / 覆盖筛选方案（同页同名由后端覆盖，返回保存后完整列表） */
export function saveFilterScheme(data: FilterSchemeSaveForm): Promise<AjaxResult<SavedFilterScheme[]>> {
  return request({
    url: '/system/profile/filter-schemes',
    method: 'post',
    data
  })
}

/** 删除筛选方案（返回删除后完整列表） */
export function deleteFilterScheme(schemeId: string): Promise<AjaxResult<SavedFilterScheme[]>> {
  return request({
    url: `/system/profile/filter-schemes/${encodeURIComponent(schemeId)}`,
    method: 'delete'
  })
}
