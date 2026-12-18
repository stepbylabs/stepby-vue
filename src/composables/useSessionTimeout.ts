/**
 * TierB-2: 会话超时 composable
 *
 * 功能：监听用户无操作时间，超过阈值自动登出并提示
 *
 * 监听事件：
 * - mousemove（鼠标移动）
 * - mousedown（鼠标按下）
 * - keydown（键盘按下）
 * - scroll（滚动）
 * - touchstart（触摸开始）
 * - click（点击）
 *
 * 阈值：
 * - 默认 30 分钟无操作自动登出
 * - 可通过 userPrefs.sessionTimeout 自定义（分钟）
 * - 0 表示禁用
 *
 * 提示：
 * - 登出前 60 秒弹出警告对话框，用户可选择继续
 * - 登出后跳转到登录页，并带回跳参数
 *
 * 使用方式：
 *   import { useSessionTimeout } from '@/composables/useSessionTimeout'
 *   useSessionTimeout()  // 在 layout/index.vue 或 App.vue 调用一次即可
 */
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useRouter } from 'vue-router'
import i18n from '@/i18n'
import useUserStore from '@/store/modules/user'
import { goLogin } from '@/utils/navigation'
import useSettingsStore from '@/store/modules/settings'
import { announceSessionActivity } from '@/utils/crossTab'
import { setPeerSessionActivityListener } from '@/utils/sessionActivity'

const DEFAULT_TIMEOUT_MINUTES = 30
const WARNING_BEFORE_SECONDS = 60 // 提前 60 秒警告
// b619：跨标签页活动广播节流窗口。10s 远小于警告提前量（60s），
// 既保证后台标签不会比活跃标签更早进入警告，也避免 mousemove 高频写 localStorage。
const ACTIVITY_BROADCAST_INTERVAL_MS = 10 * 1000

const ACTIVITY_EVENTS: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click']

