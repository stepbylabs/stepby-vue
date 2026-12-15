/**
 * Cookie / 本地存储同意状态的**单一事实源**（b448）。
 *
 * ## 立案（真机取证，2026-12-02）
 *
 * 用户报："每次登录前这玩意都弹出来"。根因不是存储没持久化（实测 localStorage 与
 * cookie 双写都正常，登出也不清），而是**机制本身**：旧实现只认 `accepted` / `rejected`
 * 两态，`handleAutoDismiss`（30 秒超时）**不写任何状态**，下次进登录页就重新弹。
 * 用户不点按钮 ⇒ 永远弹。这是个自证陷阱：为了"不替用户做决定"而完全不记录，
 * 结果每次访问都打扰一遍——比"默认同意必要项"更差的体验，也没有合规收益。
 *
 * ## 合规口径（本方案的依据）
 *
 * GDPR / ePrivacy 与国内《个人信息保护法》同口径：**"严格必要"的 Cookie 不需要同意**
 * （登录态、CSRF token、语言/主题这类用户显式选择的偏好、以及维持系统可靠运行所必需的
 * 匿名健康上报）。只有**非必要**（统计分析、广告追踪、跨站画像）才需要主动授权，
 * 且必须**默认关闭**（opt-in），不能靠"继续浏览视为同意"。
 *
 * 于是正确的默认态是：
 * - 必要项：**恒开**，不弹窗，也不提供关掉的开关（关掉登录就坏了，那是假开关）；
 * - 非必要项：**恒关**，直到用户显式勾选。
 *
 * 当前系统实际只用必要项（登录态 cookie + `stepby_*` 偏好）。所以**默认不弹窗**，
 * 只在用户主动进"隐私设置"时才看到面板。将来接入统计埋点，把对应分类从
 * `NECESSARY` 移出即可——弹窗会自动出现在"该分类尚未决策"的场合。
 *
 * ## 三态而不是两态
 *
 * `decision === null` 表示"非必要分类尚未决策"。这**不**等于"拒绝"，也不等于"同意"：
 * - 只要存在未决策的非必要分类 ⇒ 需要征询（弹一次）；
 * - 用户点"仅必要" ⇒ 写入 `rejected`，非必要全关，不再弹；
 * - 用户点"允许分析" ⇒ 写入 `accepted`（分析开），不再弹；
 * - 超时静默关闭 ⇒ **按"仅必要"落盘**（这是本方案相对旧实现的关键改动：用户的
 *   不作为等价于"保持最低权限"，而不是"下次再问一遍"）。任何时候都能在
 *   "隐私设置"里改成更高权限。
 */

import { getItem, removeItem, setItem } from '@/utils/webStorage'

/** 存储键（历史键名，保持向后兼容，避免老用户的既有选择被当成"未决策"） */
export const CONSENT_KEY = 'stepby_cookie_consent'

/** 同意分类。必要项恒开，不参与决策 */
export type ConsentCategory = 'necessary' | 'analytics'

/** 一个可决策分类的定义 */
export interface ConsentCategoryDef {
  key: Exclude<ConsentCategory, 'necessary'>
  /** 默认是否开启（合规要求：非必要必须 false） */
  defaultOn: boolean
  /** 用途说明的 i18n 键 */
  descKey: string
}

/**
 * 可决策分类清单——**唯一事实源**。
 *
 * 目前为空数组：系统只使用必要存储，没有任何非必要追踪。空清单 ⇒ 不弹窗。
 * 将来接入埋点时在这里登记（例如 `{ key: 'analytics', defaultOn: false, descKey: '…' }`），
 * 弹窗与隐私设置面板会自动出现，无需改动组件逻辑。
 */
export const DECIDABLE_CATEGORIES: readonly ConsentCategoryDef[] = []

/** 决策结果 */
export type ConsentDecision = 'accepted' | 'rejected'

