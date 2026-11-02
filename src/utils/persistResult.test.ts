/**
 * `utils/persistResult` 单测（b126 ⑤ 的唯一出口）。
 *
 * 钉住四件事：
 * 1. 失败文案只有一个出处（纯函数，可反复取用且不产生副作用）；
 * 2. 同一个存储键在会话内只提示一次（不同键各说一次）；
 * 3. `commitIfPersisted` 的"先写后改内存"：写失败时内存一格都不动；
 * 4. 读侧只在存储**确实不可用**时才说"读不出"，"没存过"不得被说成失败（㊷①）。
 *
 * 提示一律经 `errorHub` 单通道，所以断言读它的注入点（与 `plugins/modal.test.ts` 同纪律），
 * 不去 DOM 里数 `.el-message`——那会把聚合窗口的计时器算进用例结果。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { errorHub } from '@/utils/errorHub'

const hoisted = vi.hoisted(() => ({
  t: vi.fn((key: string, params?: Record<string, unknown>) => `${key}|${params ? JSON.stringify(params) : ''}`)
}))

vi.mock('@/i18n', () => ({ default: { global: { t: hoisted.t } } }))

import cache from '@/plugins/cache'
import {
  __persistTargetPatternsForGuard,
  __resetPersistPromptForTest,
  commitIfPersisted,
  notifyOnce,
  persistFailureMessage,
  persistReadFailureMessage,
  persistTargetLabel,
  reportPersistUnavailable,
  reportPersistWrite
} from './persistResult'

/** 捕获 errorHub 的弹窗（返回本轮说过的话） */
function captureToasts(): string[] {
  const said: string[] = []
  errorHub.setToastHandler((_level, _source, _count, message) => {
    said.push(message)
  })
  return said
}

/** 让 local 存储"读得到句柄但写不进"（配额满的真实形状：不抛，返回 false） */
function makeLocalWriteThrow(): void {
  const real = window.localStorage
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      }
    },
    configurable: true,
    writable: true
  })
}

/** 让 local 存储整个拿不到句柄（Safari 隐私模式：读属性就抛） */
function makeLocalUnavailable(): void {
  Object.defineProperty(window, 'localStorage', {
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
    configurable: true
  })
}

const REAL_LOCAL = window.localStorage
const REAL_SESSION = window.sessionStorage

