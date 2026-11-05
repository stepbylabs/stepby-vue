/**
 * 运行时长读数通道（b156 项 #51）。
 *
 * ## 立的案（不是"更优雅"，是两个方向都会读错）
 *
 * 运行监控页此前 `setInterval(() => uptimeSeconds.value += 1, 1000)` 把"服务端跑了多久"
 * 交给**本地数了几拍**：
 * - **偏小**：隐藏标签页的定时器被浏览器节流（Chrome 不可见页至少拉到 1 次/分钟），
 *   而 `/metrics` 校准同属 `useAutoRefresh`、隐藏时同样暂停 ⇒ 回到页面时屏上的秒数比真实
 *   运行时长少掉一整个隐藏时长，且没有任何一处说出来；
 * - **偏大**：keep-alive 接通后切到别的页这一组件**不卸载**，定时器全速自增而没人看。
 *
 * ## 判据形状
 *
 * - **假定时器同时接管 `Date`**（`toFake` 里显式写出）：这一族的结论全是"墙钟走了多久"，
 *   用真 `Date.now` 就得靠 sleep，而 sleep 把"落定"偷偷换成"我等过"（b88 §9 同一条）；
 * - **节流不由我们模拟**：jsdom 没有标签页节流，所以判据取它的**等价后果**——"隐藏期间
 *   一次都没跑"与"回到前台读数一次到位"两条一起成立，才叫漏拍不影响结论；
 * - **两条轴各一条**（隐藏 / KeepAlive 失活）：两条恢复路径写在不同实现里，
 *   只测一条时另一条坏掉照样绿（㉘ 的同一条纪律在轴上的形态）；
 * - **句柄必须按实例取**：`uptimeSeconds` 长在**页面子组件**的 setup state 上，宿主 vm 上
 *   没有这个键——拿宿主读会得到 `undefined`，而 `undefined <= 0` 为假、`toBe(0)` 会红，
 *   所以这里宁可显式 `findComponent(page)`，也不留一个"读不到就当通过"的口子；
 * - **对照组**：校准后不推进也必须停在采样值、卸载后必须不再推进——
 *   否则"永远不动"与"按墙钟动"在同一判据下同形（⑭）；
 * - **"还没取到"与"真的 0 秒"必须由**通道自己**分家（`calibrated`），不能只写在注释里**：
 *   项 #51 落地时注释声称"0 ⇒ 占位"，而服务端刚起来不到一秒时那个数**真的是 0**，
 *   于是页面把一次成功采样说成没取到。判据取两侧各一条：未采样 ⇒ `calibrated=false`、
 *   `calibrate(0)` ⇒ `calibrated=true` 且读数仍是 0——只断"未采样时是 0"的那一条
 *   对两种形状同形（㉔：参考集合不得包含被审对象自己）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, nextTick, ref, type Ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { uptimeSecondsAt, useUptimeClock, type UptimeBase } from './useUptimeClock'

/** 通道句柄在页面子组件上；`uptimeSeconds` / `calibrated` 是 computed，经 vm 代理取到的是值。 */
type ClockVm = { uptimeSeconds: number; calibrated: boolean; calibrate: (seconds: number) => void }

function clockOf(w: VueWrapper, page: ReturnType<typeof defineComponent>): ClockVm {
  return w.findComponent(page).vm as unknown as ClockVm
}

async function setHidden(hidden: boolean): Promise<void> {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new Event('visibilitychange'))
  await nextTick()
}

describe('uptimeSecondsAt（纯函数：采样基准 + 现在）', () => {
  it('墙钟差按整秒加到采样值上，不足一秒不进位', () => {
    const base: UptimeBase = { seconds: 100, sampledAt: 1_000_000 }
    expect(uptimeSecondsAt(base, 1_003_400)).toBe(103)
    expect(uptimeSecondsAt(base, 1_000_999)).toBe(100)
  })

  it('基准缺失给 0——占位由 `calibrated` 决定，这个数本身不承载"有没有取到"', () => {
    // 纯函数只算数，不判"取没取到"；后者是通道那一维（见下面 `calibrated` 的组）。
    // 这里断 0 不是"0 ⇒ 界面占位"的根据——`calibrate(0)` 同样产出 0，而那是成功采样。
    expect(uptimeSecondsAt(null, 9_999_999)).toBe(0)
  })

  it('墙钟倒退不倒着走：停在采样值（休眠唤醒 / 系统时间被改）', () => {
    const base: UptimeBase = { seconds: 100, sampledAt: 1_000_000 }
    expect(uptimeSecondsAt(base, 910_000)).toBe(100)
  })

  it('对照组：正常推进每一整秒都前进一步（"不倒着走"不得写成"永远不动"）', () => {
    const base: UptimeBase = { seconds: 100, sampledAt: 1_000_000 }
    for (let s = 1; s <= 5; s += 1) {
      expect(uptimeSecondsAt(base, base.sampledAt + s * 1000 + 500)).toBe(100 + s)
    }
  })
})

