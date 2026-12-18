// 第三方登录前端辅助工具
import { getItem, removeItem, setItem } from '@/utils/webStorage'

/** sessionStorage 中待绑定第三方身份的 key（授权回调返回 handoff 时归档，密码登录成功后消费） */
const PENDING_HANDOFF_KEY = 'oauth_pending_handoff'

/**
 * 待绑定 handoff 的最长保留时长（10 分钟）。
 *
 * 第三方授权回调后若未立即用账号密码登录，handoff 留在 sessionStorage 里意味着
 * 一个可改变账号绑定关系的一次性凭据长期可被下一次登录消费；超过窗口直接作废，
 * 让用户重新发起授权（重新发起成本低，留存无限期凭据的风险不可接受）。
 */
export const PENDING_HANDOFF_TTL_MS = 10 * 60 * 1000

interface StoredPendingHandoff {
  handoff: string
  savedAt: number
}

function parseStored(raw: string): StoredPendingHandoff | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredPendingHandoff> | null
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.handoff !== 'string' || parsed.handoff.length === 0) return null
    if (typeof parsed.savedAt !== 'number' || !Number.isFinite(parsed.savedAt)) return null
    return { handoff: parsed.handoff, savedAt: parsed.savedAt }
  } catch {
    // 旧版本直接存裸 handoff（无时间戳），无法判断年龄；按失效处理而不是无限期接受
    return null
  }
}

/**
 * 读取并清除待绑定的第三方 handoff（一次性）。
 *
 * 流程：第三方回调 /oauth-login?handoff=xxx → 归档到会话存储；
 * 用户随后用账号密码登录成功（login.vue）→ 经用户确认后调用本函数取出 handoff → bindOauth。
 */
export function takePendingHandoff(now = Date.now()): string | null {
  const raw = getItem(PENDING_HANDOFF_KEY, 'session')
  if (!raw) return null
  // b511：handoff 是一次性凭据，只有**确认删除成功**才交出。存储层删除抛错或被策略
  // 静默忽略时若照旧返回，值会留在 sessionStorage 里被下一次登录再次消费（重复绑定），
  // 且调用方无从知道"这一次其实没有完成一次性消费"。删除后再读一次防止静默忽略。
  if (!removeItem(PENDING_HANDOFF_KEY, 'session')) return null
  if (getItem(PENDING_HANDOFF_KEY, 'session') !== null) return null
  const parsed = parseStored(raw)
  if (!parsed) return null
  const age = now - parsed.savedAt
  // savedAt 晚于当前时间（系统时钟回拨）无法判断窗口，同样拒绝；避免把 stale 凭据当新的用
  if (age < 0 || age > PENDING_HANDOFF_TTL_MS) return null
  return parsed.handoff
}

/**
 * 归档 handoff，返回**是否真的存下来了**。
 *
 * 返回值必须被消费（b89 项 8）：隐私模式 / 站点数据被禁时写入是静默失败的，
 * 而调用方原先照样显示"请用账号密码登录后绑定"——用户照做之后绑定无声丢失，
 * 这是"承诺了一个不会发生的结果"。存不下时调用方必须换一句诚实的文案。
 * 刻意**不**把 handoff 回落到 URL：那等于把一个一次性凭据长期留在地址栏、
 * 浏览历史与 Referer 里。
 */
export function stashPendingHandoff(handoff: string, now = Date.now()): boolean {
  if (!handoff) return false
  const payload: StoredPendingHandoff = { handoff, savedAt: now }
  return setItem(PENDING_HANDOFF_KEY, JSON.stringify(payload), 'session')
}

/** 会话边界丢弃待绑定 handoff（登出 / 会话结束），避免残留到下一个账号 */
export function clearPendingHandoff(): void {
  removeItem(PENDING_HANDOFF_KEY, 'session')
}
