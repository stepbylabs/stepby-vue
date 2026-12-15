import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { errorHub } from '@/utils/errorHub'
import { __resetPersistPromptForTest } from '@/utils/persistResult'
import { useSearchPersistence } from './useSearchPersistence'

const HOUR = 60 * 60 * 1000

/** 配额满的真实形状：`setItem` 抛，通道吞掉后 `cache.local.setJSON` 返回 false（不抛，㉓） */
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

const REAL_LOCAL = window.localStorage

describe('composables/useSearchPersistence', () => {
  beforeEach(() => {
    localStorage.clear()
    __resetPersistPromptForTest()
    errorHub.clear()
    // 提示一律经 errorHub 单通道；这里注入空实现，避免把真实 DOM 弹窗带进用例
    errorHub.setToastHandler(() => {})
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    errorHub.setToastHandler(null)
    errorHub.clear()
    Object.defineProperty(window, 'localStorage', { value: REAL_LOCAL, configurable: true, writable: true })
  })

  it('returns null savedQuery when nothing is stored', () => {
    const { savedQuery } = useSearchPersistence('user-list')
    expect(savedQuery.value).toBeNull()
  })

  it('restores valid, unexpired data on setup', () => {
    localStorage.setItem(
      'search-persist:user-list',
      JSON.stringify({ data: { userName: 'admin', status: '0' }, timestamp: Date.now() - HOUR })
    )
    const { savedQuery } = useSearchPersistence('user-list')
    expect(savedQuery.value).toEqual({ userName: 'admin', status: '0' })
  })

  it('加载时丢弃原型键并保留合法嵌套参数（存储是用户可改输入面）', () => {
    const evil = JSON.parse(
      '{"__proto__":{"polluted":true},"userName":"admin","params":{"__proto__":{"x":1},"beginTime":"2026-01-01"}}'
    )
    localStorage.setItem('search-persist:proto-load', JSON.stringify({ data: evil, timestamp: Date.now() - HOUR }))
    const { savedQuery } = useSearchPersistence('proto-load')
    expect(savedQuery.value).toEqual({ userName: 'admin', params: { beginTime: '2026-01-01' } })
    expect(Object.getPrototypeOf(savedQuery.value)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('保存时同样丢弃原型键，内存镜像与落盘数据保持一致', () => {
    const { savedQuery, saveQuery } = useSearchPersistence('proto-save')
    const evil = JSON.parse('{"__proto__":{"polluted":true},"kw":"ok"}') as Record<string, unknown>
    expect(saveQuery(evil)).toBe(true)
    expect(savedQuery.value).toEqual({ kw: 'ok' })
    const raw = JSON.parse(localStorage.getItem('search-persist:proto-save')!)
    expect(Object.prototype.hasOwnProperty.call(raw.data, '__proto__')).toBe(false)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('updateQueryField 拒绝危险字段名，既不改内存也不落盘', () => {
    const { savedQuery, saveQuery, updateQueryField } = useSearchPersistence('proto-field')
    expect(saveQuery({ kw: 'ok' })).toBe(true)
    expect(updateQueryField('__proto__', { polluted: true })).toBe(false)
    expect(savedQuery.value).toEqual({ kw: 'ok' })
    expect(JSON.parse(localStorage.getItem('search-persist:proto-field')!).data).toEqual({ kw: 'ok' })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('clears and returns null when the entry has expired', () => {
    localStorage.setItem(
      'search-persist:expired',
      JSON.stringify({ data: { a: 1 }, timestamp: Date.now() - 25 * HOUR })
    )
    const { savedQuery } = useSearchPersistence('expired')
    expect(savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:expired')).toBeNull()
  })

  it('honours a custom expireHours window', () => {
    localStorage.setItem('search-persist:short', JSON.stringify({ data: { a: 1 }, timestamp: Date.now() - 3 * HOUR }))
    const { savedQuery } = useSearchPersistence('short', 2)
    expect(savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:short')).toBeNull()
  })

  it('returns null for corrupted (non-JSON) data', () => {
    localStorage.setItem('search-persist:bad', '{ this is not json')
    const { savedQuery } = useSearchPersistence('bad')
    expect(savedQuery.value).toBeNull()
  })

  it('returns null when the payload is a non-object (number)', () => {
    localStorage.setItem('search-persist:num', JSON.stringify(42))
    const { savedQuery } = useSearchPersistence('num')
    expect(savedQuery.value).toBeNull()
  })

  it('payload.data 不是对象时按脏数据清掉，不把字符串/数组铺进查询条件（b502）', () => {
    localStorage.setItem('search-persist:bad-data', JSON.stringify({ data: 'admin', timestamp: Date.now() }))
    const { savedQuery } = useSearchPersistence('bad-data')
    expect(savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:bad-data')).toBeNull()
  })

  it('timestamp 非法（缺失/NaN 字符串/0）时清掉，不能退化成永不过期（b502）', () => {
    localStorage.setItem('search-persist:bad-ts', JSON.stringify({ data: { a: 1 }, timestamp: 'NaN' }))
    expect(useSearchPersistence('bad-ts').savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:bad-ts')).toBeNull()
    localStorage.setItem('search-persist:zero-ts', JSON.stringify({ data: { a: 1 }, timestamp: 0 }))
    expect(useSearchPersistence('zero-ts').savedQuery.value).toBeNull()
  })

  it('远期未来时间戳按脏数据清掉，避免 elapsed 恒负导致永不过期（b502）', () => {
    localStorage.setItem(
      'search-persist:future-ts',
      JSON.stringify({ data: { a: 1 }, timestamp: Date.now() + 24 * HOUR })
    )
    expect(useSearchPersistence('future-ts').savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:future-ts')).toBeNull()
  })

  it('persists data + timestamp and updates savedQuery on saveQuery', () => {
    const { savedQuery, saveQuery } = useSearchPersistence('list')
    saveQuery({ kw: 'abc' })
    expect(savedQuery.value).toEqual({ kw: 'abc' })
    const raw = JSON.parse(localStorage.getItem('search-persist:list')!)
    expect(raw.data).toEqual({ kw: 'abc' })
    expect(typeof raw.timestamp).toBe('number')
  })

  it('saveQuery 成功后外部对象继续变化，不得污染内存镜像（b502）', () => {
    const { savedQuery, saveQuery } = useSearchPersistence('snapshot')
    const input = { kw: 'abc' }
    expect(saveQuery(input)).toBe(true)
    input.kw = 'mutated-after-save'
    expect(savedQuery.value).toEqual({ kw: 'abc' })
  })

  it('removes the entry and resets savedQuery on clearQuery', () => {
    const { saveQuery, clearQuery, savedQuery } = useSearchPersistence('list')
    saveQuery({ a: 1 })
    clearQuery()
    expect(savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:list')).toBeNull()
  })

  it('merges a single field with existing data via updateQueryField', () => {
    const { saveQuery, updateQueryField, savedQuery } = useSearchPersistence('list')
    saveQuery({ page: 1 })
    updateQueryField('size', 20)
    expect(savedQuery.value).toEqual({ page: 1, size: 20 })
    // persisted too
    const raw = JSON.parse(localStorage.getItem('search-persist:list')!)
    expect(raw.data).toEqual({ page: 1, size: 20 })
  })

  it('creates fresh data when updateQueryField is called with no baseline', () => {
    const { updateQueryField, savedQuery } = useSearchPersistence('fresh')
    updateQueryField('only', 'x')
    expect(savedQuery.value).toEqual({ only: 'x' })
  })

  it('写失败（配额满）：不抛、返回 false、savedQuery 不被推进，且失败可见（b126 ⑤）', () => {
    const { savedQuery, saveQuery } = useSearchPersistence('fail')
    makeLocalWriteThrow()
    expect(() => saveQuery({ a: 1 })).not.toThrow()
    expect(saveQuery({ a: 1 })).toBe(false)
    // 关键：界面不得在没落盘时声称"筛选已保存"
    expect(savedQuery.value).toBeNull()
    // 可见出口存在即可（措辞由 `utils/persistResult` 与语言包锁定，用例不跟语言漂移较劲）
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].level).toBe('warning')
    expect(localStorage.getItem('search-persist:fail')).toBeNull()
  })

  it('updateQueryField 写失败时不得先把字段塞进内存镜像（b502）', () => {
    const { savedQuery, saveQuery, updateQueryField } = useSearchPersistence('update-fail')
    expect(saveQuery({ page: 1 })).toBe(true)
    makeLocalWriteThrow()

    expect(updateQueryField('size', 20)).toBe(false)
    // 旧实现 `current = savedQuery.value` 是同一引用：字段先被写进内存，再因落盘失败返回 false
    expect(savedQuery.value).toEqual({ page: 1 })
    expect(JSON.parse(localStorage.getItem('search-persist:update-fail')!).data).toEqual({ page: 1 })
  })

  it('写失败只说一次：同一键连续保存不产生第二句（防 Toast 风暴）', () => {
    const { saveQuery } = useSearchPersistence('storm')
    makeLocalWriteThrow()
    saveQuery({ a: 1 })
    saveQuery({ a: 2 })
    saveQuery({ a: 3 })
    // `count` 必须停在 1：errorHub 自己也会合并同文案（计数+1），只看条数抓不到"说了三遍"
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].count).toBe(1)
  })

  it('写成功必须照旧：返回 true、savedQuery 推进、不落第二句提示', () => {
    const { savedQuery, saveQuery } = useSearchPersistence('ok-path')
    expect(saveQuery({ a: 1 })).toBe(true)
    expect(savedQuery.value).toEqual({ a: 1 })
    expect(JSON.parse(localStorage.getItem('search-persist:ok-path')!).data).toEqual({ a: 1 })
    expect(errorHub.issues).toEqual([])
  })

  it('removes the entry and resets savedQuery on clearQuery', () => {
    const { saveQuery, clearQuery, savedQuery } = useSearchPersistence('list')
    saveQuery({ a: 1 })
    clearQuery()
    expect(savedQuery.value).toBeNull()
    expect(localStorage.getItem('search-persist:list')).toBeNull()
  })

  it('存储坏掉时 clearQuery 也不抛（remove 是幂等降级）', () => {
    const { saveQuery, clearQuery } = useSearchPersistence('list')
    saveQuery({ a: 1 })
    makeLocalWriteThrow()
    expect(() => clearQuery()).not.toThrow()
  })

  it('loadQuery can be called directly to re-read storage', () => {
    const { saveQuery, loadQuery } = useSearchPersistence('list')
    saveQuery({ z: 9 })
    expect(loadQuery()).toEqual({ z: 9 })
  })
})
