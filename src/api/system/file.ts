import request, { FILE_DOWNLOAD_TIMEOUT, LONG_TASK_TIMEOUT } from '@/utils/request'
import type { AjaxResult, TableDataInfo } from '@/types'

/** 文件信息 */
export interface FileInfo {
  fileName: string
  fileSize: number
  /** 文件大小（人类可读，如 1.5MB） */
  fileSizeStr: string
  ext: string
  /** 可访问 URL */
  url: string
  lastModified: string
}

/** 文件列表分页查询参数 */
export interface FileQueryParams {
  pageNum?: number
  pageSize?: number
  /** 文件名（模糊查询） */
  fileName?: string
  /** 扩展名（如 jpg/png/pdf） */
  ext?: string
  /** 排序字段（白名单：fileName / fileSize / lastModified） */
  orderByColumn?: string
  /** 排序方向（asc / desc） */
  isAsc?: string
  /** addDateRange 写入的嵌套时间区间参数 */
  params?: { beginTime?: string; endTime?: string }
}

/** 文件列表响应 */
export interface FileListResponse {
  rows: FileInfo[]
  total: number
  /** 存储层枚举是否触达硬顶（b373）：true ⇒ `rows`/`total` 与搜索都只是已扫描部分 */
  truncated?: boolean
}

/** 文件上传响应 */
export interface FileUploadResponse {
  url: string
  fileName: string
  fileSize: number
  ext: string
}

/** Office 文档预览块（docx） */
export interface OfficeBlock {
  /** heading / paragraph / list / table */
  kind: string
  /** 标题级别 1-6；非标题为 0 */
  level: number
  text: string
  rows: string[][]
}

/** Office 工作表（xlsx） */
export interface OfficeSheet {
  name: string
  rows: string[][]
  truncated: boolean
}

/** Office 幻灯片（pptx） */
export interface OfficeSlide {
  index: number
  paragraphs: string[]
}

/** Office 在线预览结构化内容（docx/xlsx/pptx） */
export interface OfficePreviewResult {
  format: string
  truncated: boolean
  blocks: OfficeBlock[]
  sheets: OfficeSheet[]
  slides: OfficeSlide[]
}

// 文件列表（分页）
export function listFiles(query: FileQueryParams): Promise<TableDataInfo<FileInfo>> {
  return request({
    url: '/system/file/list',
    method: 'get',
    params: query
  })
}

// 上传文件（multipart/form-data，字段名固定为 file）
// 注意：FormData 上传不要手动设置 Content-Type，由浏览器自动设置 multipart/form-data; boundary=...，
// 否则 boundary 丢失会导致后端解析失败（参考 user.ts 的 uploadAvatar 实现）
//
// b495：接收可选 `AbortSignal`。文件页在销毁/失活时用它中止 ≤8MB 的单请求上传；
// 此前这条链没有取消入口，用户切页后请求仍会落盘成无人引用的文件。
export function uploadFile(data: FormData, signal?: AbortSignal): Promise<AjaxResult<FileUploadResponse>> {
  return request({
    url: '/system/file/upload',
    method: 'post',
    data,
    signal
  })
}

// 删除文件（按服务器端文件名，JSON body）
export function deleteFile(fileName: string): Promise<AjaxResult> {
  return request({
    url: '/system/file/delete',
    method: 'delete',
    data: { fileName }
  })
}

// 下载/预览文件内容（blob，经 /common/download 存储后端统一代理）
// 与 download.name 同鉴权链（带 Authorization 的同源代理请求），不引入 token 查询参数；
// s3 后端下对象 URL 为跨域绝对地址，直连会被同源守卫拦截，故必须走代理端点。
// b99：文件大小不受控（上传上限内的任意文件），走下载族长上限而不是全局 30s。
// b495：可选 `AbortSignal`——PDF 预览在页面销毁时必须中止在途下载；否则响应回来后
// 还会造出一枚没人回收的 objectURL（页面已经没了，`@closed` 也不会再触发）。
export function downloadFileBlob(fileName: string, signal?: AbortSignal): Promise<Blob> {
  return request({
    url: `/common/download?fileName=${encodeURIComponent(fileName)}&delete=false`,
    method: 'get',
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT,
    signal
  }) as unknown as Promise<Blob>
}

// Office 文档在线预览（docx/xlsx/pptx；后端解析为结构化 JSON，不支持 legacy doc/xls）
// 服务端在有界读取（≤16MB）后于阻塞线程池解析，给足长任务超时；取消信号与 PDF/文本预览共用生命周期。
export function previewOfficeFile(fileName: string, signal?: AbortSignal): Promise<AjaxResult<OfficePreviewResult>> {
  return request({
    url: '/system/file/preview',
    method: 'get',
    params: { fileName },
    timeout: LONG_TASK_TIMEOUT,
    signal
  })
}

// 批量打包下载（POST JSON → ZIP blob）；租户隔离、路径穿越校验、总大小上限由后端裁决。
// 走与导出族同一套 blob 超时 + 保存通道（saveHttpBlob 拦截 HTTP 200 JSON/HTML 错误体）。
export function batchDownloadFiles(fileNames: string[]): Promise<Blob> {
  return request({
    url: '/system/file/batch-download',
    method: 'post',
    data: { fileNames },
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT
  }) as unknown as Promise<Blob>
}
