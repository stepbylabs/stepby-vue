import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, nextTick, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { ECharts, EChartsOption } from '@/utils/echarts'

// Mock '@/utils/echarts' (real dep = 'echarts' which loads worker / heavy canvas).
// Only `init` is called by the composable at runtime; types are erased.
const { initMock, createdCharts } = vi.hoisted(() => {
  const createdCharts: ECharts[] = []
  const initMock = vi.fn(() => {
    const chart = {
      isDisposed: vi.fn(() => false),
      resize: vi.fn(),
      dispose: vi.fn(),
      setOption: vi.fn()
    } as unknown as ECharts
    createdCharts.push(chart)
    return chart
  })
  return { initMock, createdCharts }
})

vi.mock('@/utils/echarts', () => ({
  default: { init: initMock }
}))

import { useChart, readCssVar } from './useChart'

/**
 * Helper to run useChart() inside a real component instance so
 * onBeforeUnmount registers cleanly (avoids the Vue warning and lets us
 * assert the unmount cleanup path).
 */
function withChart() {
  let api: ReturnType<typeof useChart> | undefined
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useChart()
        return () => null
      }
    })
  )
  // Non-null: setup runs synchronously during mount.
  return { api: api!, wrapper }
}

/** Build a fake "ready" element (non-zero offsetWidth/Height). */
function makeReadyEl(): HTMLElement {
  const el = document.createElement('div')
  Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true })
  Object.defineProperty(el, 'offsetHeight', { value: 100, configurable: true })
  return el
}

/** Build a "not ready" element (zero dims). */
function makeZeroEl(): HTMLElement {
  const el = document.createElement('div')
  Object.defineProperty(el, 'offsetWidth', { value: 0, configurable: true })
  Object.defineProperty(el, 'offsetHeight', { value: 0, configurable: true })
  return el
}

