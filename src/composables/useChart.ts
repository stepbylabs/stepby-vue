/**
 * ECharts 图表实例管理 composable
 *
 * 解决项目中的共性问题：
 * 1. 实例未复用导致内存泄漏（每次 render 创建新实例）
 * 2. 初始化时容器尺寸为 0 的警告（DOM 未就绪）
 * 3. 暗色模式下图表文字/背景不适配
 * 4. resize 监听未统一管理
 * 5. 容器尺寸变化（侧边栏折叠等）不自适应（ResizeObserver）
 *
 * 尺寸类通知一律先过 `useActivatedEvents` 的失活轴（b155 项2）：页面被 `<KeepAlive>` 缓存后，
 * "离开这一页"不再卸载组件，而缓存子树被搬进未挂进文档的容器 ⇒ 容器尺寸变成 0，
 * 照原样 resize 会把画布缓冲刷成 0×0（用户回到这一页看到空白图）。
 * 这里补的是**事件源那一层**（观察者回调）；`window` 上的 resize 监听走 `useWindowResize` 通道。
 *
 * 使用方式：
 * ```ts
 * const { getChart, resize, dispose, waitForContainerReady } = useChart()
 * const chart = await getChart(chartRef.value)
 * chart.setOption({ ... })
 * ```
 */
import { onBeforeUnmount, nextTick } from 'vue'
import { useActivatedEvents } from './useActivatedEvents'
import echarts, { type ECharts, type EChartsOption } from '@/utils/echarts'

/** 从 CSS 变量读取颜色值（ECharts 不支持 CSS 变量，需运行时读取计算值） */
export function readCssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return val || fallback
}

/** 暗色模式下 ECharts 通用配置（文字、背景、提示框） */
function getDarkOption(isDark: boolean): Partial<EChartsOption> {
  if (!isDark) return {}
  // 读取 Element Plus 暗色模式 CSS 变量，fallback 保证可用性
  const text = readCssVar('--el-text-color-primary', '#E5EAF3')
  const border = readCssVar('--el-border-color', '#4C4D4F')
  const bg = readCssVar('--el-bg-color', '#141414')
  const tooltipBg = readCssVar('--el-bg-color-overlay', '#1d1e1f')
  return {
    backgroundColor: bg,
    textStyle: { color: text },
    legend: { textStyle: { color: text } },
    xAxis: {
      axisLabel: { color: text },
      axisLine: { lineStyle: { color: border } },
      splitLine: { lineStyle: { color: border } }
    },
    yAxis: {
      axisLabel: { color: text },
      axisLine: { lineStyle: { color: border } },
      splitLine: { lineStyle: { color: border } }
    },
    tooltip: {
      backgroundColor: tooltipBg,
      borderColor: border,
      textStyle: { color: text }
    }
  }
}

/** 判断当前是否为暗色模式 */
function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark')
}

/**
 * b215：把暗色适配做成**顶层纯函数**（不依赖 useChart 的实例状态、不依赖 pinia）。
 *
 * withDark 原是 useChart 闭包内的方法，但它的 `chart` 参数根本没被用到——暗色配置只取决于
 * `getDarkOption(isDarkMode())`。把它提成单源纯函数后，绕过 useChart 直接 `echarts.init` 的
 * 页面（如 JobStatsPanel）与解构 useChart 的页面（如 ChartCard）都能用同一个口径注入暗色，
 * 不必各自硬编码颜色常量漂移；也不用为拿到 withDark 而改写测试桩里被 mock 的实例获取方式。
 * 测试桩无需 mock 本函数（纯函数、读 document class，jsdom 安全）。
 */
export function withDarkOption<T extends EChartsOption>(option: T): T {
  const dark = getDarkOption(isDarkMode())
  return { ...dark, ...option } as T
}

