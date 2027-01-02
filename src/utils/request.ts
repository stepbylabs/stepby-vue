import axios, {
  // `AxiosError` 在这里既当类型也当**值**用（`classifyTransportFailure` 读它的 `ERR_NETWORK` /
  // `ECONNABORTED` / `ETIMEDOUT` 三个静态码）：写成 `type` 导入会在运行时抛 `AxiosError is not defined`，
  // 而这条错误只在拦截器内部炸掉，界面症状是"所有失败都变成未分类错误"（b151 #22 落地时由
  // `request.*.test.ts` 十条同时红抓回——类型检查与运行时通道在这里不互相担保）。
  AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
  type AxiosRequestConfig
} from 'axios'
import { ElMessageBox, ElMessage, ElLoading } from 'element-plus'
import i18n, { getLanguage } from '@/i18n'
import { getToken } from '@/utils/auth'
import { transParams, blobValidate } from '@/utils/stepby'
import cache from '@/plugins/cache'
import { saveBlob } from '@/utils/saveBlob'
import { goLogin } from '@/utils/navigation'
import { startProgress, doneProgress } from '@/utils/progress'
import { errorHub } from '@/utils/errorHub'
import { isRequestLayerError, markRequestLayerError } from '@/utils/requestError'
import { getReloginHandler } from '@/utils/reloginHandler'
import { attachTraceId, normalizeTraceId, pickTraceId } from '@/utils/traceId'
import { readBlobErrorBody, type BlobErrorBody } from '@/utils/blobError'
import { resolveApiErrorMessage } from '@/utils/apiError'
import { parseRetryAfterSeconds, RETRY_AFTER_HEADER } from '@/utils/retryAfter'
import { captureStopReasonKey, maybeAutoDisarmCapture, maybeInjectCaptureHeader } from '@/utils/opRecordingCapture'
import { isRequestAborted } from '@/utils/requestAbort'
import {
  CONNECTIVITY_TEST_TIMEOUT,
  CONTROL_REQUEST_TIMEOUT,
  FILE_DOWNLOAD_TIMEOUT,
  LONG_TASK_TIMEOUT,
  UPLOAD_TIMEOUT
} from '@/utils/timeouts'

// b125：实现移到 utils/blobError（plugins/download 也要用），这里原样 re-export
// 保留既有导入点（request.blobError.test.ts / request.traceId.test.ts）。
export { readBlobErrorBody }
export type { BlobErrorBody }

// b138：Retry-After 的解析与头名移到 utils/retryAfter（零依赖，直连原语也要用同一份），
// 这里原样 re-export 保留既有导入点（request.retryAfter.test.ts / useRetryAfterLock 的注释口径）。
export { parseRetryAfterSeconds, RETRY_AFTER_HEADER }

// b138：等待上限常量移到 utils/timeouts（零依赖，plugins/download 与 utils/blobRequest
// 不该为一个常量把整个请求栈拖进模块图），这里同样 re-export 保留既有导入点。
export { CONNECTIVITY_TEST_TIMEOUT, CONTROL_REQUEST_TIMEOUT, FILE_DOWNLOAD_TIMEOUT, LONG_TASK_TIMEOUT, UPLOAD_TIMEOUT }

const t = i18n.global.t

/**
 * 读取 `responseType: 'blob'` 请求的**错误体**（实现见 `utils/blobError`，本文件 re-export）。
 *
 * 导出族（xlsx / CSV / 备份）都走 blob，axios 对 HTTP≥400 的 JSON 错误体同样按 blob
 * 返回 ⇒ 错误拦截器里 `response.data.msg` 恒 `undefined`，用户看到的是"请求过于频繁"
 * 这类通用文案，而不是后端真正给的"导出任务繁忙（export:excel）"。
 *
 * 解析不出来（HTML 错误页 / 非 JSON / 空体）一律返回 `undefined`——"取不到"不得读成
 * "有一个空消息"，否则通用文案会被一条空串顶掉。
 */

// 是否显示重新登录
export const isRelogin = { show: false }

// U19 优化：401 并发请求 Promise 队列
// 当首个 401 触发"重新登录"对话框时，后续并发 401 请求不再立即 reject，
// 而是挂起等待对话框决策，避免并发请求错误处理不一致。
// 对话框确认/取消后，统一按决策 reject 队列中的所有请求（b497：队列只拒绝，
// 不存在"确认后继续原请求"的 resolve 通道）。
// b186：每个排队项带着自己的 traceId——flush 时按项挂回，不能让并发 401 的错误丢失追踪号
// （单发 401 的分支都 attachTraceId，队列分支过去全丢，破坏"每个失败出口都带 ID"契约）。
type Pending401 = {
  // b497：队列项只会被拒绝（确认 = sessionExpired / 取消 = reloginCanceled），
  // 旧 `resolve` 分支的所有调用点都传 rejectAll=true，实际不可达；删掉它，
  // 让"队列只收场一次"成为类型事实，而不是靠调用约定。
  reject: (e: unknown) => void
  traceId: string | undefined
  // 60s 兜底定时器：正常 flush / 超时自身 / 测试复位都必须清掉，
  // 否则模块级队列会留下 60s 的闭包与 timer 句柄（页面切走后仍占内存）。
  timer?: ReturnType<typeof setTimeout>
}
let pending401Queue: Pending401[] = []
// b499：兜底定时器的存活计数，只用于测试可观测性；正常 flush / 超时 / 复位都必须归零。
let pending401TimerCount = 0

function clear401Timer(item: Pending401): void {
  if (item.timer === undefined) return
  clearTimeout(item.timer)
  item.timer = undefined
  pending401TimerCount -= 1
}
// b186：对话框结果显式回传 'confirm' | 'cancel'，不再靠 promise 的 resolve/reject 猜——
// 旧实现 `.catch(()=>{})` 吞掉取消 ⇒ 返回的 promise 永不 reject ⇒ 调用方"取消"分支是死代码，
// 用户明确选择留在当前页却把队列请求以"会话已过期"(httpStatus=401) reject，语义相反。
type ReloginDecision = 'confirm' | 'cancel'
let reloginPromise: Promise<ReloginDecision> | null = null
// b618：当前 401 对话框流程的身份与阶段。会话被其它出口（跨页签 session-ended /
// WS 强制下线 / 超时登出 / 手动登出）结束时，旧对话框必须立即作废；迟到才落定的
// 确认不得再对已经切换的新会话执行 logOut/goLogin，旧 finally 也不得清掉新流程状态。
type ReloginFlow = { active: boolean; logoutInFlight: boolean }
let activeReloginFlow: ReloginFlow | null = null

/**
 * b251：标记"重新登录流程内部发出的请求"（当前只有 /logout）。
 *
 * 为什么必须单独识别：用户确认重登录后 `triggerReloginDialog` 在 `await logout()` 期间
 * `reloginPromise` 仍非 null（finally 尚未执行）。此时 /logout 携带的**过期** Bearer 被
 * 后端 401 拒绝，若走通用 401 分支会因 `reloginPromise` 非空而 enqueue —— 但队列要等
 * `flush401Queue` 才收场，而 flush 又卡在同一个 `await logout()` 上 ⇒ 死锁到 60s 超时
 * 才跳登录页（端到端复现：确认后 3s 内 goLogin 未发生）。这类请求自身失败就该立刻收场，
 * 交回 `logOut()` 的 catch/finally 清理会话，绝不能进"等待用户决策"的队列。
 *
 * 判据取请求头上的显式布尔标记（单一事实源：login.ts 的 logout() 与这里共用同名键），
 * 不靠 URL 字符串匹配——避免后端改路径或加别名时静默漏判。
 */
export const RELOGIN_INTERNAL_HEADER = 'X-Relogin-Internal'
function isReloginInternalRequest(config: { headers?: Record<string, unknown> } | undefined): boolean {
  // axios 会把自定义 header 的布尔值字符化成 "true"（request 拦截器里原始值仍是 true），
  // 两种形态都要认，否则发出的请求反而判不出内部标记。
  const v = config?.headers?.[RELOGIN_INTERNAL_HEADER]
  return v === true || v === 'true'
}