describe('composables/useChart', () => {
  let ResizeObserverInstances: Array<{
    cb: ResizeObserverCallback
    observed: HTMLElement[]
    disconnected: boolean
    trigger(): void
  }> = []

  beforeEach(() => {
    initMock.mockClear()
    createdCharts.length = 0
    ResizeObserverInstances = []

    class MockResizeObserver {
      cb: ResizeObserverCallback
      observed: HTMLElement[] = []
      disconnected = false
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb
        ResizeObserverInstances.push(this)
      }
      observe(el: HTMLElement) {
        this.observed.push(el)
      }
      unobserve(_el: HTMLElement) {}
      disconnect() {
        this.disconnected = true
      }
      /** helper for tests: trigger the callback synchronously */
      trigger() {
        this.cb([], this as unknown as ResizeObserver)
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe('readCssVar', () => {
    it('returns computed value when the CSS variable is defined', () => {
      document.documentElement.style.setProperty('--test-var', '#abcdef')
      expect(readCssVar('--test-var', 'fb')).toBe('#abcdef')
      document.documentElement.style.removeProperty('--test-var')
    })

    it('trims whitespace around the value', () => {
      document.documentElement.style.setProperty('--test-var', '  padded  ')
      expect(readCssVar('--test-var', 'fb')).toBe('padded')
      document.documentElement.style.removeProperty('--test-var')
    })

    it('returns fallback for an unknown var', () => {
      expect(readCssVar('--definitely-not-set', 'fallback')).toBe('fallback')
    })

    it('returns fallback when window is undefined', () => {
      // Temporarily hide the global window; the function guards on typeof.
      const g = globalThis as unknown as Record<string, unknown>
      const saved = g.window
      try {
        g.window = undefined
        expect(readCssVar('--anything', 'safe')).toBe('safe')
      } finally {
        g.window = saved
      }
    })
  })

  describe('getChart happy path', () => {
    it('returns null for null input without touching echarts', async () => {
      const { api } = withChart()
      const result = await api.getChart(null)
      expect(result).toBeNull()
      expect(initMock).not.toHaveBeenCalled()
    })

    it('inits echarts once and reuses the cached instance on subsequent calls', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const c1 = await api.getChart(el)
      expect(c1).toBeTruthy()
      expect(initMock).toHaveBeenCalledTimes(1)
      expect(initMock).toHaveBeenCalledWith(el)

      const c2 = await api.getChart(el)
      expect(c2).toBe(c1)
      // still one init — cache reused
      expect(initMock).toHaveBeenCalledTimes(1)
    })

    it('attaches exactly one ResizeObserver per element', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      await api.getChart(el)
      await api.getChart(el)
      expect(ResizeObserverInstances).toHaveLength(1)
      expect(ResizeObserverInstances[0].observed).toContain(el)
    })

    it('creates a new instance when the cached chart is already disposed', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const first = await api.getChart(el)
      expect(first).toBeTruthy()
      // simulate external dispose
      first!.isDisposed = vi.fn(() => true)

      const second = await api.getChart(el)
      expect(second).not.toBe(first)
      expect(initMock).toHaveBeenCalledTimes(2)
    })
  })

  describe('ResizeObserver debounced resize', () => {
    it('resizes cached chart when the observer fires (after 150ms)', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const chart = await api.getChart(el)
      expect(chart).toBeTruthy()
      expect(chart!.resize).not.toHaveBeenCalled()

      ResizeObserverInstances[0].trigger()
      // within debounce window
      vi.advanceTimersByTime(100)
      expect(chart!.resize).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60)
      expect(chart!.resize).toHaveBeenCalledTimes(1)
    })

    it('does not resize a disposed chart', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const chart = await api.getChart(el)
      chart!.isDisposed = vi.fn(() => true)
      ResizeObserverInstances[0].trigger()
      vi.advanceTimersByTime(200)
      expect(chart!.resize).not.toHaveBeenCalled()
    })
  })

  describe('waitForContainerReady', () => {
    it('returns true immediately when the element already has non-zero size', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const p = api.waitForContainerReady(el)
      // No setTimeout should be needed for the ready case.
      const result = await p
      expect(result).toBe(true)
    })

    it('returns false after the timeout when size never arrives', async () => {
      const { api } = withChart()
      const el = makeZeroEl()
      const p = api.waitForContainerReady(el, 100)
      await vi.runAllTimersAsync()
      await expect(p).resolves.toBe(false)
    })
  })

  describe('getChart fallback path (zero-size container)', () => {
    it('applies inline fallback width/height and triggers delayed resize', async () => {
      const { api } = withChart()
      const el = makeZeroEl()
      el.className = 'chart h-[300px]'

      const p = api.getChart(el)
      await vi.runAllTimersAsync()
      const chart = await p

      expect(chart).toBeTruthy()
      expect(initMock).toHaveBeenCalledWith(el)
      // height inferred from tailwind class
      expect(el.style.height).toBe('300px')
      // some non-empty width applied
      expect(el.style.width).toMatch(/^(\d+|NaN)px$/)
      // the fallback timer eventually triggers resize at least once
      expect(chart!.resize).toHaveBeenCalled()
    })

    it('uses fallback height 280 when no tailwind class is present', async () => {
      const { api } = withChart()
      const el = makeZeroEl()
      el.className = ''
      const p = api.getChart(el)
      await vi.runAllTimersAsync()
      await p
      expect(el.style.height).toBe('280px')
    })
  })

  describe('withDark', () => {
    it('returns user option unchanged in light mode', () => {
      document.documentElement.classList.remove('dark')
      const { api } = withChart()
      const chart = createdCharts.length
        ? createdCharts[0]
        : ({ isDisposed: vi.fn(), resize: vi.fn(), dispose: vi.fn() } as unknown as ECharts)
      const userOption: EChartsOption = { title: { text: 'X' } }
      const merged = api.withDark(chart, userOption)
      // In light mode the merged object equals the user option (dark spread is empty)
      // but is a fresh object (withDark always shallow-copies).
      expect(merged).toEqual(userOption)
      expect(merged).not.toBe(userOption)
      expect(merged.textStyle).toBeUndefined()
      expect(merged.backgroundColor).toBeUndefined()
    })

    it('merges dark fallback values in dark mode; user option wins on conflicts', () => {
      document.documentElement.classList.add('dark')
      const { api } = withChart()
      const chart = { isDisposed: vi.fn(), resize: vi.fn(), dispose: vi.fn() } as unknown as ECharts
      const userOption: EChartsOption = { backgroundColor: 'red' }
      const merged = api.withDark(chart, userOption)
      // backgroundColor from option overrides the dark default
      expect(merged.backgroundColor).toBe('red')
      // dark defaults present
      expect(merged.textStyle).toEqual({ color: '#E5EAF3' })
      expect(merged.legend).toEqual({ textStyle: { color: '#E5EAF3' } })
      expect(merged.tooltip).toEqual({
        backgroundColor: '#1d1e1f',
        borderColor: '#4C4D4F',
        textStyle: { color: '#E5EAF3' }
      })
      document.documentElement.classList.remove('dark')
    })
  })

  describe('isDarkMode', () => {
    it('reflects the html.dark class', () => {
      const { api } = withChart()
      document.documentElement.classList.remove('dark')
      expect(api.isDarkMode()).toBe(false)
      document.documentElement.classList.add('dark')
      expect(api.isDarkMode()).toBe(true)
      document.documentElement.classList.remove('dark')
    })
  })

  describe('resize()', () => {
    it('debounces resize of all cached instances by 150ms', async () => {
      const { api } = withChart()
      const el1 = makeReadyEl()
      const el2 = makeReadyEl()
      const c1 = await api.getChart(el1)
      const c2 = await api.getChart(el2)
      // no resize yet
      expect(c1!.resize).not.toHaveBeenCalled()
      api.resize()
      vi.advanceTimersByTime(100)
      expect(c1!.resize).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60)
      expect(c1!.resize).toHaveBeenCalledTimes(1)
      expect(c2!.resize).toHaveBeenCalledTimes(1)
    })

    it('cancels the pending resize on a subsequent call', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const c = await api.getChart(el)
      api.resize()
      vi.advanceTimersByTime(100)
      api.resize() // restart the debounce
      vi.advanceTimersByTime(100)
      expect(c!.resize).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60)
      expect(c!.resize).toHaveBeenCalledTimes(1)
    })

    it('skips disposed instances', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const c = await api.getChart(el)
      c!.isDisposed = vi.fn(() => true)
      api.resize()
      vi.advanceTimersByTime(200)
      expect(c!.resize).not.toHaveBeenCalled()
    })
  })

  describe('dispose()', () => {
    it('disposes a specific element and disconnects its observer', async () => {
      const { api } = withChart()
      const el1 = makeReadyEl()
      const el2 = makeReadyEl()
      const c1 = await api.getChart(el1)
      const c2 = await api.getChart(el2)
      // one observer per element
      expect(ResizeObserverInstances).toHaveLength(2)

      api.dispose(el1)
      expect(c1!.dispose).toHaveBeenCalledTimes(1)
      // cache cleared so a fresh init would happen
      const fresh = await api.getChart(el1)
      expect(fresh).not.toBe(c1)
      expect(initMock).toHaveBeenCalledTimes(3) // 2 initial + 1 fresh
      // second element untouched
      expect(c2!.dispose).not.toHaveBeenCalled()
    })

    it('disposes all instances and disconnects all observers', async () => {
      const { api } = withChart()
      const el1 = makeReadyEl()
      const el2 = makeReadyEl()
      const c1 = await api.getChart(el1)
      const c2 = await api.getChart(el2)

      api.dispose()
      expect(c1!.dispose).toHaveBeenCalledTimes(1)
      expect(c2!.dispose).toHaveBeenCalledTimes(1)
      ResizeObserverInstances.forEach((o) => expect(o.disconnected).toBe(true))
    })

    it('is a no-op for already-disposed instances', async () => {
      const { api } = withChart()
      const el = makeReadyEl()
      const c = await api.getChart(el)
      c!.isDisposed = vi.fn(() => true)
      api.dispose()
      expect(c!.dispose).not.toHaveBeenCalled()
    })

    it('dispose(el) cancels the pending fallback timer before the container is recreated (b547)', async () => {
      const { api, wrapper } = withChart()
      const el = makeZeroEl()
      const pending = api.getChart(el)
      await vi.advanceTimersByTimeAsync(2100)
      const first = await pending
      expect(first).toBeTruthy()

      api.dispose(el)
      Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true })
      Object.defineProperty(el, 'offsetHeight', { value: 100, configurable: true })
      const fresh = await api.getChart(el)
      expect(fresh).not.toBe(first)

      vi.advanceTimersByTime(600)
      expect(fresh!.resize, '旧实例的 fallback 定时器不得迟到 resize 新实例').not.toHaveBeenCalled()
      expect(first!.resize).not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('dispose() cancels pending fallback timers across all containers (b547)', async () => {
      const { api, wrapper } = withChart()
      const el = makeZeroEl()
      const pending = api.getChart(el)
      await vi.advanceTimersByTimeAsync(2100)
      const first = await pending
      expect(first).toBeTruthy()

      api.dispose()
      Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true })
      Object.defineProperty(el, 'offsetHeight', { value: 100, configurable: true })
      const fresh = await api.getChart(el)
      expect(fresh).not.toBe(first)

      vi.advanceTimersByTime(600)
      expect(fresh!.resize).not.toHaveBeenCalled()
      wrapper.unmount()
    })
  })

  describe('component unmount cleanup', () => {
    it('auto-disposes all charts and cancels pending timers on unmount', async () => {
      const { api, wrapper } = withChart()
      const el = makeReadyEl()
      const chart = await api.getChart(el)
      api.resize() // arm the debounce timer

      wrapper.unmount()
      expect(chart!.dispose).toHaveBeenCalledTimes(1)
      // advance past 150ms; the debounced resize should NOT fire because the
      // timer was cleared on unmount.
      vi.advanceTimersByTime(200)
      expect(chart!.resize).not.toHaveBeenCalled()
    })

    it('unmount is safe with no live instances', () => {
      const { wrapper } = withChart()
      expect(() => wrapper.unmount()).not.toThrow()
    })

    it('b516：等待零尺寸容器期间卸载，不得在卸载后新建实例/ResizeObserver', async () => {
      const { api, wrapper } = withChart()
      const el = makeZeroEl()
      const pending = api.getChart(el)
      // 让 waitForContainerReady 进入等待循环后再卸载
      await vi.advanceTimersByTimeAsync(20)
      wrapper.unmount()
      await vi.advanceTimersByTimeAsync(3000)
      await expect(pending).resolves.toBeNull()
      expect(initMock).not.toHaveBeenCalled()
      expect(ResizeObserverInstances).toHaveLength(0)
    })

    it('b516：卸载后 waitForRef 及时返回 null，不再空等超时', async () => {
      const { api, wrapper } = withChart()
      wrapper.unmount()
      await expect(api.waitForRef(() => null, 1500)).resolves.toBeNull()
    })
  })

  describe('ResizeObserver not defined branch', () => {
    it('does not throw when ResizeObserver is missing', async () => {
      // Re-stub to make `typeof ResizeObserver === 'undefined'` false path.
      vi.unstubAllGlobals()
      // Explicitly remove the global so the check hits the false branch.
      const g = globalThis as unknown as Record<string, unknown>
      const saved = g.ResizeObserver
      g.ResizeObserver = undefined
      try {
        const { api } = withChart()
        const el = makeReadyEl()
        const chart = await api.getChart(el)
        expect(chart).toBeTruthy()
        expect(initMock).toHaveBeenCalledWith(el)
      } finally {
        g.ResizeObserver = saved
      }
    })
  })

  // ---------------------------------------------------------------------------
  // waitForRef — regression lock for the b73 cache-overview blank-chart defect.
  //
  // Real failure shape (mechanically reproduced in the browser before the fix):
  // `<Transition mode="out-in">` keeps the *old* branch mounted until its leave
  // finishes, so reading a template ref right after `await nextTick()` yields
  // `null`. `getChart(null)` returns `null`, and the caller's
  // `if (!chart) return` skipped BOTH charts — two 420px blank cards, no error
  // hint, until the theme watcher re-rendered them.
  // ---------------------------------------------------------------------------
  describe('waitForRef', () => {
    it('resolves immediately when the element is already present', async () => {
      const { api, wrapper } = withChart()
      const el = document.createElement('div')
      document.body.appendChild(el)
      try {
        await expect(api.waitForRef(() => el)).resolves.toBe(el)
      } finally {
        el.remove()
        wrapper.unmount()
      }
    })

    it('waits for a late mount that a single nextTick would miss', async () => {
      const { api, wrapper } = withChart()
      const el = document.createElement('div')
      let mounted: HTMLElement | null = null
      // 模拟 `<Transition mode="out-in">` 的迟到插入：leave 结束后节点才进 DOM。
      setTimeout(() => {
        document.body.appendChild(el)
        mounted = el
      }, 40)
      const pending = api.waitForRef(() => mounted, 2000)
      // 控制组：旧写法"await nextTick 就够"确实拿不到节点，否则本锁是虚锁。
      await nextTick()
      expect(mounted).toBeNull()
      await vi.advanceTimersByTimeAsync(120)
      await expect(pending).resolves.toBe(el)
      el.remove()
      wrapper.unmount()
    })

    it('gives up with null instead of hanging forever', async () => {
      const { api, wrapper } = withChart()
      const pending = api.waitForRef(() => null, 80)
      await vi.advanceTimersByTimeAsync(150)
      await expect(pending).resolves.toBeNull()
      wrapper.unmount()
    })

    it('passes the node through getChart so a late mount still paints', async () => {
      // The composable pair is the actual call shape used by CacheOverview:
      // getChart(await waitForRef(...)). Locks "waiting then painting" as one
      // contract — a `getChart(ref.value!)` regression (no waiting) yields zero charts.
      const { api, wrapper } = withChart()
      const el = makeReadyEl()
      let mounted: HTMLElement | null = null
      setTimeout(() => {
        document.body.appendChild(el)
        mounted = el
      }, 40)
      const pending = api.waitForRef(() => mounted, 2000).then((node) => api.getChart(node))
      await vi.advanceTimersByTimeAsync(150)
      const chart = await pending
      expect(chart).toBeTruthy()
      expect(initMock).toHaveBeenCalledWith(el)
      el.remove()
      wrapper.unmount()
    })
  })

  // ---------------------------------------------------------------------------
  // b155 项2 — KeepAlive 失活轴 × 逐容器防抖。
  //
  // 立案是两条互相独立的实测缺陷（取证读数见台账 b155 §2）：
  //  · 轴缺失：缓存子树被搬进未挂进文档的容器 ⇒ 六个容器各来一条"尺寸变 0×0"的
  //    ResizeObserver 通知，回调照原样 `resize()` ⇒ 画布缓冲被刷成 0×0，
  //    用户回到这一页看到一屏空白图，而且没有任何报错；
  //  · 共享防抖：观察者回调与页级 `resize()` **共用同一个 `resizeTimer`**，而通知体
  //    只 resize「触发这一条通知的那一个元素」⇒ 同帧六条通知互相取消、只有最后一条执行
  //    （实测 `roByPhase.back = 6`、通知尺寸逐条正确，回来仍是 5 张 0×0）。
  // 两条坏法在读数上不同形，所以各有一支用例；而"只有最后一条执行"这一支的正控就是
  // 下面第 1 条——它在改造前的形状下必然红（c1 一次都不调）。
  //
  // 宿主必须套**真 `<KeepAlive>` + 嵌套面板**：真实消费点（`CacheOverview.vue`）是缓存
  // 页面的子组件而不是路由组件本身，"后代收得到钩子"这一前提由
  // `useActivatedEvents.test.ts` 的前提腿单独作证（㉓）。
  // ---------------------------------------------------------------------------
  describe('失活轴 × 逐容器防抖（b155 项2）', () => {
    function withChartInKeepAlive() {
      let api: ReturnType<typeof useChart> | undefined
      const panel = defineComponent({
        name: 'chart-panel',
        setup() {
          api = useChart()
          return () => null
        }
      })
      const page = defineComponent({
        name: 'chart-page',
        components: { panel },
        template: '<div class="chart-page"><panel /></div>'
      })
      const other = defineComponent({ name: 'other-page', template: '<div class="other-page" />' })
      const showPage = ref(true)
      const host = defineComponent({
        components: { page, other },
        setup: () => ({ showPage }),
        template: '<div><KeepAlive><page v-if="showPage" key="page" /><other v-else key="other" /></KeepAlive></div>'
      })
      const wrapper = mount(host)
      return { api: api!, wrapper, showPage }
    }

    async function settle(showPage: Ref<boolean>, value: boolean): Promise<void> {
      showPage.value = value
      await nextTick()
    }

    /** 观察者 → 防抖 → resize 的整条链（防抖 150ms，给足余量） */
    function runDebounce(): void {
      vi.advanceTimersByTime(200)
    }

    it('两张图同帧各来一条通知时都必须重算（共享防抖定时器的旧形状只算最后一张）', async () => {
      const { api, wrapper } = withChartInKeepAlive()
      const el1 = makeReadyEl()
      const el2 = makeReadyEl()
      const c1 = await api.getChart(el1)
      const c2 = await api.getChart(el2)
      expect(ResizeObserverInstances).toHaveLength(2)

      ResizeObserverInstances[0].trigger()
      ResizeObserverInstances[1].trigger()
      runDebounce()

      expect(c1!.resize, '第 1 条通知被第 2 条取消 = 回到这一页时它是 0×0 的那一张').toHaveBeenCalledTimes(1)
      expect(c2!.resize).toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('同一个容器的连续通知仍然只算一次（防抖语义没被逐容器化改掉）', async () => {
      const { api, wrapper } = withChartInKeepAlive()
      const el = makeReadyEl()
      const c = await api.getChart(el)

      ResizeObserverInstances[0].trigger()
      vi.advanceTimersByTime(80)
      ResizeObserverInstances[0].trigger()
      vi.advanceTimersByTime(80)
      ResizeObserverInstances[0].trigger()
      runDebounce()

      expect(c!.resize, '逐容器 ≠ 逐通知：抖动一次算一次会把画布重算成刷屏').toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('失活期间的容器通知不得动画布，回到屏上补一轮', async () => {
      const { api, wrapper, showPage } = withChartInKeepAlive()
      const el = makeReadyEl()
      const c = await api.getChart(el)

      await settle(showPage, false)
      ResizeObserverInstances[0].trigger()
      runDebounce()
      expect(c!.resize, '按 0×0 重算就是把画布缓冲刷成 0×0（缺陷本身）').not.toHaveBeenCalled()

      await settle(showPage, true)
      runDebounce()
      expect(c!.resize, '回来必须按"此刻的尺寸"重算一次，否则屏上还是那张空白图').toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('resize()（页级全量重算）同样过轴：调用方不止 window resize', async () => {
      // 缓存概览页把它挂在 `document.visibilitychange` 上，而"标签页重新可见"≠"页面回到屏上"：
      // 失活期间切回标签页照样会把画布刷成 0×0。轴补在公共入口上，页面就不必各记各的监听通道。
      const { api, wrapper, showPage } = withChartInKeepAlive()
      const el = makeReadyEl()
      const c = await api.getChart(el)

      await settle(showPage, false)
      api.resize()
      runDebounce()
      expect(c!.resize).not.toHaveBeenCalled()

      await settle(showPage, true)
      runDebounce()
      expect(c!.resize, '轴要盖住 resize() 这个公共入口，而不是只盖观察者').toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('dispose(el) 取消该容器还没执行的防抖（释放之后不得再碰已销毁实例）', async () => {
      const { api, wrapper } = withChartInKeepAlive()
      const el = makeReadyEl()
      const c = await api.getChart(el)

      ResizeObserverInstances[0].trigger()
      api.dispose(el)
      runDebounce()
      expect(c!.resize, '防抖留在队列里 = 定时器到点时对着已释放的实例算尺寸').not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('卸载取消所有在途的逐容器防抖（与既有"卸载取消 resize 防抖"同一条纪律的另一半）', async () => {
      const { api, wrapper } = withChartInKeepAlive()
      const el = makeReadyEl()
      const c = await api.getChart(el)

      ResizeObserverInstances[0].trigger()
      wrapper.unmount()
      runDebounce()
      expect(c!.resize).not.toHaveBeenCalled()
    })

    it('同一容器释放后重新挂载：不撞键、且新实例仍会随尺寸重算', async () => {
      // 挡两种相反退化：① 键写成固定串 ⇒ 第二个容器（这里第二个元素在上一条用例里）就抛
      // "事件键重复"，`getChart` 直接 reject；② 每次 observe 都新建一个键且不回写
      // `fitHandlers` ⇒ 同一个元素反复进出时记账翻倍，回来会连打多次尺寸。
      const { api, wrapper } = withChartInKeepAlive()
      const el = makeReadyEl()
      const first = await api.getChart(el)
      api.dispose(el)

      const second = await api.getChart(el)
      expect(second).not.toBe(first)
      expect(ResizeObserverInstances).toHaveLength(2)

      ResizeObserverInstances[1].trigger()
      runDebounce()
      expect(second!.resize, '重新挂载的容器必须仍然自适应（键复用不是把回调接到旧实例上）').toHaveBeenCalledTimes(1)
      expect(first!.resize).not.toHaveBeenCalled()
      wrapper.unmount()
    })
  })
})