/** 存储中的完整状态 */
export interface ConsentState {
  /** 非必要分类的决策；null = 尚未决策 */
  decision: ConsentDecision | null
  /** 各非必要分类的开关（decision 为 null 时取默认值） */
  categories: Record<string, boolean>
  /** 决策时间戳（0 = 尚未决策），供隐私面板显示"上次更新" */
  decidedAt: number
}

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365 // 1 年

function defaultState(): ConsentState {
  const categories: Record<string, boolean> = {}
  for (const c of DECIDABLE_CATEGORIES) categories[c.key] = c.defaultOn
  return { decision: null, categories, decidedAt: 0 }
}

/**
 * 解析单条存储原文。损坏/不可识别返回 null，由调用方回退到另一通道（b513）。
 * 注意：合法 JSON 但非对象（null/数组/数字/字符串）以及字段类型错误的占位对象
 * 都按损坏处理，不能当成"未决策"覆盖掉另一条仍然有效的存储腿。
 */
function parseConsentRaw(raw: string): ConsentState | null {
  if (!raw) return null
  // 兼容旧值：历史只存裸字符串 'accepted' / 'rejected'
  if (raw === 'accepted' || raw === 'rejected') {
    return { ...defaultState(), decision: raw, decidedAt: 0 }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>
  const hasDecision = obj.decision === 'accepted' || obj.decision === 'rejected' || obj.decision === null
  const hasCategories = typeof obj.categories === 'object' && obj.categories !== null && !Array.isArray(obj.categories)
  const hasDecidedAt = typeof obj.decidedAt === 'number' && Number.isFinite(obj.decidedAt)
  if ('decision' in obj && !hasDecision) return null
  if ('categories' in obj && !hasCategories) return null
  if ('decidedAt' in obj && !hasDecidedAt) return null
  if (!hasDecision && !hasCategories && !hasDecidedAt) return null

  const out = defaultState()
  if (obj.decision === 'accepted' || obj.decision === 'rejected') out.decision = obj.decision
  if (hasCategories) {
    const cats = obj.categories as Record<string, unknown>
    for (const c of DECIDABLE_CATEGORIES) {
      const v = cats[c.key]
      // 只接受布尔；缺项回落默认（**默认关闭**，不得因缺项变开）
      out.categories[c.key] = typeof v === 'boolean' ? v : c.defaultOn
    }
  }
  if (hasDecidedAt) out.decidedAt = obj.decidedAt as number
  return out
}

function readCookieRaw(): string | null {
  try {
    const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + CONSENT_KEY + '=([^;]*)'))
    return m ? decodeURIComponent(m[1]) : null
  } catch {
    return null
  }
}

/** 从存储读取（localStorage 优先，cookie 兜底——部分国产浏览器会清 localStorage） */
export function readConsentState(): ConsentState {
  const base = defaultState()
  // 统一走 webStorage 通道（b448）：裸 localStorage 访问被 webStorage.guard 判红——
  // 该守卫存在的理由正是"存储可能抛（隐私模式/配额满）"，绕过它就等于放弃那层降级。
  const localState = parseConsentRaw(getItem(CONSENT_KEY) ?? '')
  if (localState) return localState
  // 本地键存在但内容损坏时仍要尝试 cookie，不能把用户已做出的有效决定丢回未决策（b513）
  const cookieState = parseConsentRaw(readCookieRaw() ?? '')
  if (cookieState) return cookieState
  return base
}

/**
 * 校验目标 cookie 是否真的出现在 `document.cookie` 中。
 *
 * 设置 `document.cookie` 在禁用存储、第三方上下文或配额受限时可能**静默忽略**
 * 而不抛错；只靠赋值不抛错就判成功会形成假成功（用户以为选择已记住，下次又弹）。
 */