function triggerReloginDialog(): Promise<ReloginDecision> {
  // 若已有进行中的对话框 Promise，直接复用（队列合并）
  if (reloginPromise) return reloginPromise
  isRelogin.show = true
  const flow: ReloginFlow = { active: true, logoutInFlight: false }
  activeReloginFlow = flow
  const promise = ElMessageBox.confirm(t('common.reloginConfirm'), t('common.tip'), {
    confirmButtonText: t('common.relogin'),
    cancelButtonText: t('common.cancel'),
    type: 'warning'
  })
    .then(async (): Promise<ReloginDecision> => {
      // b618：对话框还挂着时会话已被其它出口收场（跨页签/强制下线/超时）：旧对话框
      // 迟到落定的"确认"不得对当前（可能已是新账号的）会话再次执行登出与跳转。
      if (!flow.active) return 'cancel'
      // b124：登出动作由 user store 注册（见 utils/reloginHandler 的循环依赖说明）。
      // 未注册时直接去登录页——与 logOut 失败时的既有结局一致。
      const logout = getReloginHandler()
      if (!logout) {
        goLogin()
        return 'confirm'
      }
      flow.logoutInFlight = true
      try {
        await logout()
        // P1 修复: logOut 后应跳 /login 而非 /index，避免二次重定向
        goLogin()
      } catch {
        goLogin()
      } finally {
        flow.logoutInFlight = false
      }
      return 'confirm'
    })
    .catch((): ReloginDecision => {
      // b186：用户取消是显式结果，不再吞成 resolve——调用方据此把队列以 reloginCanceled 收场
      return 'cancel'
    })
    .then((decision): ReloginDecision => {
      // b497：401 队列的唯一收口点必须放在对话框生命周期内部，而不是 axios 拦截器的
      // `.then` 里。通知入口有三条——axios 拦截器、blobRequest 下载、分片上传
      // （后两者都走 `notifySessionExpired()`）。旧实现只有 axios 拦截器会 flush：
      // 若对话框由下载/分片先触发，随后入队的 axios 401 没有任何时机被收场，只能等
      // 60s 兜底超时；而 `reloginPromise` 在 `.finally` 里先置空、外层 flush 尚未跑的
      // 微任务窗口里，新 401 还会再弹一次对话框。这里把"决策 → 清队列 → 释放状态"
      // 收成一个连续动作，三条入口共用同一结局。
      // b618：会话结束的收口（resetSessionRequestState）已按"会话过期"清过队列并作废
      // 本流程；迟到的旧决策不得再清一遍（那会误伤新会话刚入队的 401）。
      if (flow.active) flush401Queue(queueRejectionFor(decision))
      return decision
    })
    .finally(() => {
      // b618：只清理属于本流程的模块级状态；新会话/新流程可能已建立。
      if (activeReloginFlow === flow) activeReloginFlow = null
      if (reloginPromise === promise) {
        isRelogin.show = false
        reloginPromise = null
      }
    })
  reloginPromise = promise
  return reloginPromise
}

/**
 * 直连通道（`utils/blobRequest` 的下载/导出）的 401 也走同一条会话失效链路（b138）。
 *
 * 复用同一个对话框与并发合并：用户停在管理页期间会话过期、点"导出"时，看到的是
 * "是否重新登录"而不是一句笼统的"导出失败"（此前那条裸 `fetch` 连 401 都不识别，
 * 用户只能反复点击直到别的请求把他踢出去）。
 */
export function notifySessionExpired(): Promise<void> {
  // b618：会话已收场（跨页签 session-ended / WS 强退或到期 / 手动登出后的过渡期）
  // 时全局闸为 true 且没有流程在跑，直连通道的迟到 401 不得再弹一个对话框盖住
  // 登出提示或登录页；直接按"已收场"返回，调用方仍拿到自己的 401 失败结局。
  if (!reloginPromise && isRelogin.show) return Promise.resolve()
  // b186：显式把对话框决策映射回 void——公开契约仍是 Promise<void>（blobRequest / 下载
  // 通道的调用方只 await 不读结果，两个 mock 也都是 mockResolvedValue(undefined)），
  // 不能因为内部改成回传决策就把签名泄露出去。
  // b497：这里只需等待同一份对话框；队列的 flush 已在 triggerReloginDialog 内部完成，
  // 所以下载/分片先触发对话框时，并发入队的 axios 401 也会被同一次决策收场。
  return triggerReloginDialog().then(() => undefined)
}

/**
 * 「会话已过期」类拒绝的统一载体（批八十六）。
 *
 * 为什么不能直接 `new Error(msg)`：拦截器把 401 重写成 i18n 文案是**必要的**——组件层只读
 * `err.message`（login/lock 靠它显示"密码错误"而不是 axios 原文 "Request failed with status
 * code 401"），代价是 `err.response` 整条链断了。而路由守卫 `src/permission.ts` 判"该登出"用的
 * 恰恰是 `err.response.status`，于是它那条 `if (httpStatus === 401) → logOut()` 从来没有生效路径。
 * 实测（b86 诊断，令牌失效后冷加载 /index）：落到 /500 服务器错误页、旧 cookie 原样残留、
 * WS 用死令牌反复重连——用户看到"服务器出错"，而真问题是"你没登录"。
 * 状态码在这里补回来，守卫按它自己的注释执行；`reloginCanceled`（用户主动取消）**不打标记**，
 * 那条不是"会话失效"这一族，守卫继续按未知错误处理。
 */
function sessionExpiredError(message: string): Error & { httpStatus?: number } {
  const err = new Error(message) as Error & { httpStatus?: number }
  err.httpStatus = 401
  return err
}

/** U19 优化：将一个 401 请求加入等待队列，返回挂起 Promise */
function enqueue401Request(traceId: string | undefined): Promise<void> {
  return new Promise((_resolve, reject) => {
    const item: Pending401 = { reject, traceId }
    pending401Queue.push(item)
    // P1 修复：队列挂起超时兜底（60s）。若"重新登录"对话框弹出后用户既不确认也不取消
    // （或切换标签页导致对话框未处理），排队的请求将永久 pending，页面 loading 卡死。
    // 超时后自动将本请求移出队列并 reject，释放调用方。
    item.timer = setTimeout(() => {
      clear401Timer(item)
      const idx = pending401Queue.indexOf(item)
      if (idx >= 0) {
        pending401Queue.splice(idx, 1)
        // b186：超时出口同样挂回本项 traceId（每个失败出口都带 ID）
        reject(attachTraceId(sessionExpiredError(t('common.sessionExpired')), item.traceId))
      }
    }, 60 * 1000)
    pending401TimerCount += 1
  })
}

/**
 * b186：把对话框决策编译成"按项新建拒绝错误"的工厂。
 *
 * 为什么必须是工厂而不是一个共享 Error：attachTraceId 是**原地改写**（`err.traceId = id`），
 * 若把同一个 error 传给队列每一项，并发 401（各自 traceId 不同）最终都会读到**最后一项**
 * 的 traceId——半成品那版正是如此，只是当时测试给两项喂了同一个 TRACE 才没暴露。
 * 每项独立 new 一个错误，traceId 才真正一一对应。
 */
function queueRejectionFor(decision: ReloginDecision): (traceId: string | undefined) => Error {
  return (traceId) => {
    const base =
      decision === 'confirm' ? sessionExpiredError(t('common.sessionExpired')) : new Error(t('common.reloginCanceled'))
    return attachTraceId(base, traceId)
  }
}

/** U19 优化：清空 401 等待队列，按结果统一拒绝（错误逐项构造，traceId 不串项） */
function flush401Queue(makeError: (traceId: string | undefined) => Error): void {
  const queue = pending401Queue
  pending401Queue = []
  queue.forEach((item) => {
    clear401Timer(item)
    // b186：按项挂回各自 traceId（见 queueRejectionFor 的共享对象说明）。
    item.reject(makeError(item.traceId))
  })
}

// 生成请求唯一 ID，用于前后端日志追踪（P0-66）
function generateRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // ignore
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

/**
 * 传输层失败分族（b151 #22）。
 *
 * 立的案：改造前这一段读的是**显示文本**——
 * `message == 'Network Error'` / `message.includes('timeout')` /
 * `message.includes('Request failed with status code')` 决定翻译，而 `canRetry` 又判
 * "翻译后的那句话是不是 `t('common.backendConnectionError')`"。三件事因此耦合在文案上：
 * 1. axios 的 fetch 适配器给的是 `'Network ' + e.message`（如 `Network Failed to fetch`），
 *    旧的字面相等**结构性打不中** ⇒ 屏幕上留下整句英文原文，且重试通道一起消失；
 * 2. 调用方可设 `timeoutErrorMessage`（axios 允许）⇒ 文案里没有 "timeout" ⇒ 既不翻译也不给重试；
 * 3. 改文案 = 改判定，而"这次失败能不能重来"与界面用什么词无关（AGENTS ㉘/㉓：判定要读事实）。
 *
 * 现在只读 `error.code` 与"有没有 response/status"这些事实，文案匹配降级为**兜底**
 * （旧 axios 与自定义错误仍能走通），并由 `classifyTransportFailure` 给纯函数出口，
 * 于是这族判定可以被单测逐条证伪，而不是只能靠拼一条 toast 文本反推。
 */
