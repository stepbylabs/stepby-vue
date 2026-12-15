import { describe, it, expect } from 'vitest'
import {
  sanitizeUserPrefs,
  resolveTableColumns,
  USER_PREFS_KEYS,
  DEFAULT_USER_PREFS,
  type UserPrefs
} from '@/utils/userPrefs'

describe('sanitizeUserPrefs', () => {
  it('非对象（原始类型）应返回空对象', () => {
    expect(sanitizeUserPrefs(42)).toEqual({})
    expect(sanitizeUserPrefs('string')).toEqual({})
    expect(sanitizeUserPrefs(true)).toEqual({})
    expect(sanitizeUserPrefs(undefined)).toEqual({})
  })

  it('null 应返回空对象', () => {
    expect(sanitizeUserPrefs(null)).toEqual({})
  })

  it('仅含已知键且类型正确的对象应原样返回这些键', () => {
    const input = {
      autoRefreshInterval: 30,
      followSystemDark: true,
      tableDensity: 'compact' as const,
      customHotkeys: { search: 'ctrl_k' },
      watermarkEnabled: true,
      sessionTimeout: 15,
      tableColumns: { 'system:user': ['userName'] },
      // b391-1：列宽偏好与列显隐同族同面（白名单第 9 键）
      tableColumnWidths: { '/system/user': { userName: 180 } },
      mobileTableCards: true
    }
    const result = sanitizeUserPrefs(input)
    expect(result).toEqual(input)
    // 返回结果键集合应等于 USER_PREFS_KEYS
    expect(Object.keys(result).sort()).toEqual([...USER_PREFS_KEYS].sort())
  })

  it('D8: mobileTableCards 默认为 false（默认安全=横滚策略），只接受真实布尔', () => {
    expect(DEFAULT_USER_PREFS.mobileTableCards).toBe(false)
    expect(sanitizeUserPrefs({ mobileTableCards: true }).mobileTableCards).toBe(true)
    expect(sanitizeUserPrefs({ mobileTableCards: false }).mobileTableCards).toBe(false)
    expect(sanitizeUserPrefs({ mobileTableCards: 'true' }).mobileTableCards).toBeUndefined()
    expect(sanitizeUserPrefs({ mobileTableCards: 1 }).mobileTableCards).toBeUndefined()
  })

  it('白名单内字段类型不符时丢弃该字段，不得把脏值送进运行时', () => {
    const result = sanitizeUserPrefs({
      autoRefreshInterval: '30',
      followSystemDark: 'false',
      tableDensity: 'wide',
      customHotkeys: [],
      watermarkEnabled: 1,
      sessionTimeout: Number.NaN,
      tableColumns: { '/system/user': 'userName' },
      tableColumnWidths: { '/system/user': { userName: 'wide' } },
      mobileTableCards: 'true'
    })
    expect(result).toEqual({})
  })

  it('数值字段只收有限数值，并钳到界面值域', () => {
    expect(sanitizeUserPrefs({ autoRefreshInterval: -10 }).autoRefreshInterval).toBe(0)
    expect(sanitizeUserPrefs({ autoRefreshInterval: 9999 }).autoRefreshInterval).toBe(600)
    expect(sanitizeUserPrefs({ autoRefreshInterval: 12.6 }).autoRefreshInterval).toBe(13)
    expect(sanitizeUserPrefs({ autoRefreshInterval: Number.POSITIVE_INFINITY }).autoRefreshInterval).toBeUndefined()
    expect(sanitizeUserPrefs({ sessionTimeout: -5 }).sessionTimeout).toBe(0)
    expect(sanitizeUserPrefs({ sessionTimeout: 999 }).sessionTimeout).toBe(240)
    expect(sanitizeUserPrefs({ sessionTimeout: 15.4 }).sessionTimeout).toBe(15)
    expect(sanitizeUserPrefs({ sessionTimeout: Number.NaN }).sessionTimeout).toBeUndefined()
  })

  it('枚举与布尔字段只接受真实值域', () => {
    for (const density of ['comfortable', 'default', 'compact'] as const) {
      expect(sanitizeUserPrefs({ tableDensity: density }).tableDensity).toBe(density)
    }
    expect(sanitizeUserPrefs({ tableDensity: 'wide' }).tableDensity).toBeUndefined()
    expect(sanitizeUserPrefs({ followSystemDark: 0 }).followSystemDark).toBeUndefined()
    expect(sanitizeUserPrefs({ watermarkEnabled: null }).watermarkEnabled).toBeUndefined()
  })

  it('嵌套记录逐项清洗：只保留字符串与有限正宽度，危险键不进对象', () => {
    const input = JSON.parse(
      '{"customHotkeys":{"search":"ctrl_j","help":3,"__proto__":"ctrl_p"},"tableColumns":{"/system/user":["userName","",42],"__proto__":["x"]},"tableColumnWidths":{"/system/user":{"userName":180,"bad":"wide","tiny":10},"__proto__":{"x":180}}}'
    )
    const result = sanitizeUserPrefs(input)
    expect(result.customHotkeys).toEqual({ search: 'ctrl_j' })
    expect(result.tableColumns).toEqual({ '/system/user': ['userName'] })
    expect(result.tableColumnWidths).toEqual({ '/system/user': { userName: 180 } })
    // 原型未被污染
    expect(({} as Record<string, unknown>).x).toBeUndefined()
    expect(Object.getPrototypeOf(result.tableColumns)).toBe(Object.prototype)
  })

  it('嵌套记录为空对象时保留“用户已清空”的语义', () => {
    const result = sanitizeUserPrefs({
      customHotkeys: {},
      tableColumns: {},
      tableColumnWidths: {}
    })
    expect(result).toEqual({ customHotkeys: {}, tableColumns: {}, tableColumnWidths: {} })
  })

  it('含未知键的对象应只保留白名单字段', () => {
    const input = {
      autoRefreshInterval: 20,
      evilKey: 'should-be-dropped',
      anotherUnknown: 123
    }
    const result = sanitizeUserPrefs(input)
    expect(result).toEqual({ autoRefreshInterval: 20 })
    expect('evilKey' in result).toBe(false)
    expect('anotherUnknown' in result).toBe(false)
  })

  it('部分已知键（稀疏对象）应只返回存在的已知键', () => {
    const input = { watermarkEnabled: true }
    const result = sanitizeUserPrefs(input)
    expect(result).toEqual({ watermarkEnabled: true })
    expect(Object.keys(result)).toHaveLength(1)
  })

  it('应防御原型污染：__proto__ 等未知键不被复制且原型不被污染', () => {
    const before = (Object.prototype as Record<string, unknown>).polluted
    const input = JSON.parse(
      '{"autoRefreshInterval":5,"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}}}'
    )
    const result = sanitizeUserPrefs(input)
    // 已知键保留
    expect(result.autoRefreshInterval).toBe(5)
    // 结果仅含白名单自有键：危险键（__proto__ / constructor）绝未被当作自有属性写入
    expect(Object.keys(result)).toEqual(['autoRefreshInterval'])
    expect((result as Record<string, unknown>).polluted).toBeUndefined()
    // 全局 Object.prototype 未被污染（核心防护目标）
    expect((Object.prototype as Record<string, unknown>).polluted).toBe(before)
    expect((Object.prototype as Record<string, unknown>).x).toBeUndefined()
  })

  it('DEFAULT_USER_PREFS 应包含全部白名单键', () => {
    for (const key of USER_PREFS_KEYS) {
      expect(key in DEFAULT_USER_PREFS).toBe(true)
    }
    expect(Object.keys(DEFAULT_USER_PREFS).length).toBe(USER_PREFS_KEYS.length)
  })
})

