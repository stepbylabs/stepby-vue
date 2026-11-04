/**
 * window resize 单一通道（b155 项2）
 *
 * ## 判据形状为什么长这样
 *
 * - **事件走真通道**：`window.dispatchEvent(new Event('resize'))`，不手调处理器——
 *   "接线在 onMounted 里、监听其实没挂上"这一族只有真派发才看得见（b154 变异 F 同族）；
 * - **注册与解绑必须是同一只函数**：`guard()` 每次调用返回新闭包，解绑时若重新构造一个，
 *   `removeEventListener` 按引用比较 ⇒ 静默失败，卸载后的页仍接在事件源上。所以这里
 *   把 `addEventListener` 收到的实参抠出来，与 `removeEventListener` 收到的**逐引用相等**判；
 * - **失活两向成对**：只断"失活期不执行"的话，"永远不执行"也能全绿（⑭），
 *   所以每一支都配方向相反的对照组（回来必须补一轮 / 非缓存组件必须立刻执行）；
 * - 抛错那一支**直接调捕获到的那只绑定函数**而不是 dispatch：jsdom 会把监听器里的异常
 *   吞进自己的 virtual console（报成 uncaught error 而不是让 `dispatchEvent` 抛），
 *   用它当通道就证不了"异常不会回到浏览器的事件派发循环"（㉓：夹具的形状要等于结论的形状）。
 *
 * 宿主一律用**嵌套**形状（页面 → 面板），因为真实消费点就是这么写的
 * （`CacheOverview.vue` 是缓存页面的子组件而非路由组件本身）；
 * "后代收得到 KeepAlive 钩子"这一前提由 `useActivatedEvents.test.ts` 的前提腿单独作证。
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { useWindowResize } from './useWindowResize'

const mounted: VueWrapper[] = []

function mountHost(host: ReturnType<typeof defineComponent>): VueWrapper {
  const w = mount(host)
  mounted.push(w)
  return w
}

afterEach(() => {
  // 通道把监听挂在 window 上：不卸载就会把上一轮的监听带进下一轮（b113 跨用例污染同族）
  mounted.splice(0).forEach((w) => w.unmount())
  vi.restoreAllMocks()
})

/** 抠出 window 上 resize 的注册/解绑调用（同时**照常执行原实现**，真派发才有观众）。 */
function spyOnWindowListeners(): {
  added: Array<{ type: string; fn: EventListener }>
  removed: Array<{ type: string; fn: EventListener }>
} {
  const added: Array<{ type: string; fn: EventListener }> = []
  const removed: Array<{ type: string; fn: EventListener }> = []
  const a = window.addEventListener.bind(window)
  const r = window.removeEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject) => {
    added.push({ type, fn: fn as EventListener })
    a(type, fn as EventListenerOrEventListenerObject)
  }) as typeof window.addEventListener)
  vi.spyOn(window, 'removeEventListener').mockImplementation(((
    type: string,
    fn: EventListenerOrEventListenerObject
  ) => {
    removed.push({ type, fn: fn as EventListener })
    r(type, fn as EventListenerOrEventListenerObject)
  }) as typeof window.removeEventListener)
  return { added, removed }
}

interface HarnessOptions {
  cached: boolean
  /** 在同一个 setup 里调用通道两次（撞键探针用） */
  twice?: boolean
}

/**
 * 真 `<KeepAlive>` 宿主 + **嵌套**面板：`cached=false` 时面板不在缓存子树里（对照组）。
 * `fns` 交出注册在 window 上的那只绑定函数，抛错那一条要直接按它调。
 */
function harness(handler: () => void, { cached, twice = false }: HarnessOptions) {
  const panel = defineComponent({
    name: 'panel',
    setup() {
      useWindowResize(handler)
      if (twice) useWindowResize(handler)
      return () => null
    }
  })
  const page = defineComponent({ name: 'page', components: { panel }, template: '<div class="page"><panel /></div>' })
  const other = defineComponent({ name: 'other', template: '<div class="other" />' })
  const showPage = ref(true)
  const inner = cached
    ? '<KeepAlive><page v-if="showPage" key="page" /><other v-else key="other" /></KeepAlive>'
    : '<page v-if="showPage" key="page" /><other v-else key="other" />'
  const host = defineComponent({
    components: { page, other },
    setup: () => ({ showPage }),
    template: `<div>${inner}</div>`
  })
  return { host, showPage }
}

async function fireResize(): Promise<void> {
  window.dispatchEvent(new Event('resize'))
}

