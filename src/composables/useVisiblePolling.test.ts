/**
 * 轮询纪律的回归锁（b113）。
 *
 * 立的案：三处轮询三种坏法——`useAutoRefresh` 恢复后不立即取数、`monitor/server` 后台
 * 照样 2s 一请求、`report/view` 隐藏期间照跑且"隐藏时改间隔"永远不再启动。
 * 本文件钉统一实现的四条语义（全部是行为判据，不是文本断言）：
 * 1. 按 interval 轮询，且**在途不叠加**（慢请求不堆成并发）；
 * 2. 隐藏即停；可见**立即补一次**再续排；
 * 3. interval = 0 关闭（连恢复也不取数）；
 * 4. 卸载即停（可见性回调与定时器都不再驱动请求）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, nextTick, onMounted, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import { useVisiblePolling } from './useVisiblePolling'

function harness(cb: () => void | Promise<void>, interval: Ref<number>) {
  return defineComponent({
    setup() {
      const poller = useVisiblePolling(cb, () => interval.value)
      return { poller }
    },
    template: '<div />'
  })
}

async function setHidden(hidden: boolean): Promise<void> {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new Event('visibilitychange'))
  await nextTick()
}

describe('useVisiblePolling（b113）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  it('按间隔轮询；隐藏立即停、可见立即补一次再续排', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const w = mount(harness(cb, interval))
    ;(w.vm as unknown as { poller: { start: () => void } }).poller.start()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(2)

    await setHidden(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '隐藏期间不得再发请求').toHaveBeenCalledTimes(2)

    await setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '回到前台必须立即取一次，而不是再等一个周期').toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(4)
    w.unmount()
  })

  it('在途不叠加：慢回调期间即使跨过多个周期也只发一次', async () => {
    let resolveRun: (() => void) | null = null
    const cb = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve
        })
    )
    const interval = ref(1000)
    const w = mount(harness(cb, interval))
    ;(w.vm as unknown as { poller: { start: () => void } }).poller.start()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '第一个请求未结束前不得再发').toHaveBeenCalledTimes(1)

    resolveRun!()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('interval = 0 关闭：不排期，恢复可见也不取数', async () => {
    const cb = vi.fn()
    const interval = ref(0)
    const w = mount(harness(cb, interval))
    ;(w.vm as unknown as { poller: { start: () => void } }).poller.start()

    await vi.advanceTimersByTimeAsync(5000)
    expect(cb).not.toHaveBeenCalled()

    await setHidden(true)
    await setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '关闭态不得借"恢复可见"偷偷取数').not.toHaveBeenCalled()
    w.unmount()
  })

  it('Infinity / NaN 间隔按关闭处理：不排期，恢复可见也不取数', async () => {
    const cb = vi.fn()
    const interval = ref(Number.POSITIVE_INFINITY)
    const w = mount(harness(cb, interval))
    const vm = w.vm as unknown as { poller: { start: () => void } }
    vm.poller.start()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, 'Infinity 间隔不得被 setTimeout 当成 0/1ms 忙轮询').not.toHaveBeenCalled()

    await setHidden(true)
    await setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, 'Infinity 间隔恢复可见同样不得取数').not.toHaveBeenCalled()

    interval.value = Number.NaN
    vm.poller.start()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, 'NaN 间隔不得排期').not.toHaveBeenCalled()

    // 恢复有效间隔后可重新启动（非有限值只当关闭，不破坏后续启动）
    interval.value = 1000
    vm.poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('stop 后不再轮询；再次 start 恢复', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const w = mount(harness(cb, interval))
    const vm = w.vm as unknown as { poller: { start: () => void; stop: () => void } }
    vm.poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    vm.poller.stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb).toHaveBeenCalledTimes(1)

    vm.poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('卸载即停：卸载后可见性变化与时间推进都不再触发回调', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const w = mount(harness(cb, interval))
    ;(w.vm as unknown as { poller: { start: () => void } }).poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    w.unmount()
    await setHidden(true)
    await setHidden(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '卸载后不得再有任何轮询').toHaveBeenCalledTimes(1)
  })

  it('回调抛错不得中断后续轮询（错误吞在实现里，排期继续）', async () => {
    const cb = vi.fn(() => {
      throw new Error('boom')
    })
    const interval = ref(1000)
    const w = mount(harness(cb, interval))
    ;(w.vm as unknown as { poller: { start: () => void } }).poller.start()

    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  // 上面六条都挂在**没有 KeepAlive 的宿主**上，它们共同构成这一族的对照组：
  // `onActivated`/`onDeactivated` 只在 KeepAlive 子树里触发，所以 `inTree` 取默认值 true
  // 时新加的那一轴对非缓存页面一字不改行为（若默认值取 false，这六条会一起红）。
})

/**
 * b154：`<KeepAlive>` 的第二条轴。
 *
 * 立的案不是推理而是实测：进 `/monitor/server` 后切到 `/system/user` 停 12 秒，
 * 来自 `/monitor/server` 的请求 3 条（`tests/e2e/_tmp/b154_bg_poll_probe.mjs`）——
 * 三条纪律全在位，但"人离开了这一页"不在 `document.hidden` 的语义里。
 * 宿主必须是**真 `<KeepAlive>` + 真路由式切换**：手工调 `instance.deactivated` 那种夹具
 * 造不出 Vue 的缓存/复用路径，实现写错也照样绿（㉓）。
 */
