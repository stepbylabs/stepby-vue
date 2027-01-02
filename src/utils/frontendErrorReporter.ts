/**
 * 前端异常与性能监控持久化上报（Tier-S #1）
 *
 * 职责：
 * - 复用 errorReporter 的单一 transport hook，将 Vue / 全局 / 资源 / unhandledrejection 错误
 *   连同原生 Web Vitals（LCP/CLS/INP/FCP/TTFB）批量、静默地上报到后端 sys_frontend_error。
 * - 使用裸 fetch（非 axios）上报，避免上报请求自身失败再次进入 errorHub / errorReporter 造成递归。
 * - 仅在已登录时上报（getToken() 为空则丢弃），并在页面隐藏 / 卸载时冲刷缓冲区，
 *   配合 keepalive:true 保证离开页面时的最后一批数据可达。
 *
 * 设计约束：不引入 web-vitals 依赖，使用原生 PerformanceObserver，零新增第三方包。
 */

import { errorReporter } from '@/utils/errorReporter'
import type { ErrorLevel, ErrorSource } from '@/utils/errorHub'
import { getToken } from '@/utils/auth'
import { sanitizePageUrl, redactTelemetryText } from '@/utils/telemetrySanitize'

/** 与后端 FrontendErrorItem(camelCase) 对齐的上报项 */
interface FrontendErrorPayload {
  level: ErrorLevel
  source: ErrorSource | 'vital'
  name?: string
  message?: string
  stack?: string
  pageUrl?: string
  userAgent?: string
  deviceType?: 'mobile' | 'tablet' | 'desktop'
  viewWidth?: number
  viewHeight?: number
  value?: number
}

const BASE_API = import.meta.env.VITE_APP_BASE_API || ''
const REPORT_URL = `${BASE_API}/monitor/frontendError/report`
const FLUSH_DEBOUNCE_MS = 2000
const MAX_BUFFER = 50
/** keepalive 请求体上限 64 KiB，留 4 KiB 余量（头/编码差异）；超限改用普通请求，见 flush() */
const KEEPALIVE_BODY_LIMIT_BYTES = 60 * 1024

/**
 * 已知良性错误名单：命中则不持久化上报（批五十四）。
 *
 * - ResizeObserver loop：浏览器渲染循环警告——观察者回调内的尺寸变更未能在本帧
 *   投递时浏览器自动延迟处理，无用户影响、无功能缺陷（WHATWG 规范行为）。
 *   e2e 实测 10 天 35 条（33 条集中在 http-debugger 页图表容器 resize），
 *   全部落在 error 级污染错误信号，故在 transport 层过滤（errorHub 本地
 *   console/角标展示不受影响——本处仅决定是否持久化）。
 */
const BENIGN_ERROR_PATTERNS: RegExp[] = [/^ResizeObserver loop( completed with undelivered notifications)?\.?$/]

function isBenignError(message: string): boolean {
  return BENIGN_ERROR_PATTERNS.some((p) => p.test(message.trim()))
}

/** 单条 Web Vitals 指标的计算结果（value 单位：CLS 为分数，其余为毫秒） */
interface VitalMetric {
  name: string
  value: number
}

type LayoutShiftLike = PerformanceEntry & { value?: number; hadRecentInput?: boolean }

interface ClsState {
  value: number
  sessionValue: number
  sessionStart: number
  lastShift: number
}

function createClsState(): ClsState {
  return { value: 0, sessionValue: 0, sessionStart: -1, lastShift: -1 }
}

/**
 * 把一条 layout-shift 并入 CLS 的会话窗口。
 *
 * CLS 不是"全页所有偏移之和"：它取最大的会话窗口（相邻偏移间隔 ≤1s，窗口总长 ≤5s）。
 * 旧实现累加整页偏移，长会话页面会被系统性高估。
 */