// 确保 UserPrefs 类型在编译期可用（防止误删导出）
export type _CheckUserPrefs = UserPrefs

describe('resolveTableColumns（UX-7 列显隐偏好解析）', () => {
  const cols = [
    { key: 'userName' },
    { key: 'nickName' },
    { key: 'status', defaultVisible: false },
    { key: 'createTime' }
  ]

  it('无存档时应返回 defaultVisible !== false 的列', () => {
    expect(resolveTableColumns(undefined, cols)).toEqual(['userName', 'nickName', 'createTime'])
  })

  it('有存档时按列定义顺序返回「存档 ∩ 现有列」', () => {
    expect(resolveTableColumns(['createTime', 'userName'], cols)).toEqual(['userName', 'createTime'])
  })

  it('存档含已被删除的列时应自动丢弃脏 key', () => {
    expect(resolveTableColumns(['userName', 'ghostColumn'], cols)).toEqual(['userName'])
  })

  it('存档为空数组时应至少保留第一列（避免空表格）', () => {
    expect(resolveTableColumns([], cols)).toEqual(['userName'])
  })

  it('全部列都默认隐藏时应至少保留第一列', () => {
    const hidden = [
      { key: 'a', defaultVisible: false },
      { key: 'b', defaultVisible: false }
    ]
    expect(resolveTableColumns(undefined, hidden)).toEqual(['a'])
  })
})
