/**
 * 「边操作边录制」采集开关（b171）
 *
 * 后端在 HTTP 边界已具备完整采集能力（`X-Record-Into` 头 + middleware/op_recording.rs：
 * 只采 POST/PUT/PATCH/DELETE、排除前缀、脱敏、剥凭据、步数上限），但此前**只有 API
 * 调用方（e2e / 外部脚本）用得上**——界面用户没有任何手段把"我接下来的真实操作"录成
 * 可回放的步骤。本模块把开关接到 axios 拦截器上，补齐这条 UI 通道：
 *
 * - **请求侧**：开关打开时，对"会被服务端采集的写请求"补 `X-Record-Into` 头。
 *   判定与服务端 `decide_capture` 同源（方法 + 排除前缀），不抢显式设置的头。
 * - **响应侧**：录制被删 / 已归档 / 越权 / 请求体超限时**自动摘除**——这些失败会直接
 *   打断用户的业务请求（后端刻意 fail-loud，"静默不录 = 用户以为录上了"），
 *   继续带着失效的开关只会让之后每个操作都接连失败；摘除并说清楚，比反复失败诚实。
 *
 * ## 状态生存期：sessionStorage（本标签页会话级）
 *
 * - **刷新恢复**：SPA 整页刷新不再静默丢弃开关——恢复后徽标组件照常显示"正在录制"，
 *   用户始终看得到自己处于录制态（静默续录与静默停录都算说谎，徽标在场就把两条路都堵了）。
 * - **关标签页即停**：sessionStorage 随标签页销毁，关掉即停是**安全侧**默认。
 * - 多标签页各自独立（各自的 sessionStorage），互不串扰。
 */

import { reactive } from 'vue'
import { getItem, removeItem, setItem } from '@/utils/webStorage'

/** 采集开关请求头（与后端 `middleware/op_recording.rs::RECORD_HEADER` 同名） */
export const RECORD_INTO_HEADER = 'X-Record-Into'

/** 采集所需权限（与后端 `RECORD_PERM` 同名；界面按钮与接口判据共用） */
export const RECORD_PERM = 'tool:recording:record'

/** 会被服务端采集的方法（与 `decide_capture` 一致；其余方法带头也无意义） */
const CAPTURE_METHODS = new Set(['post', 'put', 'patch', 'delete'])

/**
 * 排除前缀——与后端 `CAPTURE_EXCLUDED_PREFIXES` 逐字同源。
 * 两份清单必须同步演化：前端少排一条，就会把"录制管理自身的操作"录进步骤
 * （开始采集按钮自己发出的请求变成第 1 步）；多排一条，就漏采真实业务操作。
 */
const CAPTURE_EXCLUDED_PREFIXES = [
  '/auth/',
  '/tool/recording',
  '/common/upload',
  '/file/',
  '/system/file',
  '/monitor/frontendError',
  '/ai/'
]

/** 自动摘除原因（每条对应一种后端 fail-loud 的失败形状） */
export type CaptureStopReason = 'manual' | 'deleted' | 'archived' | 'oversize' | 'forbidden'

export interface CaptureState {
  /** 当前录制的录制 ID；null = 未在录制 */
  recordingId: number | null
  /** 录制名（徽标展示用； arm 时快照，之后改名不跟随——以列表页为准） */
  recordingName: string
  /** 开始采集时的步数快照（停录后 delta = 真实新增步骤数，来自服务端而非猜测） */
  baseStepCount: number
  /** 开始时刻（Date.now()），徽标计时长用 */
  armedAt: number
  /**
   * 最近一次停录的落点。界面（详情抽屉）用它感知"任何地方发生的停录"——
   * 包括响应侧自动摘除——并刷新步数与列表。
   */
  lastDisarm: { recordingId: number; reason: CaptureStopReason; baseStepCount: number } | null
}

// 存储一律走全站唯一通道 webStorage（隐私模式/配额满的降级已在通道内做完：
// 读不到 ⇒ null、写不进 ⇒ false、删不掉 ⇒ 幂等），本模块不再自备 try/catch。
const STORAGE_KEY = 'opRecordingCapture'

/** 录制名只用于徽标展示；恢复时截断，避免手改存档塞进超长文本拖慢布局 */
const MAX_RESTORED_NAME_LENGTH = 200

/** 允许的时钟前跳：超出视为脏存档（否则 armedAt 在未来会让已录时长恒为负） */
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000

const state = reactive<CaptureState>({
  recordingId: null,
  recordingName: '',
  baseStepCount: 0,
  armedAt: 0,
  lastDisarm: null
})

