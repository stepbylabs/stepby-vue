/**
 * 新手引导的「不打扰」触发闸（b435）。
 *
 * ## 立的案
 *
 * 改造前 `layout/index.vue` 的写法是：登录进主框架 → `setTimeout(…, 1000)` → **无条件弹出**
 * 引导。真机两次取证（福哥 2026-12-01 截图）：
 * ① 登进来还在看页面，引导自己盖在内容上（侧边栏菜单 1/4），4 步要一步步点或「跳过引导」；
 * ② 更糟的是**正在干活的时候弹**——用户在回收站页面上操作，引导浮层直接挡住列表。
 *
 * 这不是"引导做得不好看"，而是**时机错**：引导的对象是"不知道该点哪里"的新用户，
 * 而一个登录后立刻开始点菜单的人，恰恰已经不需要它。
 *
 * ## 判据（行为契约）
 *
 * - `alreadyDone` 为真 ⇒ 一个监听都不注册（**不产生任何副作用**，长期用户零成本）；
 * - 计时期间用户有任何**真实交互**（指针按下 / 按键 / 滚轮 / 触摸）⇒ 取消本轮，永不触发；
 * - 到点时页面处于后台（`document.hidden`）⇒ **不弹，顺延到可见之后**（否则切回来才看到
 *   一个早已过期的弹层，还会盖住刚打开的内容）；
 * - `dispose()` 之后不再触发（布局卸载 / 热更新重建都不该留下悬空定时器）。
 *
 * 刻意**不**监听 `mousemove`：鼠标只是从屏幕这头划到那头也会取消引导，等于让引导
 * 对"手放在鼠标上"的人永远不出现。真正的意图信号是按下/滚动/按键。
 */

/** 默认静候时长：6 秒内没有任何交互才认为用户"在看"而不是"在操作" */
export const TOUR_IDLE_DELAY_MS = 6000

export interface IdleTourOptions {
  /** 静候时长（毫秒），默认 {@link TOUR_IDLE_DELAY_MS} */
  delayMs?: number
  /** 已看过/已跳过 ⇒ 不注册监听、不排定时器 */
  alreadyDone?: boolean
  /** 到点且未被交互取消时调用（只调一次） */
  onTrigger: () => void
  /** 事件宿主与计时器宿主（测试注入；默认 window / globalThis.setTimeout） */
  win?: Window & typeof globalThis
}

export interface IdleTourHandle {
  /** 取消监听与定时器；幂等 */
  dispose: () => void
  /** 供判据观察：本轮是否已被用户交互取消 */
  isCancelled: () => boolean
}

/** 取消引导的交互类型。`mousemove` 故意不在列（见文件头）。 */
const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

export function useIdleTourTrigger(opts: IdleTourOptions): IdleTourHandle {
  const w = opts.win ?? (typeof window !== 'undefined' ? window : undefined)
  // 浏览器 `window.setTimeout` 返回 number（Node 类型声明里是 Timeout，两者不可互相赋值）
  let timer: number | null = null
  let cancelled = false
  let disposed = false
  let fired = false

  const noop: IdleTourHandle = { dispose: () => {}, isCancelled: () => false }
  // 已看过 / 无宿主环境（SSR）⇒ 什么都不做
  if (opts.alreadyDone || !w) return noop

  const clearTimer = () => {
    if (timer !== null) {
      w.clearTimeout(timer)
      timer = null
    }
  }

  const doc = (w as unknown as { document?: Document }).document

  const detach = () => {
    for (const evt of INTERACTION_EVENTS) {
      w.removeEventListener(evt, cancel, true)
    }
    doc?.removeEventListener('visibilitychange', onVisibility)
  }

  function fire() {
    if (disposed || cancelled || fired) return
    fired = true
    detach()
    opts.onTrigger()
  }

  function cancel() {
    cancelled = true
    clearTimer()
    detach()
  }

  /**
   * 到点时页面在后台 ⇒ 先挂起，回到前台立刻补弹。
   *
   * 这里**刻意不做「回调里再排一次 setTimeout」**（最初就是这么写的）：那属于
   * `visiblePolling` 门禁的「自排期定时器」形态（`visiblePolling.guard.test.ts` 要求
   * 生产码 0 处），语义上也不是轮询——只是等一个事件。改成一个 `pendingShow` 标志 +
   * 一次性 `visibilitychange` 监听，既不重排定时器，也不用维护第二个时间预算。
   */
  let pendingShow = false

  function onVisibility() {
    if (doc?.hidden || !pendingShow) return
    pendingShow = false
    fire()
  }

  for (const evt of INTERACTION_EVENTS) {
    // capture + passive：不拦截业务事件、不在滚动时触发同步布局
    w.addEventListener(evt, cancel, { capture: true, passive: true, once: true })
  }
  doc?.addEventListener('visibilitychange', onVisibility)
  clearTimer()
  timer = w.setTimeout(() => {
    timer = null
    if (disposed || cancelled || fired) return
    if (doc?.hidden) {
      pendingShow = true
      return
    }
    fire()
  }, opts.delayMs ?? TOUR_IDLE_DELAY_MS) as unknown as number

  return {
    dispose: () => {
      disposed = true
      clearTimer()
      detach()
    },
    isCancelled: () => cancelled
  }
}
