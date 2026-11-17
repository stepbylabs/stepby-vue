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

const DEFAULT_TIMEOUT_MINUTES = 30
const WARNING_BEFORE_SECONDS = 60 // 提前 60 秒警告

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

  /** 获取当前超时阈值（毫秒），0 表示禁用 */
  function getTimeoutMs(): number {
    const minutes = settingsStore.userPrefs.sessionTimeout
    if (minutes === undefined || minutes === null) {
      return DEFAULT_TIMEOUT_MINUTES * 60 * 1000
    }
    return minutes * 60 * 1000
  }

  /** 用户活动事件处理 */
  function handleUserActivity(): void {
    lastActivity = Date.now()
    // b179：不再在这里清 warningShown。它此前同时表达"弹过警告"与"弹框正在显示"两种语义，
    // 而点在警告框按钮上的 click 也会冒泡到这里 ⇒ 框还在、标志却被清 ⇒ 下一拍再弹一个（叠框）。
    // 警告框的生死只由 handleWarning 的 resolve/reject 与 handleLogout 管，单一事实源。
  }

  /** 检查是否超时 */
  function checkTimeout(): void {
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
      // 用户选择继续，重置活动时间
      lastActivity = Date.now()
      warningShown.value = false
    } catch {
      // 用户选择登出或关闭对话框
      handleLogout()
    }
  }

  /** 执行登出 */
  async function handleLogout(): Promise<void> {
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
    // b179：超时登出可能发生在警告框仍开着时（用户一直没点），此前只清定时器 + 登出 + 跳转，
    // MessageBox 默认 append 到 body，路由切换不会移除它 ⇒ 登录页上残留"会话即将超时"框。
    // 显式关闭（无框时是 no-op），并把标志复位，避免残留框与状态脱节。
    ElMessageBox.close()
    warningShown.value = false
    try {
      await userStore.logOut()
    } catch {
      // ignore
    }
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
    // 启动定时检查（每 10 秒检查一次）
    intervalTimer = setInterval(checkTimeout, 10 * 1000)
  })

  onBeforeUnmount(() => {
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
  })
}