/** 从 sessionStorage 恢复（模块加载时调用一次；坏形状一律丢弃，不当成"在录"） */
function restore(): void {
  const raw = getItem(STORAGE_KEY, 'session')
  if (!raw) return
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return
    const record = parsed as Record<string, unknown>

    const recordingId = record.recordingId
    const recordingName = typeof record.recordingName === 'string' ? record.recordingName.trim() : ''
    if (
      typeof recordingId !== 'number' ||
      !Number.isSafeInteger(recordingId) ||
      recordingId <= 0 ||
      recordingName.length === 0
    ) {
      return
    }

    const now = Date.now()
    const rawBase = record.baseStepCount
    const baseStepCount = typeof rawBase === 'number' && Number.isSafeInteger(rawBase) && rawBase >= 0 ? rawBase : 0

    const rawArmedAt = record.armedAt
    const armedAt =
      typeof rawArmedAt === 'number' &&
      Number.isSafeInteger(rawArmedAt) &&
      rawArmedAt > 0 &&
      rawArmedAt <= now + MAX_CLOCK_SKEW_MS
        ? rawArmedAt
        : now

    state.recordingId = recordingId
    state.recordingName = recordingName.slice(0, MAX_RESTORED_NAME_LENGTH)
    state.baseStepCount = baseStepCount
    state.armedAt = armedAt
  } catch {
    // 坏 JSON：当作没有开关（宁可不录，不可录错对象）
  }
}

function persist(): void {
  if (state.recordingId === null) {
    removeItem(STORAGE_KEY, 'session')
    return
  }
  setItem(
    STORAGE_KEY,
    JSON.stringify({
      recordingId: state.recordingId,
      recordingName: state.recordingName,
      baseStepCount: state.baseStepCount,
      armedAt: state.armedAt
    }),
    'session'
  )
}

restore()

/** 只读快照（组件与页面监听用；直接改它不生效，走 arm/disarm） */
export function captureState(): CaptureState {
  return state
}

export function isCaptureArmed(): boolean {
  return state.recordingId !== null
}

/**
 * 开始采集。调用方（详情抽屉）负责"已在录别的一条"的确认交互，这里只落状态。
 * @param stepCount 服务端详情返回的当前步数（delta 的基准，不许前端自己数）
 */
export function armCapture(recordingId: number, recordingName: string, stepCount: number): void {
  state.recordingId = recordingId
  state.recordingName = recordingName
  state.baseStepCount = stepCount
  state.armedAt = Date.now()
  persist()
}

/**
 * 停止采集并留下落点。**不弹提示**——话由调用方说：手动停录说"已停止"、
 * 自动摘除按原因各归各话（`captureStopReasonKey`），切换录制只说"已改录到 …"，
 * 避免一次动作连弹两条。
 */
export function disarmCapture(reason: CaptureStopReason = 'manual'): void {
  if (state.recordingId !== null) {
    state.lastDisarm = {
      recordingId: state.recordingId,
      reason,
      baseStepCount: state.baseStepCount
    }
  }
  state.recordingId = null
  state.recordingName = ''
  state.baseStepCount = 0
  state.armedAt = 0
  persist()
}

/**
 * 登出重置（b305）：录制状态是**会话绑定**的（recordingId 归属发起录制的账号）——
 * 登出链不清的话，sessionStorage 残留"在录"状态，下个账号登录看到上个账号的
 * 录制徽标/步数（对那条录制的一切后续请求都是 403/404，界面只错不炸）。
 *
 * 与 `disarmCapture` 的差异：不写 `lastDisarm` 落点（登出不是一次"停录动作"，
 * 详情抽屉不该为它弹"已停止"提示），直接清干净；仍走 `persist()` 删键（幂等）。
 * 供 `useUserStore().clearLocalSession` 调用（清单唯一入口，b122 纪律）。
 */
export function resetCaptureForLogout(): void {
  state.recordingId = null
  state.recordingName = ''
  state.baseStepCount = 0
  state.armedAt = 0
  persist()
}

/** 停录原因 → 提示文案键（界面与拦截器共用同一份，两处话不说两套） */
export function captureStopReasonKey(reason: CaptureStopReason): string {
  switch (reason) {
    case 'deleted':
      return 'recording.captureStoppedDeleted'
    case 'archived':
      return 'recording.captureStoppedArchived'
    case 'oversize':
      return 'recording.captureStoppedOversize'
    case 'forbidden':
      return 'recording.captureStoppedForbidden'
    default:
      return 'recording.captureStopped'
  }
}

/** 请求 URL 是否落在排除前缀里（比对相对路径的 path 部分，忽略查询串） */
export function isCaptureExcludedPath(url: string | undefined): boolean {
  if (!url) return true
  const path = url.split('?')[0]
  return CAPTURE_EXCLUDED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix))
}

