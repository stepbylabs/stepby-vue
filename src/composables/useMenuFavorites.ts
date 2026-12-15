/**
 * 菜单收藏夹 composable
 * Copyright (c) 2026 Stepby
 *
 * 用途：在侧边栏右键收藏常用菜单，顶栏快速跳转
 * 存储：localStorage，按用户 ID 隔离
 */
import cache from '@/plugins/cache'
import useUserStore from '@/store/modules/user'

const STORAGE_KEY_PREFIX = 'menu-favorites-'

export interface FavoriteMenu {
  path: string
  title: string
  icon?: string
  /** i18n 翻译 key（可选）：前端按此 key 翻译标题，留空则回退到 title */
  i18nKey?: string
  addedAt: number
}

function getStorageKey(): string {
  const userStore = useUserStore()
  const userId = userStore.id || 0
  return `${STORAGE_KEY_PREFIX}${userId}`
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 元素级归一：数组形状对不代表元素可信（null/数字/缺 path 都会让模板与 `.some` 崩溃） */
function normalizeFavorite(value: unknown): FavoriteMenu | null {
  if (!isPlainRecord(value)) return null
  const path = typeof value.path === 'string' ? value.path.trim() : ''
  if (!path) return null
  const title = (typeof value.title === 'string' ? value.title.trim() : '') || path
  const addedAt =
    typeof value.addedAt === 'number' && Number.isFinite(value.addedAt) && value.addedAt > 0 ? value.addedAt : 0
  const item: FavoriteMenu = { path, title, addedAt }
  if (typeof value.icon === 'string' && value.icon) item.icon = value.icon
  if (typeof value.i18nKey === 'string' && value.i18nKey) item.i18nKey = value.i18nKey
  return item
}

/** 读取当前用户的收藏菜单列表 */
function loadFavorites(): FavoriteMenu[] {
  // b303：getJSONArray 校验数组形状——旧值若被写成对象（语法合法），裸 `as` 断言会把
  // truthy 对象穿透到 .filter() 崩溃；形状不符按"没存过"返回 []
  const raw = cache.local.getJSONArray(getStorageKey())
  const seen = new Set<string>()
  const list: FavoriteMenu[] = []
  for (const value of raw) {
    const item = normalizeFavorite(value)
    if (!item || seen.has(item.path)) continue
    seen.add(item.path)
    list.push(item)
  }
  // b502：元素级脏值/重复项清洗后尽量写回；写回失败不影响本次可用列表（下次启动会再次清洗）。
  if (list.length !== raw.length) saveFavorites(list)
  return list
}

/** 保存收藏菜单列表（返回是否真的落进存储） */
function saveFavorites(list: FavoriteMenu[]): boolean {
  const key = getStorageKey()
  return cache.local.setJSON(key, list)
}

export function useMenuFavorites() {
  const favorites = ref<FavoriteMenu[]>(loadFavorites())

  // 监听用户切换，重新加载
  watch(
    () => useUserStore().id,
    () => {
      favorites.value = loadFavorites()
    }
  )

  /** 添加收藏（`false` = 已存在或存储写入失败；两种都不改内存态） */
  function addFavorite(menu: Omit<FavoriteMenu, 'addedAt'>): boolean {
    if (favorites.value.some((f: FavoriteMenu) => f.path === menu.path)) {
      return false
    }
    const next = [...favorites.value, { ...menu, addedAt: Date.now() }]
    // b126：写不进存储就不得让界面显示"已收藏"（刷新即丢 = 假成功）
    if (!saveFavorites(next)) {
      return false
    }
    favorites.value = next
    return true
  }

  /** 移除收藏（`false` = 存储写入失败，内存态保持不变） */
  function removeFavorite(path: string): boolean {
    const next = favorites.value.filter((f: FavoriteMenu) => f.path !== path)
    if (!saveFavorites(next)) {
      return false
    }
    favorites.value = next
    return true
  }

  /** 判断是否已收藏 */
  function isFavorite(path: string): boolean {
    return favorites.value.some((f: FavoriteMenu) => f.path === path)
  }

  /** 切换收藏状态 */
  function toggleFavorite(menu: Omit<FavoriteMenu, 'addedAt'>): void {
    if (isFavorite(menu.path)) {
      removeFavorite(menu.path)
    } else {
      addFavorite(menu)
    }
  }

  /** 清空收藏（`false` = 存储写入失败，界面不得显示已清空） */
  function clearFavorites(): boolean {
    if (!saveFavorites([])) {
      return false
    }
    favorites.value = []
    return true
  }

  return {
    favorites,
    addFavorite,
    removeFavorite,
    isFavorite,
    toggleFavorite,
    clearFavorites
  }
}
