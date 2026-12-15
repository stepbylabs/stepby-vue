/**
 * WS 会话生命周期事件的**全局**监听（b321）。
 *
 * ## 立的案
 *
 * `forceLogout` / `sessionExpired` 的处理器原先挂在 `layout/index.vue`：
 * - 锁屏路由（/lock）**不渲染 layout** ⇒ 监听随 layout 卸载而失联。强退/会话到期
 *   帧到达时锁屏页毫无反应：用户输入正确密码永远解不开锁（服务端会话已死，
 *   本地 token 却还在，前端把 401 误读成"密码错误"）；
 * - 监听随组件生命周期装卸，与"会话是全局事实、不是某个布局的属性"错位。
 *
 * ## 落法
 *
 * 处理器迁到本模块，`main.ts` 装配后**注册一次、永不注销**（wsService 本身是
 * 单例全局服务，事件是全局事实）。重复注册由 `registered` 闸挡住。
 * `sessionExpired` 的结局收敛沿用 `utils/sessionExpiry`（b101）单一实现。
 */
import { errorHub } from '@/utils/errorHub'
import { safeT } from '@/utils/safeI18n'
import { goLogin } from '@/utils/navigation'
import { handleSessionExpired } from '@/utils/sessionExpiry'
import { wsService } from '@/utils/websocket'
import useUserStore from '@/store/modules/user'

let registered = false
/** forceLogout 单飞闸：同一次强制下线可能连续推送多帧，重复执行会叠提示、重复登出并排多个跳转定时器 */
let forceLogoutInFlight = false

/** 处理强制下线：弹出提示并退出登录（自 layout 迁入，逻辑逐字保留） */
async function handleForceLogout(): Promise<void> {
  if (forceLogoutInFlight) return
  forceLogoutInFlight = true
  try {
    try {
      errorHub.report('error', 'other', safeT('layout.forceLogoutMessage'))
    } catch {
      // ignore
    }
    const userStore = useUserStore()
    // M9: logOut 失败时仍需跳转登录页，用 try-finally 确保跳转不被阻断
    try {
      await userStore.logOut()
    } catch (e) {
      if (import.meta.env.DEV) console.error('[handleForceLogout] logOut failed', e)
    }
    // 保持单飞直到跳转已发起，覆盖"登出完成到 500ms 跳转窗口"内的重复推送
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        try {
          goLogin()
        } finally {
          resolve()
        }
      }, 500)
    })
  } catch (e) {
    if (import.meta.env.DEV) console.error('[handleForceLogout] failed', e)
  } finally {
    forceLogoutInFlight = false
  }
}

/** 全局注册（幂等）：main.ts 装配后调用一次 */
export function registerWsSessionEvents(): void {
  if (registered) return
  registered = true
  wsService.on('forceLogout', () => {
    void handleForceLogout()
  })
  // b101：服务端判定会话到期（WS 已收到 sessionExpired 并停止重连）⇒ 与强退同一结局：
  // 提示 + 清会话 + 回登录页，避免页面停在"看似登录、实际已失效"的状态
  wsService.on('sessionExpired', () => {
    void handleSessionExpired()
  })
}
