import type { PageDomain, BaseEntity } from '../common'

/** 定时任务分页查询参数 */
export interface JobQueryParams extends PageDomain {
  /** 任务名称 */
  jobName?: string
  /** 任务组名 */
  jobGroup?: string
  /** 任务状态 */
  status?: string
  /** addDateRange 写入的嵌套时间区间参数 */
  params?: { beginTime?: string; endTime?: string }
}

/** 定时任务信息 */
export interface SysJob extends BaseEntity {
  /** 任务编号 */
  jobId?: number
  /** 任务名称 */
  jobName?: string
  /** 任务组名 */
  jobGroup?: string
  /** 调用目标字符串 */
  invokeTarget?: string
  /** 执行表达式 */
  cronExpression?: string
  /**
   * 下次执行时间——**这是调度时区的墙钟串**（`2026-12-04 03:00:00`），
   * 不是 UTC 时刻（b458）。
   *
   * 与同对象的 `createTime` / `updateTime`（`…T…Z`）形态不同：那两个走
   * `parseTime`（按 UTC 转本地），本字段必须走 `formatZonedWallclock(值, schedulerTimezone)`
   * ——`parseTime` 会把空格串按**浏览器本地时区**解释，跨时区部署时静默差 8 小时。
   */
  nextValidTime?: string
  /**
   * `nextValidTime` 所属时区（IANA 名，如 `Asia/Shanghai` / `UTC`）。
   *
   * 与 `nextValidTime` 成对下发（b458）：只有墙钟串没有时区名时，前端只能猜。
   */
  schedulerTimezone?: string
  /** 计划策略 */
  misfirePolicy?: '1' | '2' | '3'
  /** 并发执行（0允许 1禁止） */
  concurrent?: '0' | '1'
  /** 状态（0正常 1暂停） */
  status?: '0' | '1'
}
