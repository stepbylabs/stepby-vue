/**
 * 仪表盘布局状态与持久化（Tier-S #4）
 *
 * 从 localStorage（cache.local，与用户偏好 user-prefs 同一持久化通道）读写卡片顺序 /
 * 宽度 / 显隐；纯清洗合并逻辑在 ./dashboardLayout。编辑态开关也在此维护。
 */
import { ref, watch } from 'vue'
import cache from '@/plugins/cache'
import { reportPersistWrite } from '@/utils/persistResult'
import { type LayoutItem, type WidgetId, type WidgetSpan, normalizeLayout, defaultLayout } from './dashboardLayout'

const STORAGE_KEY = 'dashboard-layout'

/** 读取并清洗持久化布局；无 / 脏数据回退默认 */
function loadLayout(): LayoutItem[] {
  return normalizeLayout(cache.local.getJSON(STORAGE_KEY))
}

/**
 * 会话边界清除仪表盘布局（b332，b305/b326 同族漏网）。
 *
 * `STORAGE_KEY = 'dashboard-layout'` 是不含 uid 的全局单键：账号 A 调过卡片顺序/
 * 显隐后登出，账号 B 登录进仪表盘会 `loadLayout()` 读到 A 的布局（跨账号偏好串味）。
 * `clearLocalSession()` 清了 user-prefs/search-persist 却漏了本键——按 b326 教训
 * "清理清单要按键是否含 uid 逐项对账"，这里把删除动作收敛到唯一入口：
 * 键常量与读/写同处一文件，清除函数不重复字面量，将来改键不会漏改清理。
 *
 * 注：layout ref 是 composable 内每次调用新建（非模块级 const），且登出时
 * `delAllViews()` 会清空 keep-alive 名单令 dashboard 组件卸载——故下次进入必然
 * 重新 `loadLayout()`，清 localStorage 即覆盖内存断面，无需额外 reset。
 */
export function clearDashboardLayout(): void {
  cache.local.remove(STORAGE_KEY)
}

export function useDashboardLayout() {
  const layout = ref<LayoutItem[]>(loadLayout())
  const editing = ref(false)

  /** 落库并消费结局：写不进去时必须说一句，否则用户拖完的布局下次回到默认（b126 ⑤） */
  function persist(): boolean {
    return reportPersistWrite(STORAGE_KEY, cache.local.setJSON(STORAGE_KEY, layout.value)) === 'ok'
  }

  // 深度监听：拖拽重排 / 宽度 / 显隐变化后统一落库
  watch(layout, persist, { deep: true })

  function toggleVisible(id: WidgetId): void {
    const item = layout.value.find((i: LayoutItem) => i.id === id)
    if (item) item.visible = !item.visible
  }

  function setSpan(id: WidgetId, span: WidgetSpan): void {
    const item = layout.value.find((i: LayoutItem) => i.id === id)
    if (item) item.span = span
  }

  /**
   * 恢复默认布局。
   *
   * @returns 这次恢复有没有真的落进存储；`false` 时 `persistResult` 已经说过那一句，
   *   调用点**不得**再说"重置成功"（提示必须先等结果，b90②）。
   */
  function reset(): boolean {
    layout.value = defaultLayout()
    return persist()
  }

  return { layout, editing, toggleVisible, setSpan, reset }
}
