/**
 * 看板/工作台小组件的取数状态（批一百零七）——单一实现。
 *
 * 这一族组件的失败形态此前各不相同，且多数把"取数失败"伪装成"就是 0 / 就是空"
 * （统计卡显示 0、最近日志空表、待办卡整块隐藏）；用户无法区分"服务抖动"与"真的没有"。
 *
 * 本组合子把三件事收敛到一处：
 * - `loaded`：**至少成功过一次**（模板据此决定"从未有过数据 ⇒ 显示失败态"）；
 * - `loadError`：**最近一次失败**（已成功过再失败时保留旧值，模板标注"显示上次数据"）；
 * - `lastSuccessAt`：最近一次成功取数的时刻（模板用它把"陈旧"说成"显示 10:05:12 的数据"）；
 * - 后发请求先回时丢弃旧响应（自动刷新与手动重试可能重叠）；
 * - `scopeKey`（可选，b708）：本次取数所回答的"问题"（筛选条件/日期窗口）。
 *   当它变化时，上一次成功的数据与时刻属于**另一个问题**：失败不得保留旧值冒充
 *   当前筛选的结果，而应先复位为未加载态。不传则沿用"成功过再失败保留旧值"的
 *   原语义（工作台/看板等固定口径小组件）。
 *
 * `load` 自己不抛：组件的取数发生在 mounted / 自动刷新回调里，拒绝逸出只会变成
 * 全局未处理拒绝，而不是用户可见的结局。
 */
import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue'
import { createLatestGuard } from '@/composables/latestRequest'

export interface WidgetLoad<T> {
  data: Ref<T>
  loading: Ref<boolean>
  loaded: Ref<boolean>
  loadError: Ref<boolean>
  /** 最近一次成功取数的时刻（ms）；同作用域失败不清空——"陈旧"必须能说出是几点几分的数据 */
  lastSuccessAt: Ref<number | null>
  load: () => Promise<void>
}

export interface WidgetLoadOptions {
  /** 作用域键：筛选/窗口等可变量；变化后的首次取数会先复位旧数据 */
  scopeKey?: () => string
}

export function useWidgetLoad<T>(
  fetcher: () => Promise<T>,
  initialValue: T,
  options?: WidgetLoadOptions
): WidgetLoad<T> {
  const data = ref(initialValue) as Ref<T>
  const loading = ref(false)
  const loaded = ref(false)
  const loadError = ref(false)
  const lastSuccessAt = ref<number | null>(null)
  const guard = createLatestGuard()
  /** 上一次发起取数时的问题键（null = 尚未用 scopeKey 取过数） */
  let activeScope: string | null = null
  // 作用域销毁后迟到响应不得再写旧组件状态；无 scope 的直接调用（单测）跳过注册
  if (getCurrentScope()) {
    onScopeDispose(() => guard.invalidate())
  }

  async function load(): Promise<void> {
    const my = guard.begin()
    if (options?.scopeKey) {
      const scope = options.scopeKey()
      if (activeScope !== null && activeScope !== scope) {
        // b708：换筛选/窗口 = 换了问题。旧数据、旧时刻属于上一个问题，必须清空；
        // 本请求若失败，界面显示失败态而不是把旧问题的结果挂在新筛选条件下。
        data.value = initialValue
        loaded.value = false
        loadError.value = false
        lastSuccessAt.value = null
      }
      activeScope = scope
    }
    loading.value = true
    try {
      const next = await fetcher()
      if (!guard.isCurrent(my)) return
      data.value = next
      loaded.value = true
      loadError.value = false
      lastSuccessAt.value = Date.now()
    } catch (e) {
      if (!guard.isCurrent(my)) return
      loadError.value = true
      if (import.meta.env.DEV) console.warn('[useWidgetLoad] 取数失败（界面标注并给重试）:', e)
    } finally {
      if (guard.isCurrent(my)) loading.value = false
    }
  }

  return { data, loading, loaded, loadError, lastSuccessAt, load }
}
