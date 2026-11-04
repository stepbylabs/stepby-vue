/**
 * KeepAlive 感知的事件订阅（b154）
 *
 * 立的案：页面被 `<KeepAlive>` 缓存之后，"离开这一页"不再卸载组件——`onMounted` 里注册的
 * 订阅会一直活着。对**轮询**（自己按时间取数）这件事由 `useVisiblePolling` 的 `inTree` 轴收口；
 * 对**推送**（WS 帧、别的模块发出的事件）则是另一副样子：帧到达时立刻重取，取回来的东西
 * 没有观众，而这一页真正需要的是"回到屏上时数据是新的"。
 *
 * 语义（与 AGENTS 里"复用可以合并、事件必须补一轮"同一条纪律）：
 * - 在屏上 ⇒ 立刻按原逻辑处理，一次都不少；
 * - 失活期间到达 ⇒ **不丢**，按键记账（同键多次只补一次：重取一次就能拿到全部事实，
 *   逐次重取属于"复用"那一侧，可以合并）；
 * - 回到屏上 ⇒ 把记着的键各补一轮；
 * - 抛错与拒绝都不得逸出：处理器由事件总线派发，一条异常会把同一条总线上其他订阅者的派发
 *   一起带崩（b112 原生通知那一族的同一个形状），所以同步抛错与 rejected Promise 折算成
 *   同一种结局——吞下并留痕。（这一支不是设计出来的：`Promise.resolve(run())` 那种写法
 *   会把同步异常留在调用栈上，是本文件第一条用例真跑抓出来的，见台账 b154。）
 *
 * 刻意不做的事：
 * - **不管注册/解绑本身**。订阅的生命周期仍归调用点（`onMounted` 注册、`onUnmounted` 解绑）——
 *   把解绑挪到 `onDeactivated` 会让"缓存页收不到后续帧"变成静默丢事件，比现在的形状坏得多；
 * - 不做"失活期间的帧直接丢弃"：那等于把推送当作可以省的流量，而用户回到这一页时
 *   会看到一条永远落后的红点。
 */
import { onActivated, onDeactivated } from 'vue'

export interface ActivatedEventsHandle {
  /**
   * 把一个事件处理器包成"失活记账、回来补一轮"。
   * @param key 事件身份；同一实例内必须唯一（重复即编程错误，构造时响亮失败）
   * @param run 原处理器（可以异步）
   * @returns 可直接交给事件总线的函数
   */
  guard: (key: string, run: () => void | Promise<void>) => () => void
}

export function useActivatedEvents(): ActivatedEventsHandle {
  // 默认 true：非缓存组件不会触发 onActivated/onDeactivated，包装层对它们必须完全透明。
  let inTree = true
  const runs = new Map<string, () => void | Promise<void>>()
  const pending = new Set<string>()

  function fire(run: () => void | Promise<void>): void {
    // 必须用 async 包装：`Promise.resolve(run())` 里 run() 是在 Promise 之外被调用的，
    // **同步抛错不会变成拒绝**，会直接把异常交回事件总线的派发循环（本文件头承诺要防的正是这一族）。
    // async 函数体内首句同步执行 ⇒ "在屏上立刻处理"的时序一字不变。
    void (async () => run())().catch((e: unknown) => {
      if (import.meta.env.DEV) console.error('[useActivatedEvents] handler error:', e)
    })
  }

  onDeactivated(() => {
    inTree = false
  })

  onActivated(() => {
    inTree = true
    // 先取快照再逐键补：补的那一轮里可能又走到 guard（例如处理器内部 await 之后总线再发一帧），
    // 直接迭代 pending 会让刚记上的键在同一次激活里被重复消费。
    const keys = [...pending]
    pending.clear()
    for (const key of keys) {
      const run = runs.get(key)
      if (run) fire(run)
    }
  })

  function guard(key: string, run: () => void | Promise<void>): () => void {
    if (runs.has(key)) {
      throw new Error(`useActivatedEvents: 事件键重复 "${key}"（同一键两个处理器会让补采只回放最后一个）`)
    }
    runs.set(key, run)
    return () => {
      if (!inTree) {
        pending.add(key)
        return
      }
      fire(run)
    }
  }

  return { guard }
}
