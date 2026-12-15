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
 * 1. `existing` 里不属于查询条件的键（页签、模式等页面状态）原样保留 —— 深链回跳不丢状态；
 * 2. `src` 只同步 string / number / boolean：对象容器（RuoYi 惯例的 `params`）序列化成
 *    `[object Object]` 是垃圾参数，既污染分享链接，又会被下次 restore 原样注回查询对象；
 * 3. 空值（undefined / null / ''）不写进 URL；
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
    if (!hasOwn(src, k) && v !== undefined && v !== null && v !== '') query[k] = String(v)
  }
  for (const [k, v] of Object.entries(src)) {
    if (isQueryPrototypeKey(k)) continue
    if (v === undefined || v === null || v === '') continue
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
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
 * 3. 对象容器键（`params` 等）不接受字符串注入（防 `[object Object]` 腐化）；
 * 4. `pageNum` / `pageSize` 走 `toPositiveInt`（非正整数一律不注入）；
 * 5. 数值键只在往返无损时注入。
 *
 * @returns 实际注入的键数（0 表示这次 URL 里没有任何本页认识的查询条件）
 */
export function readUrlQueryInto(target: Record<string, unknown>, urlQuery: Record<string, unknown>): number {
  let injected = 0
  for (const [k, v] of Object.entries(urlQuery)) {
    // 只认自有业务键：`toString` / `constructor` 等继承属性不是本页查询条件，
    // `__proto__` 赋值更会改写 target 的原型（用户可用 URL 直接触发）。
    if (!hasOwn(target, k) || isQueryPrototypeKey(k) || v === undefined || v === null || v === '') continue
    if (typeof target[k] === 'object' && target[k] !== null) continue
    if (k === 'pageNum' || k === 'pageSize') {
      const n = toPositiveInt(v)
      if (n) {
        target[k] = n
        injected += 1
      }
      continue
    }
    if (typeof target[k] === 'number') {
      const n = Number(v)
      if (Number.isFinite(n) && String(n) === String(v).trim()) {
        target[k] = n
        injected += 1
      }
      continue
    }
    target[k] = v
    injected += 1
  }
  return injected
}

/**
 * 「这一次进入带的 URL 里有没有本页认识的查询条件」——同一个问题的唯一谓词。
 *
 * 它同时决定两件事，两处必须同源：① 深链回放的优先级（有则按 URL，无则回落页面默认值 /
 * 跨会话记忆）；② 缓存页权威重读的触发条件（`composables/queryUrlAuthority` 用它区分
 * 「带着新条件的第二跳」与「点页签回来什么都没带」）。后者的区别不是风格：切页签回来时
 * 用户期望看到的正是自己上次离开时那一屏的筛选（keep-alive 的全部意义），把它当成
 * "干净的深链"清掉，等于用一项正确修复长出一个新缺陷。
 */
export function hasOwnUrlQuery(target: Record<string, unknown>, urlQuery: Record<string, unknown>): boolean {
  return Object.entries(urlQuery).some(
    ([k, v]) => hasOwn(target, k) && !isQueryPrototypeKey(k) && v !== undefined && v !== null && v !== ''
  )
}
