import { toPositiveInt } from '@/utils/validate'

/**
 * 原型相关键：URL query / 本地保存的查询条件都来自用户可改的地址栏或
 * localStorage。`k in target` 会把 `toString`、`__proto__` 一类继承属性也算成
 * “本页认识的键”，后续赋值既可能注入无关键，也可能改写查询对象的原型。
 * 这里只允许查询对象**自有**的业务键；危险键在读、写、判定三处统一拒绝。
 */
const PROTO_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

/** 供 URL 签名等旁路共用：原型键不属于本页查询条件，不能参与“相同/不同”判断。 */
export function isQueryPrototypeKey(key: string): boolean {
  return PROTO_KEYS.has(key)
}

/** URL query 只承载可分享的标量：字符串、有限数字、布尔。 */
function isShareableUrlQueryValue(value: unknown): boolean {
  return (
    (typeof value === 'string' && value !== '') ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean'
  )
}

/**
 * 读取单个 URL query 标量（vue-router 的重复键会给出 `string[]`）。
 *
 * 给不经过 `readUrlQueryInto` 的页面级读取点共用：只要不是**单个**标量就返回
 * `undefined`，调用方回落到默认值/空值。否则 `String(['a','b'])` 会变成 `'a,b'`，
 * 或把数组塞进声明成 string 的表单字段（SSO 同意页的 `scope.split` 会直接抛错）。
 */
export function readUrlQueryScalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value === '' ? undefined : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  return undefined
}

/**
 * 标记型 query（`?tour`、`?noGoBack`）的唯一判据：只有**单个非空标量**才算带了。
 *
 * 不能直接写 `if (route.query.tour)`：重复键在 vue-router 里是数组，数组恒 truthy，
 * 一个畸形的 `?tour=a&tour=b` 也会启动新手引导；空串/`null` 则应当按“没带”处理。
 * 与 `readUrlQueryScalar` 共用同一把尺，避免页面层再出现 `Array.isArray` 或 `String()`
 * 的第三种严格度。
 */
export function hasUrlQueryValue(value: unknown): boolean {
  return readUrlQueryScalar(value) !== undefined
}

/**
 * 「查询条件 ↔ URL query」的唯一实现（写侧 b131，读侧 b155）。
 *
 * 此前两条写路径各写一份：`useCrudTable.syncUrlQuery` 已过滤非原始值，而
 * `views/system/user/index.vue` 手写的那份**没有**——于是 `addDateRange()` 注入的
 * `params: { beginTime, endTime }` 被 `String(v)` 序列化成 `params=[object+Object]`
 * 写进地址栏（真机 URL 实证：`/system/user?pageNum=1&pageSize=10&userName=…&params=[object+Object]`）。
 * 同一句纪律写两遍就有两个严格度（AGENTS ㉘），所以抽到这里，两边共用。
 *
 * 语义：
 * 1. `existing` 里不属于查询条件的**标量**键（页签、模式等页面状态）原样保留 ——
 *    深链回跳不丢状态；数组/对象不能被 `String(v)` 折成 `a,b` 或 `[object Object]`；
 * 2. `src` 只同步 string / number / boolean：对象容器（RuoYi 惯例的 `params`）序列化成
 *    `[object Object]` 是垃圾参数，既污染分享链接，又会被下次 restore 原样注回查询对象；
 * 3. 空值（undefined / null / ''）不写进 URL；`NaN` / `Infinity` 也不是可分享的筛选值；
 * 4. `__proto__` / `prototype` / `constructor` 不写、不保留（它们不属于页面状态）。
 */
export function buildUrlQuery(
  src: Record<string, unknown>,
  existing: Record<string, unknown> = {}
): Record<string, string> {
  const query: Record<string, string> = {}
  for (const [k, v] of Object.entries(existing)) {
    // 危险键既不属于页面状态，也不该被原样搬进 URL；否则下一次读取还要再挡一遍。
    if (isQueryPrototypeKey(k)) continue
    if (!hasOwn(src, k) && isShareableUrlQueryValue(v)) query[k] = String(v)
  }
  for (const [k, v] of Object.entries(src)) {
    if (isQueryPrototypeKey(k)) continue
    if (!isShareableUrlQueryValue(v)) continue
    query[k] = String(v)
  }
  return query
}