describe('useVisiblePolling × KeepAlive（b154）', () => {
  type StartMode = 'manual' | 'setup' | 'mounted'

  let showChild = ref(true)

  /**
   * 真 `<KeepAlive>` 宿主 + 分支切换。
   *
   * `startMode` 三种都对应当前生产码里的真实写法：
   * - `setup`：`components/SwUpdateNotice/index.vue` 在 setup 里直接 `polling.start()`；
   * - `mounted`：`composables/useAutoRefresh.ts` 在 `onMounted` 里 `poller.start()`
   *   —— 而 Vue 的次序是 mounted 钩子之后才跑 activated，所以**首次 activated 时 active 已为真**，
   *   "首次不补采"那一轴正是在这一刻受力（夹具形状必须等于产出形状，㉓）；
   * - `manual`：测试自己控制时点（用于"切走/切回"这类与启动次序无关的判据）。
   */
  function keepAliveHarness(cb: () => void | Promise<void>, interval: Ref<number>, startMode: StartMode = 'manual') {
    const child = defineComponent({
      setup() {
        const poller = useVisiblePolling(cb, () => interval.value)
        if (startMode === 'setup') poller.start()
        onMounted(() => {
          if (startMode === 'mounted') poller.start()
        })
        return { poller }
      },
      template: '<div class="child" />'
    })
    const other = defineComponent({ template: '<div class="other" />' })
    showChild = ref(true)
    const host = defineComponent({
      components: { child, other },
      setup() {
        return { showChild }
      },
      template: '<KeepAlive><child v-if="showChild" key="child" /><other v-else key="other" /></KeepAlive>'
    })
    return { host, child }
  }

  /** 取缓存子组件上的轮询句柄（切走/切回后仍是同一个实例，句柄不换）。 */
  function pollerOf(w: ReturnType<typeof mount>, child: ReturnType<typeof defineComponent>) {
    return w.findComponent(child).vm as unknown as { poller: { start: () => void; stop: () => void } }
  }

  async function park(): Promise<void> {
    showChild.value = false
    await nextTick()
  }

  async function revisit(): Promise<void> {
    showChild.value = true
    await nextTick()
  }

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  it('切走即停：离开缓存页期间一次都不取；回来立刻补采一次并续排', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval)
    const w = mount(h.host)
    pollerOf(w, h.child).poller.start()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    await park()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '人不在这一页时不得继续取数').toHaveBeenCalledTimes(1)

    await revisit()
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '回到缓存页必须补采一次（屏上是离开那一刻的数据）').toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb, '补采之后排期必须接上').toHaveBeenCalledTimes(3)
    w.unmount()
  })

  it('首次挂载不补采（setup 里就 start 的形状：SwUpdateNotice）', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval, 'setup')
    const w = mount(h.host)

    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '挂载即 activated，此刻补采等于给每次进页凭空 +1 枪').not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    // 对照组：真的失活过再回来就必须补采（否则上面这条只是"永远不补"的假修复）
    await park()
    await revisit()
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '失活过一次之后必须补采').toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('首次挂载不补采（onMounted 里 start 的形状：useAutoRefresh）', async () => {
    // Vue 的次序是 mounted 钩子跑完才跑 activated ⇒ 这一支才是 /monitor/server 的真形状：
    // 去掉 everDeactivated 那道闸，每进一次会被缓存的轮询页都多打一枪。
    const cb = vi.fn()
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval, 'mounted')
    const w = mount(h.host)

    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '首屏由页面自己取，activated 不得再补一次').not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    await park()
    await revisit()
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '失活过之后回来必须补采').toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('失活期间标签页转可见也不得取数（两轴交互：隐藏恢复回调会把缓存页叫醒）', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval)
    const w = mount(h.host)
    pollerOf(w, h.child).poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    await park()
    await setHidden(true)
    await setHidden(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '可见性恢复回调必须也看在树状态').toHaveBeenCalledTimes(1)

    await revisit()
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '回到这一页时才补采').toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('在途请求回来时页面已失活：不得续排（回来时按缓存页规则补采一次）', async () => {
    let resolveRun: (() => void) | null = null
    const cb = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve
        })
    )
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval)
    const w = mount(h.host)
    pollerOf(w, h.child).poller.start()

    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    await park()
    resolveRun!()
    await vi.advanceTimersByTimeAsync(5000)
    expect(cb, '失活后才回来的在途请求不得把定时器复活').toHaveBeenCalledTimes(1)

    await revisit()
    await vi.advanceTimersByTimeAsync(0)
    expect(cb, '切回来仍要补采一次').toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('缓存页切走后再切回多次：每轮失活都停、每轮回来都补一次（不累积、不重复注册）', async () => {
    const cb = vi.fn()
    const interval = ref(1000)
    const h = keepAliveHarness(cb, interval)
    const w = mount(h.host)
    pollerOf(w, h.child).poller.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledTimes(1)

    for (let round = 0; round < 3; round += 1) {
      await park()
      await vi.advanceTimersByTimeAsync(5000)
      const before = cb.mock.calls.length
      await revisit()
      await vi.advanceTimersByTimeAsync(0)
      expect(cb, `第 ${round + 1} 轮回来只补一枪（重复注册会变成 2 枪）`).toHaveBeenCalledTimes(before + 1)
      // 排期重新接上，下一轮才是"失活过"的状态
      await vi.advanceTimersByTimeAsync(1000)
    }
    w.unmount()
  })
})
