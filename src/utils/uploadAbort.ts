/**
 * 分片上传的"取消"语义（b310）。
 *
 * 为什么单独成文件而不是留在 `api/upload.ts`：`api/` 子树的口径是"真实发起请求的导出函数"
 * （link-audit 按此统计 api 面）。两个纯判定/构造助手放进去会被算成一条 api，污染链路审计的
 * 计数基线——而它们既不发请求、也不构成对外接口面。
 */

/** 取消错误（与网络失败区分：取消不弹"上传失败"，也不计入失败率） */
export function uploadAbortError(): DOMException {
  return new DOMException('upload aborted', 'AbortError')
}

/**
 * 是否为"取消"（而非失败）。
 *
 * 两种来源都要认：编排器自己抛的 `DOMException(AbortError)`，以及 axios 在信号中断时
 * 抛出的 `CanceledError`（`code = ERR_CANCELED`，`name = CanceledError`）。只认第一种会让
 * "点取消"在分片请求恰好中断的那一刻被当成失败弹红条。
 */
export function isUploadAborted(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const err = e as { name?: string; code?: string }
  return err.name === 'AbortError' || err.code === 'ERR_CANCELED' || err.name === 'CanceledError'
}
