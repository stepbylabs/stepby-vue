/**
 * 分片上传的"取消"语义（b310）。
 *
 * 为什么单独成文件而不是留在 `api/upload.ts`：`api/` 子树的口径是"真实发起请求的导出函数"
 * （link-audit 按此统计 api 面）。两个纯判定/构造助手放进去会被算成一条 api，污染链路审计的
 * 计数基线——而它们既不发请求、也不构成对外接口面。
 */

/**
 * 取消判据的实现已上移到 `utils/requestAbort.ts`（b495）：请求层与上传层必须共用
 * 同一份实现，否则 axios 的 `CanceledError` / `ERR_CANCELED` 只要多认/少认一种形态，
 * 就会出现"上传取消静默、普通请求取消弹错"或反过来。
 *
 * 本文件保留上传域命名（`uploadAbortError` 只属于上传链），并原样再导出判据，
 * 既有调用点无需改动。
 */
export { isRequestAborted as isUploadAborted } from './requestAbort'

/** 取消错误（与网络失败区分：取消不弹"上传失败"，也不计入失败率） */
export function uploadAbortError(): DOMException {
  return new DOMException('upload aborted', 'AbortError')
}