function addClsEntry(state: ClsState, entry: LayoutShiftLike): void {
  if (entry.hadRecentInput) return
  const value = Number(entry.value)
  if (!Number.isFinite(value) || value <= 0) return
  const start = Number.isFinite(entry.startTime) ? entry.startTime : 0
  if (state.sessionStart < 0 || start - state.lastShift > 1000 || start - state.sessionStart > 5000) {
    state.sessionStart = start
    state.sessionValue = 0
  }
  state.sessionValue += value
  state.lastShift = start
  if (state.sessionValue > state.value) state.value = state.sessionValue
}

/** 从一批 layout-shift 计算 CLS（暴露给单测与观察器共用同一算法） */
function calculateCls(entries: LayoutShiftLike[]): number {
  const state = createClsState()
  for (const entry of entries) addClsEntry(state, entry)
  return state.value
}

/**
 * INP 的近似定义：每个 interactionId 只取最长的一次事件，再取 98 分位。
 *
 * 旧实现取所有 event 时长的最大值，且不区分 interactionId，非交互事件会把 INP 抬高。
 */
function calculateInp(durations: number[]): number {
  if (durations.length === 0) return 0
  const sorted = durations.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  if (sorted.length === 0) return 0
  const index = Math.max(0, Math.ceil(sorted.length * 0.98) - 1)
  return sorted[index]
}

let buffer: FrontendErrorPayload[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
let installed = false
/**
 * 同一页面生命周期里已经上报过的指标值。
 *
 * visibilitychange(hidden) 与 pagehide 会连续触发，旧实现每路都 flush 一次，
 * LCP/CLS/INP 会重复落库。指标是单调的，同值不重发；若 bfcache 恢复后指标变大，
 * 仍会再发一条更新值，不丢后续数据。
 */
const lastVitalValues = new Map<string, number>()
/** INP interactions 最长保留条数：长会话里交互事件无限累积会让 Map 无界增长（b707）。 */
const MAX_INP_INTERACTIONS = 500

/**
 * 记录一次按 interactionId 聚合的交互耗时（b707）。
 *
 * - 同一 interactionId 只保留更长值（INP 以交互为单位取最长事件）；
 * - 新交互插入使表超过上限时淘汰最早插入的键（Map 保序），与资源去重表同款有界策略。
 */
function recordInpInteraction(interactions: Map<number, number>, interactionId: number, duration: number): void {
  if (!Number.isFinite(interactionId) || interactionId <= 0) return
  if (!Number.isFinite(duration) || duration <= 0) return
  const previous = interactions.get(interactionId) ?? 0
  if (duration <= previous) return
  if (!interactions.has(interactionId) && interactions.size >= MAX_INP_INTERACTIONS) {
    const oldest = interactions.keys().next().value
    if (oldest !== undefined) interactions.delete(oldest)
  }
  interactions.set(interactionId, duration)
}

interface VitalsAccumulator {
  recordLcp(startTime: number): void
  recordCls(entry: LayoutShiftLike): void
  recordInteraction(interactionId: number, duration: number): void
  /** 汇总一次性指标（LCP/CLS/INP），只把有效值交给 emit */
  flush(emit: (metric: VitalMetric) => void): void
  /** 会话边界复位：旧登录者累计的指标不得借下一个账号的 token 上报（b707） */
  reset(): void
  snapshot(): { lcp: number; cls: number; interactionCount: number }
}

function createVitalsAccumulator(): VitalsAccumulator {
  let lcp = 0
  let clsState = createClsState()
  const interactions = new Map<number, number>()
  return {
    recordLcp(startTime) {
      if (Number.isFinite(startTime) && startTime > 0) lcp = startTime
    },
    recordCls(entry) {
      addClsEntry(clsState, entry)
    },
    recordInteraction(interactionId, duration) {
      recordInpInteraction(interactions, interactionId, duration)
    },
    flush(emit) {
      if (lcp > 0) emit({ name: 'LCP', value: lcp })
      if (clsState.value > 0) emit({ name: 'CLS', value: clsState.value })
      const inp = calculateInp([...interactions.values()])
      if (inp > 0) emit({ name: 'INP', value: inp })
    },
    reset() {
      lcp = 0
      clsState = createClsState()
      interactions.clear()
    },
    snapshot() {
      return { lcp, cls: clsState.value, interactionCount: interactions.size }
    }
  }
}

/** 页面生命周期内的性能累计器（observeVitals 写入；会话边界 reset） */
const vitals = createVitalsAccumulator()

function nowIso(): string {
  return new Date().toISOString()
}

/**
 * 设备类型分桶（FCP-011：移动端独立指标采集）。
 * 以视口宽为主判据（业务上"移动端体验"即小屏体验），UA 移动标识为辅：
 * 宽度 < 768 → mobile；< 1024 → tablet；否则 desktop（平板横屏视口 ≥1024 归 desktop，
 * 与 Element Plus 的 xs/sm 断点口径一致）。
 */
function detectDeviceType(): 'mobile' | 'tablet' | 'desktop' {
  const width = window.innerWidth
  if (width < 768) return 'mobile'
  if (width < 1024) return 'tablet'
  return 'desktop'
}

/** 页面级公共上下文（每次入队时采集） */
function pageContext(): Pick<
  FrontendErrorPayload,
  'pageUrl' | 'userAgent' | 'deviceType' | 'viewWidth' | 'viewHeight'
> {
  return {
    // b132：只上报 origin + path + 参数名（值遮蔽、凭据键丢弃）——筛选值会含 PII，
    // 详见 telemetrySanitize 模块头部的取证。
    pageUrl: sanitizePageUrl(location.href),
    userAgent: navigator.userAgent,
    deviceType: detectDeviceType(),
    viewWidth: window.innerWidth,
    viewHeight: window.innerHeight
  }
}

function enqueue(item: FrontendErrorPayload): void {
  buffer.push(item)
  if (buffer.length >= MAX_BUFFER) {
    flush()
    return
  }
  scheduleFlush()
}

function scheduleFlush(): void {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flush()
  }, FLUSH_DEBOUNCE_MS)
}

