/**
 * API 响应内存级缓存工具
 *
 * 设计目标：
 * 1. 短期 TTL（默认 30 秒）缓存，避免短时间内重复请求同一接口
 * 2. 并发请求去重：同一接口被同时调用多次时合并为一个 Promise
 * 3. 透明：调用方无感知，不破坏原 API 函数签名
 * 4. 可控：提供 invalidate / clear / 前缀批量失效方法，支持用户操作（如下拉刷新）显式失效
 *
 * 适用范围：仅缓存全局共享数据（如部门树、菜单树、配置参数），
 * 不要缓存用户特定数据（如某角色的已选菜单、某用户的详情）。
 *
 * 缓存生命周期：内存级，页面刷新即清空；登出时由 user store 调用 clearAllApiCache 显式清理。
 */

interface CacheEntry<T> {
  /** 缓存数据 */
  data: T
  /** 过期时间戳（ms） */
  expireAt: number
}

/** 默认 TTL：30 秒 */
export const DEFAULT_API_CACHE_TTL = 30 * 1000

// 缓存表：key -> CacheEntry
interface CacheRecord {
  entry: CacheEntry<unknown>
  timer: ReturnType<typeof setTimeout> | null
}

const cacheMap = new Map<string, CacheRecord>()

// 进行中的 Promise 表：key -> Promise，用于并发去重
const pendingMap = new Map<string, Promise<unknown>>()

/** 单次 setTimeout 的最大安全延时（2^31-1 ms，约 24.8 天；超出浏览器会按 1ms 处理） */
const MAX_TIMER_DELAY_MS = 2_147_483_647

/** 定时器相对过期时刻的余量：避免时钟精度导致提前触发后误删未过期条目 */
const TIMER_SLACK_MS = 100

/**
 * 缓存代次（b253 F-B 引入、b257 升格）：任何显式失效（会话清空、单 key 失效、前缀失效）
 * 都会递增它，令此前发出的在途 Promise 回写全部失效——已发出的 Promise 不会取消，其
 * `.then` 仍会把失效前的数据写回缓存（部门树刷新拿到旧树、配置改完拿到旧口令）。
 *
 * 回写前比对发起时的代次，过期则丢弃结果；同理 `.finally` 只删自己那枚 pending，
 * 避免过期请求误删失效后刚建立的同 key 在途项。命名保留 sessionEpoch 是历史 API
 * （b253 测试与注释沿用），语义已升格为通用缓存代次，不再只指会话边界。
 */
let sessionEpoch = 0

/** 内部：判断缓存是否过期 */
function isExpired(entry: CacheEntry<unknown>): boolean {
  return Date.now() >= entry.expireAt
}

/** 内部：TTL 必须是有限正数；非法值（0/负数/NaN/Infinity）按"不缓存"处理 */
function isCacheableTtl(ttl: number): boolean {
  return Number.isFinite(ttl) && ttl > 0
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  // 允许进程退出不被该定时器挂住（Node 环境 / SSR 友好）
  // v8 ignore start —— 浏览器/jsdom 中 setTimeout 返回 number，unref 分支不可达（仅 Node 环境存在）
  if (typeof timer === 'object' && timer && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref()
  }
  // v8 ignore stop
}

/**
 * 安排（或续排）过期清理定时器。
 *
 * b510：单次 setTimeout 的延时上限是 2^31-1 ms；旧实现直接传 `ttl + 100`，
 * TTL 超过约 24.8 天时浏览器/Node 会把溢出值按 1ms 触发并清掉**尚未过期**的缓存。
 * 这里先按上限分片，把余下时间留给下次回调重排，到期前绝不误删。
 */
function scheduleExpiry(key: string, record: CacheRecord): void {
  const remaining = record.entry.expireAt - Date.now() + TIMER_SLACK_MS
  const delay = Math.min(Math.max(0, remaining), MAX_TIMER_DELAY_MS)
  const timer = setTimeout(() => {
    if (cacheMap.get(key) !== record) return
    if (isExpired(record.entry)) {
      removeEntry(key)
      return
    }
    scheduleExpiry(key, record)
  }, delay)
  unrefTimer(timer)
  record.timer = timer
}

