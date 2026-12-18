import { onScopeDispose, ref, type Ref } from 'vue'
import { createLatestGuard } from '@/composables/latestRequest'
import { SERVER_MAX_PAGE_SIZE } from '@/utils/paging'

/** remote-method 输入流的防抖窗口（连续输入合并，只发静默后的最后一次关键字） */
export const REMOTE_SEARCH_DEBOUNCE_MS = 300

export interface OptionPage<T> {
  rows?: T[] | null
  total?: number
}

export interface RemoteOptions<T> {
  options: Ref<T[]>
  loading: Ref<boolean>
  loadError: Ref<boolean>
  /** 服务端声明的总数（取不到时回退为已取行数） */
  total: Ref<number>
  /** 总数大于已取行数：模板必须显示"仅显示前 N 条，请用搜索缩小范围" */
  truncated: Ref<boolean>
  keyword: Ref<string>
  /**
   * 立即搜索（**不防抖**）：await 依赖完成时序的场景（打开对话框补选项、点"重试"）。
   * 连续输入流（el-select 的 remote-method）必须绑 `searchDebounced`——见其文档。
   */
  search: (keyword?: string) => Promise<void>
  /**
   * 防抖搜索（REMOTE_SEARCH_DEBOUNCE_MS）：**remote-method 专用**。
   * 用户连续输入时每个字符都会触发 remote-method，不防抖 = 每字符一个 DB 查询
   * （SQLite 档 max_connections=1，查询在单写者上排队，输入 10 个字符就是 10 次串行
   * 查询）。防抖窗口内只发最后一次关键字；窗口内的旧 timer 在 reset/组件卸载时清理。
   * 竞态正确性不依赖防抖（后发先回守卫兜底），防抖只负责省请求。
   */
  searchDebounced: (keyword?: string) => Promise<void>
  retry: () => Promise<void>
  reset: () => void
}

function normalizePageSize(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SERVER_MAX_PAGE_SIZE
  return Math.min(Math.max(1, Math.floor(value)), SERVER_MAX_PAGE_SIZE)
}

/**
 * 远程搜索型下拉的单一实现（b134）。
 *
 * 四条义务一次收齐：① 单次只拉一页且不超过服务端上限（超过会被静默钳制）；
 * ② 截断按 `total` 判、不按请求值判；③ 失败清空候选并置 `loadError`（"没有可选项"
 * 与"取不到"不得同形）；④ 后发先回守卫——旧关键字的结果不得覆盖新关键字的结果。
 */
