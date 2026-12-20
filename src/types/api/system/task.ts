import type { PageDomain } from '../common'

/**
 * 任务进度查询参数
 *
 * 排序两键（`orderByColumn` / `isAsc`）由 `PageDomain` 提供：后端 `TaskQueryDto` 确实消费它们
 * （`sys_task_service.rs` 经列白名单映射后才排序），原先这里漏声明会让任务页的排序接线
 * 在 `vue-tsc` 下报 TS2353——本轮正是那条报错把它暴露出来的。
 */
export interface TaskQueryParams extends PageDomain {
  taskType?: string
  status?: string
  operator?: string
  /** 任务 ID 批量过滤（逗号分隔；进度浮层断线对账按本地在途任务精确回查） */
  taskIds?: string
  beginTime?: string
  endTime?: string
}

/** 任务进度记录 */
export interface SysTask {
  taskId: number
  taskType: string
  taskName: string
  status: string // pending / running / success / failed / cancelled
  progress: number
  total: number
  current: number
  resultMsg?: string
  operator?: string
  /** 创建者用户 ID（后端归属校验：仅创建者或平台超管可下载/分享产物、取消/重试异步任务） */
  operatorId?: number | null
  createTime?: string
  updateTime?: string
}

/**
 * 回放任务的来源引用（b172：任务页「查看录制」跨链）
 *
 * 后端 `ReplayRefVo` 的镜像；只含指路四字段，步骤明细仍走录制侧接口。
 */
export interface TaskReplayRef {
  recordingId: number
  recordingName: string
  runId: number
  runStatus: string
}

/**
 * 异步任务人工操作结果（b640：取消排队任务 / 重试失败或取消任务）。
 *
 * 重试会新建一条任务，`taskId` 可能是幂等命中的同一个子任务；`status` 为操作后任务状态。
 */
export interface AsyncTaskActionVo {
  taskId: number
  status: string
}

/**
 * 异步任务公开下载分享链接（b645）。
 *
 * 链接是 bearer 级随机票据：明文 `token` 只在创建响应返回一次，列表/撤销接口永不回显；
 * 状态由后端按撤销/过期/次数用尽/任务失效实时计算。
 */
export type DownloadShareStatus = 'active' | 'expired' | 'exhausted' | 'revoked' | 'taskUnavailable'

export interface DownloadShareVo {
  id: string
  taskId: number
  taskType: string
  taskName: string
  /** Unix 毫秒时间戳 */
  createdAt: number
  expiresAt: number
  /** 0 = 不限次数 */
  maxDownloads: number
  downloadCount: number
  lastDownloadAt: number | null
  revokedAt: number | null
  status: DownloadShareStatus
}

export interface CreateDownloadShareParams {
  taskId: number
  /** 5 ~ 10080 分钟；缺省 1440（24 小时） */
  expireMinutes?: number
  /** 0 或 1 ~ 1000；缺省 0（不限次数） */
  maxDownloads?: number
}

export interface CreateDownloadShareVo {
  share: DownloadShareVo
  token: string
  /** 相对 API 根路径的公开下载路径（前端拼接站点 Origin + API base） */
  sharePath: string
}