/** 冲刷缓冲：仅在已登录时真正发送；未登录直接丢弃（不发匿名上报，不打扰用户） */
function flush(): void {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (buffer.length === 0) return
  const items = buffer
  buffer = []
  const token = getToken()
  if (!token) return
  const body = JSON.stringify({ items })
  // keepalive 的请求体在各浏览器实现里上限是 64 KiB：**超限时 fetch 直接 reject**
  // （不是"退化成普通请求"），于是整批观测数据被上面的 catch 静默丢掉。
  // MAX_BUFFER=50 条含 stack 的错误完全可能超（50 × ~1.5 KB）。
  // ⇒ 超限的那一批改用普通请求：页面仍在时照常送达，只有"发完前就离开页面"才丢，
  //    比"永远发不出去"好。阈值留 4 KB 余量给请求头与编码差异。
  const bytes = new TextEncoder().encode(body).length
  const canKeepAlive = bytes <= KEEPALIVE_BODY_LIMIT_BYTES
  try {
    fetch(REPORT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body,
      keepalive: canKeepAlive
    }).catch(() => {
      /* 静默：上报失败不影响业务，也不再次进入 errorHub（避免反馈环） */
    })
  } catch {
    /* fetch 同步抛错（极端环境）同样静默降级 */
  }
}

/**
 * 资源加载失败的去重表（b448）。
 *
 * ## 立的案（真机取证）
 *
 * 同名资源在一个会话里失败一次，浏览器可能反复重试（尤其 src 被反复重设时）。
 * 实测本机 `sys_frontend_error` 表里同一条
 * `Resource load failed: IMG http://host/static/webp/profile-*.webp` 累积 **64218 行**，
 * 单秒峰值 350 行，一分钟一万三千行——把观测表撑成噪音库，真正的错误被彻底淹没。
 *
 * 判据：**同一资源在一小时内只持久化一条**。这与 errorHub 的会话内聚合是两层：
 * errorHub 管"界面上别刷屏"，本表管"落库别刷爆"，两层都不能省。
 *
 * 为什么按"资源 URL"而不是按 message 去重：message 里已经含 URL，等价；但用 URL 作键
 * 能让"同一 URL 的不同描述形态"（大写 IMG / 同源资源不同 query）也被合并，
 * `normalizeAssetUrl` 对同源 URL 剥掉 query 与 origin 前缀、跨域保留完整 href，
 * 既对上"同一资源"的语义，也不把不同 CDN 版本的资源误并。
 */