/** 内部：写入缓存并设置过期定时器（到期自动清理，避免内存泄漏） */
function setEntry<T>(key: string, data: T, ttl: number): void {
  // 非法 TTL 不写缓存：此前 `ttl=NaN` 会生成 expireAt=NaN（永远判不过期）却被
  // `setTimeout(NaN)` 立即清掉，`Infinity` 同样在 1ms 后被清、负值产生无意义定时器。
  // 对外语义统一为"不缓存"，既不残留脏计时器，也不把不可信 TTL 变成半衰缓存。
  if (!isCacheableTtl(ttl)) return
  // 先清理同 key 旧记录（含定时器）
  removeEntry(key)
  const record: CacheRecord = {
    entry: { data, expireAt: Date.now() + ttl },
    timer: null
  }
  cacheMap.set(key, record)
  scheduleExpiry(key, record)
}

/** 内部：移除某 key 的缓存及定时器 */
function removeEntry(key: string): void {
  const record = cacheMap.get(key)
  if (record) {
    // v8 ignore next —— timer 由 setEntry 恒写入，record 存在时必非空，false 分支不可达
    if (record.timer) {
      clearTimeout(record.timer)
    }
    cacheMap.delete(key)
  }
}

/**
 * 创建带缓存的 API 包装函数
 *
 * @param key   缓存 key，需唯一；建议形如 `module:action` 或包含入参，避免冲突
 * @param fn    原始 API 函数（返回 Promise）
 * @param ttl   缓存有效期（ms），默认 30s
 *
 * @returns 与 fn 同签名的函数；调用方无感知
 *
 * 行为说明：
 * - 命中未过期缓存 → 直接返回 resolved Promise
 * - 并发调用 → 复用同一个 pending Promise
 * - 接口失败 → 不写缓存，并清理 pending（避免下次永久拿到 rejected Promise）
 */
export function cachedApi<TArgs extends unknown[], TResult>(
  key: string | ((...args: TArgs) => string),
  fn: (...args: TArgs) => Promise<TResult>,
  ttl: number = DEFAULT_API_CACHE_TTL
): (...args: TArgs) => Promise<TResult> {
  return (...args: TArgs): Promise<TResult> => {
    const cacheKey = typeof key === 'function' ? key(...args) : key

    // 1. 命中未过期缓存：直接返回
    const record = cacheMap.get(cacheKey)
    if (record && !isExpired(record.entry)) {
      return Promise.resolve(record.entry.data as TResult)
    }

    // 2. 命中进行中的 Promise：复用，做并发去重
    const pending = pendingMap.get(cacheKey)
    if (pending) {
      return pending as Promise<TResult>
    }

    // 3. 发起新请求（记下发起时的会话代次）
    const epochAtStart = sessionEpoch
    let raw: Promise<TResult>
    try {
      // fn 可能同步抛错（参数校验/适配层异常）：包装器契约是返回 Promise，
      // 不能把同步异常直接抛给调用方——那样既不进 .then 也不进 .finally，
      // pendingMap 会永久留下这枚 key（b510）。统一折成 rejected Promise 走同一清理链。
      raw = Promise.resolve(fn(...args))
    } catch (err) {
      raw = Promise.reject(err)
    }
    const p = raw
      .then((result) => {
        // 仅成功且会话未切换时写缓存：登出/换号后旧账号的在途响应不得污染新会话
        if (sessionEpoch === epochAtStart) {
          setEntry(cacheKey, result, ttl)
        }
        return result
      })
      .finally(() => {
        // 只清理自己那枚 pending：identity check（pendingMap.get(key) === p）已足以
        // 防止误删——若失效/换号后同 key 已建立新在途项 p2，则 get !== p，不删。
        // b258：原实现在此额外加了 `sessionEpoch === epochAtStart`，b257 让三个失效
        // 入口都递增代次后，这枚多余条件会让**无关 key** 的在途请求完成时 epoch 已变、
        // 不删自己的 pending ⇒ pendingMap 残留已 resolve 的僵尸 Promise（旧数据），
        // 下次调用命中它直接返回旧值（配置页改配置后部门树仍看到旧树的真实受害者）。
        // `.then` 的 epoch 判据保留（防止旧数据写缓存），这里只删自己的去重条目，
        // 与 epoch 无关——删僵尸 pending 和"旧数据不写缓存"是两件独立的事。
        if (pendingMap.get(cacheKey) === p) {
          pendingMap.delete(cacheKey)
        }
      })

    pendingMap.set(cacheKey, p)
    return p
  }
}