describe('useWindowResize × KeepAlive 失活轴（b155 项2）', () => {
  it('在屏时真 resize 事件立刻执行（监听确实挂上了，不是只写了个函数）', async () => {
    const handler = vi.fn()
    const sp = spyOnWindowListeners()
    const h = harness(handler, { cached: true })
    mountHost(h.host)

    expect(
      sp.added.filter((c) => c.type === 'resize'),
      '通道必须在 window 上挂 resize'
    ).toHaveLength(1)
    await fireResize()
    expect(handler, '在屏时一次都不能少').toHaveBeenCalledTimes(1)
  })

  it('失活期间的 resize 不干活，回到屏上补一轮（视口可能已经变了）', async () => {
    const handler = vi.fn()
    const h = harness(handler, { cached: true })
    mountHost(h.host)

    h.showPage.value = false
    await nextTick()
    await fireResize()
    expect(handler, '人不在这一页时不得按 0 尺寸重算画布（缺陷形状：回来是一屏空白图）').not.toHaveBeenCalled()

    h.showPage.value = true
    await nextTick()
    expect(handler, '回来必须重算一次，否则屏上仍是离开时的尺寸').toHaveBeenCalledTimes(1)
  })

  it('失活期间多次 resize 只补一轮（resize 风暴不该在回来时打 N 次）', async () => {
    const handler = vi.fn()
    const h = harness(handler, { cached: true })
    mountHost(h.host)

    h.showPage.value = false
    await nextTick()
    await fireResize()
    await fireResize()
    await fireResize()
    h.showPage.value = true
    await nextTick()
    expect(handler, '同键多次属"可合并"那一侧：重算一次就拿到全部尺寸').toHaveBeenCalledTimes(1)
  })

  it('卸载即解绑，且解绑的是注册时那只函数（引用不同＝静默解不掉）', async () => {
    const handler = vi.fn()
    const sp = spyOnWindowListeners()
    const panel = defineComponent({
      name: 'panel',
      setup() {
        useWindowResize(handler)
        return () => null
      }
    })
    const w = mountHost(defineComponent({ components: { panel }, template: '<panel />' }))

    const added = sp.added.filter((c) => c.type === 'resize')
    w.unmount()
    const removed = sp.removed.filter((c) => c.type === 'resize')
    expect(removed, '通道必须自己解绑（调用点不再写 removeEventListener）').toHaveLength(1)
    expect(removed[0].fn, '解绑的必须是同一只绑定函数——重新构造一个就解不掉').toBe(added[0].fn)

    await fireResize()
    expect(handler, '卸载后不得再有任何一次执行（页面已经没了）').toHaveBeenCalledTimes(0)
  })

  it('处理器抛错不得逸出（异常回到浏览器派发循环会带崩 window 上其他订阅者）', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sp = spyOnWindowListeners()
    const boom = defineComponent({
      name: 'boom',
      setup() {
        useWindowResize(() => {
          throw new Error('resize 处理器炸了')
        })
        return () => null
      }
    })
    mountHost(defineComponent({ components: { boom }, template: '<boom />' }))

    const run = sp.added.find((c) => c.type === 'resize')!.fn
    // `EventListener` 的签名要求实参，而 jsdom 派发时给的是 `Event` ⇒ 交一只真事件，
    // 空实参在这里既是类型错（TS2554）也是形状不忠实（生产通道永远拿到带 type 的事件对象）。
    expect(() => run(new Event('resize')), '抛错必须吞在包装层里').not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (import.meta.env.DEV) expect(errorSpy, '吞掉不等于无痕（否则这一族的故障永远查不到）').toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('同一组件里调用两次不得撞键（每调用各持一份轴）', async () => {
    // 挡的形状：把 `'window-resize'` 这个键提到模块级共享的 runs 上 ⇒ 第二次调用即抛
    // "事件键重复"，而抛错发生在 setup 里 = 整个页面挂载失败（白屏，比不补轴坏得多）。
    const handler = vi.fn()
    const sp = spyOnWindowListeners()
    const h = harness(handler, { cached: true, twice: true })
    expect(() => mountHost(h.host)).not.toThrow()
    expect(
      sp.added.filter((c) => c.type === 'resize'),
      '两次调用 = 两只监听'
    ).toHaveLength(2)
    await fireResize()
    expect(handler, '两个处理器都要跑（各管各的图）').toHaveBeenCalledTimes(2)
  })

  it('对照组：不在缓存子树里的组件完全透明（默认 inTree=true 是承重的）', async () => {
    // 全站大量页面**不**被缓存（`is_cache='1'` 的、以及登录页/锁屏页这类静态路由）。
    // 若把默认值取成 false，它们的 resize 会一次都不执行——窗口改尺寸后图表停在旧缓冲，
    // 而这条退化在"缓存页"的用例里完全看不出来（那边失活/激活的读数恰好也对）。
    const handler = vi.fn()
    const sp = spyOnWindowListeners()
    const h = harness(handler, { cached: false })
    mountHost(h.host)

    expect(
      sp.added.filter((c) => c.type === 'resize'),
      '非缓存页同样要挂上监听'
    ).toHaveLength(1)
    await fireResize()
    expect(handler, '没有 activated 可依赖的组件必须照旧立刻处理').toHaveBeenCalledTimes(1)
    await fireResize()
    expect(handler, '非缓存页没有"失活"这一态：每一次 resize 都得跑').toHaveBeenCalledTimes(2)
  })
})
