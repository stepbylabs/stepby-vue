import request from '@/utils/request'
import type { AjaxResult, FilterSchemeShareOptions, FilterSchemeShareScope } from '@/types'
import type { AsyncExportModule } from '@/api/system/asyncExport'

/** b644：共享字段（与筛选方案共用同一套范围/ACL 语义） */
export interface ExportPresetShareFields {
  /** 是否共享给同租户团队成员（旧数据缺省 false） */
  shared?: boolean
  /** 共享范围（缺省 tenant） */
  shareScope?: FilterSchemeShareScope
  /** department 范围是否包含子部门 */
  includeSubDepts?: boolean
  /** custom 范围显式授权用户 ID */
  sharedUserIds?: number[]
  /** custom 范围显式授权角色 ID */
  sharedRoleIds?: number[]
  /** 共享列表下发的分享人展示名快照 */
  ownerName?: string
  /** 共享列表下发的分享人用户 ID（个人列表无此字段） */
  ownerUserId?: number
}

/** 已保存的导出模板（b642，与后端 ExportTemplate serde camelCase 一致） */
export interface ExportTemplate extends ExportPresetShareFields {
  id: string
  name: string
  module: AsyncExportModule
  filters: Record<string, unknown>
  fields: string[] | null
  createdAt: number
  updatedAt: number
}

/** 导出模板保存参数：id 缺省表示新建（同模块同名由后端覆盖） */
export interface ExportTemplateSaveParams extends ExportPresetShareFields {
  id?: string
  name: string
  module: AsyncExportModule
  filters?: Record<string, unknown>
  fields?: string[] | null
}

/** 导出订阅结果通知渠道（b643，与后端 site/email 枚举一致） */
export type ExportNotifyChannel = 'site' | 'email'

/** 已保存的个人定时导出订阅 */
export interface ExportSubscription extends ExportPresetShareFields {
  id: string
  name: string
  module: AsyncExportModule
  filters: Record<string, unknown>
  fields: string[] | null
  cron: string
  enabled: boolean
  createdAt: number
  updatedAt: number
  lastRunAt: number | null
  lastTaskId: number | null
  lastStatus: 'submitted' | 'failed' | string | null
  lastError: string | null
  /** 结果通知渠道（缺省/空 = 不投递个人消息） */
  notifyChannels: ExportNotifyChannel[]
  /** 最近一次已通知结果的导出任务 ID */
  lastNotifyTaskId: number | null
  /** 最近一次通知结局：sent/partial/queued/failed/skipped */
  lastNotifyStatus: string | null
  lastNotifyError: string | null
  lastNotifyAt: number | null
}

/** 定时导出订阅保存参数 */
export interface ExportSubscriptionSaveParams extends ExportPresetShareFields {
  id?: string
  name: string
  module: AsyncExportModule
  filters?: Record<string, unknown>
  fields?: string[] | null
  cron: string
  enabled?: boolean
  /** 结果通知渠道：缺省 = 更新时保留原配置，[] = 显式关闭 */
  notifyChannels?: ExportNotifyChannel[]
}

/** 手动立即运行结果 */
export interface ExportSubscriptionRunResult {
  taskId: number
  subscription: ExportSubscription
}

const TEMPLATES_URL = '/system/profile/export-templates'
const SUBSCRIPTIONS_URL = '/system/profile/export-subscriptions'

export function listExportTemplates(): Promise<AjaxResult<ExportTemplate[]>> {
  return request({ url: TEMPLATES_URL, method: 'get' })
}

/** b644：查询同租户其他成员共享给当前登录用户的导出模板（只读） */
export function listSharedExportTemplates(): Promise<AjaxResult<ExportTemplate[]>> {
  return request({ url: `${TEMPLATES_URL}/shared`, method: 'get' })
}

export function saveExportTemplate(data: ExportTemplateSaveParams): Promise<AjaxResult<ExportTemplate[]>> {
  return request({ url: TEMPLATES_URL, method: 'post', data })
}

export function deleteExportTemplate(templateId: string): Promise<AjaxResult<ExportTemplate[]>> {
  return request({ url: `${TEMPLATES_URL}/${encodeURIComponent(templateId)}`, method: 'delete' })
}

export function listExportSubscriptions(): Promise<AjaxResult<ExportSubscription[]>> {
  return request({ url: SUBSCRIPTIONS_URL, method: 'get' })
}

/** b644：查询同租户其他成员共享给当前登录用户的导出订阅（只读） */
export function listSharedExportSubscriptions(): Promise<AjaxResult<ExportSubscription[]>> {
  return request({ url: `${SUBSCRIPTIONS_URL}/shared`, method: 'get' })
}

/** b644：查询导出模板/订阅自定义共享候选用户与角色 */
export function listExportPresetShareOptions(): Promise<AjaxResult<FilterSchemeShareOptions>> {
  return request({ url: '/system/profile/export-presets/share-options', method: 'get' })
}

export function saveExportSubscription(data: ExportSubscriptionSaveParams): Promise<AjaxResult<ExportSubscription[]>> {
  return request({ url: SUBSCRIPTIONS_URL, method: 'post', data })
}

export function deleteExportSubscription(subId: string): Promise<AjaxResult<ExportSubscription[]>> {
  return request({ url: `${SUBSCRIPTIONS_URL}/${encodeURIComponent(subId)}`, method: 'delete' })
}

export function runExportSubscription(subId: string): Promise<AjaxResult<ExportSubscriptionRunResult>> {
  return request({ url: `${SUBSCRIPTIONS_URL}/${encodeURIComponent(subId)}/run`, method: 'post' })
}