/**
 * 请求拦截器钩子：开关打开时给"会被服务端采集的写请求"补开关头。
 *
 * - 只补 post/put/patch/delete（与 `decide_capture` 一致）；
 * - 排除前缀与后端逐字同源（见上）；
 * - 调用点显式带了头 ⇒ 尊重显式值（不覆盖），这是外部脚本经同一 axios 实例
 *   指定别条录制的通道。
 */
export function maybeInjectCaptureHeader(config: {
  method?: string
  url?: string
  headers: Record<string, unknown>
}): void {
  if (state.recordingId === null) return
  const method = (config.method ?? '').toLowerCase()
  if (!CAPTURE_METHODS.has(method)) return
  if (isCaptureExcludedPath(config.url)) return
  const existing = config.headers?.[RECORD_INTO_HEADER]
  if (existing !== undefined && existing !== null && existing !== '') return
  config.headers[RECORD_INTO_HEADER] = String(state.recordingId)
}

/**
 * 录制链拒绝文案的**判定子串**（b342 单源导出，守卫直接读后端源码逐个对账）。
 *
 * 为什么不能只写中文：`service::op_recording` 的 404 走
 * `pick("录制不存在", "Recording not found")`（按请求 locale 切换），英文环境返回英文；
 * 只匹配中文会让"录制已被别人删掉"的采集**永不摘除**——后续每个请求继续带
 * `X-Record-Into` 头失败，用户看到一连串报错却不知道开关还开着。
 * middleware 侧（归档/超限/权限）是硬编码中文，故各条只给一版。
 *
 * 这几句后端文案改动必须同步本数组——`recordingRejectTexts.guard.test.ts` 直接读
 * `stepby-axum/src/{service,middleware}/op_recording.rs` 逐个断言（文案漂移 = 采集静默失效）。
 */
export const RECORDING_NOT_FOUND_TEXTS = ['录制不存在', 'Recording not found'] as const
export const RECORDING_ARCHIVED_TEXTS = ['已归档', '不再接收新步骤'] as const
export const RECORDING_OVERSIZE_TEXTS = ['超过录制采集上限'] as const
export const RECORDING_FORBIDDEN_TEXTS = ['缺少操作录制采集权限', '不能把操作录进其它租户的录制'] as const

/** 全部判定子串（守卫用；顺序无关）。 */
export const RECORDING_REJECT_TEXTS: readonly string[] = [
  ...RECORDING_NOT_FOUND_TEXTS,
  ...RECORDING_ARCHIVED_TEXTS,
  ...RECORDING_OVERSIZE_TEXTS,
  ...RECORDING_FORBIDDEN_TEXTS
]

const hitAny = (text: string, list: readonly string[]): boolean => list.some((s) => text.includes(s))
/** 全部命中（归档判据要两个子串同时出现，避免"某业务文案恰好含归档二字"被误摘）。 */
const hitAll = (text: string, list: readonly string[]): boolean => list.every((s) => text.includes(s))

/**
 * 响应侧钩子：按失败形状判定是否自动摘除。返回实际摘除的原因（调用方据此提示，
 * 测试据此断言）。
 *
 * 只在"开关打开且失败形状确属录制链"时动作；其余失败一律不管
 * （业务自己的 404/400/400 与录制无关，摘了开关等于把用户的设置吃掉）。
 */
export function maybeAutoDisarmCapture(
  code: number | undefined | null,
  msg: string | undefined | null
): CaptureStopReason | null {
  if (state.recordingId === null) return null
  const text = String(msg ?? '')
  if (code === 404 && hitAny(text, RECORDING_NOT_FOUND_TEXTS)) {
    disarmCapture('deleted')
    return 'deleted'
  }
  if (code === 400 && hitAll(text, RECORDING_ARCHIVED_TEXTS)) {
    disarmCapture('archived')
    return 'archived'
  }
  if (hitAny(text, RECORDING_OVERSIZE_TEXTS)) {
    disarmCapture('oversize')
    return 'oversize'
  }
  if (code === 403 && hitAny(text, RECORDING_FORBIDDEN_TEXTS)) {
    disarmCapture('forbidden')
    return 'forbidden'
  }
  return null
}

/** 仅供测试：清到出厂态（不影响 sessionStorage 以外的任何全局） */
export function resetCaptureForTest(): void {
  state.recordingId = null
  state.recordingName = ''
  state.baseStepCount = 0
  state.armedAt = 0
  state.lastDisarm = null
  removeItem(STORAGE_KEY, 'session')
}