/**
 * 真 `<KeepAlive>` 宿主。`cached=false` 那一支是对照组（全站大量页面不被缓存，
 * 它们没有 activated/deactivated 可依赖，读数必须照旧按墙钟走）。
 */
let showPage: Ref<boolean>

function harness(cached: boolean) {
  const page = defineComponent({
    name: 'uptimePage',
    setup() {
      const { uptimeSeconds, calibrated, calibrate } = useUptimeClock()
      return { uptimeSeconds, calibrated, calibrate }
    },
    template: '<div class="uptime-page">{{ uptimeSeconds }}</div>'
  })
  const other = defineComponent({ name: 'other', template: '<div class="other" />' })
  showPage = ref(true)
  const inner = cached
    ? '<KeepAlive><uptime-page v-if="showPage" key="page" /><other v-else key="other" /></KeepAlive>'
    : '<uptime-page v-if="showPage" key="page" /><other v-else key="other" />'
  const host = defineComponent({
    components: { 'uptime-page': page, other },
    setup: () => ({ showPage }),
    template: `<div>${inner}</div>`
  })
  return { host, page }
}

describe('useUptimeClock × 页面生命周期（b156）', () => {
  beforeEach(() => {
    // 显式列出被接管的通道：这一族的结论依赖 `Date.now` 与 `setTimeout` 同源，
    // 少 fake 一个就等于用真墙钟配假定时器（判据红在夹具上，不是产品上）。
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  it('校准之前：读数 0 且 `calibrated=false`（界面据此才是占位，不是"运行了 0 秒"）', () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    expect(clock.calibrated, '一次都没采到 ⇒ 必须可被调用方分辨').toBe(false)
    expect(clock.uptimeSeconds, '未采样时不得凭空造数').toBe(0)
    w.unmount()
  })

  it('校准之后按墙钟每秒推进（这条腿同时证明轮询真的启动了——只拿句柄不 start 就是读数冻住）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    expect(clock.uptimeSeconds).toBe(1000)

    await vi.advanceTimersByTimeAsync(1000)
    expect(clock.uptimeSeconds, '一秒一跳：漏拍不影响，但拍子必须在排').toBe(1001)
    await vi.advanceTimersByTimeAsync(2000)
    expect(clock.uptimeSeconds).toBe(1003)
    w.unmount()
  })

  it('隐藏标签页期间一次都不排；回到前台读数一次到位地补上整段隐藏时长', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    await vi.advanceTimersByTimeAsync(2000)
    expect(clock.uptimeSeconds).toBe(1002)

    await setHidden(true)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(clock.uptimeSeconds, '隐藏期间不排期（省下的正是被节流的那 30 拍）').toBe(1002)

    await setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    // 旧形状在这里要再数 30 秒才追上（而且根本追不上：Chrome 把不可见页拉到 1 次/分钟）；
    // 墙钟差让"回来第一拍"就等于真实时长——这是本批立案的那个方向的修复证据。
    expect(clock.uptimeSeconds, '回到前台必须一次到位，而不是一秒一秒往回补').toBe(1032)
    w.unmount()
  })

  it('缓存页失活期间不排；回到这一页同样按墙钟补齐（第二条轴，与隐藏不同实现）', async () => {
    const { host, page } = harness(true)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(clock.uptimeSeconds).toBe(1001)

    showPage.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(clock.uptimeSeconds, '人不在这一页时不该继续数拍（旧形状在这里数了 10 拍，偏大）').toBe(1001)

    showPage.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(0)
    expect(clock.uptimeSeconds, '回来立刻按墙钟校正，屏上才是"服务端此刻的时长"').toBe(1011)
    w.unmount()
  })

  it('每次采样都必须覆盖基准（停在第一次采样 = 读数永不前进的另一半缺陷）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(clock.uptimeSeconds).toBe(1005)

    // 服务端说已经跑了 2000 秒：本地"数出来的 1005"必须被这次采样替换，而不是叠加
    clock.calibrate(2000)
    expect(clock.uptimeSeconds, '校准取采样的值，不取本地累计').toBe(2000)
    await vi.advanceTimersByTimeAsync(3000)
    expect(clock.uptimeSeconds).toBe(2003)
    w.unmount()
  })

  it('校准值取整；不是数的输入**根本不建基准**（坏读数不得把"取到过"说成"取到了 0 秒"）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(-5)
    expect(clock.calibrated, '负数不是一次可用采样 ⇒ 仍停在"还没取到"').toBe(false)
    expect(clock.uptimeSeconds, '不建基准，读数留在 0 而不是被推到一个界面上说不清的位置').toBe(0)
    clock.calibrate(12.6)
    expect(clock.uptimeSeconds, '小数取整成整秒，不得把 12.6 直接当秒数显示').toBe(13)
    expect(clock.calibrated).toBe(true)
    w.unmount()
  })

  it('坏采样不得冲掉已有锚点（NaN/Infinity/负数三种形状同一条纪律）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(clock.uptimeSeconds).toBe(1005)

    // 旧写法把 `Math.max(0, Math.round(NaN))` = `NaN` 直接写成基准，于是读数变成 NaN、
    // 页面渲染出 `NaN天NaN小时`；把负数折成 0 则更坏——一次坏读数把"已跑了 1005 秒"
    // 说成"刚起来"，而调用方无从分辨（㊷① 的镜像：有值被说成没有值）。
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -5]) {
      clock.calibrate(bad)
      expect(clock.calibrated, `坏输入（${bad}）不得把已有的好锚点降级成"没取到"`).toBe(true)
      expect(clock.uptimeSeconds, `坏输入（${bad}）不得改动读数`).toBe(1005)
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(clock.uptimeSeconds, '坏采样之后墙钟差照常推进（锚点还是那一次真采样）').toBe(1006)
    w.unmount()
  })

  it('真实 0 秒与"还没取到"在通道上分家（这是界面占位判据唯一的凭据）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    expect(clock.calibrated).toBe(false)

    clock.calibrate(0)
    expect(clock.uptimeSeconds, '服务端刚起来：数值仍是 0，这一维分不开两者').toBe(0)
    expect(clock.calibrated, '但这次是**成功采样** ⇒ 界面该显示"0 天 0 小时…"而不是占位').toBe(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(clock.uptimeSeconds, '0 秒基准照常按墙钟走（不得因为初值是 0 就当没采到）').toBe(3)
    w.unmount()
  })

  it('卸载即停：卸载把定时器清干净（残留 = 每个访问过这一页的人留一只）', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const clock = clockOf(w, page)
    clock.calibrate(1000)
    // 活性自证：在屏时必须**真有一只在排的**定时器。少了这一句，下面"卸载后归零"在
    // "根本没排过"的坏实现上同样成立 —— 零捕获与干净在报告里同形（⑥）。
    expect(vi.getTimerCount(), '在屏时必须有一只在排的定时器').toBe(1)

    w.unmount()
    expect(vi.getTimerCount(), '卸载必须把定时器清掉（否则页面已销毁还在替它跑）').toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    // 这一句判的是"读数"那一侧（组件的 computed 在卸载后是否还会被写脏）；
    // 归零那一侧由上面那条承重 —— 两条观测同一个缺陷，但尺不是同一把。
    expect(clock.uptimeSeconds, '卸载后不得再有任何一次推进').toBe(1000)
  })

  it('对照组：不在缓存子树里的组件每次挂载都是新实例，新基准照常走', async () => {
    const { host, page } = harness(false)
    const w = mount(host)
    const first = clockOf(w, page)
    first.calibrate(1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.uptimeSeconds).toBe(1001)

    // 非缓存页 v-if=false 即**销毁**：读数停在最后一次的值是对的（没有人再看它），
    // 这里要判的不是"停在旧值"，而是"重新挂载的新实例接上新基准照样走"。
    showPage.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(2000)
    expect(first.uptimeSeconds, '非缓存页离开即销毁：不得留一只还在推的定时器').toBe(1001)

    showPage.value = true
    await nextTick()
    const second = clockOf(w, page)
    expect(second.uptimeSeconds, '新实例必须从"还没取到"开始，不得继承上一实例的累计').toBe(0)
    expect(second.calibrated, '新实例没有基准 ⇒ `calibrated` 也必须归零（否则界面把旧实例的采样说成这次的）').toBe(
      false
    )
    second.calibrate(500)
    await vi.advanceTimersByTimeAsync(1000)
    expect(second.uptimeSeconds, '非缓存页没有失活这一态：新基准 + 墙钟差照常推进').toBe(501)
    w.unmount()
  })
})