export type TransportFailureKind = 'network' | 'timeout' | 'statusText'

export function classifyTransportFailure(error: {
  code?: string
  message?: string
  response?: { status?: number }
}): TransportFailureKind | undefined {
  const text = typeof error.message === 'string' ? error.message : ''
  const code = error.code
  // 超时：XHR 适配器默认发 `ECONNABORTED`（`transitional.clarifyTimeoutError` 打开才是 `ETIMEDOUT`），
  // node http 适配器同样发 `ECONNABORTED`（并带 `errno: 'ETIMEDOUT'`）⇒ 两个都认。
  if (code === AxiosError.ECONNABORTED || code === AxiosError.ETIMEDOUT || text.includes('timeout')) return 'timeout'
  // 网络不可达：`ERR_NETWORK` 是事实，`'Network Error'` 只是它最常见的那副文本。
  if (code === AxiosError.ERR_NETWORK || text === 'Network Error') return 'network'
  if (typeof error.response?.status === 'number' && text.includes('Request failed with status code')) {
    return 'statusText'
  }
  return undefined
}

/**
 * b432：深翻页钳制的**前端消费点**。
 *
 * 后端 `offset_of` 把页码钳到 `MAX_PAGE_NUM`（1000）以限制 OFFSET 扫描代价，钳制本身
 * 是刻意的（返回边界页而非空集），但真机上 `pageNum=1000/2000/999999` 三个请求返回的
 * 行**逐字相同**、响应里没有任何信号——前端 `el-pagination` 仍按 `total` 显示 3093 页，
 * 界面写"第 3093 页"、表格是第 1000 页的数据。做数据核对的人会据此得出错误结论。
 *
 * 后端现在回 `x-page-num-clamped: <实际页码>`（与既有 `x-export-truncated` 同范式：
 * 不扩主契约、只在偶发事件上开侧道）。本函数做两件事：
 * 1. 首次遇到时提示一次（**每会话一次**：连续翻页会连着触发，逐次弹窗等于刷屏）；
 * 2. 把实际页码挂到响应对象上（`__pageNumClamped`），让 `useCrudTable` 能把
 *    分页器的当前页纠正到真实页——只提示不纠正的话，用户下一次"下一页"又会撞同一个墙。
 */
let pageNumClampNotified = false

/**
 * 钳制事件的订阅者（`Pagination` 组件用）。
 *
 * 为什么需要它：`useCrudTable` 能从响应对象上读到 `__pageNumClamped` 自己纠正，
 * 但全仓还有一批**手写分页**的页面（`monitor/operlog`、`system/dataRule` 等）自己管
 * `page` 这个 ref，拦截器碰不到它。`Pagination` 是全局注册组件（50 个页面在用），
 * 在那里订阅一次就能覆盖两条路径，且**只改页码不重发**——本次响应本来就是边界页的
 * 数据，纠正后三者自洽；重发只会拿到同一份内容。
 */
const pageNumClampListeners = new Set<(clamped: number) => void>()

/** 订阅"页码被钳"事件，返回取消函数。 */
export function onPageNumClamped(cb: (clamped: number) => void): () => void {
  pageNumClampListeners.add(cb)
  return () => {
    pageNumClampListeners.delete(cb)
  }
}

/** 供单测复位（生产调用方不需要）。 */
export function resetPageNumClampNoticeForTest(): void {
  pageNumClampNotified = false
  pageNumClampListeners.clear()
}

function attachPageNumClampNotice(headers: Record<string, unknown> | undefined, data: unknown): void {
  const raw = headers?.['x-page-num-clamped']
  // 后端只在确实钳制时设置，且值恒为正整数（`MAX_PAGE_NUM` 的十进制串）。
  const clamped = typeof raw === 'string' ? Number(raw) : NaN
  if (!Number.isFinite(clamped) || clamped <= 0) return
  if (data && typeof data === 'object') {
    ;(data as { __pageNumClamped?: number }).__pageNumClamped = clamped
  }
  // 广播给分页器（手写分页的页面靠这条把页码纠回真实页）
  for (const cb of pageNumClampListeners) {
    try {
      cb(clamped)
    } catch {
      // 订阅方自身的异常不得吃掉提示与后续请求
    }
  }
  if (!pageNumClampNotified) {
    pageNumClampNotified = true
    ElMessage.warning(t('common.pageNumClamped', { max: clamped }))
  }
}

/**
 * b482：**每页条数**钳制的消费点（与上面的页码钳制同族、同一范式）。
 *
 * 后端 `PageDomain::limit()` 把 `pageSize` 钳到 `MAX_PAGE_SIZE`（100）。此前这次替换
 * 完全静默：请求 `pageSize=1000` 拿到 `rows.length === 100`、`total` 不变，响应里
 * 没有任何信号，分页器仍显示"每页 1000 条"。用户按"我选了 1000 条"估算自己看到的
 * 数据覆盖面（例如核对"这批 300 条都在不在"），实际只拿到了前 100 条。
 *
 * 信号由**真正执行钳制的代码**上报（`common::page` 的 task-local 记录），中间件只负责
 * 把它写成响应头 `x-page-size-clamped: <实际条数>`——中间件不去猜阈值，故对
 * `page_args_capped(..., 200)` 这类自有上限的端点不会误报。
 *
 * 与页码侧一致做两件事：每会话提示一次；把实际条数挂到响应对象上供 `useCrudTable` 纠正。
 */
let pageSizeClampNotified = false

const pageSizeClampListeners = new Set<(clamped: number, requested?: number) => void>()

/** 订阅"每页条数被钳"事件，返回取消函数（`Pagination` 组件用，覆盖手写分页的页面）。 */
export function onPageSizeClamped(cb: (clamped: number, requested?: number) => void): () => void {
  pageSizeClampListeners.add(cb)
  return () => {
    pageSizeClampListeners.delete(cb)
  }
}

/** 供单测复位（生产调用方不需要）。 */
export function resetPageSizeClampNoticeForTest(): void {
  pageSizeClampNotified = false
  pageSizeClampListeners.clear()
}

function attachPageSizeClampNotice(headers: Record<string, unknown> | undefined, data: unknown): void {
  const raw = headers?.['x-page-size-clamped']
  const clamped = typeof raw === 'string' ? Number(raw) : NaN
  if (!Number.isFinite(clamped) || clamped <= 0) return
  // b484：请求值用于确认"这条钳制信号属于哪个分页器"。旧版后端没有这个头时保持
  // undefined，订阅方只能按自己的保守策略处理；新后端总是成对下发。
  const rawRequested = headers?.['x-page-size-requested']
  const parsedRequested = typeof rawRequested === 'string' ? Number(rawRequested) : NaN
  const requested = Number.isFinite(parsedRequested) && parsedRequested > clamped ? parsedRequested : undefined
  if (data && typeof data === 'object') {
    ;(data as { __pageSizeClamped?: number }).__pageSizeClamped = clamped
    if (requested !== undefined) {
      ;(data as { __pageSizeRequested?: number }).__pageSizeRequested = requested
    }
  }
  for (const cb of pageSizeClampListeners) {
    try {
      cb(clamped, requested)
    } catch {
      // 订阅方自身的异常不得吃掉提示与后续请求
    }
  }
  if (!pageSizeClampNotified) {
    pageSizeClampNotified = true
    ElMessage.warning(t('common.pageSizeClamped', { max: clamped }))
  }
}

/**
 * b618：会话边界（`user.clearLocalSession`）统一收口请求层模块级状态。
 *
 * 旧实现里 401 对话框/排队请求只由对话框自己的决策链收场：跨页签 `session-ended`、
 * WS `forceLogout`/`sessionExpired`、超时登出等路径清掉会话后，旧对话框仍盖在页面上，
 * 排队等待的请求只能挂到 60s 兜底超时；旧对话框迟到确认还会对已经切换的新会话再执行
 * 一次 logOut/goLogin。分页钳制提示的 "每会话一次" 标志也从未在会话边界复位——SPA
 * 切换账号后第二个账号永远不再收到钳制提示。
 *
 * 这里按会话结束语义收口：作废旧对话框流程、关闭仍在显示的对话框（用户确认触发的
 * 登出阶段它已关闭，跳过全局 close 以免误关其它弹窗）、排队 401 统一按"会话已过期"
 * 拒绝并清掉兜底定时器、置会话结束闸防止过渡期迟到 401 再弹框、复位两条每会话提示。
 */
