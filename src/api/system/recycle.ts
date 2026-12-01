import request from '@/utils/request'

/**
 * 回收站（b433）API。
 *
 * 四个端点与后端 `recycle_handler` 一一对应；权限键 `system:recycle:list` /
 * `:restore` / `:purge` 由后端 `PERM_ROUTE_TABLE` 判定，前端只用 `v-hasPermi` 控制按钮
 * 可见性（可见性不是边界，边界在服务端）。
 */

export interface RecycleCategory {
  /** 物理表名（对使用者的展示走 i18n，不直接显示它） */
  table: string
  labelColumn: string
  platformOnly: boolean
}

export interface RecycleRow {
  id: number
  label: string
  deletedAt: string | null
}

export interface RecycleSkippedRow {
  id: number
  label: string
  reason: string
}

export interface RecycleRenamedCell {
  id: number
  column: string
  value: string
}

export interface RecycleRestoreReport {
  restored: number
  skipped: RecycleSkippedRow[]
  renamed: RecycleRenamedCell[]
}

export interface RecycleListParams {
  table: string
  keyword?: string
  pageNum?: number
  pageSize?: number
}

/** 自动彻底删除的策略快照（b434，服务端下发的唯一事实源） */
export interface RecyclePolicy {
  /** off | dry_run | on */
  autoPurgeMode: string
  /** 生效保留天数（off 档也返回：前端用来显示"开启后会留几天"） */
  retentionDays: number
  /** 单表单轮上限（生效值） */
  batchLimit: number
}

/** 当前视角可用的回收站分类（平台/租户裁剪在服务端完成） */
export function listRecycleTables(): Promise<{ data: RecycleCategory[] }> {
  return request({ url: '/system/recycle/tables', method: 'get' })
}

/**
 * 自动彻底删除策略。
 *
 * 页面必须**从服务端**读这个值而不是写死文案：保留天数/档位是启动配置，写死在前端
 * 会出现"界面说永久保留、凌晨按 30 天清掉"的假承诺（比不显示更坏）。
 */
export function getRecyclePolicy(): Promise<{ data: RecyclePolicy }> {
  return request({ url: '/system/recycle/policy', method: 'get' })
}

/** 某张表的软删行分页列表 */
export function listRecycle(params: RecycleListParams): Promise<{ rows: RecycleRow[]; total: number }> {
  return request({ url: '/system/recycle/list', method: 'get', params })
}

/** 批量恢复（返回逐条跳过原因与改名记录） */
export function restoreRecycle(table: string, ids: number[]): Promise<{ data: RecycleRestoreReport }> {
  return request({ url: '/system/recycle/restore', method: 'post', data: { table, ids } })
}

/** 批量彻底删除（物理删除，不可恢复） */
export function purgeRecycle(table: string, ids: number[]): Promise<{ data: number }> {
  return request({ url: '/system/recycle/purge', method: 'post', data: { table, ids } })
}
