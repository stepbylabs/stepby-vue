/**
 * 请求取消的单一判据（b495）。
 *
 * 立的案：`AbortController.abort()` 触发的 axios 拒绝既不是网络故障、也不是业务失败，
 * 但 `utils/request.ts` 的错误拦截器没有识别它——`classifyTransportFailure` 返回
 * `undefined`，错误落到最后的 `errorHub.report('error', 'api', message)`，用户会在
 * 已经离开的页面上看到一条 "canceled"。分片上传链因为走裸 axios 绕开了拦截器，
 * 所以 b494 的取消一直是静默的；b495 给文件页的小文件上传与 PDF 预览接上信号后，
 * 这条漏网会立刻变成用户可见的假失败，必须先在请求层收口。
 *
 * 同时保留 `utils/uploadAbort.ts` 的 `isUploadAborted` 作为上传域的别名，避免两套
 * 判据随实现漂移（`CanceledError` 的 `name` 与 `code` 两种形态都要认）。
 */

/** axios 取消、原生 AbortController 取消、以及调用方自造的 AbortError 都算取消。 */
export function isRequestAborted(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const err = e as { name?: string; code?: string }
  return err.name === 'AbortError' || err.code === 'ERR_CANCELED' || err.name === 'CanceledError'
}
