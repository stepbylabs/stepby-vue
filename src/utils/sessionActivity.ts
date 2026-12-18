/**
 * 跨标签页会话活动桥（b619）。
 *
 * `useSessionTimeout` 是唯一持有空闲计时的实例（layout 仅挂一份），而跨标签页广播的
 * 消费点 `utils/crossTabHandlers` 属于应用级启动模块。两者不直接互相 import：桥只负责
 * "把另一标签页的活动时间交给当前在挂的计时器"，挂载/卸载由计时器自己登记与解绑。
 */
export type PeerSessionActivityListener = (at: number) => void

let peerListener: PeerSessionActivityListener | null = null

/** 登记当前标签页的会话计时器；返回解绑函数（组件卸载时调用，避免旧实例留在模块级） */
export function setPeerSessionActivityListener(listener: PeerSessionActivityListener): () => void {
  peerListener = listener
  return () => {
    if (peerListener === listener) peerListener = null
  }
}

/** 分发一条来自其它标签页的活动时刻；非法值（NaN/负数/缺省）直接忽略 */
export function notifyPeerSessionActivity(at: number): void {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return
  peerListener?.(at)
}
