/**
 * 列表筛选方案（服务端个人筛选视图）前端上下文与缓存。
 *
 * 设计：
 * - `useCrudTable` 在页面 setup 内注册唯一活动上下文（pageKey + 当前 query 快照 +
 *   应用/重置动作），布局层 Navbar 的筛选方案菜单据此决定是否显示、保存什么、应用到哪。
 * - 方案列表来自 `/system/profile/filter-schemes`，与 `sys_user_pref.extra.filterSchemes`
 *   同源，因此跨浏览器/设备可用；本模块只缓存当前登录会话内的一份列表，登出清空。
 * - 只保存标量条件（与 URL query 同步口径一致），分页参数与页面私有 ref 不入方案。
 */
import { ref, shallowRef } from 'vue'
import {
  deleteFilterScheme,
  listFilterSchemes,
  listFilterSchemeShareOptions,
  listSharedFilterSchemes,
  saveFilterScheme,
  transferFilterScheme
} from '@/api/system/pref'
import type { FilterSchemeQueryValue, FilterSchemeSaveForm, FilterSchemeShareOptions, SavedFilterScheme } from '@/types'

const EMPTY_SHARE_OPTIONS: FilterSchemeShareOptions = { users: [], roles: [] }

/** 当前列表页注册给全局菜单的最小上下文 */
export interface FilterSchemeContext {
  /** 注册实例令牌：卸载时只清理自己，避免旧页迟到清理误伤新页 */
  token: symbol
  pageKey: string
  /** 当前页面可保存的标量筛选条件 */
  snapshot: () => Record<string, FilterSchemeQueryValue>
  hasActiveFilters: () => boolean
  /** 把已保存方案应用到当前列表并重新查询 */
  apply: (query: Record<string, unknown>) => void
  /** 重置当前列表筛选（回默认值并重新查询） */
  reset: () => void
}

const activeContext = shallowRef<FilterSchemeContext | null>(null)
const schemes = ref<SavedFilterScheme[]>([])
const loaded = ref(false)
const loading = ref(false)
let inflight: Promise<void> | null = null
let cacheEpoch = 0

// b630：当前页面同租户其他成员共享的筛选方案（按 pageKey 缓存，epoch 防跨账号迟到落地）
const sharedSchemes = ref<SavedFilterScheme[]>([])
const sharedPageKey = ref('')
const sharedLoaded = ref(false)
const sharedLoading = ref(false)
let sharedInflight: Promise<void> | null = null
let sharedEpoch = 0

// b635：自定义共享目标候选（同会话缓存，强制刷新以服务端为准；登出清空）
const shareOptions = ref<FilterSchemeShareOptions>({ ...EMPTY_SHARE_OPTIONS })
const shareOptionsLoaded = ref(false)
const shareOptionsLoading = ref(false)
let shareOptionsInflight: Promise<void> | null = null
let shareOptionsEpoch = 0

/** 注册当前列表页上下文；返回清理函数（仅当自己仍是活动上下文时清空）。 */
export function registerFilterContext(ctx: Omit<FilterSchemeContext, 'token'>): () => void {
  const token = Symbol('filter-scheme-context')
  activeContext.value = { ...ctx, token }
  return () => {
    if (activeContext.value?.token === token) activeContext.value = null
  }
}

function applyServerList(res: { data?: SavedFilterScheme[] | null }): void {
  const data = Array.isArray(res.data) ? res.data : []
  schemes.value = data
  loaded.value = true
}

/** 清空筛选方案缓存并中止在途响应落地（登出/换账号唯一清理入口）。 */
export function clearFilterSchemeCache(): void {
  cacheEpoch += 1
  schemes.value = []
  loaded.value = false
  loading.value = false
  inflight = null
  activeContext.value = null
  sharedEpoch += 1
  sharedSchemes.value = []
  sharedPageKey.value = ''
  sharedLoaded.value = false
  sharedLoading.value = false
  sharedInflight = null
  shareOptionsEpoch += 1
  shareOptions.value = { ...EMPTY_SHARE_OPTIONS }
  shareOptionsLoaded.value = false
  shareOptionsLoading.value = false
  shareOptionsInflight = null
}

/** 当前活动的列表页筛选上下文（只读 ref）。 */
export function useActiveFilterContext() {
  return activeContext
}

