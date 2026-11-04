/**
 * window resize 监听的单一通道（b155 项2）
 *
 * 立的案是实测（取证脚本与逐阶段读数见台账 b155 §2）：`<KeepAlive>` 缓存页面之后，
 * "离开这一页"不再卸载组件，`onMounted` 里注册的 `resize` 监听在页面**不在屏上**时照常执行。
 * 对图表页这不只是浪费——缓存子树被搬进一个未挂进文档的容器，容器尺寸随之变成 0，
 * 处理器照这个 0 去 `resize()` 会把 ECharts 的画布缓冲刷成 0×0；用户回到这一页时
 * 看到的是一屏空白图，而且**没有任何报错**（只有再改一次视口才恢复）。
 *
 * 语义与 `useActivatedEvents` 完全一致（复用同一份实现，不另造第二套失活轴，AGENTS ㉘）：
 * - 在屏 ⇒ 立刻执行，一次都不少；
 * - 失活期间到达 ⇒ **不丢**，记一笔（多次只补一轮）；
 * - 回到屏上 ⇒ 补一轮（视口可能已经变了，回来必须重算一次尺寸）；
 * - 抛错不逸出：`resize` 由浏览器派发，一条异常会把 window 上其他订阅者一起带崩（b112 同族）。
 *
 * 生命周期归通道：`onMounted` 注册、`onBeforeUnmount` 解绑，调用点不再各写一遍
 * add/removeEventListener——**逐站点记得的接线是永久税**（b114 ⑫(c)），漏一处就复现。
 *
 * 适用边界（刻意不管的）：只读 `window`/`documentElement` 尺寸写进 ref 的处理器（表格高度这类）
 * 不需要这一层——那种值是**每次实时读视口**得到的，失活期间跑一次与不跑，回到屏上都是同一个数；
 * 只有"把尺寸写进 DOM/画布缓冲"或"按被缓存子树自己的尺寸算"的处理器才会被 0 尺寸骗到。
 * 逐站点的归类由 `windowResizeAxis.guard.test.ts` 的登记表承担（豁免必须逐条带理由且仍命中）。
 */
import { onBeforeUnmount, onMounted } from 'vue'
import { useActivatedEvents } from './useActivatedEvents'

/**
 * 注册一个"页面在屏时才干活"的 window resize 处理器。
 * @param handler 原处理器（同步；要异步请在内部自行 fire-and-forget，通道不等它）
 */
export function useWindowResize(handler: () => void): void {
  const run = useActivatedEvents().guard('window-resize', handler)
  onMounted(() => window.addEventListener('resize', run))
  // 必须解绑：通道挂在 setup 上，组件卸载后留着监听就是把"已经不在的页"接回事件源
  // （与 b154 项1 的轮询轴同一件事——回调引用的是没人看的状态）。
  onBeforeUnmount(() => window.removeEventListener('resize', run))
}
