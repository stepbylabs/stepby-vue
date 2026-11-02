/**
 * 「持久化结局」的唯一出口（b126 ⑤：写入成功必须由存储写入决定）。
 *
 * ## 立的案
 *
 * `cache.local/session.set|setJSON` 走 `@/utils/webStorage` 通道，**从不抛错**：隐私模式、
 * 站点数据被禁、配额满时它返回 `false`（= 没落进去）。于是两种常见写法都是缺陷：
 *
 * 1. `try { cache.local.setJSON(k, v) } catch { DEV console.warn }` —— catch 分支结构上
 *    不可达（没有东西会抛），生产环境**一个失败出口都没有**；
 * 2. 写完不判返回值，紧接着改内存 / 说"已保存 / 重置成功" —— 用户听到成功话，数据却没落地，
 *    下次访问整批丢失（筛选条件、列显隐、已打开标签、卡片布局…）。
 *
 * ## 立的规矩
 *
 * - **结局进返回值**：`reportPersistWrite(key, ok)` 是写入结果的唯一消费点；
 *   需要"写成功才推进内存镜像"的站点用 `commitIfPersisted`（先写后改内存）。
 * - **一句话只有一个出口**（b125 ⑤）：文案只在这里生成，提示只经 `errorHub` 一条通道
 *   （聚合弹窗 + 写进问题监控），调用点不得再补第二句"保存失败"。
 * - **同一存储键在会话内只说一次**：一轮操作里同一键可能连写多次（逐列勾选、连续拖标签），
 *   不去重就是一串 Toast，反而把真正那条淹掉；不同键各说一次，因为用户要知道坏的是哪件事。
 * - **不猜名字**：只有登记过的键才说得出"是什么没保存"，其余走通用说法——
 *   把「列显隐」的解释安到别的键上，等于给错方向。
 * - **失败与没有必须可分**（㊷①）：读侧只在存储**确实不可用**时才说这一句
 *   （`getJSON` 返回 null 既可能是"从没存过"也可能是"读不出来"，不能拿它当失败证据）。
 */
import i18n from '@/i18n'
import { storageAvailable } from '@/utils/webStorage'
import { errorHub } from '@/utils/errorHub'

/** 一次持久化操作的结局 */
export type PersistOutcome = 'ok' | 'failed'

/**
 * 已登记的承诺键 → 语言包里的"这是什么东西"。
 * 条目按**真实存在的存储键**登记（`persistResult` 的守卫逐条核对模式串能在源码里找到），
 * 未命中的键一律走 `persist.targets.generic`。
 */
const TARGET_LABELS: ReadonlyArray<{ pattern: RegExp; labelKey: string }> = [
  { pattern: /search-persist:/, labelKey: 'persist.targets.searchQuery' },
  { pattern: /tags-view-visited/, labelKey: 'persist.targets.tagsView' },
  { pattern: /dashboard-layout/, labelKey: 'persist.targets.dashboardLayout' },
  { pattern: /layout-setting/, labelKey: 'persist.targets.layout' },
  { pattern: /announcement-banner-dismissed/, labelKey: 'persist.targets.announcement' },
  { pattern: /tour/, labelKey: 'persist.targets.tour' },
  { pattern: /pwdChrtype/, labelKey: 'persist.targets.pwdChrType' },
  { pattern: /user-prefs/, labelKey: 'persist.targets.userPrefs' }
]

/** 纯函数：存储键 → 该件事的名字（未登记的键给通用名，绝不瞎猜） */
export function persistTargetLabel(storageKey: string): string {
  const t = i18n.global.t
  const hit = TARGET_LABELS.find((item) => item.pattern.test(storageKey || ''))
  return t(hit ? hit.labelKey : 'persist.targets.generic')
}

/** 纯函数：写失败 → 给用户看的那一句（无副作用；措辞只在这里定义） */
export function persistFailureMessage(storageKey: string): string {
  return i18n.global.t('persist.writeFailed', { target: persistTargetLabel(storageKey) })
}

/** 纯函数：存储不可用导致读不出上次保存的值 → 给用户看的那一句 */
export function persistReadFailureMessage(storageKey: string): string {
  return i18n.global.t('persist.readFailed', { target: persistTargetLabel(storageKey) })
}

/**
 * 会话内去重表：同一个信号键只说过一次。
 * 用内存 Set 而不是 sessionStorage——"本会话"就是页面会话，刷新后重新获得提醒机会。
 */
const prompted = new Set<string>()

/**
 * 提示的唯一出口：说过了就静默返回 `false`（**不**算第二次失败提示）。
 * 非持久化类的一次性提示（如"桌面通知没开成功"）也必须走这里，避免各组件各写一套去重。
 */
export function notifyOnce(signalKey: string, message: string): boolean {
  if (!signalKey || prompted.has(signalKey)) return false
  prompted.add(signalKey)
  errorHub.report('warning', 'other', message)
  return true
}

/**
 * 消费一次写入的结局：`true` 静默通过；`false` 说那一句（同键会话内只说一次）。
 * 返回值供调用点决定"这句成功话能不能说 / 这份内存镜像要不要推进"。
 */
export function reportPersistWrite(storageKey: string, ok: boolean): PersistOutcome {
  if (ok) return 'ok'
  notifyOnce(`persist:write:${storageKey}`, persistFailureMessage(storageKey))
  return 'failed'
}

/**
 * 先写后改内存（b126 ⑤）：只有真的落进存储才执行 `commit`。
 * 用于"内存态 = 持久化承诺"的站点（筛选条件已保存、公告已被关闭），
 * 写失败时内存保持原样并给出可见解释，绝不允许"看起来成功、下次全丢"。
 */
export function commitIfPersisted(storageKey: string, ok: boolean, commit: () => void): PersistOutcome {
  const outcome = reportPersistWrite(storageKey, ok)
  if (outcome === 'ok') commit()
  return outcome
}

/**
 * 读侧结局：存储确实不可用（隐私模式 / 站点数据被禁）时说明"读不出上次保存的值"。
 * 判据用 `storageAvailable` 而不是"读到了 null"——后者分不清"没存过"与"读不出来"。
 */
export function reportPersistUnavailable(storageKey: string): PersistOutcome {
  if (storageAvailable('local')) return 'ok'
  notifyOnce(`persist:read:${storageKey}`, persistReadFailureMessage(storageKey))
  return 'failed'
}

/** 仅供测试：清掉会话内去重状态（生产码不调用，与 webStorage 的同名函数同纪律） */
export function __resetPersistPromptForTest(): void {
  prompted.clear()
}

/** 仅供判据：登记过的承诺键清单（守卫逐条核对模式串在源码里真实存在） */
export function __persistTargetPatternsForGuard(): ReadonlyArray<{ source: string; labelKey: string }> {
  return TARGET_LABELS.map((item) => ({ source: item.pattern.source, labelKey: item.labelKey }))
}
