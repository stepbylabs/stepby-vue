/**
 * `el-upload` 的自定义传输（`:http-request`）单一实现（b138）。
 *
 * ## 为什么需要这一层
 *
 * EP 的 `<el-upload :action>` 用**组件内部自己的 XHR** 发请求，绕开 `utils/request`：
 * 没有超时上限、失败没有追踪号、401 不会触发统一重新登录。而这类通道源码里连
 * `fetch(`/`axios(` 都没有 ⇒ `directChannel.guard` 的静态面结构上看不见它（该守卫文件头
 * 已登记这条局限）。所以收编必须发生在**接线处**：每个上传组件挂 `:http-request`，
 * 由本函数统一发请求。
 *
 * ## 口径
 *
 * - 请求走 `utils/request`：令牌、追踪号、401 会话失效全部统一；等待上限由请求层按
 *   载荷形状注入（b401：上传载荷走 `UPLOAD_TIMEOUT`，XHR timeout 覆盖整个上传耗时，
 *   30s 控制档对慢网 8MB 必然中途 abort）——本函数与 `uploadFile`/`uploadAvatar`
 *   都不再需要（也不应）逐点写 `timeout`；
 * - **回调驱动权归 EP**（b281）：EP 对返回 Promise 的 `http-request` 会无条件
 *   `.then(options.onSuccess, options.onError)`。本工具**绝不**自行驱动这两个回调——
 *   旧实现在 `await request` 后先调一次 `options.onSuccess(res)`，而消费方的
 *   `async handleHttpRequest` 返回的 Promise 又被 EP 再 `.then(onSuccess)` 一次 ⇒
 *   同一次上传 `onSuccess` 被调两次、第二次入参 `undefined`（导入失败弹"全部成功（0）"、
 *   部分成功的 errorList 被清空、其它三个上传组件抛 TypeError）。本工具只返回 outcome，
 *   由消费方 `return outcome.response` / `throw outcome.error` 把真实值交给 EP 那一次驱动；
 * - 返回 `{ failed, sessionExpired, response, error }` 而不是布尔：调用方要据此决定
 *   "要不要补一条提示、把什么交给 EP"。b335 订正：**所有失败都已有可见结局**——
 *   401 由拦截器弹重新登录框，其它失败由 errorHub 弹 ElMessage（b331 起 request 层统一 toast），
 *   所以消费方**不得**再补 `msgError('common.failed')`（那是同一次失败两条提示）；
 *   组件只需把真实 error 交给 EP 的 onError 做状态收尾（AGENTS ㊷①：失败不得冒充"什么都没发生"）。
 * - b496：`init.signal` 透传给请求层；取消时保留原始 AbortError/CanceledError 向上抛，
 *   不折成 `failed` outcome——取消不是一次失败的上传，调用方据此抑制红条。
 */
import type { UploadRequestOptions } from 'element-plus'
import request from '@/utils/request'
import { isRequestAborted } from '@/utils/requestAbort'

/** EP 期望的 onError 参数类型（从 EP 自身签名派生，不深导入 `element-plus/es/…/ajax`——内部路径会漂） */
export type UploadFailureArg = Parameters<UploadRequestOptions['onError']>[0]

/** 请求层拒绝是否属于"会话过期"（拦截器已弹统一重新登录框，组件不必再提示） */
export function isSessionExpiryError(err: unknown): boolean {
  return (err as { httpStatus?: number } | null | undefined)?.httpStatus === 401
}

/**
 * 把请求层拒绝折算成 EP 期望的 onError 参数：三个字段取真实值
 * （`status` 来自拦截器附加的 `httpStatus`，拿不到记 0；EP 只用它复位内部状态）。
 * 新建对象而不是改写原错误——原错误可能已被 errorHub 引用（b124 追踪号闭环）。
 */
export function toUploadFailure(err: unknown): UploadFailureArg {
  return Object.assign(new Error(err instanceof Error ? err.message : String(err)), {
    status: (err as { httpStatus?: number })?.httpStatus ?? 0,
    method: 'post',
    url: ''
  })
}

export interface UploadOutcome {
  failed: boolean
  /** 401：拦截器已给结局，调用方不要再提示 */
  sessionExpired: boolean
  /** 成功时的真实响应：由消费方 return 给 EP 的 `.then(onSuccess)`，不得为 undefined */
  response?: unknown
  /** 失败时 EP onError 的入参：由消费方 throw 给 EP 的 `.then(_, onError)` */
  error?: UploadFailureArg
}

export interface UploadOnceInit {
  /** 后端路径（不含 `VITE_APP_BASE_API`，由 `utils/request` 统一拼基址） */
  url: string
  /** 追加 query（如 Excel 导入的 `updateSupport`） */
  params?: Record<string, string | number>
  /** 追加表单字段（组件自有 `:data` 之外的部分） */
  fields?: Record<string, unknown>
  /**
   * 生命周期取消信号（b496）。`el-upload` 的 `http-request` 没有销毁钩子，
   * 组件卸载/弹窗关闭后请求会继续落盘成孤儿；调用方用 `useUploadAbort` 的
   * controller 传入本信号，取消时本函数把原始取消异常透出，不折成业务失败。
   */
  signal?: AbortSignal
}

function appendFields(fd: FormData, fields: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue
    fd.append(key, typeof value === 'string' ? value : String(value))
  }
}

/**
 * 发包并返回结局与真实值。**不得**在本函数内调用 `options.onSuccess/onError`：
 * EP 会对 `http-request` 返回的 Promise 自行 `.then` 驱动一次，此处再驱动就是双回调。
 * 文件字段名固定为 `file`（后端所有上传端点一致）。
 *
 * `options.data`（模板上的 `:data`）与 `init.fields` 合并：前者是调用方按行传入的业务字段，
 * 后者是组件自己的（如导入的覆盖开关），冲突时后者优先（组件语义比外部传参更具体）。
 */
export async function uploadViaRequest(options: UploadRequestOptions, init: UploadOnceInit): Promise<UploadOutcome> {
  const formData = new FormData()
  formData.append('file', options.file as File)
  appendFields(formData, { ...(options.data ?? {}), ...(init.fields ?? {}) })

  try {
    const res = await request({
      url: init.url,
      method: 'post',
      data: formData,
      params: init.params,
      signal: init.signal
    })
    return { failed: false, sessionExpired: false, response: res }
  } catch (err) {
    // 取消不是一次"失败的上传"：保留 AbortError/CanceledError 原形向上抛，
    // 让 EP 的 onError 只做状态收尾，调用方据 isRequestAborted 抑制红条。
    // 折成 UploadFailureArg 会把取消伪装成可提示的业务失败（b495 的请求层口径）。
    if (isRequestAborted(err)) throw err
    return { failed: true, sessionExpired: isSessionExpiryError(err), error: toUploadFailure(err) }
  }
}
