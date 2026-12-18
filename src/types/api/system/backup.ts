/** 备份日志查询参数 */
export interface BackupLogQueryParams {
  pageNum?: number
  pageSize?: number
  backupType?: string
  status?: string
  beginTime?: string
  endTime?: string
  orderByColumn?: string
  isAsc?: string
}

/** 备份日志记录 */
export interface SysBackupLog {
  backupId: number
  fileName: string
  /**
   * 服务器侧文件名（**只有文件名，不含目录结构**，b420）。
   *
   * 后端对这个字段挂了 `serialize_file_name_only`：`\\?\D:\…\backups\x.db` 回传为 `x.db`。
   * 下载/恢复一律走 `backupId`（`filePath` 不参与任何请求参数），所以不要用它拼路径——
   * 那是服务器本地路径，客户端拿不到也拼不出。
   */
  filePath: string
  fileSize: number
  backupType: string
  status: string
  errorMsg?: string
  createBy?: string
  createTime?: string
}

/** 备份创建响应 */
export interface BackupCreateVo {
  backupId: number
  fileName: string
  /** 服务器侧文件名（只有文件名，见 `SysBackupLog.filePath`） */
  filePath: string
  fileSize: number
  /**
   * 租户数据包导出时达到单表行数上限的表名（b486）。
   *
   * 只有租户数据包导出会返回；整库备份/自动备份不序列化该字段。
   * 前端必须在下载完成后据此给出“包内数据不完整”的警告，不能只说成功。
   */
  truncatedTables?: string[]
}