/** 筛选方案状态与操作（Navbar 菜单和测试共用）。 */
export function useFilterSchemes() {
  /** 当前页面已保存的方案（按后端 updatedAt 倒序）。 */
  function listForPage(pageKey: string | undefined): SavedFilterScheme[] {
    if (!pageKey) return []
    return schemes.value.filter((item) => item.pageKey === pageKey)
  }

  /** 首次加载（或强制刷新）当前用户的筛选方案；并发调用共享同一个请求。 */
  function ensureLoaded(force = false): Promise<void> {
    if (loaded.value && !force) return Promise.resolve()
    if (inflight) return inflight
    const epoch = cacheEpoch
    loading.value = true
    const task = listFilterSchemes()
      .then((res) => {
        if (epoch !== cacheEpoch) return
        applyServerList(res)
      })
      .finally(() => {
        if (epoch === cacheEpoch) {
          loading.value = false
          inflight = null
        }
      })
    inflight = task
    return task
  }

  /** 保存 / 覆盖方案；成功后用服务端返回的完整列表替换本地缓存。 */
  async function saveScheme(payload: FilterSchemeSaveForm): Promise<SavedFilterScheme[]> {
    const epoch = cacheEpoch
    const res = await saveFilterScheme(payload)
    if (epoch !== cacheEpoch) return []
    applyServerList(res)
    return schemes.value
  }

  /** 删除方案；成功后用服务端返回的完整列表替换本地缓存。 */
  async function removeScheme(schemeId: string): Promise<SavedFilterScheme[]> {
    const epoch = cacheEpoch
    const res = await deleteFilterScheme(schemeId)
    if (epoch !== cacheEpoch) return []
    applyServerList(res)
    return schemes.value
  }

  /**
   * 加载当前页面团队共享方案（同页去重并发；切换 pageKey 或强制刷新立即作废旧响应）。
   * 失败时保持 sharedLoaded=false，下次展开菜单可重试。
   */
  function loadShared(pageKey: string | undefined, force = false): Promise<void> {
    const key = (pageKey ?? '').trim()
    if (!key) {
      sharedEpoch += 1
      sharedPageKey.value = ''
      sharedSchemes.value = []
      sharedLoaded.value = false
      sharedLoading.value = false
      sharedInflight = null
      return Promise.resolve()
    }
    if (sharedPageKey.value !== key) {
      sharedPageKey.value = key
      sharedSchemes.value = []
      sharedLoaded.value = false
      sharedLoading.value = false
      sharedEpoch += 1
      sharedInflight = null
    }
    if (sharedLoaded.value && !force) return Promise.resolve()
    if (sharedInflight) return sharedInflight
    const epoch = sharedEpoch
    sharedLoading.value = true
    const task = listSharedFilterSchemes(key)
      .then((res) => {
        if (epoch !== sharedEpoch || sharedPageKey.value !== key) return
        sharedSchemes.value = Array.isArray(res.data) ? res.data : []
        sharedLoaded.value = true
      })
      .finally(() => {
        if (epoch === sharedEpoch) {
          sharedLoading.value = false
          sharedInflight = null
        }
      })
    sharedInflight = task
    return task
  }

  /** 本地共享状态失效（分享/取消分享/删除后调用），下次 loadShared 重新请求。 */
  function invalidateShared(pageKey?: string): void {
    sharedEpoch += 1
    sharedInflight = null
    sharedLoading.value = false
    sharedLoaded.value = false
    sharedSchemes.value = []
    if (pageKey !== undefined) sharedPageKey.value = pageKey
  }

  /**
   * b635：加载自定义共享候选用户/角色；并发调用共享同一请求，失败时保持 loaded=false 可重试。
   */
  function ensureShareOptions(force = false): Promise<void> {
    if (shareOptionsLoaded.value && !force) return Promise.resolve()
    if (shareOptionsInflight) return shareOptionsInflight
    const epoch = shareOptionsEpoch
    shareOptionsLoading.value = true
    const task = listFilterSchemeShareOptions()
      .then((res) => {
        if (epoch !== shareOptionsEpoch) return
        const data = res.data
        shareOptions.value = {
          users: Array.isArray(data?.users) ? data.users : [],
          roles: Array.isArray(data?.roles) ? data.roles : []
        }
        shareOptionsLoaded.value = true
      })
      .finally(() => {
        if (epoch === shareOptionsEpoch) {
          shareOptionsLoading.value = false
          shareOptionsInflight = null
        }
      })
    shareOptionsInflight = task
    return task
  }

  /**
   * b635：把方案所有权转移给另一用户；成功后替换源用户列表并作废团队共享缓存
   * （转移后的方案可能以新分享人身份重新出现在共享列表）。
   */
  async function transferScheme(schemeId: string, targetUserId: number): Promise<SavedFilterScheme[]> {
    const epoch = cacheEpoch
    const res = await transferFilterScheme({ schemeId, targetUserId })
    if (epoch !== cacheEpoch) return []
    applyServerList(res)
    invalidateShared()
    return schemes.value
  }

  return {
    activeContext,
    schemes,
    loaded,
    loading,
    ensureLoaded,
    listForPage,
    saveScheme,
    removeScheme,
    sharedSchemes,
    sharedPageKey,
    sharedLoaded,
    sharedLoading,
    loadShared,
    invalidateShared,
    shareOptions,
    shareOptionsLoaded,
    shareOptionsLoading,
    ensureShareOptions,
    transferScheme
  }
}
