/**
 * 最近访问页面 composable
 * Copyright (c) 2026 Stepby
 *
 * 用途：记录用户最近访问的 10 个页面，提供快速跳转入口
 * 存储：localStorage，按用户 ID 隔离
 * 触发：在路由 afterEach 钩子中调用 recordVisit()
 */
import cache from '@/plugins/cache'
import useUserStore from '@/store/modules/user'

const STORAGE_KEY_PREFIX = 'recent-views-'
const MAX_RECENT = 10

export interface RecentView {
  path: string
  fullPath: string
  title: string
  icon?: string
  /** i18n 翻译 key（可选）：前端按此 key 翻译标题，留空则回退到 title */
  i18nKey?: string
  visitedAt: number
}

function getStorageKey(): string {
  const userStore = useUserStore()
  const userId = userStore.id || 0
  return `${STORAGE_KEY_PREFIX}${userId}`
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSkippedPath(path: string): boolean {
  return !path || path.startsWith('/redirect') || path === '/login' || path === '/lock'
}

/** 元素级归一：缓存数组里可能是 null/数字/缺 path 的脏元素，直接进模板会崩（b502） */
function normalizeRecentView(value: unknown): RecentView | null {
  if (!isPlainRecord(value)) return null
  const path = typeof value.path === 'string' ? value.path.trim() : ''
  if (isSkippedPath(path)) return null
  const fullPath = (typeof value.fullPath === 'string' ? value.fullPath.trim() : '') || path
  const title = (typeof value.title === 'string' ? value.title.trim() : '') || path
  const visitedAt =
    typeof value.visitedAt === 'number' && Number.isFinite(value.visitedAt) && value.visitedAt > 0 ? value.visitedAt : 0
  const item: RecentView = { path, fullPath, title, visitedAt }
  if (typeof value.icon === 'string' && value.icon) item.icon = value.icon
  if (typeof value.i18nKey === 'string' && value.i18nKey) item.i18nKey = value.i18nKey
  return item
}

function loadRecentViews(): RecentView[] {
  // b303：getJSONArray 校验数组形状（同 useMenuFavorites，防对象形状穿透 .filter() 崩溃）
  const raw = cache.local.getJSONArray(getStorageKey())
  const seen = new Set<string>()
  const list: RecentView[] = []
  for (const value of raw) {
    const item = normalizeRecentView(value)
    if (!item || seen.has(item.path)) continue
    seen.add(item.path)
    list.push(item)
    if (list.length >= MAX_RECENT) break
  }
  // b502：清洗掉元素级脏值/重复项/超量项后尽量写回；写回失败不影响本次展示。
  if (list.length !== raw.length) saveRecentViews(list)
  return list
}

function saveRecentViews(list: RecentView[]): boolean {
  const key = getStorageKey()
  return cache.local.setJSON(key, list)
}

export function useRecentViews() {
  const recentViews = ref<RecentView[]>(loadRecentViews())

  watch(
    () => useUserStore().id,
    () => {
      recentViews.value = loadRecentViews()
    }
  )

  /** 记录一次访问（在路由 afterEach 调用）。写失败只影响下次启动，不打扰用户。 */
  function recordVisit(view: Omit<RecentView, 'visitedAt'>): void {
    if (isSkippedPath(view.path)) {
      return
    }
    const list = recentViews.value.filter((v: RecentView) => v.path !== view.path)
    list.unshift({ ...view, visitedAt: Date.now() })
    if (list.length > MAX_RECENT) list.length = MAX_RECENT
    recentViews.value = list
    saveRecentViews(list)
  }

  /** 清空最近访问记录（`false` = 存储写入失败，界面不得显示已清空） */
  function clearRecentViews(): boolean {
    if (!saveRecentViews([])) {
      return false
    }
    recentViews.value = []
    return true
  }

  /** 移除单条记录（`false` = 存储写入失败，内存态保持不变） */
  function removeRecentView(path: string): boolean {
    const next = recentViews.value.filter((v: RecentView) => v.path !== path)
    if (!saveRecentViews(next)) {
      return false
    }
    recentViews.value = next
    return true
  }

  return {
    recentViews,
    recordVisit,
    clearRecentViews,
    removeRecentView
  }
}