export function resetSessionRequestState(): void {
  const flow = activeReloginFlow
  const hadDialog = reloginPromise !== null || flow !== null
  if (flow) flow.active = false
  activeReloginFlow = null
  reloginPromise = null
  flush401Queue(queueRejectionFor('confirm'))
  // 与 sessionExpiry b101 同一口径：会话结束后到下一次登录建权完成前，任何 401 都
  // 直接按会话过期拒绝；permission.ts 的新会话 bootstrap 收尾处会把它复位为 false。
  isRelogin.show = true
  if (hadDialog && !(flow && flow.logoutInFlight)) {
    try {
      ElMessageBox.close()
    } catch {
      // 对话框已自行关闭或运行环境无实例：收口其余状态即可，不得让登出清理链中断
    }
  }
  pageNumClampNotified = false
  pageSizeClampNotified = false
  // b620：防重复提交账本存在 sessionStorage 的 `sessionObj`，既不分账号也不随登出清理：
  // 同一标签页里账号 A 刚提交的 POST/PUT 若在 interval 内被账号 B 提交同 URL 同载荷，
  // 会被当成"重复提交"在出网前拒绝。会话边界必须把它一并清掉。
  cache.session.remove('sessionObj')
}

// 创建axios实例
const service = axios.create({
  // axios中请求配置有baseURL选项，表示请求URL公共部分
  baseURL: import.meta.env.VITE_APP_BASE_API,
  // 超时：普通控制请求 30s；上传载荷在拦截器里按形状改走 UPLOAD_TIMEOUT（b401，
  // XHR timeout 覆盖整个上传耗时，30s 对慢网 8MB 必然中途 abort）
  timeout: CONTROL_REQUEST_TIMEOUT
})
// L4: 设置 Content-Type 在 service 实例上，而非全局 axios.defaults，避免污染其他 axios 实例
service.defaults.headers['Content-Type'] = 'application/json;charset=utf-8'

/** 上传载荷判定：FormData 与 Blob/File 都要求「头缺省」，浏览器才会自行生成带 boundary 的头 */
function isUploadPayload(data: unknown): boolean {
  if (typeof FormData !== 'undefined' && data instanceof FormData) return true
  return typeof Blob !== 'undefined' && data instanceof Blob
}

/**
 * b516：请求级进度条 token 登记表。
 *
 * 旧实现 request 拦截器只对非 GET start，response 成功/失败却对所有请求无条件 done
 * ⇒ GET 响应（页面里最密集的请求）会提前消耗慢写请求或路由切换的 pending 名额；
 * 且 done 只按队列头 shift，超时/取消的请求晚到会把别人的条目也吃掉。
 * 这里用 WeakMap 把 axios 的同一次 config 对象绑定到 startProgress 返回的 token：
 * 只有真正 start 过的请求才在响应/失败/取消时按自身 token 归还，GET 与重复提交拦截
 * （未发出）完全不动进度条。
 */
const progressTokenByConfig = new WeakMap<object, number>()
/** 保险时限在请求自身 timeout 之外留出的余量（30s 控制请求 → 35s，与旧默认一致） */
const PROGRESS_SAFETY_GRACE_MS = 5000

function progressSafetyTimeoutFor(timeoutMs: number | undefined): number | undefined {
  return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs + PROGRESS_SAFETY_GRACE_MS
    : undefined
}

function beginRequestProgress(config: InternalAxiosRequestConfig): void {
  // TierA-1: 顶部进度条 - 仅对非 GET 请求显示，避免大量 GET 查询导致进度条频繁闪动
  // 路由切换已通过 permission.ts 的 startProgress 覆盖页面加载场景
  if (!config.method || config.method.toLowerCase() === 'get') return
  const token = startProgress(progressSafetyTimeoutFor(config.timeout))
  progressTokenByConfig.set(config, token)
}

function finishRequestProgress(config: object | undefined): void {
  if (!config) return
  const token = progressTokenByConfig.get(config)
  if (token === undefined) return
  progressTokenByConfig.delete(config)
  doneProgress(token)
}

// request拦截器
service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // b71：上传载荷必须移除 Content-Type——实例默认头是 application/json，而 axios 的
    // transformRequest 见「JSON 头 + FormData」会走 formDataToJSON 把 FormData 序列化成
    // JSON（文件字段整个丢失，后端 multipart 解析 400）；手动写 multipart/form-data 同样不行
    // （boundary 只有浏览器在头缺省时才补）。实证：文件页 UI 上传请求体只剩 {"file":{"uid":…}}。
    if (isUploadPayload(config.data)) {
      // b401：上传载荷的等待上限按**载荷形状**注入——XHR 的 timeout 覆盖「上传 + 服务端
      // 处理」全程，30s 的控制档对慢网 8MB 必然中途 abort（与下载族同一形态：传输时长
      // 由大小 × 上行带宽决定）。注入点选在这里是**单一构造点**：`uploadFile` /
      // `uploadAvatar` / `uploadViaRequest`（全部 `el-upload` 组件）今天 3 个 api 站点、
      // 明天新增第 4 个时逐点补 `timeout` 一定漏，按载荷注入则结构上不可能漏。
      // 显式覆盖保留：只有"未显式设置"（config.timeout 还是实例默认值）才改写，
      // 今天的显式调用点（blob 下载 / 长任务）载荷都不是 FormData，互不影响。
      if (config.timeout === CONTROL_REQUEST_TIMEOUT) {
        config.timeout = UPLOAD_TIMEOUT
      }
      // 置 false（而非 delete）：dispatchRequest 随后会对 post/put/patch 补
      // `application/x-www-form-urlencoded`，但 rewrite=false 的补值只在头缺省时生效；
      // 置 false 既不被覆盖，又会被 AxiosHeaders.toJSON 过滤 ⇒ 请求头不发出，交给浏览器。
      config.headers.setContentType(false)
    }
    // 是否需要设置 token
    const isToken = (config.headers || {}).isToken === false
    // 是否需要防止数据重复提交
    const isRepeatSubmit = (config.headers || {}).repeatSubmit === false
    // 间隔时间(ms)，小于此时间视为重复提交
    const interval = (config.headers || {}).interval || 1000
    if (getToken() && !isToken) {
      config.headers['Authorization'] = 'Bearer ' + getToken() // 让每个请求携带自定义token 请根据实际情况自行修改
    }
    // 注入 X-Request-Id 用于前后端日志关联（P0-66）
    if (!config.headers['X-Request-Id']) {
      config.headers['X-Request-Id'] = generateRequestId()
    }
    // 注入 Accept-Language 用于后端按用户语言返回消息（T-06）
    // 与 i18n 的 localStorage('language') 保持一致；未设置时回退浏览器默认值
    if (!config.headers['Accept-Language']) {
      config.headers['Accept-Language'] = getLanguage()
    }
    // b171：「边操作边录制」——采集开关打开时给会被服务端采集的写请求补 X-Record-Into。
    // 判定（方法 + 排除前缀）与后端 decide_capture 同源，见 opRecordingCapture 模块文档。
    maybeInjectCaptureHeader(config)
    // get请求映射params参数
    if (config.method === 'get' && config.params) {
      let url = config.url + '?' + transParams(config.params as Record<string, unknown>)
      url = url.slice(0, -1)
      config.params = {}
      config.url = url
    }
    // b334：FormData/Blob 上传不走重复提交闸。判据按 `(url, JSON.stringify(data), 1s)` 去重，
    // 而 JSON.stringify(FormData) 恒为 '{}' ⇒ 同 URL 1s 内的两个**不同文件**互判重复提交，
    // 第二个请求在出网前就被 reject（文件页 multiple 并发上传只成功第一个）。上传天然非幂等，
    // 不能按 URL 去重；分片链走裸 axios 早已豁免（b138），此处覆盖所有走 request 的 FormData。
    if (!isRepeatSubmit && !isUploadPayload(config.data) && (config.method === 'post' || config.method === 'put')) {
      const requestObj = {
        url: config.url,
        data: typeof config.data === 'object' ? JSON.stringify(config.data) : config.data,
        time: new Date().getTime()
      }
      const requestSize = new TextEncoder().encode(JSON.stringify(requestObj)).length // 请求数据大小
      const limitSize = 5 * 1024 * 1024 // 限制存放数据5M
      if (requestSize >= limitSize) {
        if (import.meta.env.DEV) console.warn(`[${config.url}]: ` + t('common.requestSizeExceeded'))
        beginRequestProgress(config)
        return config
      }
      const sessionObj = cache.session.getJSON('sessionObj') as
        { url?: string; data?: unknown; time?: number } | string | null
      if (!sessionObj || typeof sessionObj === 'string') {
        cache.session.setJSON('sessionObj', requestObj)
      } else {
        const s_url = sessionObj.url // 请求地址
        const s_data = sessionObj.data // 请求数据
        const s_time = sessionObj.time ?? 0 // 请求时间
        if (s_data === requestObj.data && requestObj.time - s_time < interval && s_url === requestObj.url) {
          const message = t('common.repeatSubmitWarning')
          if (import.meta.env.DEV) console.warn('[request]: ' + message)
          return Promise.reject(new Error(message))
        } else {
          cache.session.setJSON('sessionObj', requestObj)
        }
      }
    }
    beginRequestProgress(config)
    return config
  },
  (error: AxiosError) => {
    // b516：只归还本请求真正 start 过的 token；GET 或请求在发网前被重复提交闸拦下时
    // WeakMap 里没有登记，不得误消耗其它请求/路由切换的进度条目。
    finishRequestProgress(error?.config)
    // b495：取消不是失败。`AbortController.abort()` 在 axios 里是 `CanceledError`
    // （`code=ERR_CANCELED`），没有 response，`classifyTransportFailure` 也认不出来。
    // 不在这里直接收口的话，它会落到下方兜底的 `errorHub.report('error', ...)`，用户
    // 切页/关弹窗后反而看到一条"canceled"——与"用户主动取消"的意图相反。
    if (isRequestAborted(error)) {
      return Promise.reject(error)
    }
    // b71：请求错误诊断收敛为 DEV 提示——生产环境的用户可见反馈由拦截器 errorHub 统一弹错承担，
    // 避免生产控制台打印全部请求错误（与全仓 console.warn 的 DEV 守卫约定对齐）
    if (import.meta.env.DEV) {
      console.warn('[request error]', {
        url: error.config?.url,
        method: error.config?.method,
        status: error.response?.status,
        code: error.code,
        message: error.message
      })
    }
    return Promise.reject(error)
  }
)

