/**
 * 可见性感知的轮询单一实现（b113）
 *
 * 立的案：轮询纪律此前散在三个地方，**三种写法三种坏法**——
 * ① `useAutoRefresh`：隐藏暂停、可见恢复，但恢复后**只重新排期**，不立即取一次
 *    ⇒ 用户回到标签页看到的是隐藏前那一刻的数据，还要再等满一个周期才刷新；
 * ② `views/monitor/server`：2s 固定 `setInterval`，**完全不看 `document.hidden`**
 *    ⇒ 后台标签页每分钟 30 次请求（一屏 60 点曲线全部采在没人看的时候）；
 * ③ `views/report/view`：`scheduleRefresh()` 只在**排期那一刻**判 `document.hidden`
 *    ⇒ 隐藏期间照样轮询（浪费），而"隐藏时改间隔"会让它**永远不再启动**
 *    （没有任何 `visibilitychange` 监听能把它叫醒）。
 *
 * 统一口径（一条实现，六个消费点）：
 * - **隐藏即停**：标签页不可见时清掉定时器；
 * - **可见即恢复，且立即取一次**：回来后第一件事是把数据刷新到当下，而不是再等一个周期；
 * - **失活即停**（b154）：页面被 `<KeepAlive>` 缓存后**离开**时同样清定时器，回到该页时补采一次；
 * - **不重叠**：递归 `setTimeout` + 在途闸，慢请求不会堆积成并发；
 * - **间隔为 0 = 关闭**：不排期、恢复时也不取数；
 * - **卸载即停**：组件销毁必须清定时器与可见性回调（否则隐藏页仍会请求）。
 *
 * 为什么"隐藏"这一条轴不够（b154 立案）：`document.hidden` 说的是**整个标签页**在不在前台，
 * 而 SPA 里"人不在这一页"是另一件事。b151 把 keep-alive 的组件身份接通之后，本通道六个消费点
 * 里有半数落在**会被缓存**的页面上（`/monitor/server`、`/tool/reportBoard` 的服务部件、任务页等），
 * 于是"离开页面"不再等于"停止取数"。真机实测（`tests/e2e/_tmp/b154_bg_poll_probe.mjs`）：
 * 进 `/monitor/server` 后切到 `/system/user` 停 12 秒 ⇒ **来自 `/monitor/server` 的请求 3 条**
 * （窗口内全部请求也只有这 3 条），`/tool/reportBoard` 同样 3 条；而它不在屏上时没人会看那 60 点曲线。
 * 隐藏的标签页与缓存的页面在"数据不会被人看见"这件事上是同一个问题，所以必须共用同一条恢复纪律：
 * **停得干净，回来立刻补采**。
 *
 * 首次激活**不**补采：挂载时页面自己已经把数据取了一遍（各消费点在 `onMounted` 里都调 `getList`
 * 或等价的首屏取数），把"每一次 activated 都取一次"写成默认值会给每条路由的密度键凭空 +1
 * （`request-storm` 的每导航均值会把它读成退步）。只有**真的失活过**再回来才需要补——那一刻屏幕
 * 上的行才是离开之前的旧数据。
 *
 * 刻意不做"恢复时必须离开超过 N 秒才刷新"：这类阈值只会让"刚切走 3 秒回来"的页面
 * 显示三秒前的数据，而它换来的节省只是一次请求。需要节流的场景应当由调用方决定 interval。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted } from 'vue'
import { useVisibilityPause } from './useVisibilityPause'

export interface VisiblePollingHandle {
  /** 启动（幂等）：生效的 interval 为 0 或页面不可见时不排期 */
  start: () => void
  /** 停止并清定时器（保留已注册的可见性回调，再次 start 可恢复） */
  stop: () => void
  /** 立即执行一次（在途时跳过）；不影响既定排期 */
  runNow: () => void
}

export function useVisiblePolling(
  callback: () => void | Promise<void>,
  intervalMs: () => number
): VisiblePollingHandle {
  let timer: ReturnType<typeof setTimeout> | null = null
  let active = false
  let running = false
  /** 本组件当前是否在渲染树里（被 KeepAlive 缓存起来时为 false）。非缓存组件恒为 true。 */
  let inTree = true
  /** 是否真的失活过 —— 只有它成立时 activated 才补采（见文件头"首次激活不补采"）。 */
  let everDeactivated = false

  function clearTimer(): void {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  /**
   * 唯一的裁决点：调用方开了、这一页在屏上（未被 KeepAlive 缓存起来）、标签页在前台、间隔有效。
   * 四条轴只写这一遍——排期、可见恢复、失活恢复三条路径都问它，
   * 分开写就有三个严格度（㉘），而"隐藏检查写在两处、失活检查只写在一处"正是本批要消除的形状。
   * 间隔必须是有限正数：Infinity 会让 setTimeout 溢出成近似 0ms 的忙轮询。
   */
  function shouldPoll(): boolean {
    const ms = intervalMs()
    return active && inTree && !document.hidden && ms > 0 && Number.isFinite(ms)
  }

  /** 排期本身即闸门：条件不成立时它顺手把已排的那一发撤掉（改间隔为 0 必须立刻停）。 */
  function schedule(): void {
    clearTimer()
    if (!shouldPoll()) return
    const ms = intervalMs()
    if (!Number.isFinite(ms) || ms <= 0) return
    timer = setTimeout(() => {
      timer = null
      void run()
    }, ms)
  }

  async function run(): Promise<void> {
    if (running) return
    running = true
    try {
      await callback()
    } catch (e) {
      if (import.meta.env.DEV) console.error('[useVisiblePolling] callback error:', e)
    } finally {
      running = false
      // 续排只能由 schedule() 裁决：卸载/隐藏/失活期间回来的在途请求不得把定时器复活
      schedule()
    }
  }

  function start(): void {
    active = true
    schedule()
  }

  function stop(): void {
    active = false
    clearTimer()
  }

  function runNow(): void {
    void run()
  }

  // 隐藏 → 停；可见 → 立即取一次（此时若恰有请求在途，由它的 finally 续排，不重复发）
  useVisibilityPause().onPauseResume(
    () => clearTimer(),
    () => {
      if (shouldPoll()) void run()
    }
  )

  // 挂载时若调用方尚未 start，schedule() 的闸门就把它挡住（尊重"0 = 关闭"与显式开关）
  onMounted(() => {
    schedule()
  })

  // 缓存页离开：与"标签页隐藏"同权处理 —— 清定时器，且不得由 finally 续排。
  onDeactivated(() => {
    inTree = false
    everDeactivated = true
    clearTimer()
  })

  // 缓存页回来：立即补采一次（数据是离开那一刻的）；排期由 run() 的 finally 接手，
  // 不在此处另调 schedule()，否则会同时出现"补采这一次"与"另一个定时器"。
  onActivated(() => {
    inTree = true
    if (everDeactivated && shouldPoll()) void run()
  })

  onBeforeUnmount(() => {
    stop()
  })

  return { start, stop, runNow }
}
