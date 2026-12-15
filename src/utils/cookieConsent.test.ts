/**
 * `utils/cookieConsent` 单测（b448）。
 *
 * 立的案：用户报"每次登录前都弹 Cookie"。根因是超时静默关闭**不写状态**，
 * 不点按钮就下次重弹。本测试锁四件事：
 *
 * 1. 无"可决策分类"时**不征询**（当前系统状态：必要项无需同意 ⇒ 不弹窗）；
 * 2. 沉默（超时）等价于"仅必要"并**落盘**，下次不再问；
 * 3. 非必要分类**默认关闭**（opt-in），缺项不得被当成开；
 * 4. 旧版裸字符串（`'accepted'` / `'rejected'`）能正确迁移，不把老用户当成未决策。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface FakeStorage {
  map: Map<string, string>
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

function makeStorage(): FakeStorage {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k)
  }
}

let store: FakeStorage
let cookieJar: Map<string, string>

beforeEach(() => {
  store = makeStorage()
  cookieJar = new Map()
  vi.stubGlobal('window', { localStorage: store })
  vi.stubGlobal('document', {
    get cookie() {
      return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
    },
    set cookie(v: string) {
      const [pair] = v.split(';')
      const [k, val] = pair.split('=')
      if (!k) return
      if (!val || v.includes('max-age=0')) cookieJar.delete(k.trim())
      else cookieJar.set(k.trim(), val)
    }
  })
  vi.resetModules()
})

async function load() {
  return import('@/utils/cookieConsent')
}

describe('cookieConsent：不打扰是默认态', () => {
  it('无可决策分类时永不征询（必要项无需同意）', async () => {
    const m = await load()
    expect(m.DECIDABLE_CATEGORIES).toHaveLength(0)
    expect(m.needsConsentPrompt()).toBe(false)
  })

  it('必要类恒开，且不接受关闭', async () => {
    const m = await load()
    expect(m.isCategoryEnabled('necessary')).toBe(true)
  })

  it('未登记的非必要分类视为关闭（fail-safe）', async () => {
    const m = await load()
    expect(m.isCategoryEnabled('analytics')).toBe(false)
  })
})

describe('cookieConsent：沉默 = 保持最低权限（核心修复）', () => {
  it('rejectAllOptional 落盘后不再征询', async () => {
    const m = await load()
    m.rejectAllOptional()
    const st = m.readConsentState()
    expect(st.decision).toBe('rejected')
    expect(st.decidedAt).toBeGreaterThan(0)
    expect(m.needsConsentPrompt(st)).toBe(false)
  })

  it('拒绝是持久化的（localStorage 与 cookie 双写）', async () => {
    const m = await load()
    m.rejectAllOptional()
    expect(store.map.has('stepby_cookie_consent')).toBe(true)
    expect(cookieJar.has('stepby_cookie_consent')).toBe(true)
  })

  it('localStorage 被清时 cookie 腿仍能恢复决策（国产浏览器场景）', async () => {
    const m = await load()
    m.rejectAllOptional()
    store.map.clear() // 模拟被浏览器清理
    expect(m.readConsentState().decision).toBe('rejected')
  })

  it('localStorage 写失败但 cookie 真正落盘时返回 true，且可从 cookie 读回', async () => {
    store.setItem = () => {
      throw new Error('quota')
    }
    const m = await load()
    const state = { decision: 'rejected' as const, categories: {}, decidedAt: Date.now() }
    expect(m.writeConsentState(state)).toBe(true)
    expect(store.map.size).toBe(0)
    expect(m.readConsentState().decision).toBe('rejected')
  })

  it('两条通道都未真正落盘时返回 false（cookie 静默忽略不得假成功）', async () => {
    store.setItem = () => {
      throw new Error('quota')
    }
    vi.stubGlobal('document', {
      get cookie() {
        return ''
      },
      set cookie(_v: string) {
        /* 模拟浏览器静默忽略 cookie 写入（不抛错但值不存在） */
      }
    })
    const m = await load()
    const state = { decision: 'accepted' as const, categories: {}, decidedAt: Date.now() }
    expect(m.writeConsentState(state)).toBe(false)
  })

  it('撤回同意后回到未决策态（可重新征询）', async () => {
    const m = await load()
    m.rejectAllOptional()
    m.clearConsentState()
    expect(m.readConsentState().decision).toBeNull()
  })
})

describe('cookieConsent：非必要默认关闭', () => {
  it('acceptAll 只在显式调用时打开', async () => {
    const m = await load()
    expect(m.readConsentState().decision).toBeNull()
    const st = m.acceptAll()
    expect(st.decision).toBe('accepted')
  })

  it('saveCategories 缺项回落默认（关闭），不得因缺项变开', async () => {
    const m = await load()
    // 当前无分类 ⇒ 空对象保存后语义为"仅必要"
    const st = m.saveCategories({})
    expect(st.decision).toBe('rejected')
  })
})

describe('cookieConsent：旧值兼容', () => {
  it('裸字符串 rejected 视为已决策', async () => {
    store.map.set('stepby_cookie_consent', 'rejected')
    const m = await load()
    expect(m.readConsentState().decision).toBe('rejected')
    expect(m.needsConsentPrompt()).toBe(false)
  })

  it('裸字符串 accepted 视为已决策', async () => {
    store.map.set('stepby_cookie_consent', 'accepted')
    const m = await load()
    expect(m.readConsentState().decision).toBe('accepted')
  })

  it('脏数据不抛，回落未决策', async () => {
    store.map.set('stepby_cookie_consent', '{not json')
    const m = await load()
    expect(m.readConsentState().decision).toBeNull()
  })

  it('localStorage 损坏但 cookie 仍有效时，读取 cookie 的有效决策（b513）', async () => {
    const m = await load()
    m.rejectAllOptional()
    // 本地键被写坏的各种形态：截断 JSON、合法但非对象、空数组、字段类型错误
    for (const corrupt of [
      '{not json',
      'null',
      '[]',
      '"accepted"',
      '123',
      '{"decision":"maybe","decidedAt":0}',
      '{}'
    ]) {
      store.map.set('stepby_cookie_consent', corrupt)
      expect(m.readConsentState().decision, `corrupt=${corrupt}`).toBe('rejected')
    }
  })

  it('本地与 cookie 都损坏时安全回落未决策（不抛）', async () => {
    store.map.set('stepby_cookie_consent', '{bad-local')
    cookieJar.set('stepby_cookie_consent', '{bad-cookie')
    const m = await load()
    expect(m.readConsentState().decision).toBeNull()
  })

  it('本地是字段齐全的合法未决策状态时，优先于旧 cookie（本地新状态不回退）', async () => {
    store.map.set('stepby_cookie_consent', JSON.stringify({ decision: null, categories: {}, decidedAt: 0 }))
    cookieJar.set('stepby_cookie_consent', 'accepted')
    const m = await load()
    expect(m.readConsentState().decision).toBeNull()
  })
})