function hasCookieValue(encoded: string, rawPayload: string): boolean {
  try {
    const prefix = `${CONSENT_KEY}=`
    for (const part of (document.cookie || '').split(';')) {
      const trimmed = part.trim()
      if (!trimmed.startsWith(prefix)) continue
      const value = trimmed.slice(prefix.length)
      if (value === encoded || value === rawPayload) return true
      try {
        if (decodeURIComponent(value) === rawPayload) return true
      } catch {
        /* 非法编码值不匹配 */
      }
    }
  } catch {
    /* 读取 cookie 抛错按未写入处理 */
  }
  return false
}

/** 写入（localStorage + cookie 双写；任一通道真正落盘即视为成功） */
export function writeConsentState(state: ConsentState): boolean {
  const payload = JSON.stringify(state)
  const encoded = encodeURIComponent(payload)
  // 写返回是否真的落进去；cookie 腿是独立的第二通道（部分国产浏览器清 localStorage）
  let ok = setItem(CONSENT_KEY, payload)
  try {
    document.cookie = `${CONSENT_KEY}=${encoded}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`
    if (hasCookieValue(encoded, payload)) ok = true
  } catch {
    /* ignore */
  }
  return ok
}

/** 清空决策（"撤回同意"用：回到未决策态，下次进站会重新征询） */
export function clearConsentState(): void {
  removeItem(CONSENT_KEY)
  try {
    document.cookie = `${CONSENT_KEY}=; path=/; max-age=0; SameSite=Lax`
  } catch {
    /* ignore */
  }
}

/**
 * **是否需要向用户征询**。
 *
 * 判据只有一条：存在"可决策分类"且尚未决策。
 * - `DECIDABLE_CATEGORIES` 为空 ⇒ 恒 false（当前系统状态：不弹窗）；
 * - 用户已决策（accepted/rejected）⇒ false（不再打扰，可在隐私设置里改）。
 */
export function needsConsentPrompt(state: ConsentState = readConsentState()): boolean {
  if (DECIDABLE_CATEGORIES.length === 0) return false
  return state.decision === null
}

/** 某个分类当前是否生效（必要项恒 true；非必要项取决策值，未决策取默认） */
export function isCategoryEnabled(category: ConsentCategory, state: ConsentState = readConsentState()): boolean {
  if (category === 'necessary') return true
  const def = DECIDABLE_CATEGORIES.find((c) => c.key === category)
  if (!def) return false
  return state.categories[category] ?? def.defaultOn
}

/**
 * 以"仅必要"落盘。
 *
 * 用于两个场合：① 用户点"仅必要"；② 弹窗超时静默关闭。
 * 第 ② 条是本方案的核心决策——**用户的沉默 = 保持最低权限**，而不是"下次再问一遍"。
 * 之后用户可在隐私设置里主动提升到更高权限。
 */
export function rejectAllOptional(): ConsentState {
  const state: ConsentState = { decision: 'rejected', categories: {}, decidedAt: Date.now() }
  for (const c of DECIDABLE_CATEGORIES) state.categories[c.key] = false
  writeConsentState(state)
  return state
}

/** 以"全部允许"落盘 */
export function acceptAll(): ConsentState {
  const state: ConsentState = { decision: 'accepted', categories: {}, decidedAt: Date.now() }
  for (const c of DECIDABLE_CATEGORIES) state.categories[c.key] = true
  writeConsentState(state)
  return state
}

/** 逐项保存（隐私设置面板用） */
export function saveCategories(categories: Record<string, boolean>): ConsentState {
  const state = defaultState()
  state.decision = 'accepted'
  state.decidedAt = Date.now()
  for (const c of DECIDABLE_CATEGORIES) {
    // 强制约束：非必要分类的默认关闭不得被"缺项"绕过
    state.categories[c.key] = typeof categories[c.key] === 'boolean' ? categories[c.key] : c.defaultOn
  }
  // 所有可决策项都关 ⇒ 语义等价"仅必要"，落 rejected（便于隐私面板区分展示）
  const anyOn = DECIDABLE_CATEGORIES.some((c) => state.categories[c.key])
  state.decision = anyOn ? 'accepted' : 'rejected'
  writeConsentState(state)
  return state
}