describe('utils/persistResult', () => {
  beforeEach(() => {
    __resetPersistPromptForTest()
    errorHub.clear()
    hoisted.t.mockClear()
  })

  afterEach(() => {
    errorHub.setToastHandler(null)
    errorHub.clear()
    // 故障注入过的 window 必须还原，否则计时器/存储状态会跨文件计费（㉺(c)）
    Object.defineProperty(window, 'localStorage', { value: REAL_LOCAL, configurable: true, writable: true })
    Object.defineProperty(window, 'sessionStorage', { value: REAL_SESSION, configurable: true, writable: true })
  })

  describe('纯函数：写失败 → 那一句', () => {
    it('登记过的键说得出"是什么没保存"', () => {
      const labels = __persistTargetPatternsForGuard()
      expect(labels.length).toBeGreaterThanOrEqual(5)
      for (const entry of labels) {
        expect(persistFailureMessage(entry.source)).toContain(`persist.writeFailed|{"target":"${entry.labelKey}`)
      }
    })

    it('未登记的键走通用说法，绝不借用别的键的名字', () => {
      expect(persistFailureMessage('some-unknown-key')).toContain('persist.targets.generic')
      expect(persistTargetLabel('some-unknown-key')).toBe('persist.targets.generic|')
    })

    it('纯函数：重复取用同一句话，且本身不产生任何提示', () => {
      const said = captureToasts()
      expect(persistFailureMessage('tags-view-visited')).toBe(persistFailureMessage('tags-view-visited'))
      expect(persistReadFailureMessage('tags-view-visited')).toContain('persist.readFailed')
      expect(said).toEqual([])
    })

    it('空键名不得抛（调用点可能传进 undefined 的 storageKey）', () => {
      expect(() => persistFailureMessage('')).not.toThrow()
      expect(persistFailureMessage('')).toContain('persist.targets.generic')
    })
  })

  describe('reportPersistWrite：结局消费与同键去重', () => {
    it('写成功：照旧通过，一句都不说', () => {
      const said = captureToasts()
      expect(reportPersistWrite('dashboard-layout', true)).toBe('ok')
      expect(said).toEqual([])
      expect(errorHub.issues).toEqual([])
    })

    it('写失败：必须可见（弹窗 + 问题监控都记上）', () => {
      const said = captureToasts()
      expect(reportPersistWrite('dashboard-layout', false)).toBe('failed')
      // 弹窗由 errorHub 的聚合窗口延迟发出（用例里不靠计时器判定），同步可查的是监控记录
      expect(said).toEqual([])
      expect(errorHub.issues).toHaveLength(1)
      expect(errorHub.issues[0].message).toContain('persist.writeFailed')
      expect(errorHub.issues[0].level).toBe('warning')
    })

    it('同一个键在会话内只说一次（防 Toast 风暴）', () => {
      captureToasts()
      expect(reportPersistWrite('tags-view-visited', false)).toBe('failed')
      expect(reportPersistWrite('tags-view-visited', false)).toBe('failed')
      expect(reportPersistWrite('tags-view-visited', false)).toBe('failed')
      // errorHub 自身也会合并同文案并累加计数：只看条数抓不到"说了三遍"，必须看 count
      expect(errorHub.issues).toHaveLength(1)
      expect(errorHub.issues[0].count).toBe(1)
    })

    it('不同的键各说一次：坏的是两件事就要说两遍', () => {
      captureToasts()
      expect(reportPersistWrite('dashboard-layout', false)).toBe('failed')
      expect(reportPersistWrite('announcement-banner-dismissed', false)).toBe('failed')
      expect(errorHub.issues).toHaveLength(2)
    })

    it('写成功之后再写失败仍会说（成功不占用去重额度）', () => {
      captureToasts()
      expect(reportPersistWrite('search-persist:user-list', true)).toBe('ok')
      expect(reportPersistWrite('search-persist:user-list', false)).toBe('failed')
      expect(errorHub.issues).toHaveLength(1)
    })
  })

  describe('commitIfPersisted：先写后改内存', () => {
    it('写失败 ⇒ 内存一格都不动，并且话说出口', () => {
      captureToasts()
      let commits = 0
      const outcome = commitIfPersisted('search-persist:list', false, () => {
        commits += 1
      })
      expect(outcome).toBe('failed')
      expect(commits).toBe(0)
      expect(errorHub.issues).toHaveLength(1)
    })

    it('写成功 ⇒ 内存照常推进，且不说任何话', () => {
      captureToasts()
      let commits = 0
      const outcome = commitIfPersisted('search-persist:list', true, () => {
        commits += 1
      })
      expect(outcome).toBe('ok')
      expect(commits).toBe(1)
      expect(errorHub.issues).toEqual([])
    })
  })

  describe('reportPersistUnavailable：失败与没有必须可分', () => {
    it('存储可用 ⇒ 读不到只是"没存过"，不得提示', () => {
      captureToasts()
      expect(reportPersistUnavailable('user-columns')).toBe('ok')
      expect(errorHub.issues).toEqual([])
    })

    it('存储不可用 ⇒ 说明"读不出上次保存的值"，且只说一次', () => {
      captureToasts()
      makeLocalUnavailable()
      expect(reportPersistUnavailable('user-columns')).toBe('failed')
      expect(reportPersistUnavailable('user-columns')).toBe('failed')
      expect(errorHub.issues).toHaveLength(1)
      expect(errorHub.issues[0].message).toContain('persist.readFailed')
    })

    it('写路径在配额满时的形状是 false 而不是抛——测试夹具必须与生产一致（㉓）', () => {
      captureToasts()
      makeLocalWriteThrow()
      // 走真实通道：cache.local → webStorage → 返回 false（不抛）
      expect(cache.local.setJSON('persist-probe', { a: 1 })).toBe(false)
      expect(reportPersistWrite('persist-probe', cache.local.setJSON('persist-probe', { a: 1 }))).toBe('failed')
      expect(errorHub.issues).toHaveLength(1)
    })
  })

  describe('notifyOnce：提示的唯一去重出口', () => {
    it('同一信号键只说一次，不同键各说一次', () => {
      captureToasts()
      expect(notifyOnce('desktop', 'A')).toBe(true)
      expect(notifyOnce('desktop', 'B')).toBe(false)
      expect(notifyOnce('other', 'C')).toBe(true)
      // errorHub 的会话列表是"最新在前"（unshift），所以顺序是 C、A
      expect(errorHub.issues.map((i) => i.message)).toEqual(['C', 'A'])
    })

    it('空信号键不说任何话（防止把"没登记"读成"已经说过"）', () => {
      captureToasts()
      expect(notifyOnce('', 'A')).toBe(false)
      expect(errorHub.issues).toEqual([])
    })

    it('__resetPersistPromptForTest 清掉去重状态（仅测试用）', () => {
      captureToasts()
      expect(notifyOnce('k', 'A')).toBe(true)
      __resetPersistPromptForTest()
      expect(notifyOnce('k', 'A')).toBe(true)
    })
  })
})
