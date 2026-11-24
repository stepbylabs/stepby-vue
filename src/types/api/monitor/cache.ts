/** 定时任务信息 */
export interface SysCache {
  /** 缓存名称 */
  cacheName?: string
  /** 缓存键名 */
  cacheKey?: string
  /** 缓存内容 */
  cacheValue?: string
  /** 备注 */
  remark?: string
}

/** 扫描型列表响应（缓存监控三端点共用，b310）
 *
 * `truncated=true` 表示实际键数**多于** `scanned`：由这批键推导的计数/内存/热 key
 * 排名都只是**下界**。前端必须显式说明，否则运维会把"扫到上限就停"当成"只有这么多"。
 */
export interface CacheScanVo<T> {
  /** 本次实际扫描到的键数（≤ limit） */
  scanned: number
  /** 扫描上限 */
  limit: number
  /** 是否因上限截断（true 时统计不完整） */
  truncated: boolean
  /** 结果行 */
  rows: T[]
}

/** 热 key（大内存键）项 */
export interface HotKey {
  /** 键名 */
  key: string
  /** 键类型 */
  keyType: string
  /** 内存占用（字节） */
  memoryBytes: number
}

/** 缓存前缀内存统计项 */
export interface CachePrefixStat {
  /** 缓存前缀 */
  cacheName: string
  /** 键数量 */
  keyCount: number
  /** 内存占用（字节） */
  memoryBytes: number
}
