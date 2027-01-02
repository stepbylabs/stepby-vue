import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 隔离重依赖：errorReporter 只保留 configure 记录器；auth 用可控 token；避免真实加载 i18n/element-plus
const configureSpy = vi.fn()
vi.mock('@/utils/errorReporter', () => ({
  errorReporter: { configure: (...args: unknown[]) => configureSpy(...args) }
}))

const getTokenMock = vi.fn<() => string | undefined>()
vi.mock('@/utils/auth', () => ({
  getToken: () => getTokenMock()
}))

import {
  setupFrontendErrorReporter,
  resetFrontendErrorReporterSession,
  __testables
} from '@/utils/frontendErrorReporter'

type FetchCall = { url: string; init: RequestInit }
let fetchCalls: FetchCall[] = []
const fetchMock = vi.fn((url: string, init: RequestInit) => {
  fetchCalls.push({ url, init })
  return Promise.resolve({ ok: true } as Response)
})

describe('frontendErrorReporter', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchCalls = []
    configureSpy.mockClear()
    getTokenMock.mockReset()
    getTokenMock.mockReturnValue('test-token')
    __testables.reset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resetFrontendErrorReporterSession 清除缓冲/定时器：登出后的旧会话错误不会借新账号 token 上报（b621）', () => {
    vi.useFakeTimers()
    try {
      __testables.transport(new Error('old-account-error'), { level: 'error', source: 'vue' })
      getTokenMock.mockReturnValue('new-account-token')
      resetFrontendErrorReporterSession()
      vi.advanceTimersByTime(5000)
      __testables.flush()
      expect(fetchCalls).toHaveLength(0)
      // 去重表一并复位：新会话同名资源失败不被旧会话的一小时窗口吞掉
      expect(__testables.shouldReportAsset('https://example.test/static/a.webp', 1000)).toBe(true)
      expect(__testables.shouldReportAsset('https://example.test/static/a.webp', 2000)).toBe(false)
      resetFrontendErrorReporterSession()
      expect(__testables.reportedAssetCount()).toBe(0)
      expect(__testables.shouldReportAsset('https://example.test/static/a.webp', 3000)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('setup 安装 transport 且幂等', () => {
    setupFrontendErrorReporter()
    expect(configureSpy).toHaveBeenCalledTimes(1)
    expect(typeof configureSpy.mock.calls[0][0]).toBe('function')
    // 二次安装不重复注册
    setupFrontendErrorReporter()
    expect(configureSpy).toHaveBeenCalledTimes(1)
  })

  it('transport 采集 Error 项并在 flush 时按 Bearer 上报到 report 接口', () => {
    const err = new Error('boom')
    __testables.transport(err, { level: 'error', source: 'vue', type: 'Vue ErrorHandler' })
    __testables.flush()

    expect(fetchCalls).toHaveLength(1)
    const { url, init } = fetchCalls[0]
    expect(url).toContain('/monitor/frontendError/report')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-token')
    expect(headers['Content-Type']).toBe('application/json')

    const body = JSON.parse(init.body as string)
    expect(body.items).toHaveLength(1)
    const item = body.items[0]
    expect(item.level).toBe('error')
    expect(item.source).toBe('vue')
    expect(item.name).toBe('Error')
    expect(item.message).toBe('boom')
    expect(typeof item.stack).toBe('string')
    expect(typeof item.pageUrl).toBe('string')
    expect(typeof item.viewWidth).toBe('number')
    // 常规批次用 keepalive：离开页面时最后一批也能送达
    expect(fetchCalls[0].init.keepalive).toBe(true)
  })

  it('body 超过 keepalive 上限（64 KiB）时改用普通请求，不再让整批被 reject 静默丢弃', () => {
    // 真实可达形态：context.message 不截断（resource 失败带长 URL / 上游把响应体塞进
    // message），单条就能超 60 KiB。keepalive 超限时 fetch **直接 reject**，
    // 于是 catch 把整批观测数据静默吞掉——页面还在，本该发得出去。
    const big = 'x'.repeat(70 * 1024)
    __testables.transport(undefined, { level: 'error', source: 'other', message: big })
    __testables.flush()
    expect(fetchCalls).toHaveLength(1)
    const { init } = fetchCalls[0]
    const bytes = new TextEncoder().encode(init.body as string).length
    expect(bytes).toBeGreaterThan(60 * 1024)
    expect(init.keepalive).toBe(false)
    // 对照组（上一条用例）：小批仍是 keepalive=true ⇒ 判据不是恒假
  })

  it('非 Error 且无上下文时归一化：level=error、source=other、message 取字符串', () => {
    __testables.transport('plain string failure', {})
    __testables.flush()
    const item = JSON.parse(fetchCalls[0].init.body as string).items[0]
    expect(item.level).toBe('error')
    expect(item.source).toBe('other')
    expect(item.message).toBe('plain string failure')
    expect(item.name).toBeUndefined()
    expect(item.stack).toBeUndefined()
  })

  it('context.message 优先于 err，source 透传（resource/warning）', () => {
    __testables.transport(undefined, { level: 'warning', source: 'resource', message: 'Resource load failed: IMG' })
    __testables.flush()
    const item = JSON.parse(fetchCalls[0].init.body as string).items[0]
    expect(item.level).toBe('warning')
    expect(item.source).toBe('resource')
    expect(item.message).toBe('Resource load failed: IMG')
  })

  it('未登录时 flush 丢弃缓冲且不发请求（不发匿名上报）', () => {
    getTokenMock.mockReturnValue(undefined)
    __testables.transport(new Error('should not send'), { level: 'error', source: 'vue' })
    __testables.flush()
    expect(fetchCalls).toHaveLength(0)
    // 再次 flush 空缓冲同样不发请求
    __testables.flush()
    expect(fetchCalls).toHaveLength(0)
  })

  it('空缓冲时 flush 不触发 fetch', () => {
    __testables.flush()
    expect(fetchCalls).toHaveLength(0)
  })

  it('vital 指标以 info/vital 落库并携带 value', () => {
    __testables.transport(undefined, {
      level: 'info',
      source: 'vital',
      message: 'LCP=1234@2026-09-22T00:00:00.000Z',
      name: 'LCP'
    })
    __testables.flush()
    const item = JSON.parse(fetchCalls[0].init.body as string).items[0]
    expect(item.source).toBe('vital')
    expect(item.level).toBe('info')
    // FCP-011：设备类型分桶随每条上报携带（jsdom 视口宽 1024 → desktop）
    expect(['mobile', 'tablet', 'desktop']).toContain(item.deviceType)
  })

  it('CLS 取最大会话窗口，而不是全页偏移总和', () => {
    const entries = [
      // 第一段会话：0ms 与 500ms 的偏移，累计 0.3
      { startTime: 0, value: 0.1, hadRecentInput: false },
      { startTime: 500, value: 0.2, hadRecentInput: false },
      // 间隔 >1s，开新会话；不能与上一段相加成 0.6
      { startTime: 2000, value: 0.3, hadRecentInput: false },
      // 用户输入后的偏移不计入
      { startTime: 2100, value: 0.9, hadRecentInput: true }
    ] as unknown as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>
    expect(__testables.calculateCls(entries)).toBeCloseTo(0.3, 6)

    // 5s 窗口上限：0..5000ms 共 6 次偏移在同一窗口（0.6），6000ms 另起窗口不得再加
    const longWindow = Array.from({ length: 7 }, (_, i) => ({
      startTime: i * 1000,
      value: 0.1,
      hadRecentInput: false
    })) as unknown as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>
    expect(__testables.calculateCls(longWindow)).toBeCloseTo(0.6, 6)
  })

  it('INP 按 interaction 的 98 分位取值，而不是全部事件最大值', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1)
    // 1..100 的 98 分位是 98，不是 100
    expect(__testables.calculateInp(values)).toBe(98)
    expect(__testables.calculateInp([])).toBe(0)
    expect(__testables.calculateInp([Number.NaN, -1, 0])).toBe(0)
  })

  it('同一 vital 同值重复 flush 只落一条，指标变大时才再落一条', () => {
    __testables.emitVital({ name: 'LCP', value: 1000 })
    __testables.emitVital({ name: 'LCP', value: 1000 })
    __testables.flush()
    let lcp = fetchCalls
      .flatMap((call) => JSON.parse(call.init.body as string).items as Array<{ name?: string; value?: number }>)
      .filter((item) => item.name === 'LCP')
    expect(lcp).toHaveLength(1)

    __testables.emitVital({ name: 'LCP', value: 1200 })
    __testables.flush()
    lcp = fetchCalls
      .flatMap((call) => JSON.parse(call.init.body as string).items as Array<{ name?: string; value?: number }>)
      .filter((item) => item.name === 'LCP')
    expect(lcp.map((item) => item.value)).toEqual([1000, 1200])
  })

  it('良性错误（ResizeObserver loop）不入持久化缓冲（批五十四）', () => {
    // e2e 实测集中污染源：http-debugger 页图表 resize 触发的浏览器良性警告
    __testables.transport(new Error('ResizeObserver loop completed with undelivered notifications.'), {
      level: 'error',
      source: 'global'
    })
    __testables.flush()
    expect(fetchCalls).toHaveLength(0)
    // 变体消息同样命中
    __testables.transport(new Error('ResizeObserver loop'), { level: 'error', source: 'global' })
    __testables.flush()
    expect(fetchCalls).toHaveLength(0)
  })

  it('isBenignError 精确匹配良性名单且不误伤正常错误', () => {
    expect(__testables.isBenignError('ResizeObserver loop completed with undelivered notifications.')).toBe(true)
    expect(__testables.isBenignError('  ResizeObserver loop  ')).toBe(true) // 前后空白容忍
    expect(__testables.isBenignError('ResizeObserver loop limit exceeded')).toBe(false) // 非名单变体不豁免
    expect(__testables.isBenignError('AxiosError: Request failed with status code 400')).toBe(false)
    expect(__testables.isBenignError('TypeError: Cannot read properties of undefined')).toBe(false)
  })

  it('良性错误过滤不影响后续正常错误入队（过滤为单条级）', () => {
    __testables.transport(new Error('ResizeObserver loop'), { level: 'error', source: 'global' })
    __testables.transport(new Error('real business error'), { level: 'error', source: 'vue' })
    __testables.flush()
    expect(fetchCalls).toHaveLength(1)
    const items = JSON.parse(fetchCalls[0].init.body as string).items
    expect(items).toHaveLength(1)
    expect(items[0].message).toBe('real business error')
  })

  /**
   * b132：遥测落库前必须脱敏。
   *
   * 立案证据：开发库 `sys_frontend_error.page_url` 有 39,039 行带查询串、
   * `userName=` 命中 2,112 行——筛选词（可能是姓名/手机号）被持久化进管理端遥测表。
   */
  it('pageUrl 上报前遮蔽查询值、丢弃凭据键（真实 location 带筛选串）', () => {
    window.history.replaceState({}, '', '/system/user?pageNum=1&userName=alice&code=SECRET')
    __testables.transport(new Error('boom'), { level: 'error', source: 'vue' })
    __testables.flush()
    const item = JSON.parse(fetchCalls[0].init.body as string).items[0]
    expect(item.pageUrl).toContain('/system/user')
    expect(item.pageUrl).toContain('userName=***')
    expect(item.pageUrl).toContain('pageNum=***')
    expect(item.pageUrl).not.toContain('alice')
    expect(item.pageUrl).not.toContain('SECRET')
    expect(item.pageUrl).not.toContain('code=')
    window.history.replaceState({}, '', '/')
  })

  it('message/stack 里的查询值同样脱敏（请求 URL 会嵌进错误文本）', () => {
    __testables.transport(new Error('GET /system/user/list?phonenumber=13800000000 failed'), {
      level: 'error',
      source: 'api'
    })
    __testables.flush()
    const item = JSON.parse(fetchCalls[0].init.body as string).items[0]
    expect(item.message).toContain('phonenumber=***')
    expect(item.message).not.toContain('13800000000')
    expect(item.stack).not.toContain('13800000000')
  })

  it('资源去重表有硬上界并淘汰最旧条目，reset 一并清空', () => {
    const now = 1_000_000
    for (let i = 0; i < 600; i++) {
      expect(__testables.shouldReportAsset(`https://cdn.example.com/a${i}.png`, now)).toBe(true)
    }
    // 500 上限：刚上报的最新资源仍在窗口内被去重，最旧的已被淘汰可重新上报
    expect(__testables.reportedAssetCount()).toBeLessThanOrEqual(500)
    expect(__testables.shouldReportAsset('https://cdn.example.com/a599.png', now)).toBe(false)
    expect(__testables.shouldReportAsset('https://cdn.example.com/a0.png', now)).toBe(true)
    expect(__testables.reportedAssetCount()).toBeLessThanOrEqual(500)

    __testables.reset()
    expect(__testables.reportedAssetCount()).toBe(0)
    expect(__testables.shouldReportAsset('https://cdn.example.com/a599.png', now)).toBe(true)
  })

  it('resetFrontendErrorReporterSession 清除已累计的 LCP/CLS/INP，旧会话指标不得借新账号 token 上报（b707）', () => {
    __testables.vitals.recordLcp(2500)
    __testables.vitals.recordCls({ startTime: 100, value: 0.24, hadRecentInput: false } as never)
    __testables.vitals.recordInteraction(1, 180)
    __testables.vitals.recordInteraction(2, 240)
    expect(__testables.vitals.snapshot()).toEqual({ lcp: 2500, cls: 0.24, interactionCount: 2 })

    resetFrontendErrorReporterSession()
    expect(__testables.vitals.snapshot()).toEqual({ lcp: 0, cls: 0, interactionCount: 0 })
    const emitted: Array<{ name: string; value: number }> = []
    __testables.vitals.flush((m) => emitted.push(m))
    expect(emitted).toEqual([])
  })

  it('INP 交互累计表有硬上界（淘汰最旧），同一 interactionId 取最长耗时（b707）', () => {
    const acc = __testables.createVitalsAccumulator()
    acc.recordInteraction(1, 120)
    acc.recordInteraction(1, 80) // 旧值更短：忽略
    acc.recordInteraction(0, 999) // 非法 interactionId：忽略
    acc.recordInteraction(2, Number.NaN) // 非法耗时：忽略
    expect(acc.snapshot().interactionCount).toBe(1)

    for (let i = 1; i <= 600; i++) acc.recordInteraction(i, 40 + (i % 100))
    expect(acc.snapshot().interactionCount).toBeLessThanOrEqual(500)
    expect(acc.snapshot().interactionCount).toBe(500)
    // 持续新增不会突破上限
    for (let i = 601; i <= 700; i++) acc.recordInteraction(i, 90)
    expect(acc.snapshot().interactionCount).toBe(500)

    const emitted: Array<{ name: string; value: number }> = []
    acc.flush((m) => emitted.push(m))
    expect(emitted.map((m) => m.name)).toEqual(['INP'])
    expect(emitted[0].value).toBeGreaterThan(0)

    acc.reset()
    expect(acc.snapshot()).toEqual({ lcp: 0, cls: 0, interactionCount: 0 })
  })
})