const ASSET_DEDUPE_MS = 60 * 60 * 1000
const MAX_REPORTED_ASSETS = 500
const reportedAssets = new Map<string, number>()

function normalizeAssetUrl(raw: string): string {
  if (!raw) return ''
  try {
    const u = new URL(raw, location.origin)
    return u.origin === location.origin ? u.pathname : u.href
  } catch {
    return raw
  }
}

/** 资源失败是否应当持久化（同一资源一小时内只报一条） */
function shouldReportAsset(src: string, now = Date.now()): boolean {
  const key = normalizeAssetUrl(src)
  if (!key) return true
  const last = reportedAssets.get(key)
  if (last !== undefined && now - last < ASSET_DEDUPE_MS) return false
  // 过期后重新上报时刷新插入顺序，使 Map 头部始终是最久未上报项
  if (reportedAssets.has(key)) reportedAssets.delete(key)
  reportedAssets.set(key, now)
  // 防止长跑页面里 Map 无限增长：先清过期项，仍超上限时按插入顺序淘汰最旧项。
  // 此前只清过期项，短时间内出现 >500 个不同资源时表仍会无界增长（b552）。
  if (reportedAssets.size > MAX_REPORTED_ASSETS) {
    for (const [k, t] of reportedAssets) {
      if (reportedAssets.size <= MAX_REPORTED_ASSETS) break
      if (now - t >= ASSET_DEDUPE_MS) reportedAssets.delete(k)
    }
    while (reportedAssets.size > MAX_REPORTED_ASSETS) {
      const oldest = reportedAssets.keys().next().value
      if (oldest === undefined) break
      reportedAssets.delete(oldest)
    }
  }
  return true
}

/** 仅供测试：清空资源去重表 */
export function __resetAssetDedupe(): void {
  reportedAssets.clear()
}

/**
 * 会话边界复位（b621）：缓冲区、待冲刷定时器与去重表都属于"当前登录者"。
 *
 * 不清理时 A 登出后 2 秒内 B 登录，A 留存的错误/性能条目会被 `flush()` 以 B 的
 * token 落到后端（遥测归属污染）；资源去重表残留还会把 B 会话里同名资源失败吞掉。
 */
export function resetFrontendErrorReporterSession(): void {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  buffer = []
  lastVitalValues.clear()
  reportedAssets.clear()
  // b707：只清 lastVitalValues 不够——累计的 LCP/CLS/INP 仍留在观察器闭包里，
  // 下一个账号触发 hidden/pagehide 时会被以新 token 重新上报（跨账号遥测污染）。
  vitals.reset()
}

/** errorReporter transport：把错误项标准化后入队（此处 console/角标已由 errorHub 负责，本处只做持久化） */
function transport(err: unknown, context?: Record<string, unknown>): void {
  const level = (context?.level as ErrorLevel) ?? 'error'
  const source = (context?.source as ErrorSource) ?? 'other'
  const isErr = err instanceof Error
  const message =
    typeof context?.message === 'string' ? context.message : isErr ? err.message : String(err ?? 'Unknown error')
  // 良性错误过滤：不持久化（本地 errorHub 展示行为不变）
  if (isBenignError(message)) return
  // 资源类失败按 URL 去重（b448）：同一资源一小时只落一条，避免自激/重试把表刷爆
  if (source === 'resource') {
    const assetSrc = typeof context?.src === 'string' ? context.src : message
    if (!shouldReportAsset(assetSrc)) return
  }
  enqueue({
    level,
    source,
    name: isErr ? err.name : typeof context?.type === 'string' ? String(context.type) : undefined,
    // b132：message/stack 里的请求 URL 会把查询值（筛选词/PII）一并带进遥测表
    message: redactTelemetryText(message),
    stack: isErr ? redactTelemetryText(err.stack) : undefined,
    ...pageContext()
  })
}

