/**
 * TierB-3: 搜索保存 composable
 *
 * 功能：将列表搜索条件保存到 localStorage，下次访问时自动恢复
 *
 * 设计：
 * - 按页面路由 path 作为唯一 key
 * - 保存查询参数对象（支持任意结构）
 * - 保存时间戳，可设置过期时间（默认 24 小时）
 * - 提供清除接口
 *
 * 使用方式：
 *   import { useSearchPersistence } from '@/composables/useSearchPersistence'
 *   const { savedQuery, saveQuery, clearQuery } = useSearchPersistence('user-list')
 *   // 保存查询条件（返回 `false` = 没落进存储，此时已给出"不会被记住"的解释且内存未推进）
 *   saveQuery({ userName: 'admin', status: '0' })
 *   // 读取保存的查询条件
 *   if (savedQuery.value) {
 *     queryParams.value = { ...queryParams.value, ...savedQuery.value }
 *   }
 */
import { ref } from 'vue'
import cache from '@/plugins/cache'
import { commitIfPersisted } from '@/utils/persistResult'

const STORAGE_PREFIX = 'search-persist:'
const DEFAULT_EXPIRE_HOURS = 24

/**
 * 登出清理：按前缀清掉**全部页面的**搜索条件（b305）。
 *
 * 键名 `search-persist:{pageKey}` 不含 uid——跨账号共享同一存储空间，登出链若不清，
 * 下一个登录账号打开同页会**自动恢复上一个账号的筛选条件**（"搜过的那个员工名"
 * 属于上个账号的操作上下文，不该出现在新账号的搜索框里）。放在模块层而不是
 * clearLocalSession 里写死键名：pageKey 由调用方动态传入，模块外无法枚举。
 * 供 `useUserStore().clearLocalSession` 调用（清单唯一入口，b122 纪律）。
 */
export function clearAllSearchPersistence(): number {
  return cache.local.removeByPrefix(STORAGE_PREFIX)
}

interface SavedQueryData {
  data: Record<string, unknown>
  timestamp: number
}

export function useSearchPersistence(key: string, expireHours: number = DEFAULT_EXPIRE_HOURS) {
  const storageKey = `${STORAGE_PREFIX}${key}`
  // 在 setup 顶层同步加载，确保调用方在 setup 阶段即可读取 savedQuery.value
  // （原 onMounted 中加载会导致 setup 顶层读取到 null）
  const savedQuery = ref<Record<string, unknown> | null>(loadQuery())

  /** 从 localStorage 加载保存的查询条件（`cache.local` 不抛错，读不到就是 null） */
  function loadQuery(): Record<string, unknown> | null {
    const saved = cache.local.getJSON(storageKey) as SavedQueryData | null
    if (!saved || typeof saved !== 'object') return null
    // 检查过期时间
    const elapsed = Date.now() - saved.timestamp
    if (elapsed > expireHours * 60 * 60 * 1000) {
      // 已过期，清除
      cache.local.remove(storageKey)
      return null
    }
    return saved.data
  }

  /**
   * 保存查询条件到 localStorage：**先写存储、拿到布尔，再推进内存镜像**（b126 ⑤）。
   *
   * 原先写完无条件 `savedQuery.value = data`，而 `cache.local.setJSON` 在隐私模式 / 配额满时
   * 返回 false 且不抛——于是界面认为"筛选已保存"，刷新后条件全丢，且一句解释都没有。
   *
   * @returns 是否真的落进存储（false 时由 `persistResult` 给那一句，内存保持原样）
   */
  function saveQuery(data: Record<string, unknown>): boolean {
    const payload: SavedQueryData = { data, timestamp: Date.now() }
    return (
      commitIfPersisted(storageKey, cache.local.setJSON(storageKey, payload), () => {
        savedQuery.value = data
      }) === 'ok'
    )
  }

  /** 清除保存的查询条件（`remove` 幂等：存储本就不可用时没有东西需要删） */
  function clearQuery(): void {
    cache.local.remove(storageKey)
    savedQuery.value = null
  }

  /** 更新单个字段（合并保存），返回值同 `saveQuery` */
  function updateQueryField(field: string, value: unknown): boolean {
    const current = savedQuery.value || {}
    current[field] = value
    return saveQuery(current)
  }

  return {
    savedQuery,
    saveQuery,
    clearQuery,
    updateQueryField,
    loadQuery
  }
}
