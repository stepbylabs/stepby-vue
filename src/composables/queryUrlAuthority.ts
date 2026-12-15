import { getCurrentScope, onActivated, onBeforeUnmount, watch } from 'vue'
import { hasOwnUrlQuery, isQueryPrototypeKey } from '@/utils/queryUrl'

/**
 * 「这一页所对应的 URL 变了」的权威通道（b155）。
 *
 * ## 立的案（两条事实叠出来的静默失效）
 *
 * 1. `AppMain` 的组件 key 自 b131 起是 **`route.path`**（不是 fullPath），因为"每搜一次就
 *    整页重建、列表请求发两次、页签同名重复"是当时实测的真缺陷（`layout/tabIdentity.guard.test.ts`）。
 *    ⇒ 同一个 path 带不同 query 进入时，组件**不会**重新挂载。
 * 2. b151 接通 keep-alive 之后，"离开这一页"不再卸载组件（名单与组件名同源修复）。
 *
 * 两件事各自都对，叠起来让**深链的第二跳从此没有任何读取路径**：页签里还活着 `/system/post`
 * 时点进 `/system/post?postName=会计`，屏上是上一次的筛选与上一次的那一页数据，而
 * `getList()` 一旦被任何路径调用，还会把**旧条件**写回地址栏，把用户刚点开的那条分享链接
 * 覆盖掉。改造前（keep-alive 名单不匹配）这一跳会冷加载，条件读得到——所以这是 b151
 * 接通缓存之后新长出来的面，不是历史欠账。
 *
 * 判据侧同一时刻是空的：全站对深链的断言（F153⑤、F152、F51、F142）全部用 `page.goto`
 * **冷加载**，"第二跳"这个形状在浏览器里从未被执行过。
 *
 * ## 语义（三种 URL 变化，三种相反结局，刻意不并轨）
 *
 * - 与自己刚写出去的那一份**相同** ⇒ `skip`。这一支不是优化：`syncUrlQuery()` 每次都
 *   `router.replace`，不记名就会把自己触发的变化读成外部深链 ⇒ 重读 + 再取数 ⇒ **自我循环**。
 * - 带着本页认识的查询键 ⇒ `apply`：以 URL 为**完整描述**重读（先恢复干净默认值再注入，
 *   否则得到"URL 条件 ∪ 上次条件"这种既不是深链也不是原状的第三种筛选），随后取数。
 *   结局必须与冷加载同一个 URL 逐键相同——这是本通道唯一的正确性定义，也是 F162 的判据。
 * - 什么都没带（点页签、点菜单回来）⇒ `republish`：**不取数**，只把现状写回地址栏。
 *   把这一支并进 `apply` 看起来更"一致"，代价是把 keep-alive 的全部意义抹掉：用户切回
 *   自己筛过的那一屏，看到的是被清空的默认列表。切回来 ≠ 新分享链接，两件事必须分开。
 *
 * 挂载即 `onActivated` 是 Vue 的既定次序（b154 的 `useVisiblePolling` 为此专门加了
 * `everDeactivated` 闸）。这一族不需要那个标志：`seen` 在 setup 里就取的是当前 URL 的签名，
 * 所以首屏那一次 `react()` 必然落到 `skip` 支——**"进页不得多打一次请求"由相等关系给，
 * 不由额外状态给**，少一个状态就少一处漂。
 */

export type UrlQueryRecord = Record<string, unknown>

/**
 * 单个签名片段：百分号编码后再拼分隔符。
 *
 * 旧实现直接 `${k}=${String(v)}`，于是值里的 `&` / `=` 会与键值分隔符同形：
 * `{ name: 'a&b=c' }` 与 `{ name: 'a', b: 'c' }` 得到同一个签名，真正的深链变化
 * 会被判成“自己刚写出的那一份”而 skip。数组按逗号并，但元素先编码，
 * `['a,b']` 与 `['a','b']` 也必须可区分。
 */
function encodeSignaturePart(value: unknown): string {
  const text = String(value)
  try {
    return encodeURIComponent(text)
  } catch {
    // 表单可以短暂持有孤立代理项（粘贴/程序化写入）；encodeURIComponent 对它会抛
    // URIError。签名只是比较用的派生值，替换成 U+FFFD 即可，不能让它打断路由同步。
    return encodeURIComponent(text.replace(/[\uD800-\uDFFF]/g, '\uFFFD'))
  }
}