export function useRemoteOptions<T>(
  fetchPage: (keyword: string, pageNum: number, pageSize: number) => Promise<OptionPage<T>>,
  config: { pageSize?: number } = {}
): RemoteOptions<T> {
  const pageSize = normalizePageSize(config.pageSize)
  const options = ref<T[]>([]) as Ref<T[]>
  const loading = ref(false)
  const loadError = ref(false)
  const total = ref(0)
  const truncated = ref(false)
  const keyword = ref('')
  const guard = createLatestGuard()

  // b393：remote-method 输入流防抖（300ms，与常见输入联想一致）。
  // keyword 同步更新（保持"当前关键字"的即时真相，retry 读它不会拿到旧值）；
  // 真正的请求延迟到静默窗口结束。pending timer 必须在 reset / 作用域销毁时清理，
  // 否则关闭弹窗后窗口到点仍会发起请求（loading 闪 true、发无效查询）。
  // 被合并掉的旧调用也要 resolve（静默完成）——它们返回的 Promise 不得永久
  // pending，否则任何 await searchDebounced 的调用方都会挂死。
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let debouncePendingResolvers: Array<() => void> = []
  let disposed = false
  function cancelPendingDebounce(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    const waiting = debouncePendingResolvers
    debouncePendingResolvers = []
    for (const resolve of waiting) resolve()
  }
  // b551：作用域销毁不仅取消 pending 防抖，还要让在飞请求失去写权，并阻止
  // 迟到的 search/searchDebounced 调用在卸载后重新发请求/起定时器。
  onScopeDispose(() => {
    disposed = true
    guard.invalidate()
    cancelPendingDebounce()
  })

  async function search(next?: string): Promise<void> {
    if (disposed) return
    // 立即搜索（含 retry）会取代尚未触发的防抖请求：不撤旧 timer 时，
    // 手动刷新/重试后到点还会再发一条同关键字请求，形成重复查询与竞态。
    cancelPendingDebounce()
    const kw = (next ?? keyword.value).trim()
    keyword.value = kw
    const ticket = guard.begin()
    loading.value = true
    loadError.value = false
    total.value = 0
    truncated.value = false
    // 旧关键字的候选项不得留在屏幕上冒充本次搜索结果
    options.value = []
    try {
      const res = await fetchPage(kw, 1, pageSize)
      if (!guard.isCurrent(ticket)) return
      if (!res || typeof res !== 'object') {
        throw new Error('useRemoteOptions: invalid response')
      }
      if (res.rows !== undefined && res.rows !== null && !Array.isArray(res.rows)) {
        throw new Error('useRemoteOptions: invalid rows')
      }
      const rows = res.rows ?? []
      const declared = res.total
      const safeDeclared =
        typeof declared === 'number' && Number.isFinite(declared) && declared >= 0 ? Math.floor(declared) : rows.length
      options.value = rows
      total.value = Math.max(safeDeclared, rows.length)
      truncated.value = total.value > rows.length
    } catch {
      if (!guard.isCurrent(ticket)) return
      loadError.value = true
    } finally {
      if (guard.isCurrent(ticket)) loading.value = false
    }
  }

  function retry(): Promise<void> {
    return search(keyword.value)
  }

  /**
   * 防抖窗口到点后的收尾：先跑一次真搜索，再放行窗口内所有被合并的调用者。
   *
   * b409：原写法是 `void search(...).then(...)`——一条**无人认领的 Promise 链**
   * （b72 静态守卫点名 `useRemoteOptions.ts:117`）。`search` 自己虽然吞掉了全部错误，
   * 但"当前不抛"不是结构保证：将来在 resolver 里加一行就可能抛成未处理拒绝，而这里
   * 没有任何 catch 会看见它。改成 async helper + try/finally：
   * - 成功、失败、被守卫短路三种结局都会走到 finally ⇒ 等待者**恒被 resolve**，
   *   不会永久 pending（这是 `searchDebounced` 的对外契约）；
   * - 失败态仍由 `search` 置 `loadError` 驱动 UI，这里不重复处理，只兜住"未处理拒绝"。
   */
  async function settleAfterDebounce(waiting: Array<() => void>): Promise<void> {
    try {
      await search(keyword.value)
    } catch {
      // `search` 已把失败转成 loadError（对外可见，模板据此显示失败态与重试）
    } finally {
      for (const resolve of waiting) resolve()
    }
  }

  function searchDebounced(next?: string): Promise<void> {
    if (disposed) return Promise.resolve()
    if (next !== undefined) keyword.value = next.trim()
    cancelPendingDebounce()
    // b617：新关键字一进来就作废在飞的旧关键字请求；旧实现只在 300ms 后 search() 里换票，
    // 防抖窗口内旧响应仍是最新票，会把旧关键字的候选/总数写回屏幕并提前把 loading 置 false。
    guard.invalidate()
    return new Promise<void>((resolve) => {
      debouncePendingResolvers.push(resolve)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        const waiting = debouncePendingResolvers
        debouncePendingResolvers = []
        void settleAfterDebounce(waiting)
      }, REMOTE_SEARCH_DEBOUNCE_MS)
    })
  }

  function reset(): void {
    // 打开/关闭对话框时调用：在飞响应必须立刻失去写权，否则关闭后还会回填候选
    guard.invalidate()
    // 防抖窗口里的 pending 触发也一并取消（关闭后 loading 不得闪起）
    cancelPendingDebounce()
    options.value = []
    loading.value = false
    loadError.value = false
    total.value = 0
    truncated.value = false
    keyword.value = ''
  }

  return { options, loading, loadError, total, truncated, keyword, search, searchDebounced, retry, reset }
}
