/**
 * TierA-1: 顶部进度条管理器
 *
 * 设计说明：
 * - 使用并发 pending 记账管理请求/路由切换，避免提前 done() 导致进度条闪烁
 * - 路由切换 beforeEach + axios 请求都会 startProgress()，路由切换 afterEach + axios 响应都会 doneProgress()
 * - 仅当所有 pending 都结束时才真正调用 NProgress.done()
 * - 防御性编程：超时保险（默认 35s 后强制 done），避免任何漏调 done 导致进度条卡死
 *
 * 使用场景：
 *   - 路由守卫（permission.ts）：beforeEach startProgress()，afterEach doneProgress()
 *   - axios 请求（request.ts）：仅对真正发出的非 GET 请求 startProgress()，
 *     响应/失败/取消时按同一 token 归还，绝不误消耗其它请求的 pending 名额
 */
import NProgress from 'nprogress'

NProgress.configure({ showSpinner: false, trickleSpeed: 200 })

/** 默认保险时限（毫秒）：须大于控制请求的 30s 超时（见 utils/timeouts.ts） */
const DEFAULT_PROGRESS_SAFETY_TIMEOUT_MS = 35000

/**
 * b511：每个 start 各自登记到期时刻，而不是只给第一发排一个全局保险。
 *
 * 旧实现只在 `counter === 1` 时设定时器；首请求 35s 到点时把 `counter` 整个清零，
 * 哪怕其中混着 20s 前才发出的第二个请求——进度条会在仍在途的请求中途消失，
 * 而第二发 done 到达时又对着 `counter=0` 调一次 done。
 *
 * b516：升级为按 token 记账。
 *
 * - 调用方需成对使用 `const token = startProgress(...)` / `doneProgress(token)`；
 *   请求层对非 GET 请求携带 token，GET 请求既不 start 也不 done（旧实现所有响应都
 *   无条件 done，GET 响应会提前消耗慢写请求/路由切换的进度名额）。
 * - 上传/长任务超时远大于默认 35s（UPLOAD_TIMEOUT / LONG_TASK_TIMEOUT 为 390s~600s），
 *   请求层把自身 timeout 换算成保险时限传给 startProgress；否则任务仍在正常进行，
 *   35s 保险却先到期并撤掉进度条。
 * - token 对应的条目已因保险到期被清理后，迟到的 doneProgress(token) 是显式 no-op，
 *   不会误删其它仍在途请求的条目（旧实现按队列头部 shift，会吃掉别人的名额）。
 * - 无 token 的 doneProgress() 保留兼容语义（路由守卫/旧调用点）：消耗最早登记的
 *   一条 pending；队列为空时仍防御性调用 NProgress.done()。
 */
interface PendingProgress {
  token: number
  deadline: number
}

const pendingEntries: PendingProgress[] = []
let nextToken = 1
let safetyTimer: ReturnType<typeof setTimeout> | null = null

function clearSafetyTimer(): void {
  if (safetyTimer !== null) {
    clearTimeout(safetyTimer)
    safetyTimer = null
  }
}

function normalizeSafetyTimeout(safetyTimeoutMs: number): number {
  return Number.isFinite(safetyTimeoutMs) && safetyTimeoutMs > 0 ? safetyTimeoutMs : DEFAULT_PROGRESS_SAFETY_TIMEOUT_MS
}

/** 给最早到期的那一条排定时器；到点后清理所有已到期条目并续排下一条。 */
function armSafetyTimer(): void {
  clearSafetyTimer()
  if (pendingEntries.length === 0) return
  let earliest = pendingEntries[0].deadline
  for (let i = 1; i < pendingEntries.length; i++) {
    if (pendingEntries[i].deadline < earliest) earliest = pendingEntries[i].deadline
  }
  const delay = Math.max(0, earliest - Date.now())
  safetyTimer = setTimeout(() => {
    safetyTimer = null
    const now = Date.now()
    for (let i = pendingEntries.length - 1; i >= 0; i--) {
      if (pendingEntries[i].deadline <= now) {
        pendingEntries.splice(i, 1)
      }
    }
    if (pendingEntries.length === 0) {
      NProgress.done()
      return
    }
    // 极端时基抖动下可能一拍提前醒来：继续等到下一条到期，不空转。
    armSafetyTimer()
  }, delay)
}

/**
 * 启动进度条并返回本次 pending 的 token。
 *
 * @param safetyTimeoutMs 本次 pending 的保险时限（毫秒）；缺省 35s。请求层应传入
 *   `请求自身 timeout + 余量`，让上传/长任务在合法运行期间不会被保险提前撤掉。
 */
export function startProgress(safetyTimeoutMs: number = DEFAULT_PROGRESS_SAFETY_TIMEOUT_MS): number {
  if (pendingEntries.length === 0) {
    NProgress.start()
  }
  const token = nextToken++
  pendingEntries.push({
    token,
    deadline: Date.now() + normalizeSafetyTimeout(safetyTimeoutMs)
  })
  armSafetyTimer()
  return token
}

/**
 * 完成进度条。
 *
 * @param token `startProgress` 的返回值；传入时只归还该次 pending，不存在（例如已因
 *   保险到期被清理）则 no-op。省略时按旧语义消耗最早登记的一条 pending（兼容路由守卫）。
 */
export function doneProgress(token?: number): void {
  if (token !== undefined) {
    const index = pendingEntries.findIndex((entry) => entry.token === token)
    if (index === -1) return
    pendingEntries.splice(index, 1)
  } else if (pendingEntries.length > 0) {
    pendingEntries.shift()
  }
  if (pendingEntries.length === 0) {
    clearSafetyTimer()
    NProgress.done()
  } else {
    armSafetyTimer()
  }
}
