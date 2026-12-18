import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useRemoteOptions } from './useRemoteOptions'
import { SERVER_MAX_PAGE_SIZE } from '@/utils/paging'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useRemoteOptions：远程候选源的四条义务（b134）', () => {
  it('成功 ⇒ 候选落地、关键字透传、未截断', async () => {
    const fetchPage = vi.fn(async () => ({ rows: ['a', 'b'], total: 2 }))
    const src = useRemoteOptions<string>(fetchPage)
    await src.search('  生产  ')
    expect(fetchPage).toHaveBeenCalledWith('生产', 1, SERVER_MAX_PAGE_SIZE)
    expect(src.options.value).toEqual(['a', 'b'])
    expect(src.truncated.value).toBe(false)
    expect(src.loadError.value).toBe(false)
    expect(src.loading.value).toBe(false)
  })

  it('total 大于已取行数 ⇒ truncated（不按请求值判）', async () => {
    const fetchPage = vi.fn(async () => ({ rows: Array.from({ length: 100 }, (_, i) => i), total: 120 }))
    const src = useRemoteOptions<number>(fetchPage)
    await src.search()
    expect(src.truncated.value).toBe(true)
  })

  it('total 恰等于行数（100/100）⇒ 未截断（按请求值判会误报）', async () => {
    // 这一条是上面那条的鉴别对：两种判据在"total 大于行数"上都得 true，
    // 只有"取满一整页且总数正好等于它"能把 `rows.length >= pageSize` 的误报区分出来。
    const fetchPage = vi.fn(async () => ({ rows: Array.from({ length: 100 }, (_, i) => i), total: 100 }))
    const src = useRemoteOptions<number>(fetchPage)
    await src.search()
    expect(src.truncated.value).toBe(false)
  })

  it('失败 ⇒ 候选清空 + loadError 置真 + loading 复位', async () => {
    const fetchPage = vi.fn(async () => {
      throw new Error('boom')
    })
    const src = useRemoteOptions<string>(fetchPage)
    await src.search('x')
    expect(src.options.value).toEqual([])
    expect(src.loadError.value).toBe(true)
    expect(src.loading.value).toBe(false)
  })

  it('retry 复用最后关键字，成功后恢复', async () => {
    const fetchPage = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ rows: ['ok'], total: 1 })
    const src = useRemoteOptions<string>(fetchPage)
    await src.search('abc')
    expect(src.loadError.value).toBe(true)
    await src.retry()
    expect(fetchPage).toHaveBeenLastCalledWith('abc', 1, SERVER_MAX_PAGE_SIZE)
    expect(src.options.value).toEqual(['ok'])
    expect(src.loadError.value).toBe(false)
  })

  it('后发先回 ⇒ 旧关键字的结果不得覆盖新关键字', async () => {
    const first = deferred<{ rows: string[]; total: number }>()
    const second = deferred<{ rows: string[]; total: number }>()
    const fetchPage = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const src = useRemoteOptions<string>(fetchPage)
    const p1 = src.search('old')
    const p2 = src.search('new')
    second.resolve({ rows: ['new-row'], total: 1 })
    await p2
    first.resolve({ rows: ['old-row'], total: 1 })
    await p1
    expect(src.options.value).toEqual(['new-row'])
    expect(src.keyword.value).toBe('new')
  })

  it('reset ⇒ 清空并让在飞响应失去写权', async () => {
    const pending = deferred<{ rows: string[]; total: number }>()
    const src = useRemoteOptions<string>(vi.fn().mockReturnValueOnce(pending.promise))
    const p = src.search('x')
    src.reset()
    pending.resolve({ rows: ['late'], total: 1 })
    await p
    expect(src.options.value).toEqual([])
    expect(src.loading.value).toBe(false)
  })

  it('pageSize 配置归一为 1..100 的有限整数（NaN/小数/0/超限不得原样发给后端）', async () => {
    const cases: Array<[number | undefined, number]> = [
      [undefined, SERVER_MAX_PAGE_SIZE],
      [Number.NaN, SERVER_MAX_PAGE_SIZE],
      [Number.POSITIVE_INFINITY, SERVER_MAX_PAGE_SIZE],
      [0, 1],
      [-5, 1],
      [10.9, 10],
      [500, SERVER_MAX_PAGE_SIZE]
    ]
    for (const [configured, expected] of cases) {
      const fetchPage = vi.fn(async () => ({ rows: ['a'], total: 1 }))
      const src = useRemoteOptions<string>(fetchPage, { pageSize: configured })
      await src.search('x')
      expect(fetchPage, `pageSize=${String(configured)}`).toHaveBeenCalledWith('x', 1, expected)
    }
  })

  it('total 必须是有限非负数，且不小于实际行数（Infinity/负数/偏小声明不得误导截断与计数）', async () => {
    const infinity = useRemoteOptions<number>(vi.fn(async () => ({ rows: [1, 2], total: Number.POSITIVE_INFINITY })))
    await infinity.search()
    expect(infinity.total.value).toBe(2)
    expect(infinity.truncated.value).toBe(false)

    const negative = useRemoteOptions<number>(vi.fn(async () => ({ rows: [1, 2], total: -3 })))
    await negative.search()
    expect(negative.total.value).toBe(2)
    expect(negative.truncated.value).toBe(false)

    const tooSmall = useRemoteOptions<number>(vi.fn(async () => ({ rows: [1, 2], total: 1 })))
    await tooSmall.search()
    expect(tooSmall.total.value).toBe(2)
    expect(tooSmall.truncated.value).toBe(false)
  })

  it('响应形状损坏（空响应/非数组 rows）⇒ 按失败处理，不冒充空候选', async () => {
    const emptyResponse = useRemoteOptions<string>(vi.fn(async () => null as never))
    await emptyResponse.search('x')
    expect(emptyResponse.loadError.value).toBe(true)
    expect(emptyResponse.options.value).toEqual([])

    const badRows = useRemoteOptions<string>(vi.fn(async () => ({ rows: 'abc' as never, total: 1 })))
    await badRows.search('x')
    expect(badRows.loadError.value).toBe(true)
    expect(badRows.options.value).toEqual([])
    expect(badRows.loading.value).toBe(false)
  })

  // ---------- b393：remote-method 输入流防抖 ----------

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('searchDebounced 连续输入只发最后一次关键字（窗口内合并）', async () => {
    const fetchPage = vi.fn(async () => ({ rows: ['a'], total: 1 }))
    const src = useRemoteOptions<string>(fetchPage)
    // 模拟用户敲 5 个字符：每个字符触发一次 remote-method
    const p1 = src.searchDebounced('a')
    const p2 = src.searchDebounced('ab')
    const p3 = src.searchDebounced('abc')
    const p4 = src.searchDebounced('abcd')
    const p5 = src.searchDebounced('abcde')
    expect(fetchPage).not.toHaveBeenCalled()
    // keyword 同步更新（retry 等读它的场景拿到的总是最新关键字）
    expect(src.keyword.value).toBe('abcde')
    await vi.advanceTimersByTimeAsync(300)
    await Promise.all([p1, p2, p3, p4, p5])
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenLastCalledWith('abcde', 1, SERVER_MAX_PAGE_SIZE)
    expect(src.options.value).toEqual(['a'])
  })

  it('search（不防抖）与 searchDebounced（防抖）语义可鉴别', async () => {
    // 鉴别对：同一批调用形态，即时版立即发请求、防抖版在窗口内不发。
    // 若有人把防抖误收进 search（破坏 await 完成时序依赖），这条立即红。
    const fetchPage = vi.fn(async () => ({ rows: ['a'], total: 1 }))
    const src = useRemoteOptions<string>(fetchPage)
    const p = src.search('now')
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenLastCalledWith('now', 1, SERVER_MAX_PAGE_SIZE)
    const pd = src.searchDebounced('later')
    expect(fetchPage).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(300)
    await Promise.all([p, pd])
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage).toHaveBeenLastCalledWith('later', 1, SERVER_MAX_PAGE_SIZE)
  })

  // b617：防抖窗口内旧关键字的在飞响应不得落地——旧实现只在 300ms 后 search() 里
  // guard.begin()，新关键字刚输入的前 300ms 内旧响应仍是最新票据，会覆盖候选/总数并
  // 提前清 loading。输入变化时立即 guard.invalidate()，旧响应零副作用。
  it('b617：searchDebounced 输入变化立即作废旧在飞请求，防抖窗口内旧响应不得覆盖新关键字', async () => {
    const oldReq = deferred<{ rows: string[]; total: number }>()
    const fetchPage = vi
      .fn()
      .mockReturnValueOnce(oldReq.promise)
      .mockResolvedValueOnce({ rows: ['new-row'], total: 1 })
    const src = useRemoteOptions<string>(fetchPage)
    const pOld = src.search('old')
    const pNew = src.searchDebounced('new')
    // 防抖窗口内旧请求晚到：票据已失效，不得写候选/总数/提前清 loading
    oldReq.resolve({ rows: ['old-row'], total: 9 })
    await pOld
    expect(src.options.value).toEqual([])
    expect(src.loadError.value).toBe(false)
    expect(src.loading.value).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    await pNew
    expect(fetchPage).toHaveBeenLastCalledWith('new', 1, SERVER_MAX_PAGE_SIZE)
    expect(src.options.value).toEqual(['new-row'])
    expect(src.loading.value).toBe(false)
  })

  it('reset 取消 pending 防抖：关闭弹窗后窗口到点不得发请求', async () => {
    const fetchPage = vi.fn(async () => ({ rows: ['a'], total: 1 }))
    const src = useRemoteOptions<string>(fetchPage)
    void src.searchDebounced('will-cancel')
    src.reset()
    expect(src.keyword.value).toBe('')
    await vi.advanceTimersByTimeAsync(600)
    expect(fetchPage).not.toHaveBeenCalled()
    expect(src.loading.value).toBe(false)
  })

  it('作用域销毁（组件卸载）取消 pending 防抖', async () => {
    const fetchPage = vi.fn(async () => ({ rows: ['a'], total: 1 }))
    const scope = effectScope()
    // 用对象容器绕开 TS 对"回调内赋值"的静态窄化（直接声明 | null 会被推成 never）
    const captured: { debounced?: (kw?: string) => Promise<void> } = {}
    scope.run(() => {
      captured.debounced = useRemoteOptions<string>(fetchPage).searchDebounced
    })
    void captured.debounced?.('unmounted-soon')
    scope.stop()
    await vi.advanceTimersByTimeAsync(600)
    expect(fetchPage).not.toHaveBeenCalled()
  })

  it('立即 search 会撤销 pending 防抖：手动刷新/重试后不得再到点补发重复请求', async () => {
    const fetchPage = vi.fn(async (kw: string) => ({ rows: [kw], total: 1 }))
    const src = useRemoteOptions<string>(fetchPage)
    const pd = src.searchDebounced('old')
    await src.search('fresh')
    await pd
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenLastCalledWith('fresh', 1, SERVER_MAX_PAGE_SIZE)
    await vi.advanceTimersByTimeAsync(600)
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(src.options.value).toEqual(['fresh'])
  })

  it('b551：作用域销毁后在飞响应失去写权，迟到调用不得再起请求或防抖定时器', async () => {
    const pending = deferred<{ rows: string[]; total: number }>()
    const fetchPage = vi.fn().mockReturnValueOnce(pending.promise)
    const scope = effectScope()
    const src = scope.run(() => useRemoteOptions<string>(fetchPage))!
    const p = src.search('inflight')
    expect(fetchPage).toHaveBeenCalledTimes(1)
    scope.stop()
    pending.resolve({ rows: ['late'], total: 1 })
    await p
    expect(src.options.value).toEqual([])
    expect(src.total.value).toBe(0)
    expect(src.truncated.value).toBe(false)

    await src.search('after-dispose')
    await src.retry()
    const debounced = src.searchDebounced('later')
    await vi.advanceTimersByTimeAsync(600)
    await debounced
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