/**
 * URL 查询串的规范签名：键序无关、`null/undefined` 与空串一律视为"没带"、数组按逗号并。
 *
 * 键序必须归一：`router.replace` 写出的对象与路由解析回来的对象**不保证同序**，
 * 拿 `JSON.stringify` 直接比会把"同一份条件"读成"外部变化"，于是每一跳都多打一次列表请求。
 */
export function urlQuerySignature(q: UrlQueryRecord | null | undefined): string {
  return Object.entries(q ?? {})
    .filter(([k, v]) => !isQueryPrototypeKey(k) && v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      const value = Array.isArray(v) ? v.map(encodeSignaturePart).join(',') : encodeSignaturePart(v)
      return `${encodeSignaturePart(k)}=${value}`
    })
    .sort()
    .join('&')
}

export type AuthorityAction = 'skip' | 'apply' | 'republish'

/** 决策（纯函数，三种结局的判据只有它一份）。 */
export function authorityDecision(args: { signature: string; seen: string; hasOwnQuery: boolean }): AuthorityAction {
  if (args.signature === args.seen) return 'skip'
  return args.hasOwnQuery ? 'apply' : 'republish'
}

export interface QueryUrlAuthorityHooks {
  /** 当前路径（用于识别"这一页自己的 URL"，别的页面的查询串与本实例无关） */
  path: () => string
  /** 当前路径上的查询串 */
  urlQuery: () => UrlQueryRecord
  /** 查询对象（用于判断这一次带的键是不是本页认识的键） */
  target: () => UrlQueryRecord
  /** 以 URL 为完整描述重读查询条件（调用方负责"先恢复干净默认值"） */
  applyFromUrl: () => void
  /** 重新取数 */
  reload: () => void
  /** 把当前查询条件写回地址栏（不取数） */
  republish: () => void
}

export interface QueryUrlAuthorityHandle {
  /**
   * 调用方**即将**把 `query` 写进 URL 时调用（`syncUrlQuery` 在 `router.replace` 之前）。
   * 没有这一步，自己的写会被读成外部深链（见文件头那条 `skip`）。
   */
  markWritten: (query: UrlQueryRecord) => void
}

/**
 * 注册权威通道。非组件环境（单测直接调组合子）里没有生命周期作用域，此时**整条通道不注册**，
 * 返回的 `markWritten` 仍然可用（它只维护签名记忆，不参与调度）。
 */
export function useQueryUrlAuthority(hooks: QueryUrlAuthorityHooks): QueryUrlAuthorityHandle {
  const ownPath = hooks.path()
  let seen = urlQuerySignature(hooks.urlQuery())

  function react(): void {
    if (hooks.path() !== ownPath) return
    const query = hooks.urlQuery()
    const signature = urlQuerySignature(query)
    const action = authorityDecision({
      signature,
      seen,
      // 「这一次带的键是不是本页认识的键」与深链回放的优先级共用同一个谓词
      // （utils/queryUrl::hasOwnUrlQuery）——两处各写一份就有两个严格度（AGENTS ㉘）。
      hasOwnQuery: hasOwnUrlQuery(hooks.target(), query)
    })
    // 先记再动：apply 分支里的 reload() 会连带 syncUrlQuery 写 URL，
    // 事后记账会让那次写再触发一次本通道（多打一枪，且写回的正是刚读出来的条件，
    // 表面上"对得上"，实则每跳一次多一次请求——只有请求条数判据能看见它）。
    seen = signature
    if (action === 'skip') return
    if (action === 'apply') {
      hooks.applyFromUrl()
      hooks.reload()
      return
    }
    hooks.republish()
  }

  if (getCurrentScope()) {
    // 只跟踪"这一页自己的查询串"：切到别的页时签名为 null，不参与判定；
    // 回到本页由 onActivated 补一次比对（两条路都走 react，幂等）。
    const signature = () => (hooks.path() === ownPath ? urlQuerySignature(hooks.urlQuery()) : null)
    const stop = watch(signature, (next) => {
      if (next === null) return
      react()
    })
    onActivated(react)
    onBeforeUnmount(stop)
  }

  return {
    markWritten: (query: UrlQueryRecord) => {
      seen = urlQuerySignature(query)
    }
  }
}
