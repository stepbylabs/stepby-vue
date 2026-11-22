/**
 * 组件存活判据（b252 F1）：async onMounted 中「await 之后注册副作用」的卸载竞态守卫。
 *
 * ## 立的案
 *
 * `onMounted(async () => { await load(); register() })` 有一处隐蔽竞态：若组件在 `load()`
 * 的 await 期间被卸载，`onUnmounted` / `onBeforeUnmount` 会先执行（此刻还没有 register
 * 出来的副作用可清），随后 await 恢复仍然调用 `register()`——于是：
 * - `poller.start()` 在卸载后复活定时器，继续请求后端、写已销毁组件的 ref（monitor/server）；
 * - `matchMedia.addEventListener` / `wsService.on` 在卸载后注册，清理钩子已跑过 ⇒ 监听器
 *   与事件订阅永久泄漏，推送仍触碰已销毁组件（system/flow）。
 * 两者都是用户不可自修的资源泄漏 + 潜在报错，且并不罕见（弱网/慢接口 + 快速切页）。
 *
 * ## 为什么是共享 composable 而不是各处 `let alive = true`
 *
 * 同一判据（"await 回来时组件还在吗"）散在多处各写一份 flag 必然漂移——b252 同类横查
 * 在全仓 8 处 async onMounted 里坐实了 2 处漏判。收敛成一个返回 `() => boolean` 的
 * 单一事实源，消费点只需 `if (!isAlive()) return`，判据只有这一份。
 *
 * 语义：setup 期间调用，返回的函数在组件卸载（beforeUnmount/unmounted）后恒 false。
 * 用 `onScopeDispose` 而非仅 `onUnmounted`：effect scope 被 stop（含测试里手动 stop）同样
 * 视为"不再存活"，覆盖面更广，且与 `useRetryAfterLock` 的清理范式一致。
 */
import { onScopeDispose } from 'vue'

export type AliveCheck = () => boolean

export function useAliveGuard(): AliveCheck {
  let alive = true
  onScopeDispose(() => {
    alive = false
  })
  return () => alive
}