// 响应拦截器
service.interceptors.response.use(
  (res: AxiosResponse) => {
    // b516: 按请求级 token 完成进度条（仅真正 start 过的非 GET 请求会登记）
    finishRequestProgress(res.config)
    // 未设置状态码则默认成功状态。
    // b533：2xx 响应体可能是 null / undefined / 原始标量（空 JSON、204 或代理兜底），
    // 直接读 `data.code` 会在成功分支抛 TypeError（拦截器把成功响应变成异常）。只有
    // 对象形态才承载 code/msg；其它形态按缺省 code=200 继续走 HTML 判据/原样返回。
    const data = (res.data !== null && typeof res.data === 'object' ? res.data : {}) as {
      code?: number
      msg?: string
    }
    const code = data.code || 200
    // 获取错误信息（b125：单一解析出口——已映射标准码用前端文案，未映射码用后端 msg）
    const msg = resolveApiErrorMessage(code, data.msg)
    // b171：采集开关的自动摘除（HTTP 200 + 业务码档）。录制被删/归档/越权/超限是
    // fail-loud 的录制链失败——继续带着失效开关只会让业务请求接连失败；判定在模块内，
    // 未装备时零成本直通，业务自身的 404/400 不会误摘。
    const captureStopped = maybeAutoDisarmCapture(code, msg)
    if (captureStopped) ElMessage.warning(t(captureStopReasonKey(captureStopped)))
    // b124：后端在每个失败响应体里带 `trace_id`、响应头里带 `X-Request-Id`（同值）。
    // 改造前全前端没有任何读取点 ⇒ 用户报障时运维无法定位是哪一条请求（"写了没接线"）。
    const traceId = pickTraceId(data, res.headers)
    // 二进制数据则直接返回。
    // b533：优先读适配器对象上的 responseType，但 `res.request` 并非所有适配器/桩都会给出
    // （axios fetch 适配器、自定义适配器可为 undefined），回落到本次请求配置的 responseType；
    // 两处都用可选读取，避免合法下载响应在拦截器里抛 TypeError。
    const responseType = res.request?.responseType ?? res.config?.responseType
    if (responseType === 'blob' || responseType === 'arraybuffer') {
      // P2/N5：导出截断标记侧道传递（拦截器丢弃了 headers，挂到 Blob 上供 download() 消费）
      const truncated = res.headers['x-export-truncated'] === 'true'
      const binary = res.data
      const attachable = binary !== null && typeof binary === 'object'
      if (truncated && attachable) {
        ;(binary as Blob & { _truncated?: boolean })._truncated = true
      }
      // b422：服务端下载名侧道传递。后端 `apply_download_headers` 写的
      // `download-filename` 是 percent-encoded 的**本地化**文件名（如「操作日志.xlsx」），
      // 而导出页此前自己拼 `operlog_<时间戳>.xlsx`——服务端精心构造的名字从未到达用户
      // （与 b365 后端单点接线同族的"写了没接线"，只是断在前端这一侧）。
      // 解码失败（非法 %XX）时不覆盖，让调用方的兜底名继续生效。
      const serverName = res.headers['download-filename']
      if (typeof serverName === 'string' && serverName && attachable) {
        try {
          ;(binary as Blob & { _filename?: string })._filename = decodeURIComponent(serverName)
        } catch {
          // 非法编码 ⇒ 保留调用方名字（不因为一个坏头把下载变成失败）
        }
      }
      return res.data
    }
    // b143：HTML 200 不得冒充成功。
    // 同源部署的服务端兜底（或网关/反代配置错误）可能把未匹配的 API 路径回成 index.html；
    // axios 把整段 HTML 当**字符串** data 交给下行，而 `data.code || 200` 恒为 200 ⇒
    // 调用方按"成功但空数据"渲染（`response.rows` 读出 undefined），失败被藏进成功形状里。
    // 判据刻意取窄：只认 content-type 含 text/html；blob/arraybuffer 已在上方分流，
    // 下载 HTML 文件的通道不受影响。
    if (String(res.headers['content-type'] ?? '').includes('text/html')) {
      const message = t('common.unexpectedResponse')
      errorHub.report('error', 'api', message, traceId)
      return Promise.reject(attachTraceId(new Error(message), traceId))
    }
    if (code === 401) {
      // b251：重登录流程内部的 /logout 撞 401 直接 reject，不入队、不弹对话框
      // （否则 await logout 与 flush401Queue 互等 ⇒ 死锁，见 isReloginInternalRequest 注释）
      if (isReloginInternalRequest(res.config)) {
        return Promise.reject(attachTraceId(sessionExpiredError(t('common.sessionExpired')), traceId))
      }
      // b625：锁屏页的 body.code=401 与下方 HTTP 401 分支同口径——只提示"登录已过期"并
      // 带 httpStatus=401 交给守卫链，**不得**弹重登录对话框（/lock 上弹框既与 HTTP 401
      // 分支行为不一致，也曾在锁屏覆盖层之下不可见/不可点）。错误口令走 400 分支不进这里。
      if (window.location.pathname === '/lock') {
        const suffix = traceId ? t('error.monitor.traceSuffix', { id: traceId }) : ''
        ElMessage({ message: t('common.loginExpired') + suffix, type: 'warning', duration: 5 * 1000 })
        return Promise.reject(attachTraceId(sessionExpiredError(t('common.loginExpired')), traceId))
      }
      // U19 优化：首个 401 触发对话框，后续并发 401 进入队列等待统一处理
      if (!isRelogin.show && !reloginPromise) {
        // b497：对话框自己负责 flush 队列；这里只需启动，不得再挂第二个收口点。
        void triggerReloginDialog()
      }
      if (reloginPromise) {
        // 队列等待：挂起当前请求，等对话框决策后由 flush401Queue 统一 reject（已按项挂 traceId）
        // 缓存本次 traceId 进队列项，避免过去"唯一挂 ID 的回调不可达"导致追踪号丢失。
        return enqueue401Request(traceId).then(
          () => Promise.reject(new Error(t('common.reloginCanceled'))),
          (e) => Promise.reject(e)
        )
      }
      // P1 修复: Promise.reject 用 Error 而非字符串，与同文件其他分支一致
      return Promise.reject(attachTraceId(sessionExpiredError(t('common.sessionExpired')), traceId))
    } else if (code === 400) {
      // API-005：请求参数错误，使用 warning 提示用户检查输入
      errorHub.report('warning', 'api', msg, traceId)
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else if (code === 403) {
      // API-006：权限不足，使用 warning 提示
      errorHub.report('warning', 'api', msg, traceId)
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else if (code === 500) {
      errorHub.report('error', 'api', msg, traceId)
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else if (code === 503) {
      // API-007：服务不可用（如 Redis 故障 fail-closed），使用 error 提示稍后重试
      errorHub.report('error', 'api', msg, traceId)
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else if (code === 601) {
      errorHub.report('warning', 'api', msg, traceId)
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else if (code === 1003) {
      // P0-4：TOTP 多因子登录（需要验证码 / 验证码错误 / 尝试过多）
      // 不弹通用错误提示，reject 携带业务码的 Error 供 login.vue 进入/停留在 TOTP 输入步骤
      const err = new Error(msg) as Error & { code?: number }
      err.code = 1003
      return Promise.reject(attachTraceId(err, traceId))
    } else if (code !== 200) {
      errorHub.report('error', 'api', msg, traceId)
      // P1 修复: Promise.reject 用 Error 而非字符串
      return Promise.reject(attachTraceId(new Error(msg), traceId))
    } else {
      // b432：深翻页钳制提示（后端 `x-page-num-clamped`）。放在成功分支而非函数开头：
      // 4xx/5xx 根本没走到分页查询，那条头也不会出现；在这里调用可保证"有头即有 200"。
      attachPageNumClampNotice(res.headers as Record<string, unknown>, res.data)
      attachPageSizeClampNotice(res.headers as Record<string, unknown>, res.data)
      return Promise.resolve(res.data)
    }
  },
  async (error: AxiosError) => {
    if (import.meta.env.DEV) console.warn('[response error]', error)
    // b516：错误响应/取消同样按本请求 token 归还进度条，不误伤并发请求
    finishRequestProgress(error?.config)
    // b495：取消不是失败（见请求拦截器同名分支的立案）。这里必须早于 401/403/400 等
    // 所有状态分支与最后的网络错误兜底：取消请求没有 response，任何一条都会把它
    // 误判成失败；`errorHub.report` 一响，用户切页后就会在别的页面看到红条。
    if (isRequestAborted(error)) return Promise.reject(error)
    // 处理 HTTP 状态码 401（与响应体 code=401 区分，P0-42）
    const httpStatus = error?.response?.status
    // 提取后端返回的具体错误信息（body.msg）
    const responseError = error as AxiosError<{ msg?: string; code?: number }>
    let backendMsg = responseError?.response?.data?.msg
    // P2-33：同时取出 body.code —— `restful` 档（HTTP 状态码约定）下业务失败会走真实状态码，
    // 此时 body.code 仍是权威业务码，不能被 HTTP 状态吞掉。
    let backendCode = responseError?.response?.data?.code
    // 导出族用 blob：错误体也是 Blob，直接读 data.msg 恒 undefined ⇒ 这里先解出 JSON 体。
    // 读不出（HTML/非 JSON）时保持原值，后续分支照常回落通用文案。
    const blobBody = await readBlobErrorBody(responseError?.response?.data)
    if (blobBody?.msg !== undefined) backendMsg = blobBody.msg
    if (blobBody?.code !== undefined) backendCode = blobBody.code
    // b171：采集开关的自动摘除（restful 档走真实 HTTP 状态码，业务码/HTTP 码都试）。
    // 与 success 路径同一份判定；两路只会有一路见到同一条失败。
    const captureStoppedErr = maybeAutoDisarmCapture(backendCode ?? httpStatus, backendMsg)
    if (captureStoppedErr) ElMessage.warning(t(captureStopReasonKey(captureStoppedErr)))
    // b124：错误响应的追踪号有三个来源，优先级 = 已解析的 JSON 体（含 blob 形态）> 原始响应体 > 响应头。
    // 头是后端 `AppError` 统一兜底发的，即使错误体不是 JSON（网关 HTML 页）也可能拿得到。
    const traceId = pickTraceId(blobBody ?? responseError?.response?.data, responseError?.response?.headers)
    const traceSuffix = traceId ? t('error.monitor.traceSuffix', { id: traceId }) : ''
    if (httpStatus === 401) {
      // b251：重登录流程内部的 /logout 撞 401 直接 reject，不入队（见上方同分支注释）
      if (isReloginInternalRequest(error.config)) {
        return Promise.reject(attachTraceId(sessionExpiredError(t('common.sessionExpired')), traceId))
      }
      // 登录页的 401 是认证失败（用户名/密码错误），显示具体错误信息而非"重新登录"对话框
      // （锁屏页 /lock 的 401 口径不同：见下方 b321/b625 注释，按会话失效收场）
      const path = window.location.pathname
      if (path === '/login') {
        const loginMsg = backendMsg || t('common.usernameOrPasswordError')
        ElMessage({ message: loginMsg + traceSuffix, type: 'error', duration: 5 * 1000 })
        // P0 修复：reject 带 backendMsg 的 Error，而非原始 axios error
        // 否则 lock.vue 的 err.message 会取到 "Request failed with status code 401"
        return Promise.reject(attachTraceId(new Error(loginMsg), traceId))
      }
      // 锁屏页 401：unlockscreen 需 Operator（登录态），401 恒 = 会话失效——
      // 错误口令走 HTTP 400 业务码分支（b625 起后端 unlock_screen 错误口令返回 400，
      // 与 handler 的 OpenAPI 声明 `400 密码错误`、TOTP 关闭二次验密同口径），不会进这里。
      // b321：不再以 getToken() 判定"token 过期 vs 密码错误"——强退后本地 token 仍残留
      // （forceLogout 帧丢失时），旧判定让用户拿正确密码永远解不开锁（死循环）。
      // 统一按会话失效收场：提示登录已过期并带 httpStatus=401 交给路由守卫链。
      if (path === '/lock') {
        ElMessage({ message: t('common.loginExpired') + traceSuffix, type: 'warning', duration: 5 * 1000 })
        return Promise.reject(attachTraceId(sessionExpiredError(t('common.loginExpired')), traceId))
      }
      // 其他页面的 401 是 token 过期，弹出"重新登录"对话框
      // U19 优化：首个 401 触发对话框，后续并发 401 进入队列等待统一处理
      if (!isRelogin.show && !reloginPromise) {
        // b497：同 response 成功分支——唯一 flush 点在 triggerReloginDialog 内部。
        void triggerReloginDialog()
      }
      if (reloginPromise) {
        // 队列等待：挂起当前请求，等对话框决策后由 flush401Queue 统一 reject（按项挂 traceId）
        return enqueue401Request(traceId).then(
          () => Promise.reject(new Error(t('common.reloginCanceled'))),
          (e) => Promise.reject(e)
        )
      }
      // P1 修复: Promise.reject 用 Error 而非字符串
      return Promise.reject(attachTraceId(sessionExpiredError(t('common.sessionExpired')), traceId))
    }
    // P2-33：`restful` 档下业务失败走真实 HTTP 状态码 ⇒ 错误拦截器也必须识别 body.code。
    // 尤其是 1003（TOTP 多因子：需验证码 / 验证码错误 / 尝试过多）——login.vue 依赖该业务码
    // 进入/停留在验证码步骤；若被当作普通 400 处理会丢失业务码，造成"后端改契约、前端不认"的断链。
    if (backendCode === 1003) {
      const err = new Error(backendMsg || t('common.systemTip')) as Error & { code?: number }
      err.code = 1003
      return Promise.reject(attachTraceId(err, traceId))
    }
    // API-005~007：HTTP 层错误码差异化提示
    if (httpStatus === 400) {
      // 显示后端返回的具体错误信息（如"验证码错误"），而非固定的"请求参数错误"
      const visible = backendMsg || t('common.requestParamError')
      errorHub.report('warning', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 403) {
      const visible = backendMsg || t('common.noPermission')
      errorHub.report('warning', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 409) {
      // b229 D3：409（冲突）此前没有专门分支，掉到 statusText 兜底 ⇒ 后端精心构造的
      // 可操作文案（如"该录制已有回放正在运行，请等N或查看结论"）被丢弃，用户只看到
      // "系统接口409异常 + 英文 axios 原文"。与 400/403 同构：优先展示后端 msg，
      // 缺失时回落 409 映射文案（"数据已存在/请勿重复操作"），都比通用 409 异常可操作。
      // b231 修正：原回落用的是 error 命名空间下的 409 键——i18n 里 409 只登记在
      // errorCode 命名空间，原写法那个键不存在 ⇒ 缺后端 msg 时渲染裸键（i18n-keys 守卫实测红）。
      // 改用单一解析出口：它与成功拦截器同源、后端 msg 优先、映射码兜底，杜绝手写键漂移。
      const visible = resolveApiErrorMessage(409, backendMsg)
      errorHub.report('warning', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 422) {
      // b231：restful 档下 422（请求体不可处理：extractor 反序列化失败 / 参数校验不过）
      // 走真实 HTTP 状态，此前无专门分支 ⇒ 掉 statusText 兜底，后端 msg 被吞成
      // "系统接口422异常 + axios 原文"。在 success 分支里 resolveApiErrorMessage 已登记 422
      // （"请求数据格式错误，请检查输入"），错误分支必须同源，否则同一码随部署档位两种文案。
      const visible = resolveApiErrorMessage(422, backendMsg)
      errorHub.report('warning', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 500) {
      // b231：与 503 同构。HTTP 层 500（边界层 AppError / 网关错误）此前无专门分支，
      // 掉 statusText 兜底丢后端 msg；映射码 500 已登记，统一走单一解析出口。
      const visible = resolveApiErrorMessage(500, backendMsg)
      errorHub.report('error', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 404) {
      // 端点不存在 / 能力位关闭（如 WebAuthn 关闭态端点表现"不存在"）：
      // 优先展示后端 msg（后端已做不泄漏存在性的统一文案），缺失时回落通用提示
      const visible = backendMsg || t('common.requestError', { code: '404' })
      errorHub.report('warning', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    if (httpStatus === 429) {
      // 登录频率限制（IP/用户失败次数超限）/ TOTP 与密码锁定，显示具体提示。
      // b83：`Retry-After` 是契约的一部分（AGENTS C.10 敏感操作独立限流 + 锁定态统一 429）。
      // 后端给的是键的**真实剩余 TTL**，这里只做解析并挂到 error 上供 UI 消费；
      // 解析不出来的形态一律当"没有提示"，绝不给界面一个猜出来的秒数
      // （与后端 `InferenceGate::retry_after_secs()` 冷启动不发头同一条口径）。
      const retryAfterSeconds = parseRetryAfterSeconds(error.response?.headers?.[RETRY_AFTER_HEADER])
      if (retryAfterSeconds !== undefined) {
        ;(error as AxiosError & { retryAfterSeconds?: number }).retryAfterSeconds = retryAfterSeconds
      }
      // b452：秒数必须**出现在用户看到的提示里**，不能只挂在 error 对象上。
      //
      // 立案：后端 `with_write_guard` / 限流器一直发 `Retry-After: N`（b452 起写闸也发了），
      // 而这里只把解析值挂到 error 供"UI 消费"——但**没有任何一处 UI 在消费它**：
      // `errorHub.report` 发的是 `backendMsg` 原文，`useRetryAfterLock` 只在登录/TOTP
      // 两个页面挂了。于是"稍后重试"仍是全站唯一可见的说法，用户不知道是 1 秒还是 30 秒。
      // 与 `blobRequest::failureText` 同一口径（那里早就拼进去了）：两处必须同样拼，
      // 否则同一状态在下载通道和普通通道给两种信息量。
      const visibleMsg = backendMsg || t('common.tooManyRequests')
      const withSeconds =
        retryAfterSeconds !== undefined
          ? `${visibleMsg}（${t('common.retryAfterSeconds', { seconds: retryAfterSeconds })}）`
          : visibleMsg
      errorHub.report('warning', 'api', withSeconds, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, withSeconds), traceId))
    }
    if (httpStatus === 503) {
      const visible = backendMsg || t('common.serviceUnavailable')
      errorHub.report('error', 'api', visible, traceId)
      return Promise.reject(attachTraceId(withVisibleMessage(error, visible), traceId))
    }
    // b151 #22：分族读事实（见 `classifyTransportFailure` 的立案说明），文案匹配只作兜底。
    // `canRetry` 现在判的是"这一族失败能不能重来"，不再判"翻译出来的句子长得对不对"。
    const transportKind = classifyTransportFailure(error)
    let { message } = error
    if (transportKind === 'network') {
      message = t('common.backendConnectionError')
    } else if (transportKind === 'timeout') {
      message = t('common.requestTimeout')
    } else if (transportKind === 'statusText') {
      // b231：此前这里无条件用通用文案，把后端 msg 吞掉——上面虽已覆盖 400/401/403/404/
      // 409/422/429/500/503，但 405/408/413/415/502/504 等仍落此兜底，后端精心构造的
      // msg（网关/反代给出的可操作提示）被 "系统接口NNN异常 + axios 原文" 顶掉。
      // 与所有专门分支同一优先级：后端 msg 优先，缺失才用通用文案。
      // 状态码仍取 `error.response.status` 这个事实，不用 `message.slice(-3)`。
      message = backendMsg || t('common.requestError', { code: String(httpStatus) })
    }
    // U4 优化：网络错误/超时提供重试按钮，避免用户只能刷新页面
    // 仅对 GET 请求提供重试，避免非幂等请求（POST/PUT/DELETE）重复提交导致数据重复
    const method = (error.config?.method || '').toLowerCase()
    const canRetry = (transportKind === 'network' || transportKind === 'timeout') && method === 'get'
    if (canRetry && error.config) {
      // 可重试的网络错误保留单条交互提示（含重试通道），其余并入聚合弹窗
      const retryConfig = error.config
      // b151 #22：这一族**只进面板、不再弹一条**（`record` 的既定用途就是"已有独立提示的场景复用"）。
      // 改造前它连 record 都没有 ⇒ 同一句"每一个失败出口都要进 errorHub"的纪律在这一支漏了一个出口：
      // 网络错误只活在那条 8 秒的 toast 里，前端问题面板与追踪号闭环都看不见它，
      // 运维收到的症状因此是"有时候接口没数据"，无从归因（b124 的失败可见面在监控面上的断面）。
      errorHub.record('error', 'api', message, traceId)
      // 整条消息体就是点击区：`onClick` 走 Element Plus 的**透传通道**（库里没声明但确实消费，
      // 三条取证写在 `src/types/element-plus-fallthrough.d.ts`）。
      // `customClass` 负责把"这块能点"说到脸上——文案写着「点击此处重试」却没有任何可点击的样子，
      // 用户只能靠读字运气发现（㊺"不可观测的成功"在观感面上的形态：这里连失败都不会被看见）。
      const handler = ElMessage({
        message: t('common.retryHint', { message: message + traceSuffix }),
        type: 'error',
        duration: 8000,
        customClass: 'cursor-pointer',
        onClick: () => {
          // 点击即收起：留着一条"可重试"的旧提示，人会以为上一次没生效而反复点
          handler.close()
          service(retryConfig).catch(() => {})
        }
      })
    } else {
      // 统一走聚合弹窗，避免同页面并发失败时弹出"一大串"提示
      errorHub.report('error', 'api', message, traceId)
    }
    // b475：兜底分支同样回写可见文案——此处 `message` 已被上面 transportKind 分支
    // 翻译/替换成用户可读的句子（网络错误/超时/状态码兜底），不回写则组件层仍读 axios 原文
    return Promise.reject(attachTraceId(withVisibleMessage(error, message), traceId))
  }
)

/**
 * 把**用户可见文案**回写到 axios 错误的 `message` 上，再原样 reject。
 *
 * 立案（b475）：上面各 HTTP 状态分支 reject 的是**原始 `error`**（保留 `response` /
 * `httpStatus` / `retryAfterSeconds` 等结构化字段给上层判定），但 `error.message` 仍是
 * axios 的 `"Request failed with status code 400"`。而组件层（手写 `err.message` 展示、
 * `useWidgetLoad` 的失败原因、各页 catch 里的提示）读的正是 `err.message`——于是界面上
 * 出现"后端 msg 已在聚合弹窗里说清楚，行内提示却是英文 axios 原文"的两套口径。
 * 回写只改 message 这一处文本，不让上层丢失任何结构化字段。
 */
function withVisibleMessage<T extends { message?: string }>(error: T, message: string): T {
  error.message = message
  return error
}

/**
 * 请求层拒绝的统一标记（批一百零三，判定谓词在 `utils/requestError.ts`）。
 *
 * 为什么需要：`AppMain` 用 `ErrorBoundary` 包住整棵页面树，任何**未被页面捕获**的异步拒绝
 * 都会触发它把整页卸载成"页面加载失败"。接口失败时这不是我们要的结果——
 * 用户该看到一张提示，页面和已填表单应该留着（b102 已逐页补过 catch，但那只是
 * "修一处不是修一类"：新增页面只要少写一个 try/catch 就复发）。
 *
 * 落法：拦截器是**唯一**知道"这个拒绝出自请求链"的地方，所以在响应拦截器之后追加一个
 * 只做标记的拦截器；`ErrorBoundary` 按标记把"接口失败"与"渲染错误"分开。刻意不改各
 * reject 站点的形状：`error.response` / `error.httpStatus` 等既有字段原样保留。
 */
service.interceptors.response.use(undefined, (error: unknown) => {
  markRequestLayerError(error)
  return Promise.reject(error)
})

// 通用下载方法
/**
 * 表单编码 + blob + 保存通道的通用下载。
 *
 * **返回值 `true` 只证明到"载荷有效且已交给浏览器保存通道"为止**（b112 口径：`a.click()`
 * 之后浏览器是否落盘、落到哪，页面无法观测），所以调用点只允许用它决定
 * "这句成功话能不能说 / 这个对话框该不该关"，不允许用它声称"文件已在磁盘上"。
 *
 * 为什么必须有这个返回值：改造前签名是 `Promise<void>`，而本函数**四条失败出口全部吞掉
 * 异常并 resolve**（HTTP 200 + JSON 错误体 / 0 字节载荷 / 保存通道返回 false / 请求层拒绝），
 * 于是调用点的 `.then(() => msgSuccess('导出成功'))` 在失败时照常执行——同一屏幕同时出现
 * "后端给出的失败原因"和"导出成功"；`views/monitor/operlog` 那句"失败时保留对话框以便重试"
 * 所依赖的 `.catch` **结构上永远走不到**（Promise 从不 reject），R12 那次修复其实是空转。
 * 现在结局进返回值、调用点按 `ok` 分流；失败提示仍由 `errorHub` 单通道给出
 * （b125 ⑤：同一次失败只许一条提示），所以调用点对 `false` 只做"收回成功话/不关对话框"，
 * **不得**再补一条通用"下载失败"。
 */
export function download(
  url: string,
  // `object` 而不是 `Record<string, unknown>`：TS 不给**接口**类型隐式索引签名，
  // 所以页面把自己声明的查询对象（`ConfigQueryParams extends PageDomain` 这类接口）交进来时
  // 会报"不可分配"——那不是页面的错，是这条形参类型表达不了"任何可枚举对象"这件事。
  // 序列化侧 `transParams` 只走 `Object.keys` + 逐值 `typeof` 分流，对索引签名没有要求；
  // 改成 `object` 仍然拒绝字符串/数字这类非对象载荷，约束没有放松。
  params: object,
  filename: string,
  config?: AxiosRequestConfig & {
    /**
     * 优先使用服务端 `download-filename` 头里的名字（b422）。
     *
     * 只有"调用方并没有指定名字、只是临时拼了个兜底名"时才该打开：导出页用
     * `operlog_<时间戳>.xlsx` 兜底，而服务端给的是本地化名（「操作日志.xlsx」）——
     * 打开后前端把服务端名当保存名，工作簿名与文件名才对得上。
     * 页面**显式**覆写文件名时不得打开（`handleExport('x.xlsx')` 的契约必须保住）。
     */
    preferServerName?: boolean
  }
): Promise<boolean> {
  // 自定义键不转发给 axios（它会把未知键当配置项留着，虽无副作用但会让日志噪声变大）
  const { preferServerName = false, ...axiosConfig } = config ?? {}
  // 使用局部 loading 实例，避免并发下载时模块级变量互相覆盖导致 loading 卡死
  let loadingInstance: ReturnType<typeof ElLoading.service> | undefined
  let request: Promise<Blob>
  try {
    // responseType:'blob' 时，响应拦截器返回 res.data（Blob），故断言为 Promise<Blob>
    loadingInstance = ElLoading.service({ text: t('common.downloading'), background: 'rgba(0, 0, 0, 0.7)' })
    request = service.post(url, params, {
      transformRequest: [
        (params: unknown) => {
          return transParams(params as Record<string, unknown>)
        }
      ],
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      responseType: 'blob',
      // b99：导出 / 模板下载同属"生成需要时间 + 传输需要时间"，全局 30s 会在
      // 大导出上 abort（服务端 export 闸只有并发上限、没有 30s 上限）。
      timeout: FILE_DOWNLOAD_TIMEOUT,
      ...axiosConfig
    }) as Promise<Blob>
  } catch (err) {
    // b513：loading 构造或 service.post 在进入 Promise 链前同步抛错（如请求配置/转换器
    // 构造异常）时，旧实现不会关闭 loading，也不会给出失败结局——遮罩永久残留且调用点
    // 拿不到 false。这里保证 download() 结构上永远返回 Promise<boolean>。
    if (import.meta.env.DEV) console.error('[download]', (err as { message?: string })?.message || err)
    errorHub.report('error', 'download', t('common.downloadError'))
    loadingInstance?.close()
    return Promise.resolve(false)
  }
  const activeLoading = loadingInstance
  if (!activeLoading) return Promise.resolve(false)
  return request
    .then(async (data: Blob): Promise<boolean> => {
      // 结局只有两种：保存通道认账（true）／其余一切出口（false）。
      // 失败一律已在下方各分支报给 errorHub，调用点不再重复报。
      let saved = false
      const isBlob = blobValidate(data)
      if (isBlob) {
        // b533：新 Blob 必须继承原响应的 MIME（`new Blob([data])` 会清空 type）。
        // 类型丢失后浏览器/插件只能按扩展名猜，且与 blobRequest 通道（保留原 Blob）不一致。
        const blob = new Blob([data], { type: data.type })
        // b422：服务端名优先（仅当调用方明确允许）——见 `preferServerName` 的注释
        const serverName = (data as Blob & { _filename?: string })._filename
        const saveAsName = preferServerName && serverName ? serverName : filename
        // 保存失败必须可见（空载荷/通道抛错）；成功分支**不弹**"下载成功"——
        // 浏览器是否落盘页面无法观测，那会是一次假成功（见 utils/saveBlob 模块文档）
        saved = saveBlob(blob, saveAsName)
        if (!saved) {
          errorHub.report('error', 'download', t('common.downloadError'))
        } else if ((data as Blob & { _truncated?: boolean })._truncated) {
          // P2/N5：消费导出截断标记（行数触及 EXPORT_MAX_ROWS 上限）
          ElMessage.warning(t('common.exportTruncated'))
        }
      } else {
        // P1 修复: JSON.parse 失败时不应抛错中断下载流程，与 cache.getJSON 同类问题
        try {
          const resText = await data.text()
          const rspObj = JSON.parse(resText) as { code?: unknown; msg?: unknown; trace_id?: unknown }
          // b125：与主通道同一解析出口（后端 msg 优先，映射码兜底）
          const errMsg = resolveApiErrorMessage(rspObj.code, rspObj.msg)
          // b124：下载通道 HTTP 200 + JSON 错误体同样带 trace_id（导出族 blob 侧道）
          errorHub.report('error', 'download', errMsg, normalizeTraceId(rspObj.trace_id))
        } catch (e) {
          if (import.meta.env.DEV) console.error('[download] Failed to parse error response:', e)
          errorHub.report('error', 'download', t('common.downloadError'))
        }
      }
      activeLoading.close()
      return saved
    })
    .catch((r: unknown): boolean => {
      if (import.meta.env.DEV) console.error('[download]', (r as { message?: string })?.message || r)
      // b125：请求层失败已由响应拦截器按 HTTP/业务码解析成可读文案并上报（source='api'，
      // 带 traceId）。这里再报一条"下载失败"只会让同一次失败出现两条不同措辞的提示
      // （errorHub 按 source+message 去重，跨 source 不去重）。只有**非请求层**异常
      // （成功处理器内部的意外，如 saveBlob 抛错）才由下载通道补一条。
      if (!isRequestLayerError(r)) {
        errorHub.report('error', 'download', t('common.downloadError'))
      }
      activeLoading.close()
      // 拒绝同样折算成"没成"：调用点据此收回成功话 / 不关对话框。刻意不再 reject
      // ——未捕获的拒绝会被 ErrorBoundary 接管而卸载整页（b103/b110 那条），
      // 而下载失败的正确结局是"提示 + 页面留在原处"。
      return false
    })
}

/**
 * 仅供单测的可观测/复位点：401 并发队列是模块级可变状态，测试必须能确定性地等到
 * "N 个请求都已入队"再释放对话框，否则 release() 会早于异步拦截器的入队发生，
 * 触发二次对话框而非被测路径（b186 半成品两例超时的根因）。生产路径零调用。
 */
export const __testables = {
  pending401Count: (): number => pending401Queue.length,
  /** b499：正常 flush / 超时 / 复位后必须为 0，避免 60s 闭包与 timer 句柄泄漏 */
  pending401TimerCount: (): number => pending401TimerCount,
  resetReloginState: (): void => {
    pending401Queue.forEach((item) => clear401Timer(item))
    pending401Queue = []
    // 计数只服务测试；兜底归零，避免某次异常路径把观测值永久留成非 0
    pending401TimerCount = 0
    reloginPromise = null
    activeReloginFlow = null
    isRelogin.show = false
  },
  /** b484：驱动两条分页钳制侧道头，验证 `Pagination` / `useCrudTable` 的消费口径。 */
  attachPageNumClampNotice,
  attachPageSizeClampNotice
}

export default service

// M3: HMR 热更新时清理 401 等待队列，避免模块级 pending401Queue 跨实例残留导致挂起请求泄漏
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    if (activeReloginFlow) activeReloginFlow.active = false
    activeReloginFlow = null
    reloginPromise = null
    flush401Queue(() => new Error('HMR'))
  })
}