/**
 * 「URL query → 查询条件」的唯一实现（b155）。
 *
 * 立的案：读侧此前也是两份，而**两份严格度不同**。`useCrudTable.restoreQueryFromUrl`
 * 对数值键要求「`String(Number(v)) === v` 即往返无损」才注入（b73 轮 16 立的闸门：
 * IEEE754 把 100 位数字串折成 `1.11e+99`，不抛错，于是畸形深链被"洗白"成一个看起来
 * 合法的筛选值，既被写回 URL，又把畸形请求打到后端）；而 `views/system/user/index.vue`
 * 手写的同一件事只判 `!Number.isNaN(Number(v))` —— **那一支恰好放行 `1.11e+99`**。
 * 并轨一律取最严（AGENTS ㉘），并把对象容器不注入这条从一处推广到两处。
 *
 * 语义：
 * 1. 只覆盖查询对象里**自有且仍存在**的业务键（任意 URL 参数、原型键都不得进请求）；
 * 2. 空值（undefined / null / ''）不注入——"URL 里没写"不等于"筛选成空"，清空由
 *    调用方先恢复默认值（`resetQueryDefaults`）来表达；
 * 3. 对象容器键（`params` 等）不接受字符串注入（防 `[object Object]` 腐化）；重复键被
 *    Vue Router 解析成的数组同样不是标量筛选值，不能塞进 string/number 查询字段；
 * 4. `pageNum` / `pageSize` 走 `toPositiveInt`（非正整数一律不注入）；
 * 5. 数值键只在往返无损时注入；
 * 6. 布尔键接受 `true` / `false`（以及 URL 里的 `'true'` / `'false'`），回填后仍是布尔，
 *    不能把字符串 `'false'` 写进 `boolean` 字段。
 *
 * @returns 实际注入的键数（0 表示这次 URL 里没有任何本页可用的查询条件）
 */
const INVALID_QUERY_VALUE = Symbol('invalid-url-query-value')

/**
 * 把 URL 里的一个原始值收敛成目标字段能接受的值；不能收敛时返回哨兵。
 *
 * 读值与「这次带没带查询条件」必须共用这一份判断：两处各判一次，就会出现
 * 「谓词说有、注入却没发生」——用户页因此跳过保存搜索，页面只剩默认筛选。
 */
function coerceUrlQueryValue(key: string, targetValue: unknown, raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') return INVALID_QUERY_VALUE
  // route.query 的重复键是 string[]；对象值也只可能来自自定义 parseQuery。
  // 它们都不是 string/number/boolean 标量，不能写进列表查询字段。
  if (Array.isArray(raw) || typeof raw === 'object') return INVALID_QUERY_VALUE
  if (typeof targetValue === 'object' && targetValue !== null) return INVALID_QUERY_VALUE
  if (key === 'pageNum' || key === 'pageSize') {
    const n = toPositiveInt(raw)
    return n > 0 ? n : INVALID_QUERY_VALUE
  }
  if (typeof targetValue === 'boolean') {
    if (raw === true || raw === 'true') return true
    if (raw === false || raw === 'false') return false
    return INVALID_QUERY_VALUE
  }
  if (typeof targetValue === 'number') {
    if (typeof raw !== 'string' && typeof raw !== 'number') return INVALID_QUERY_VALUE
    const n = Number(raw)
    return Number.isFinite(n) && String(n) === String(raw).trim() ? n : INVALID_QUERY_VALUE
  }
  if (typeof targetValue === 'string') {
    if (typeof raw === 'string') return raw
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
    if (typeof raw === 'boolean') return String(raw)
    return INVALID_QUERY_VALUE
  }
  // 缺省值 undefined / null 无法提供类型：只接受原始标量，仍拒绝数组与对象。
  if (typeof raw === 'string' || typeof raw === 'boolean') return raw
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  return INVALID_QUERY_VALUE
}

export function readUrlQueryInto(target: Record<string, unknown>, urlQuery: Record<string, unknown>): number {
  let injected = 0
  for (const [k, raw] of Object.entries(urlQuery)) {
    // 只认自有业务键：`toString` / `constructor` 等继承属性不是本页查询条件，
    // `__proto__` 赋值更会改写 target 的原型（用户可用 URL 直接触发）。
    if (!hasOwn(target, k) || isQueryPrototypeKey(k)) continue
    const next = coerceUrlQueryValue(k, target[k], raw)
    if (next === INVALID_QUERY_VALUE) continue
    target[k] = next
    injected += 1
  }
  return injected
}

/**
 * 「这一次进入带的 URL 里有没有本页**可用**的查询条件」——同一个问题的唯一谓词。
 *
 * 它同时决定两件事，两处必须同源：① 深链回放的优先级（有则按 URL，无则回落页面默认值 /
 * 跨会话记忆）；② 缓存页权威重读的触发条件（`composables/queryUrlAuthority` 用它区分
 * 「带着新条件的第二跳」与「点页签回来什么都没带」）。后者的区别不是风格：切页签回来时
 * 用户期望看到的正是自己上次离开时那一屏的筛选（keep-alive 的全部意义），把它当成
 * "干净的深链"清掉，等于用一项正确修复长出一个新缺陷。
 *
 * 必须按「可注入」而不是「键存在」判定：`?pageNum=abc`、`?tags=a&tags=b` 这类键虽然
 * 出现在地址栏，`readUrlQueryInto` 不会注入任何值；谓词若说"带了"，保存搜索就不会
 * 回落，用户最终看到的是默认筛选而不是自己的记忆。
 */
export function hasOwnUrlQuery(target: Record<string, unknown>, urlQuery: Record<string, unknown>): boolean {
  return Object.entries(urlQuery).some(([k, raw]) => {
    if (!hasOwn(target, k) || isQueryPrototypeKey(k)) return false
    return coerceUrlQueryValue(k, target[k], raw) !== INVALID_QUERY_VALUE
  })
}
