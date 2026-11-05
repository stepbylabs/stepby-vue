/**
 * 「运行时长」的读数通道（b156）。
 *
 * # 立案的缺陷形状
 *
 * 运行监控页此前是 `setInterval(() => uptimeSeconds.value += 1, 1000)`：把「服务端启动到
 * 现在过了多久」这件事交给**本地数了几次 tick**。这条通道有两个相反方向的错，而且都由
 * 环境决定（AGENTS 测试门禁 ④「门禁绿红不得由并行度/环境决定」在**展示面**上的同族）：
 *
 * 1. **偏小**：隐藏标签页的定时器被浏览器节流（Chrome 对不可见页至少拉到 1 次/分钟），
 *    而该页的 /metrics 校准由 `useAutoRefresh` 驱动、同样在隐藏时暂停 ⇒ 回到页面时
 *    屏上的秒数比真实运行时长**少了一整个隐藏时长**，且没有任何一处说出来；
 * 2. **偏大**：keep-alive 接通之后，切到别的页（标签页仍可见）这一组件**不卸载**，
 *    定时器全速自增，而页面上的数没人看 ⇒ 回来时数比屏幕离开前更"新"，但它数的
 *    是"我这边过了多少拍"，不是"服务端过了多久"。
 *
 * # 修法
 *
 * 取样的那一刻记下 `(秒数, 墙钟时刻)`，之后每次只把**墙钟差**加上去。于是
 * "我漏了几拍"与读数无关，节流与失活两个方向一起消掉；页面回到屏上时
 * `useVisiblePolling` 的补采立刻按当前墙钟刷一次，不需要等满一秒。
 *
 * 走 `useVisiblePolling` 而不是本页自己排定时器：隐藏即停 / 可见补采 / 失活即停 /
 * 在途闸这四条纪律已经在那一条实现里，两处各写一份必然漂（㉘）。
 */
import { computed, ref, type ComputedRef } from 'vue'
import { useVisiblePolling } from './useVisiblePolling'

/** 一次校准：`seconds` 来自 `/metrics` 的 `stepby_uptime_seconds`，`sampledAt` 是取到它的本地时刻。 */
export interface UptimeBase {
  seconds: number
  sampledAt: number
}

/**
 * 纯函数：由「采样基准 + 现在」算出运行秒数。
 *
 * 两处刻意取"宁可不动"的方向：基准缺失 ⇒ `0`（调用方据 `calibrated` 渲染占位，
 * 不得凭空造一个数）；墙钟倒退（系统时间被改、休眠唤醒）⇒ 经过秒数按 `0` 计，
 * 读数停在采样值而不是**倒着走**。
 */
export function uptimeSecondsAt(base: UptimeBase | null, now: number): number {
  if (!base) return 0
  const elapsed = Math.floor((now - base.sampledAt) / 1000)
  return Math.max(0, base.seconds + Math.max(0, elapsed))
}

export interface UptimeClock {
  /** 展示用的运行秒数。基准缺失时为 `0`——**占位不得由这个数决定**，见 `calibrated`。 */
  uptimeSeconds: ComputedRef<number>
  /**
   * 是否已经取到过至少一次**成功**采样。
   *
   * 这一维不能省：服务端真的运行了 0 秒（刚起来不到一秒）与"一次都没采到"在
   * `uptimeSeconds` 上是同一个 `0`，拿它当占位判据就把两者显示成同一句话——
   * 与 ㊷①"因为失败而空"和"本来就没有"必须是两种界面同源。
   */
  calibrated: ComputedRef<boolean>
  /** 用一次服务端采样重置基准（同时把读数推到当下，避免"校准了却还显示旧差值"）。 */
  calibrate: (seconds: number) => void
}

/**
 * 建立运行时长读数。**必须在 setup 里调用**（内部经 `useVisiblePolling` 注册生命周期钩子）。
 */
export function useUptimeClock(): UptimeClock {
  const base = ref<UptimeBase | null>(null)
  const now = ref(Date.now())
  const uptimeSeconds = computed(() => uptimeSecondsAt(base.value, now.value))
  const calibrated = computed(() => base.value !== null)
  const calibrate = (seconds: number) => {
    // 非有限值与负数**不是一次可用的采样**：不建基准，于是读数留在占位（或留在上一次
    // 真采样立起的锚点上）。这里不能"折成 0 再校准"——那等于用一个坏读数把
    // "还没取到"显示成"刚起来 0 秒"（㊷① 的镜像），也会把已有的好锚点冲掉。
    if (!Number.isFinite(seconds) || seconds < 0) return
    const sampledAt = Date.now()
    now.value = sampledAt
    base.value = { seconds: Math.round(seconds), sampledAt }
  }
  // 间隔恒为 1s：它不是"取数轮询"，只是把墙钟差推到读数上；
  // 页面不在屏上（隐藏或失活）时由唯一实现自己停下，回来立刻补一拍。
  // `start()` 不可省——只拿到句柄不启动，`active` 恒为 false，排期一次都不会发生，
  // 症状恰好是"校准过一次之后读数冻在采样那一刻"，与本批要修的偏差换了个方向（⑮）。
  useVisiblePolling(
    () => {
      now.value = Date.now()
    },
    () => 1000
  ).start()
  return { uptimeSeconds, calibrated, calibrate }
}
