import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/api/system/notice', () => ({
  listNoticeTop: vi.fn(),
  markNoticeRead: vi.fn(),
  markNoticeReadAll: vi.fn(),
  markAllUnreadNoticeRead: vi.fn()
}))

import { listNoticeTop, markNoticeRead, markNoticeReadAll, markAllUnreadNoticeRead } from '@/api/system/notice'
import type { SysNoticeTopResult, AjaxResult } from '@/types'
import useNoticeStore from './notice'

const mocked = {
  listNoticeTop: vi.mocked(listNoticeTop),
  markNoticeRead: vi.mocked(markNoticeRead),
  markNoticeReadAll: vi.mocked(markNoticeReadAll),
  markAllUnreadNoticeRead: vi.mocked(markAllUnreadNoticeRead)
}

describe('store/modules/notice', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('refreshTopNotices loads list, derives unreadCount and syncs readIds', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [
        { noticeId: 1, isRead: true },
        { noticeId: 2, isRead: false },
        { noticeId: 3, isRead: false }
      ]
    } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.topNotices).toHaveLength(3)
    // no explicit unreadCount -> derived from top list (2 unread)
    expect(store.unreadCount).toBe(2)
    expect(store.isRead(1)).toBe(true)
    expect(store.isRead(2)).toBe(false)
    expect(store.loading).toBe(false)
    expect(store.refreshPromise).toBeNull()
  })

  it('totalCount drives readCount; missing totalCount fails safe to 0', async () => {
    // 卡片三个数必须自洽：全部=listTop.totalCount（可见面），未读=listTop.unreadCount，
    // 已读=两者之差。列表 total 会随筛选变化（'未读' 档下它就是未读数），拿它当分母会算出"已读 0"
    mocked.listNoticeTop.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [],
      unreadCount: 3,
      totalCount: 10
    } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.totalCount).toBe(10)
    expect(store.unreadCount).toBe(3)
    expect(store.readCount).toBe(7)

    // 字段缺失 ⇒ 0（宁可不显示，也不显示一个来路不明的分母）
    mocked.listNoticeTop.mockResolvedValue({ data: [], unreadCount: 2 } as unknown as SysNoticeTopResult)
    const s2 = useNoticeStore()
    await s2.refreshTopNotices()
    expect(s2.totalCount).toBe(0)
    expect(s2.readCount).toBe(0)

    // 反向分家（未读 > 全部）不得显示负数——钳 0 是最后防线，同源等式由后端集成测试钉
    mocked.listNoticeTop.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [],
      unreadCount: 9,
      totalCount: 4
    } as SysNoticeTopResult)
    const s3 = useNoticeStore()
    await s3.refreshTopNotices()
    expect(s3.readCount).toBe(0)
  })

  it('markAllUnreadRead zeroes unread but keeps the visible total', async () => {
    mocked.markAllUnreadNoticeRead.mockResolvedValue({ data: 5 } as unknown as Awaited<
      ReturnType<typeof markAllUnreadNoticeRead>
    >)
    mocked.listNoticeTop
      .mockResolvedValueOnce({ code: 200, msg: 'ok', data: [], unreadCount: 5, totalCount: 12 } as SysNoticeTopResult)
      .mockResolvedValueOnce({ code: 200, msg: 'ok', data: [], unreadCount: 0, totalCount: 12 } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.readCount).toBe(7)
    const marked = await store.markAllUnreadRead()
    expect(marked).toBe(5)
    // 标记条数必须等于调用前的未读数（后端同源判据的前端镜像）
    expect(store.unreadCount).toBe(0)
    expect(store.totalCount).toBe(12)
    expect(store.readCount).toBe(12)
  })

  it('refreshTopNotices honors explicit unreadCount and empty data fallback', async () => {
    mocked.listNoticeTop.mockResolvedValue({ unreadCount: 7 } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.topNotices).toEqual([])
    expect(store.unreadCount).toBe(7)
    expect(store.readIds.size).toBe(0)
  })

  it('刷新失败必须留痕 loadFailed 且保留旧数据；成功一次即清除', async () => {
    mocked.listNoticeTop.mockResolvedValueOnce({
      data: [{ noticeId: 1, isRead: false }]
    } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.loadFailed).toBe(false)
    expect(store.topNotices).toHaveLength(1)

    mocked.listNoticeTop.mockRejectedValueOnce(new Error('network down'))
    await expect(store.refreshTopNotices()).rejects.toThrow('network down')
    expect(store.loadFailed).toBe(true)
    // 结算字段必须归位，否则重试入口会一直转圈
    expect(store.loading).toBe(false)
    expect(store.refreshPromise).toBeNull()
    // 旧数据不得被清空："有旧数据 + 非最新提示"优于空白
    expect(store.topNotices).toHaveLength(1)

    mocked.listNoticeTop.mockResolvedValueOnce({
      code: 200,
      msg: 'ok',
      data: [],
      unreadCount: 0,
      totalCount: 0
    } as SysNoticeTopResult)
    await store.refreshTopNotices()
    expect(store.loadFailed).toBe(false)
    store.clearAll()
    expect(store.loadFailed).toBe(false)
  })

  it('refreshTopNotices reuses the in-flight promise (dedupe)', async () => {
    let resolveFn: (v: SysNoticeTopResult) => void
    mocked.listNoticeTop.mockImplementation(() => new Promise<SysNoticeTopResult>((r) => (resolveFn = r)))
    const store = useNoticeStore()
    const first = store.refreshTopNotices()
    const second = store.refreshTopNotices()
    resolveFn!({ data: [] } as unknown as SysNoticeTopResult)
    await Promise.all([first, second])
    // Dedupe proven by the API being hit exactly once for both concurrent callers.
    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(1)
  })

  it('refreshTopNotices(trailing)：在途期间到达的新事件必须补取一轮，不得被 promise 复用吞掉', async () => {
    const resolvers: Array<(v: SysNoticeTopResult) => void> = []
    mocked.listNoticeTop.mockImplementation(() => new Promise<SysNoticeTopResult>((r) => resolvers.push(r)))
    const store = useNoticeStore()
    const first = store.refreshTopNotices()
    // 第一条公告的刷新还没回来时，第二条公告的 WS 帧到达（服务端已经写入，帧晚于写入）
    const second = store.refreshTopNotices(true)
    expect(resolvers).toHaveLength(1) // 在途期间不并发打请求
    resolvers[0]({ data: [{ noticeId: 1, isRead: false }], unreadCount: 1, totalCount: 1 } as SysNoticeTopResult)
    await new Promise((r) => setTimeout(r, 0))
    // 补取必须真的发出去：否则在途响应（读的是第二条公告落库之前的数据集）会把这次变更洗掉
    expect(resolvers).toHaveLength(2)
    resolvers[1]({
      data: [
        { noticeId: 1, isRead: false },
        { noticeId: 2, isRead: false }
      ],
      unreadCount: 2,
      totalCount: 2
    } as SysNoticeTopResult)
    await first
    await second
    expect(store.unreadCount).toBe(2)
    expect(store.topNotices).toHaveLength(2)
    expect(store.refreshPromise).toBeNull()
    expect(store.loading).toBe(false)
  })

  it('markRead optimistically updates and calls the API', async () => {
    mocked.listNoticeTop.mockResolvedValue({ data: [{ noticeId: 5, isRead: false }] } as SysNoticeTopResult)
    mocked.markNoticeRead.mockResolvedValue({} as AjaxResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    await store.markRead(5)
    expect(mocked.markNoticeRead).toHaveBeenCalledWith(5)
    expect(store.isRead(5)).toBe(true)
    expect(store.unreadCount).toBe(0)
    expect(store.topNotices[0].isRead).toBe(true)
  })

  it('markRead skips when notice already read', async () => {
    mocked.listNoticeTop.mockResolvedValue({ data: [{ noticeId: 5, isRead: true }] } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    await store.markRead(5)
    expect(mocked.markNoticeRead).not.toHaveBeenCalled()
  })

  it('markRead rolls back optimistic state on API failure', async () => {
    mocked.listNoticeTop.mockResolvedValue({ data: [{ noticeId: 5, isRead: false }] } as SysNoticeTopResult)
    mocked.markNoticeRead.mockRejectedValue(new Error('boom'))
    const store = useNoticeStore()
    await store.refreshTopNotices()
    await expect(store.markRead(5)).rejects.toThrow('boom')
    expect(store.isRead(5)).toBe(false)
    expect(store.unreadCount).toBe(1)
    expect(store.topNotices[0].isRead).toBe(false)
  })

  it('markBatchRead marks multiple ids and skips already-read ones', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [
        { noticeId: 1, isRead: false },
        { noticeId: 2, isRead: false },
        { noticeId: 3, isRead: true }
      ]
    } as SysNoticeTopResult)
    mocked.markNoticeReadAll.mockResolvedValue({} as AjaxResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    // unreadCount derived = 2 (ids 1,2). Passing id 3 (already read) should be filtered out.
    await store.markBatchRead([1, 2, 3])
    expect(mocked.markNoticeReadAll).toHaveBeenCalledWith('1,2')
    expect(store.isRead(1)).toBe(true)
    expect(store.isRead(2)).toBe(true)
    expect(store.unreadCount).toBe(0)
    expect(store.topNotices[0].isRead).toBe(true)
    expect(store.topNotices[1].isRead).toBe(true)
  })

  it('markBatchRead no-ops for empty list or all-read list', async () => {
    const store = useNoticeStore()
    await store.markBatchRead([])
    expect(mocked.markNoticeReadAll).not.toHaveBeenCalled()

    store.readIds = new Set([9])
    await store.markBatchRead([9])
    expect(mocked.markNoticeReadAll).not.toHaveBeenCalled()
  })

  it('markBatchRead rolls back on API failure', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 1, isRead: false, noticeTitle: 'A' }]
    } as SysNoticeTopResult)
    mocked.markNoticeReadAll.mockRejectedValue(new Error('net down'))
    const store = useNoticeStore()
    await store.refreshTopNotices()
    await expect(store.markBatchRead([1])).rejects.toThrow('net down')
    expect(store.isRead(1)).toBe(false)
    expect(store.unreadCount).toBe(1)
    expect(store.topNotices[0]).toMatchObject({ isRead: false, noticeTitle: 'A' })
  })

  // b279 P1：markRead 失败回滚的会话判活——登出/换号（clearAll）若在在途窗口内发生，
  // 旧账号请求的失败回滚不得把 readIds/unreadCount/topNotices 写回新会话。
  it('b279: 换号后旧账号 markRead 的失败回滚不污染新会话', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 5, isRead: false }]
    } as SysNoticeTopResult)
    let rejectInFlight!: (e: Error) => void
    mocked.markNoticeRead.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectInFlight = reject
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()
    const p = store.markRead(5) // 旧账号在途（乐观已标已读）
    await Promise.resolve()

    store.clearAll() // 换号：代次 +1、状态清零；新账号落地一条已读公告
    store.topNotices = [{ noticeId: 9, isRead: true } as never]
    store.readIds = new Set([9])
    store.unreadCount = 0

    rejectInFlight(new Error('old-account-fail')) // 旧账号请求迟到失败
    await expect(p).rejects.toThrow('old-account-fail')

    // 新会话状态必须原封不动（旧回滚被判活拦下）
    expect(store.readIds.has(5)).toBe(false)
    expect(store.readIds.has(9)).toBe(true)
    expect(store.unreadCount).toBe(0)
    expect(store.topNotices).toHaveLength(1)
    expect(store.topNotices[0].noticeId).toBe(9)
  })

  it('b279: 换号后旧账号 markBatchRead 的失败回滚不污染新会话', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [
        { noticeId: 1, isRead: false },
        { noticeId: 2, isRead: false }
      ]
    } as SysNoticeTopResult)
    let rejectInFlight!: (e: Error) => void
    mocked.markNoticeReadAll.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectInFlight = reject
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()
    const p = store.markBatchRead([1, 2])
    await Promise.resolve()

    store.clearAll()
    store.topNotices = [{ noticeId: 9, isRead: true } as never]
    store.readIds = new Set([9])
    store.unreadCount = 0

    rejectInFlight(new Error('old-batch-fail'))
    await expect(p).rejects.toThrow('old-batch-fail')

    expect(store.readIds.has(1)).toBe(false)
    expect(store.readIds.has(2)).toBe(false)
    expect(store.readIds.has(9)).toBe(true)
    expect(store.unreadCount).toBe(0)
    expect(store.topNotices).toHaveLength(1)
    expect(store.topNotices[0].noticeId).toBe(9)
  })

  it('markAllUnreadRead returns server count and refreshes state', async () => {
    mocked.markAllUnreadNoticeRead.mockResolvedValue({ data: 4 } as AjaxResult<number>)
    mocked.listNoticeTop.mockResolvedValue({ data: [] } as unknown as SysNoticeTopResult)
    const store = useNoticeStore()
    const count = await store.markAllUnreadRead()
    expect(count).toBe(4)
    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(1)
  })

  it('markAllUnreadRead defaults count to 0 when server returns no data', async () => {
    mocked.markAllUnreadNoticeRead.mockResolvedValue({} as AjaxResult<number>)
    mocked.listNoticeTop.mockResolvedValue({ data: [] } as unknown as SysNoticeTopResult)
    const store = useNoticeStore()
    expect(await store.markAllUnreadRead()).toBe(0)
  })

  it('clearAll resets every slice of state', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 1, isRead: false }],
      unreadCount: 1,
      totalCount: 8
    } as SysNoticeTopResult)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.totalCount).toBe(8)
    store.clearAll()
    expect(store.topNotices).toEqual([])
    expect(store.unreadCount).toBe(0)
    // 登出后"可见总数"必须跟着归零，否则下一个账号的卡片减法会拿到上一任的分母
    expect(store.totalCount).toBe(0)
    expect(store.readCount).toBe(0)
    expect(store.readIds.size).toBe(0)
    expect(store.loading).toBe(false)
    expect(store.refreshPromise).toBeNull()
  })

  // b272：会话代次（b253 dict.epoch / b257 apiCache.sessionEpoch 同族）——
  // clearAll 只能清已落地字段，动不了在途闭包；登出瞬间恰有 listNoticeTop 在途时，
  // 旧账号的响应 resolve 后**不得**把 topNotices/unreadCount/readIds 写回新会话，
  // 否则 HeaderNotice 的"空列表才重取"判据失效，新账号铃铛永远停在上一个账号的公告。
  it('b272: 清空会话后，在途刷新响应的回写整体作废', async () => {
    let resolveInFlight!: (v: SysNoticeTopResult) => void
    mocked.listNoticeTop.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve as (v: SysNoticeTopResult) => void
        })
    )
    const store = useNoticeStore()
    const p = store.refreshTopNotices() // 在途挂起（旧账号发起）
    await Promise.resolve()

    store.clearAll() // 登出：代次 +1、字段清零
    expect(store.sessionEpoch).toBe(1)

    // 新账号发起自己的刷新（另一份在途）
    mocked.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 9, isRead: false }],
      unreadCount: 1,
      totalCount: 3
    } as SysNoticeTopResult)
    await store.refreshTopNotices()
    expect(store.topNotices).toHaveLength(1)

    // 旧账号的响应迟到：必须整体作废——不得覆盖新账号已落地的数据
    resolveInFlight({
      data: [{ noticeId: 1, isRead: false }],
      unreadCount: 99,
      totalCount: 100
    } as SysNoticeTopResult)
    await p.catch(() => {}) // 旧闭包的 finally 正常收尾（不因会话切换而抛）
    await new Promise((r) => setTimeout(r, 0))

    expect(store.topNotices).toHaveLength(1)
    expect(store.topNotices[0].noticeId).toBe(9)
    expect(store.unreadCount).toBe(1)
    expect(store.totalCount).toBe(3)
    // 新会话的 refreshPromise 不被旧闭包的 finally 清掉（并发去重不被静默拆掉）
    expect(store.refreshPromise).toBeNull()
    expect(store.sessionEpoch).toBe(1)
  })

  it('b272: 会话切换期间旧闭包失败不污染新会话（loadFailed 归因随代次作废）', async () => {
    let rejectInFlight!: (e: Error) => void
    mocked.listNoticeTop.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectInFlight = reject as (e: Error) => void
        })
    )
    const store = useNoticeStore()
    const p = store.refreshTopNotices()
    await Promise.resolve()

    store.clearAll()
    // 新账号的正常刷新已落地
    mocked.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 5, isRead: true }],
      unreadCount: 0
    } as SysNoticeTopResult)
    await store.refreshTopNotices()
    expect(store.loadFailed).toBe(false)

    // 旧账号的请求失败：失败归因不得写进新会话
    rejectInFlight(new Error('network dead'))
    await p.catch(() => {})
    expect(store.loadFailed).toBe(false)
    expect(store.topNotices).toHaveLength(1)
  })

  it('b552: 旧会话刷新收尾不得熄灭新会话在途刷新的 loading', async () => {
    let resolveOld!: (v: SysNoticeTopResult) => void
    let resolveNew!: (v: SysNoticeTopResult) => void
    mocked.listNoticeTop
      .mockImplementationOnce(() => new Promise<SysNoticeTopResult>((r) => (resolveOld = r)))
      .mockImplementationOnce(() => new Promise<SysNoticeTopResult>((r) => (resolveNew = r)))
    const store = useNoticeStore()
    const oldP = store.refreshTopNotices()
    await Promise.resolve()
    store.clearAll()
    const newP = store.refreshTopNotices()
    await Promise.resolve()
    expect(store.loading).toBe(true)

    resolveOld({ data: [], unreadCount: 99, totalCount: 100 } as unknown as SysNoticeTopResult)
    await oldP
    expect(store.loading).toBe(true)
    expect(store.refreshPromise).not.toBeNull()

    resolveNew({
      data: [{ noticeId: 9, isRead: false }],
      unreadCount: 1,
      totalCount: 1
    } as SysNoticeTopResult)
    await newP
    expect(store.loading).toBe(false)
    expect(store.topNotices[0].noticeId).toBe(9)
  })

  it('b552: 乐观已读失败遇到期间刷新落地时不得用旧快照回滚', async () => {
    mocked.listNoticeTop.mockResolvedValueOnce({
      data: [{ noticeId: 5, isRead: false }],
      unreadCount: 1,
      totalCount: 2
    } as SysNoticeTopResult)
    let rejectMark!: (e: Error) => void
    mocked.markNoticeRead.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectMark = reject
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()
    const p = store.markRead(5)
    await Promise.resolve()

    mocked.listNoticeTop.mockResolvedValueOnce({
      data: [
        { noticeId: 5, isRead: true },
        { noticeId: 6, isRead: false }
      ],
      unreadCount: 1,
      totalCount: 2
    } as SysNoticeTopResult)
    await store.refreshTopNotices()

    rejectMark(new Error('mark failed'))
    await expect(p).rejects.toThrow('mark failed')
    expect(store.isRead(5)).toBe(true)
    expect(store.unreadCount).toBe(1)
    expect(store.topNotices.map((n) => n.noticeId)).toEqual([5, 6])
  })

  it('b552: markBatchRead 去重且失败只回滚本批条目，不覆盖并发已读', async () => {
    mocked.listNoticeTop.mockResolvedValue({
      data: [
        { noticeId: 1, isRead: false },
        { noticeId: 2, isRead: false }
      ],
      unreadCount: 2,
      totalCount: 2
    } as SysNoticeTopResult)
    let rejectBatch!: (e: Error) => void
    mocked.markNoticeReadAll.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectBatch = reject
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()
    const batchP = store.markBatchRead([1, 1])
    await Promise.resolve()
    expect(mocked.markNoticeReadAll).toHaveBeenCalledWith('1')

    mocked.markNoticeRead.mockResolvedValue({} as AjaxResult)
    await store.markRead(2)
    rejectBatch(new Error('batch fail'))
    await expect(batchP).rejects.toThrow('batch fail')

    expect(store.readIds.has(1)).toBe(false)
    expect(store.readIds.has(2)).toBe(true)
    expect(store.topNotices.find((n) => n.noticeId === 1)?.isRead).toBe(false)
    expect(store.topNotices.find((n) => n.noticeId === 2)?.isRead).toBe(true)
    expect(store.unreadCount).toBe(1)
  })

  it('b552: 换号后旧账号 markAllUnreadRead 完成不得刷新新会话', async () => {
    let resolveMark!: (v: AjaxResult<number>) => void
    mocked.markAllUnreadNoticeRead.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMark = resolve
        })
    )
    const store = useNoticeStore()
    const p = store.markAllUnreadRead()
    await Promise.resolve()
    store.clearAll()
    resolveMark({ data: 3 } as AjaxResult<number>)
    await expect(p).resolves.toBe(3)
    expect(mocked.listNoticeTop).not.toHaveBeenCalled()
  })

  // b614：打开铃铛弹层会触发一次列表刷新；若用户在它回来前点"全部已读"，
  // 在途响应读的是标记前的数据。旧实现复用该 promise 会把清零的未读数倒回旧值。
  it('b614: 在途列表刷新不得覆盖“全部已读”结果，写成功后补取 trailing 快照', async () => {
    let resolveStale!: (v: SysNoticeTopResult) => void
    mocked.listNoticeTop
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: false }],
        unreadCount: 1,
        totalCount: 1
      } as SysNoticeTopResult)
      .mockImplementationOnce(
        () =>
          new Promise<SysNoticeTopResult>((resolve) => {
            resolveStale = resolve
          })
      )
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: true }],
        unreadCount: 0,
        totalCount: 1
      } as SysNoticeTopResult)
    mocked.markAllUnreadNoticeRead.mockResolvedValue({ data: 1 } as AjaxResult<number>)
    const store = useNoticeStore()
    await store.refreshTopNotices()
    expect(store.unreadCount).toBe(1)

    const staleRefresh = store.refreshTopNotices() // 弹层打开触发的在途刷新
    const markAllP = store.markAllUnreadRead()
    await Promise.resolve()
    await Promise.resolve()
    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(2) // 在途期间不并发，等补取

    resolveStale({
      data: [{ noticeId: 5, isRead: false }],
      unreadCount: 1,
      totalCount: 1
    } as SysNoticeTopResult)
    await Promise.all([staleRefresh, markAllP])

    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(3) // 旧快照作废并补取一轮
    expect(store.readIds.has(5)).toBe(true)
    expect(store.unreadCount).toBe(0)
    expect(store.readCount).toBe(1)
  })

  // b614：刷新先发、已读后发（写发生在刷新在途期间）——旧响应不得覆盖乐观已读，
  // 写结算后自动补刷，最终回到服务端权威态。
  it('b614: 在途刷新期间发生的已读写入不被旧快照覆盖，写结算后自动补刷', async () => {
    let resolveStale!: (v: SysNoticeTopResult) => void
    let resolveMark!: (v: AjaxResult) => void
    mocked.listNoticeTop
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: false }],
        unreadCount: 1,
        totalCount: 1
      } as SysNoticeTopResult)
      .mockImplementationOnce(
        () =>
          new Promise<SysNoticeTopResult>((resolve) => {
            resolveStale = resolve
          })
      )
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: true }],
        unreadCount: 0,
        totalCount: 1
      } as SysNoticeTopResult)
    mocked.markNoticeRead.mockImplementationOnce(
      () =>
        new Promise<AjaxResult>((resolve) => {
          resolveMark = resolve
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()

    const staleRefresh = store.refreshTopNotices() // 先发起的旧刷新
    const markP = store.markRead(5) // 后发起的乐观已读
    expect(store.unreadCount).toBe(0)

    resolveStale({
      data: [{ noticeId: 5, isRead: false }],
      unreadCount: 1,
      totalCount: 1
    } as SysNoticeTopResult)
    await staleRefresh
    // 旧快照不能把乐观已读倒回未读
    expect(store.readIds.has(5)).toBe(true)
    expect(store.unreadCount).toBe(0)

    resolveMark({} as AjaxResult)
    await markP
    await new Promise((r) => setTimeout(r, 0))
    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(3)
    expect(store.readIds.has(5)).toBe(true)
    expect(store.unreadCount).toBe(0)
  })

  // b614：刷新在写操作开始之后才发出，但读到了提交前的旧数据集并落地；写成功后
  // 必须再补一轮 trailing 快照收口（否则已读状态永久停在未读）。
  it('b614: 写期间落地了旧刷新快照时，写成功后仍以 trailing 刷新收口', async () => {
    mocked.listNoticeTop
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: false }],
        unreadCount: 1,
        totalCount: 1
      } as SysNoticeTopResult)
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: false }],
        unreadCount: 1,
        totalCount: 1
      } as SysNoticeTopResult)
      .mockResolvedValueOnce({
        data: [{ noticeId: 5, isRead: true }],
        unreadCount: 0,
        totalCount: 1
      } as SysNoticeTopResult)
    let resolveMark!: (v: AjaxResult) => void
    mocked.markNoticeRead.mockImplementationOnce(
      () =>
        new Promise<AjaxResult>((resolve) => {
          resolveMark = resolve
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()

    const markP = store.markRead(5)
    await store.refreshTopNotices() // 写开始后发出的刷新，但读到的是提交前旧快照
    expect(store.isRead(5)).toBe(false)

    resolveMark({} as AjaxResult)
    await markP
    await new Promise((r) => setTimeout(r, 0))
    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(3)
    expect(store.isRead(5)).toBe(true)
    expect(store.unreadCount).toBe(0)
  })

  // b614：并发写中先成功的一方不是最后一个结算者时，其 trailing 刷新需求必须保留，
  // 不能被后结算失败的另一方吞掉（否则先成功的已读被旧刷新快照永久覆盖）。
  it('b614: 并发写先成功后失败时仍保留成功方的 trailing 刷新需求', async () => {
    let resolveMark!: (v: AjaxResult) => void
    let rejectBatch!: (e: Error) => void
    mocked.listNoticeTop
      .mockResolvedValueOnce({
        data: [
          { noticeId: 1, isRead: false },
          { noticeId: 2, isRead: false }
        ],
        unreadCount: 2,
        totalCount: 2
      } as SysNoticeTopResult)
      .mockResolvedValueOnce({
        data: [
          { noticeId: 1, isRead: false },
          { noticeId: 2, isRead: false }
        ],
        unreadCount: 2,
        totalCount: 2
      } as SysNoticeTopResult)
      .mockResolvedValueOnce({
        data: [
          { noticeId: 1, isRead: true },
          { noticeId: 2, isRead: false }
        ],
        unreadCount: 1,
        totalCount: 2
      } as SysNoticeTopResult)
    mocked.markNoticeRead.mockImplementationOnce(
      () =>
        new Promise<AjaxResult>((resolve) => {
          resolveMark = resolve
        })
    )
    mocked.markNoticeReadAll.mockImplementationOnce(
      () =>
        new Promise<AjaxResult>((_resolve, reject) => {
          rejectBatch = reject
        })
    )
    const store = useNoticeStore()
    await store.refreshTopNotices()

    const markP = store.markRead(1)
    const batchP = store.markBatchRead([2])
    await store.refreshTopNotices() // 写期间落地的旧快照（两条都未读）
    expect(store.readIds.has(1)).toBe(false)

    resolveMark({} as AjaxResult)
    await markP
    rejectBatch(new Error('batch fail'))
    await expect(batchP).rejects.toThrow('batch fail')
    await new Promise((r) => setTimeout(r, 0))

    expect(mocked.listNoticeTop).toHaveBeenCalledTimes(3)
    expect(store.readIds.has(1)).toBe(true)
    expect(store.readIds.has(2)).toBe(false)
    expect(store.unreadCount).toBe(1)
  })
})