export function useChart() {
  /** 实例缓存：key 为容器 DOM 元素 */
  const instances = new Map<HTMLElement, ECharts>()
  /** ResizeObserver 缓存：key 为容器 DOM 元素 */
  const observers = new Map<HTMLElement, ResizeObserver>()
  /**
   * 逐容器的防抖定时器（b155 项2）。
   *
   * 立的案是实测：这里**原先与下面的 `resize()` 共用同一个 `resizeTimer`**，而通知体只
   * resize「触发这一条通知的那一个元素」⇒ 同一帧里到达的六条通知互相取消，只有最后一条真的执行。
   * 缓存页回到屏上时六个容器各来一条（取证：`roByPhase.back = 6`、通知尺寸逐条正确），
   * 结局是 6 张图里 5 张的画布停在 `0×0`，只有再改一次视口才恢复。
   * 防抖的正确粒度是"同一个容器在一段时间内不重复算"，不是"整页只算一个容器"。
   */
  const fitTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
  /** 逐容器的"失活记账 + 回来补一轮"包装层（同一容器复用同一个键，不重复注册） */
  const fitHandlers = new Map<HTMLElement, () => void>()
  /** resize 防抖定时器（`resize()` 是"所有实例一起算"，共用一个定时器是它的语义） */
  let resizeTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * fallback 初始化定时器（CSS 未生效时延迟 resize）。
   *
   * b349：改逐容器 Map——原单槽在"同页两图同帧走 fallback"时互踩：容器 B
   * `clearTimeout` 掉容器 A 已排入的清理定时器 ⇒ A 的临时内联尺寸永不回收，
   * 图表尺寸锁死在 fallback 值直到手动 resize（b155 项 2 对 fitTimers 的
   * 同粒度教训在这里没有镜像）。
   */
  const fallbackTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
  /**
   * 事件**键**的生成器（不是竞态票据）：`events.guard` 要求同一 handle 内键唯一，
   * 而键的身份只跟"第几个被 observe 的容器"有关。`latestRequest.guard` 的刀口按
   * `*Seq` 命名抓"手写后发先回票据"，ID 生成器按该锁的口径不计（`notificationId` /
   * `formId` 同族）——本文件不发起取数请求，因此没有"后发先回"要裁定，刻意不叫 `*Seq`
   * 是为了不让那把锁把一个键生成器读成一份没走单一实现的票据。
   */
  let fitKeySerial = 0
  /** b516：组件卸载后禁止异步等待继续创建实例/ResizeObserver（避免卸载后再挂载图表泄漏） */
  let scopeDisposed = false
  // 失活轴与 `useChart` 同生命周期：`useActivatedEvents()` 必须在 setup 同步段调用
  // （它注册 onActivated/onDeactivated），所以建在这里而不是异步的 getChart 里。
  const events = useActivatedEvents()

  /** 立刻按当前容器尺寸重算某一张图（实例已释放则什么都不做） */
  function fitNow(el: HTMLElement): void {
    fitTimers.delete(el)
    const c = instances.get(el)
    if (c && !c.isDisposed()) c.resize()
  }

  /** 逐容器防抖：同一容器一段时间内只算一次，别的容器不受影响 */
  function scheduleFit(el: HTMLElement): void {
    const pending = fitTimers.get(el)
    if (pending) clearTimeout(pending)
    fitTimers.set(
      el,
      setTimeout(() => fitNow(el), 150)
    )
  }

  /** 取消某个容器上还没执行的防抖（释放/卸载时调用，不留悬空的定时器） */
  function cancelFit(el: HTMLElement): void {
    const pending = fitTimers.get(el)
    if (pending) clearTimeout(pending)
    fitTimers.delete(el)
  }

  /**
   * 等待图表容器**进入 DOM**。
   *
   * 为什么需要：`<Transition mode="out-in">`（以及任何 v-if 分支切换）下，新分支的节点
   * 要等旧分支 leave 动画结束才插入。数据到达后 `await nextTick()` 只覆盖一次渲染 flush，
   * 此刻模板 ref 仍是 `null` → 直接 `getChart(ref.value!)` 会拿到 null 并**静默不画图**
   * （实证：缓存概览首轮加载后两张卡片全空白、连错误提示都没有，直到切换主题重渲染才出现）。
   *
   * @param getEl 取容器（通常是 `() => someRef.value`）
   * @param timeoutMs 上限；超时返回当前值（可能仍是 null，由调用方决定如何提示）
   */
  async function waitForRef(
    getEl: () => HTMLElement | null | undefined,
    timeoutMs = 1500
  ): Promise<HTMLElement | null> {
    const start = Date.now()
    for (;;) {
      if (scopeDisposed) return null
      const el = getEl()
      if (el) return el
      if (Date.now() - start >= timeoutMs) return null
      await nextTick()
      await new Promise<void>((resolve) => setTimeout(resolve, 30))
    }
  }

  /** 等待容器 DOM 就绪（有非零尺寸） */
  async function waitForContainerReady(el: HTMLElement, timeoutMs = 2000): Promise<boolean> {
    if (scopeDisposed) return false
    if (el.offsetWidth > 0 && el.offsetHeight > 0) return true
    const start = Date.now()
    await nextTick()
    if (scopeDisposed) return false
    await new Promise<void>((resolve) => setTimeout(resolve, 16))
    while (Date.now() - start < timeoutMs) {
      if (scopeDisposed) return false
      if (el.offsetWidth > 0 && el.offsetHeight > 0) return true
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
    }
    return !scopeDisposed && el.offsetWidth > 0 && el.offsetHeight > 0
  }

  /**
   * 从元素的 Tailwind class 中推断高度值（如 h-[280px] → 280）
   * 用于在 CSS 未生效时设置 fallback 内联高度
   */
  function inferHeightFromClass(el: HTMLElement): number | null {
    const cls = el.className
    const m = cls.match(/h-\[(\d+)px\]/)
    return m ? parseInt(m[1], 10) : null
  }

  /**
   * 获取（或创建）图表实例，复用已存在实例避免内存泄漏
   *
   * 如果容器尺寸为 0（Vite dev 模式下 Tailwind CSS 异步注入可能导致），
   * 会从 Tailwind class 推断高度并设置临时内联样式作为 fallback，
   * 确保 ECharts 能正常初始化。CSS 生效后自动移除临时样式并 resize。
   *
   * 同时为容器挂载 ResizeObserver，监听容器尺寸变化（如侧边栏折叠）自动 resize。
   *
   * @param el 容器 DOM 元素
   * @returns ECharts 实例，若容器不可用返回 null
   */
  async function getChart(el: HTMLElement | null): Promise<ECharts | null> {
    if (!el || scopeDisposed) return null
    const ready = await waitForContainerReady(el)
    // b516：等待容器就绪期间组件可能已卸载（例如请求返回后切页）；卸载钩子早已跑完
    // dispose()，若不在这里收口，echarts.init 会在卸载后新建实例并挂 ResizeObserver，
    // 之后再无清理机会（闭包泄漏 + 后台观察已脱离文档的节点）。
    if (scopeDisposed) return null
    let needsFallbackResize = false

    if (!ready) {
      // 容器尺寸为 0，设置临时内联尺寸作为 fallback
      // 避免 ECharts "Can't get DOM width or height" 警告
      if (el.offsetWidth === 0) {
        const parentW = el.parentElement?.offsetWidth
        el.style.width = (parentW && parentW > 0 ? parentW : Math.min(window.innerWidth - 80, 1200)) + 'px'
        needsFallbackResize = true
      }
      if (el.offsetHeight === 0) {
        const h = inferHeightFromClass(el) ?? 280
        el.style.height = `${h}px`
        needsFallbackResize = true
      }
    }

    let chart = instances.get(el)
    if (!chart || chart.isDisposed()) {
      chart = echarts.init(el)
      instances.set(el, chart)
    }

    // 为容器挂载 ResizeObserver（仅挂载一次），监听容器尺寸变化自动 resize
    // 解决侧边栏折叠/展开、布局响应式变化等场景下图表不自适应的问题
    if (!observers.has(el) && typeof ResizeObserver !== 'undefined') {
      // 通知先过失活轴（b155 项2）：缓存页被搬进未挂进文档的容器时，六个容器各来一条
      // "尺寸变成 0×0"的通知，原先这些通知照常执行 ⇒ 画布缓冲被刷成 0×0，
      // 用户回到这一页看到的是空白图。失活期间记账、回到屏上补一轮（取证见台账 b155 §2）。
      // 键按容器分配并复用：同一元素重新 observe（dispose 后再进）不会撞出"键重复"。
      let fit = fitHandlers.get(el)
      if (!fit) {
        fit = events.guard(`chart-fit-${fitKeySerial++}`, () => scheduleFit(el))
        fitHandlers.set(el, fit)
      }
      const observer = new ResizeObserver(fit)
      observer.observe(el)
      observers.set(el, observer)
    }

    // 如果使用了 fallback，等待 Tailwind CSS 生效后移除内联样式并 resize
    if (needsFallbackResize) {
      const prev = fallbackTimers.get(el)
      if (prev) clearTimeout(prev)
      const timer = setTimeout(() => {
        fallbackTimers.delete(el)
        const c = instances.get(el)
        if (!c || c.isDisposed()) return
        // 检查 Tailwind 类是否已生效（移除内联样式后尺寸是否仍 > 0）
        const hadInlineWidth = el.style.width
        const hadInlineHeight = el.style.height
        el.style.width = ''
        el.style.height = ''
        // 如果移除后尺寸变为 0，说明 CSS 还没生效，恢复内联样式
        if (el.offsetWidth === 0) el.style.width = hadInlineWidth
        if (el.offsetHeight === 0) el.style.height = hadInlineHeight
        // 无论如何都 resize 一次，确保图表适应最新尺寸
        c.resize()
      }, 500)
      fallbackTimers.set(el, timer)
    }

    return chart
  }

  /**
   * 应用暗色模式适配配置
   * @param chart 图表实例
   * @param option 用户设置的 option
   * @returns 合并暗色配置后的 option
   */
  function withDark<T extends EChartsOption>(chart: ECharts, option: T): T {
    return withDarkOption(option)
  }

  /** resize 所有缓存的图表实例（防抖 150ms） */
  const resizeAll = events.guard('chart-resize-all', () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      instances.forEach((c) => {
        if (!c.isDisposed()) c.resize()
      })
    }, 150)
  })

  /**
   * 按当前容器尺寸重算所有图表。
   *
   * 这里也过失活轴（b155 项2）：调用方不止 window resize（缓存概览页还挂在
   * `document.visibilitychange` 上），而"标签页重新可见"与"页面回到屏上"是两件事——
   * 缓存页失活时它的容器尺寸是 0，任何事件源触发的 resize 都会把画布缓冲刷成 0×0。
   * 轴补在这个公共入口上，就不必要求每个页面都记得用自己的监听通道（漏一处即复现）。
   */
  function resize(): void {
    resizeAll()
  }

  /** 释放指定实例（同时清理对应的 ResizeObserver 与还没执行的定时器） */
  function dispose(el?: HTMLElement): void {
    if (el) {
      const c = instances.get(el)
      if (c && !c.isDisposed()) c.dispose()
      instances.delete(el)
      cancelFit(el)
      const fallbackTimer = fallbackTimers.get(el)
      if (fallbackTimer) clearTimeout(fallbackTimer)
      fallbackTimers.delete(el)
      const obs = observers.get(el)
      if (obs) {
        obs.disconnect()
        observers.delete(el)
      }
    } else {
      instances.forEach((c) => {
        if (!c.isDisposed()) c.dispose()
      })
      instances.clear()
      observers.forEach((obs) => obs.disconnect())
      observers.clear()
      // b547：显式 dispose() 也必须清掉逐容器定时器；否则 500ms fallback 回调会在
      // 同一容器重新 getChart 后对新实例移除内联尺寸并 resize（旧图表留下的迟到动作）。
      fitTimers.forEach((t) => clearTimeout(t))
      fitTimers.clear()
      fallbackTimers.forEach((t) => clearTimeout(t))
      fallbackTimers.clear()
    }
  }

  /** 组件卸载时自动清理所有实例、ResizeObserver 与逐容器防抖 */
  onBeforeUnmount(() => {
    scopeDisposed = true
    if (resizeTimer) {
      clearTimeout(resizeTimer)
      resizeTimer = null
    }
    fallbackTimers.forEach((t) => clearTimeout(t))
    fallbackTimers.clear()
    fitTimers.forEach((t) => clearTimeout(t))
    fitTimers.clear()
    dispose()
  })

  return {
    getChart,
    withDark,
    waitForRef,
    waitForContainerReady,
    resize,
    dispose,
    isDarkMode
  }
}