/**
 * 原生 Web Vitals 采集。
 * 每项在计算完成后作为 source='vital' 的 info 记录上报，前端列表页据此展示性能体检数据。
 */
function emitVital(metric: VitalMetric): void {
  if (!Number.isFinite(metric.value) || metric.value <= 0) return
  const previous = lastVitalValues.get(metric.name)
  // 同值不重发：hidden + pagehide 会连续触发；指标只可能变大，变大时再发一条更新值
  if (previous !== undefined && metric.value <= previous) return
  lastVitalValues.set(metric.name, metric.value)
  enqueue({
    level: 'info',
    source: 'vital',
    name: metric.name,
    message: `${metric.name}=${Math.round(metric.value * 1000) / 1000}@${nowIso()}`,
    value: metric.value,
    ...pageContext()
  })
}

function observeVitals(): void {
  if (typeof PerformanceObserver === 'undefined') return

  const safeObserve = (
    type: string,
    init: Record<string, unknown>,
    cb: (entries: PerformanceEntry[]) => void
  ): void => {
    try {
      const po = new PerformanceObserver((list) => cb(list.getEntries()))
      po.observe({ type, buffered: true, ...init } as PerformanceObserverInit)
    } catch {
      /* 该 entryType 不被当前浏览器支持：忽略 */
    }
  }

  // LCP：取最后一个候选（largest 语义）
  safeObserve('largest-contentful-paint', {}, (entries) => {
    const last = entries[entries.length - 1] as PerformanceEntry & { startTime?: number }
    if (last?.startTime != null) vitals.recordLcp(last.startTime)
  })

  // FCP
  safeObserve('paint', {}, (entries) => {
    const fcp = entries.find((e) => e.name === 'first-contentful-paint')
    if (fcp) emitVital({ name: 'FCP', value: fcp.startTime })
  })

  // CLS：取最大会话窗口，而不是全页偏移总和
  safeObserve('layout-shift', {}, (entries) => {
    for (const entry of entries) vitals.recordCls(entry as LayoutShiftLike)
  })

  // INP：每个 interactionId 取最长一次，最后取 98 分位（累计表有界，见 recordInpInteraction）
  safeObserve('event', { durationThreshold: 40 }, (entries) => {
    for (const entry of entries) {
      const interactionId = Number((entry as PerformanceEntry & { interactionId?: number }).interactionId) || 0
      vitals.recordInteraction(interactionId, entry.duration)
    }
  })

  // TTFB：导航计时一次性读取
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav && nav.responseStart > 0) {
      emitVital({ name: 'TTFB', value: nav.responseStart - nav.requestStart })
    }
  } catch {
    /* 忽略 */
  }

  // 页面隐藏时汇总一次性指标（LCP/CLS/INP 需在生命周期结束后才有确定值）
  const flushVitals = (): void => {
    vitals.flush(emitVital)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushVitals()
      flush()
    }
  })
  window.addEventListener('pagehide', () => {
    flushVitals()
    flush()
  })
}

/**
 * 安装前端异常上报（在 app.mount 之后调用一次）。
 * 幂等：重复调用不会重复注册 transport / PerformanceObserver。
 */
export function setupFrontendErrorReporter(): void {
  if (installed) return
  installed = true
  errorReporter.configure(transport)
  observeVitals()
}

// 导出内部函数供单测注入/校验（不作为运行期公共 API）
export const __testables = {
  transport,
  enqueue,
  flush,
  emitVital,
  calculateCls,
  calculateInp,
  isBenignError,
  shouldReportAsset,
  reportedAssetCount: (): number => reportedAssets.size,
  vitals,
  createVitalsAccumulator,
  reset: (): void => {
    resetFrontendErrorReporterSession()
  }
}

// 保持类型可被外部引用
export type { ErrorLevel, ErrorSource }
