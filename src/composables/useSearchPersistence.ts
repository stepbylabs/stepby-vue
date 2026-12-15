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
/** 未来时间戳容忍窗口：系统时钟回拨/跨机同步可能让写入时间略大于当前时间 */
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000
/** 与 utils/queryUrl 同一组原型键：localStorage 和 URL 一样是用户可改的输入面 */
const PROTO_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * 把任意持久化查询值收敛成可安全合并的数据：只保留 JSON 可表达的值，
 * 丢弃 `__proto__` / `constructor` 等原型键。`readUrlQueryInto` 的读侧还会
 * 再按目标自有键过滤一次，但 `savedQuery.value` 本身也不能携带脏键——
 * 调用方（以及未来的第二个调用方）可能直接展开它。
 */
function sanitizeQueryValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeQueryValue).filter((item) => item !== undefined)
  }
  if (isPlainRecord(value)) return sanitizeQueryRecord(value)
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) return value
  return undefined
}

function sanitizeQueryRecord(value: unknown): Record<string, unknown> | null {
  if (!isPlainRecord(value)) return null
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) {
    if (PROTO_KEYS.has(k)) continue
    const safe = sanitizeQueryValue(v)
    if (safe !== undefined) out[k] = safe
  }
  return out
}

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
    const raw = cache.local.getJSON(storageKey)
    if (!isPlainRecord(raw) || !isPlainRecord(raw.data)) {
      if (raw !== null) cache.local.remove(storageKey)
      return null
    }
    const data = sanitizeQueryRecord(raw.data)
    if (!data) {
      cache.local.remove(storageKey)
      return null
    }
    const timestamp = raw.timestamp
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
      cache.local.remove(storageKey)
      return null
    }
    const now = Date.now()
    // 远期未来时间戳（时钟被篡改/手工写入）会让 `elapsed` 恒为负，永远不过期；按脏数据清掉。
    if (timestamp > now + MAX_FUTURE_SKEW_MS) {
      cache.local.remove(storageKey)
      return null
    }
    // 过期窗口非法（NaN/Infinity/负数）时回退默认值，不能静默变成"永不过期"。
    const hours = Number.isFinite(expireHours) && expireHours >= 0 ? expireHours : DEFAULT_EXPIRE_HOURS
    const elapsed = now - timestamp
    if (elapsed > hours * 60 * 60 * 1000) {
      // 已过期，清除
      cache.local.remove(storageKey)
      return null
    }
    return data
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
    // 快照而不是引用：调用方通常在后续输入中继续改同一个 queryParams 对象，
    // 直接挂引用会让内存镜像在没落盘时也跟着漂移（刷新后条件又"变回去"）。
    const snapshot = sanitizeQueryRecord(data)
    if (!snapshot) return false
    const payload: SavedQueryData = { data: snapshot, timestamp: Date.now() }
    return (
      commitIfPersisted(storageKey, cache.local.setJSON(storageKey, payload), () => {
        savedQuery.value = snapshot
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
    // 字段名同样来自调用方：`__proto__` 赋值会改掉副本的原型而不是写一个字段，
    // 后面的 sanitize 也看不到它。危险键在入口直接拒绝，返回 false 表示没有落盘。
    if (PROTO_KEYS.has(field)) return false
    // 必须先复制：`current` 若是 savedQuery.value 的同一引用，写失败时字段已经进了内存，
    // 界面/后续读会看到一条从未落盘的条件（b502）。
    const current: Record<string, unknown> = { ...(savedQuery.value || {}) }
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