export function useSessionTimeout(): void {
  const router = useRouter()
  const userStore = useUserStore()
  const settingsStore = useSettingsStore()

  // P1 修复: lastActivity 改为普通变量，避免每次 mousemove 触发响应式更新（高频事件）
  let lastActivity = Date.now()
  const warningShown = ref<boolean>(false)
  let intervalTimer: ReturnType<typeof setInterval> | null = null
  // P2 修复: 跟踪登出重定向定时器，组件卸载时清理，避免卸载后强制跳转
  let logoutRedirectTimer: ReturnType<typeof setTimeout> | null = null
  // b498：卸载后 pending 的 confirm 仍会以 reject 结束；没有这两道闸时
  // ① 卸载时关框 → catch 再发一次登出；② handleLogout 自己 close 警告框 →
  // pending confirm 的 catch 又进一次 handleLogout（实测两次远程登出）。
  let disposed = false
  let loggingOut = false
  let lastActivityBroadcastAt = -Infinity
  // b619：另一标签页活动足以续期，还开着警告框的本地标签页必须静默关框（不触发登出）
  let peerResetWarning = false
  let stopPeerListener: (() => void) | null = null

  /** 向其它标签页广播本页活动（默认节流；显式点击"继续操作"强制广播一次） */
  function broadcastActivity(force = false): void {
    if (!userStore.token) return
    const now = Date.now()
    if (!force && now - lastActivityBroadcastAt < ACTIVITY_BROADCAST_INTERVAL_MS) return
    lastActivityBroadcastAt = now
    announceSessionActivity(now)
  }

  /** 获取当前超时阈值（毫秒），0 表示禁用；非法值回退默认，不能静默关闭超时 */
  function getTimeoutMs(): number {
    const raw: unknown = settingsStore.userPrefs.sessionTimeout
    if (raw === undefined || raw === null) {
      return DEFAULT_TIMEOUT_MINUTES * 60 * 1000
    }
    // localStorage / 旧版本存档可能给出字符串或 NaN/Infinity；`minutes * 60000` 得到 NaN 时
    // 后面的 `timeoutMs <= 0` 与 `elapsed >= timeoutMs` 都为 false ⇒ 会话超时被静默禁用。
    // 负数同样不是"禁用"的合法表达（禁用只认 0），一律回落默认阈值。
    // 空字符串、布尔值、对象也不是分钟数：Number('') / Number(false) 会得到 0，不能误判为禁用。
    if (typeof raw !== 'number' && typeof raw !== 'string') {
      return DEFAULT_TIMEOUT_MINUTES * 60 * 1000
    }
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (typeof raw === 'string' && text === '') {
      return DEFAULT_TIMEOUT_MINUTES * 60 * 1000
    }
    const minutes = typeof raw === 'number' ? raw : Number(text)
    if (!Number.isFinite(minutes) || minutes < 0) {
      return DEFAULT_TIMEOUT_MINUTES * 60 * 1000
    }
    return minutes * 60 * 1000
  }

  /** 用户活动事件处理 */
  function handleUserActivity(): void {
    // 警告框显示期间必须等用户显式点“继续操作”才续期：弹框里的倒计时文案不会刷新，
    // 若此时仍刷新 lastActivity，框会停在旧文案上且到点不再登出（可悬挂到下一次完整超时）。
    // 续期的唯一入口是 handleWarning 的 confirm 分支。
    if (warningShown.value) return
    if (!userStore.token) return
    lastActivity = Date.now()
    broadcastActivity()
    // b179：不再在这里清 warningShown。它此前同时表达"弹过警告"与"弹框正在显示"两种语义，
    // 而点在警告框按钮上的 click 也会冒泡到这里 ⇒ 框还在、标志却被清 ⇒ 下一拍再弹一个（叠框）。
    // 警告框的生死只由 handleWarning 的 resolve/reject 与 handleLogout 管，单一事实源。
  }

  /** 检查是否超时 */
  function checkTimeout(): void {
    // 卸载后可能还有已排队的 interval 回调：不得再触发登出/警告
    if (disposed) return
    // 未登录则跳过
    if (!userStore.token) return

    const timeoutMs = getTimeoutMs()
    if (timeoutMs <= 0) return // 禁用

    const elapsed = Date.now() - lastActivity
    const warningMs = timeoutMs - WARNING_BEFORE_SECONDS * 1000

    // 已超时，直接登出
    if (elapsed >= timeoutMs) {
      handleLogout()
      return
    }

    // 接近超时，弹出警告（仅一次）。
    // 当超时阈值 <= 警告提前量（60s）时 warningMs<=0，此时不做中途警告，直接到点登出，
    // 避免极短超时下第一次检查（elapsed≈0）立即误弹警告框。
    if (warningMs > 0 && elapsed >= warningMs && !warningShown.value) {
      handleWarning(timeoutMs - elapsed)
    }
  }

  /** 弹出超时警告 */
  async function handleWarning(remainingMs: number): Promise<void> {
    warningShown.value = true
    const remainingSeconds = Math.ceil(remainingMs / 1000)
    try {
      await ElMessageBox.confirm(
        i18n.global.t('session.timeoutWarning', { seconds: remainingSeconds }),
        i18n.global.t('session.timeoutWarningTitle'),
        {
          confirmButtonText: i18n.global.t('session.continueOperation'),
          cancelButtonText: i18n.global.t('session.logoutNow'),
          type: 'warning',
          // 这里**没有** `duration`：`ElMessageBox` 的选项面里没有这个键（`duration` 属于 ElMessage），
          // 消息框本来就不会自动关闭。改造前写着 `duration: 0 // 不自动关闭`，
          // 于是 `vue-tsc` 报 TS2769"没有匹配的重载"，而既有单测把这个**无效键**写成了期望
          // （`opts.duration === 0`）——一个从不生效的选项被测试签成了"已实现"（AGENTS ⑮/70(a) 同族）。
          // 误触遮罩/ESC 会走 catch 分支直接登出并丢掉未保存表单 —— 必须显式做选择
          closeOnClickModal: false,
          closeOnPressEscape: false,
          showClose: false
        }
      )
      // 卸载时 onBeforeUnmount 会 close 这个框；close 会让 confirm 以 reject 结束。
      // disposed 闸保证那条迟到的 catch 不再发第二次登出。
      if (disposed) return
      // 用户选择继续，重置活动时间
      lastActivity = Date.now()
      warningShown.value = false
      peerResetWarning = false
      broadcastActivity(true)
    } catch {
      // b498：宿主已卸载（跨页签登出等）时，关框触发的 reject 不是“用户选择登出”
      if (disposed) return
      // b619：另一标签页有新活动时本页旧警告框被静默关闭，不应当成“用户选择立即登出”
      if (peerResetWarning) {
        peerResetWarning = false
        warningShown.value = false
        return
      }
      // 用户选择登出或关闭对话框
      handleLogout()
    }
  }

  /** 其它标签页的用户活动（b619）：以对方时间戳续期，并撤销本页已过期的警告框 */
  function handlePeerActivity(at: number): void {
    if (disposed || loggingOut || !userStore.token) return
    const safeAt = Math.min(at, Date.now())
    if (safeAt <= lastActivity) return
    lastActivity = safeAt
    if (warningShown.value) {
      peerResetWarning = true
      ElMessageBox.close()
    }
  }

  /** 执行登出 */
  async function handleLogout(): Promise<void> {
    // 超时登出是终态动作：卸载后不再发请求/跳转；同一次超时只允许一个登出在飞。
    if (disposed || loggingOut) return
    loggingOut = true
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
    // b179：超时登出可能发生在警告框仍开着时（用户一直没点），此前只清定时器 + 登出 + 跳转，
    // MessageBox 默认 append 到 body，路由切换不会移除它 ⇒ 登录页上残留"会话即将超时"框。
    // 显式关闭（无框时是 no-op），并把标志复位，避免残留框与状态脱节。
    ElMessageBox.close()
    warningShown.value = false
    peerResetWarning = false
    try {
      await userStore.logOut()
    } catch {
      // ignore
    }
    // b498：登出请求在飞时宿主可能已经卸载（跨页签收场等）；此时不得再排一次跳转。
    if (disposed) return
    // 跳转到登录页，带回跳参数
    if (logoutRedirectTimer) clearTimeout(logoutRedirectTimer)
    logoutRedirectTimer = setTimeout(() => {
      goLogin({ redirect: router.currentRoute.value.fullPath, reason: 'session-timeout' })
      logoutRedirectTimer = null
    }, 300)
  }

  onMounted(() => {
    // 注册活动事件监听
    ACTIVITY_EVENTS.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, { passive: true })
    })
    // b619：接入其它标签页的活动广播，避免后台标签页按本地沉默把活跃会话误登出
    stopPeerListener = setPeerSessionActivityListener(handlePeerActivity)
    // 启动定时检查（每 10 秒检查一次）
    intervalTimer = setInterval(checkTimeout, 10 * 1000)
  })

  onBeforeUnmount(() => {
    // b498：先落 disposed，再关框——close 触发的 confirm reject 会被上面的闸拦下。
    disposed = true
    stopPeerListener?.()
    stopPeerListener = null
    peerResetWarning = false
    // 清理事件监听
    ACTIVITY_EVENTS.forEach((evt) => {
      window.removeEventListener(evt, handleUserActivity)
    })
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
    if (logoutRedirectTimer) {
      clearTimeout(logoutRedirectTimer)
      logoutRedirectTimer = null
    }
    // 警告框 append 在 body，路由切换/宿主卸载不会移除它；只有本组件知道它是否还开着。
    if (warningShown.value) {
      warningShown.value = false
      ElMessageBox.close()
    }
  })
}