/**
 * 显式失效指定 key 的缓存（下次调用会重新请求）
 *
 * b257：原实现只删 cacheMap（removeEntry），漏删 pendingMap——若该 key 有在途请求（只在
 * pendingMap、尚无 cacheMap 条目），失效后立即再调会命中旧 pending 直接复用 ⇒ 刷新按钮
 * 空操作（部门树 refreshDeptTree 的真实受害者）。且代次不递增 ⇒ 旧响应 resolve 后仍写回
 * 缓存污染 TTL。修法：删 pending + 代次 +1（与会话边界同一单一事实源）。
 *
 * @param key 缓存 key（与创建时一致）
 */
export function invalidateApiCache(key: string): void {
  // b539：目标 key 既无缓存也无在途请求时，递增全局代次只会让所有无关在途请求
  // 放弃回写缓存（缓存命中率无谓下降、后续重复出网）；无实际失效对象时直接返回。
  if (!cacheMap.has(key) && !pendingMap.has(key)) return
  sessionEpoch++
  removeEntry(key)
  pendingMap.delete(key)
}

/**
 * 清空所有 API 缓存（包括 pending Promise）
 *
 * 用途：用户登出 / 切换角色 / 显式刷新全部等场景
 */
export function clearAllApiCache(): void {
  // 会话边界：代次 +1，令此前发出的在途请求回写全部失效（b253 F-B）
  sessionEpoch++
  for (const [, record] of cacheMap) {
    // v8 ignore next —— timer 由 setEntry 恒写入，record 存在时必非空，false 分支不可达
    if (record.timer) {
      clearTimeout(record.timer)
    }
  }
  cacheMap.clear()
  pendingMap.clear()
}

/**
 * 按前缀批量失效缓存
 *
 * 用途：批量修改某类配置时，一次性失效该前缀下所有 key（避免逐个调用 invalidateApiCache）
 * 例如：参数配置页修改后调用 `invalidateByPrefix('system:config:configKey:')`
 * 即可让所有 getConfigKey 调用下次重新请求后端
 *
 * @param prefix  缓存 key 前缀
 */
export function invalidateByPrefix(prefix: string): void {
  // b532：空前缀会匹配全部 key 并递增全局代次（等于一次隐式 clearAllApiCache 且让
  // 所有在途请求失去回写资格）；前缀失效必须要求非空前缀，不能成为绕过显式清空的
  // 误清入口。非字符串同样拒绝（JS 调用方/脏配置可传 undefined）。
  if (typeof prefix !== 'string' || prefix.length === 0) {
    return
  }
  // 先采集 cacheMap ∪ pendingMap 中真正命中前缀的 key：纯在途的 key 不在 cacheMap 里，
  // 原实现只遍历 cacheMap ⇒ 在途项漏删，失效后立即再调命中旧 pending（同
  // invalidateApiCache 的空操作）。没有命中时直接返回，**不得**递增全局代次——
  // 否则无关 key 的在途请求会因代次变化放弃回写缓存（b539：无命中前缀不再扩大失效面）。
  const keys: string[] = []
  for (const key of cacheMap.keys()) {
    if (key.startsWith(prefix)) keys.push(key)
  }
  for (const key of pendingMap.keys()) {
    if (!cacheMap.has(key) && key.startsWith(prefix)) keys.push(key)
  }
  if (keys.length === 0) return
  // b257：代次 +1，令命中前缀的在途响应 resolve 时不写回旧值（配置改完仍拿旧口令的受害者）。
  sessionEpoch++
  for (const key of keys) {
    removeEntry(key) // 清 timer + 删 cacheMap（幂等）
    pendingMap.delete(key)
  }
}
