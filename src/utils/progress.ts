/**
 * TierA-1: 顶部进度条管理器
 *
 * 设计说明：
 * - 使用计数器管理并发请求/路由切换，避免提前 done() 导致进度条闪烁
 * - 路由切换 beforeEach + axios 请求都会 startProgress()，counter 递增
 * - 路由切换 afterEach + axios 响应都会 doneProgress()，counter 递减
 * - 仅当 counter 归零时才真正调用 NProgress.done()
 * - 防御性编程：超时保险（35s 后强制 done），避免任何漏调 done 导致进度条卡死
 *
 * 使用场景：
 *   - 路由守卫（permission.ts）：beforeEach startProgress()，afterEach doneProgress()
 *   - axios 请求（request.ts）：request 拦截器 startProgress()，response 拦截器 doneProgress()
 */
import NProgress from 'nprogress'

NProgress.configure({ showSpinner: false, trickleSpeed: 200 })

// P2 修复：保险时间 35s（原 10s），须大于 axios 请求超时（30s，见 request.ts）。
// 否则长请求仍在进行时进度条已强制归零，用户看到进度条提前"完成"。
const PROGRESS_SAFETY_TIMEOUT_MS = 35000

/**
 * b511：每个 start 各自登记到期时刻，而不是只给第一发排一个全局保险。
 *
 * 旧实现只在 `counter === 1` 时设定时器；首请求 35s 到点时把 `counter` 整个清零，
 * 哪怕其中混着 20s 前才发出的第二个请求——进度条会在仍在途的请求中途消失，
 * 而第二发 done 到达时又对着 `counter=0` 调一次 done。反过来，若首请求 34s 时
 * 才加入第二个请求，旧的 1s 后到期同样把它误杀。到期队列逐条清理：漏调 done
 * 的那一条到点退出，其余仍在途的请求继续撑住进度条。
 */
const pendingDeadlines: number[] = []
let safetyTimer: ReturnType<typeof setTimeout> | null = null

function clearSafetyTimer(): void {
  if (safetyTimer !== null) {
    clearTimeout(safetyTimer)
    safetyTimer = null
  }
}

/** 只给最早到期的那一条排定时器；到点后清理所有已到期条目并续排下一条。 */
function armSafetyTimer(): void {
  clearSafetyTimer()
  if (pendingDeadlines.length === 0) return
  const earliest = pendingDeadlines[0]
  const delay = Math.max(0, earliest - Date.now())
  safetyTimer = setTimeout(() => {
    safetyTimer = null
    const now = Date.now()
    while (pendingDeadlines.length > 0 && pendingDeadlines[0] <= now) {
      pendingDeadlines.shift()
    }
    if (pendingDeadlines.length === 0) {
      NProgress.done()
      return
    }
    // 极端时基抖动下可能一拍提前醒来：继续等到下一条到期，不空转。
    armSafetyTimer()
  }, delay)
}

/** 启动进度条（登记本次请求的到期时刻，首次 pending 时真正 start） */
export function startProgress(): void {
  if (pendingDeadlines.length === 0) {
    NProgress.start()
  }
  // 正常情况下按传入顺序单调不减；仍排序以抵御系统时钟回拨后新条目反而更早到期。
  pendingDeadlines.push(Date.now() + PROGRESS_SAFETY_TIMEOUT_MS)
  pendingDeadlines.sort((a, b) => a - b)
  if (pendingDeadlines.length === 1) {
    armSafetyTimer()
  }
}

/** 完成进度条（消耗一条 pending，归零时真正 done） */
export function doneProgress(): void {
  if (pendingDeadlines.length > 0) {
    pendingDeadlines.shift()
  }
  if (pendingDeadlines.length === 0) {
    clearSafetyTimer()
    NProgress.done()
  } else {
    armSafetyTimer()
  }
}
