import { describe, expect, it } from 'vitest'
import { columnId, columnPersistKey, mergeColumnWidth, sanitizeColumnWidths } from './tableColumnPersist'

describe('columnPersistKey（页键生成）', () => {
  it('路由 path 原样作键（与列显隐偏好的手写常量同族形状）', () => {
    expect(columnPersistKey('/system/user')).toBe('/system/user')
    expect(columnPersistKey('/monitor/job/log')).toBe('/monitor/job/log')
  })

  it('空 path / 非字符串一律返回 null（调用方跳过持久化，不抛）', () => {
    expect(columnPersistKey(null)).toBeNull()
    expect(columnPersistKey(undefined)).toBeNull()
    expect(columnPersistKey('')).toBeNull()
    expect(columnPersistKey(42)).toBeNull()
    expect(columnPersistKey({ path: '/x' })).toBeNull()
  })
})

describe('columnId（列标识）', () => {
  it('property 优先于 label', () => {
    expect(columnId('userName', '用户名称')).toBe('userName')
  })

  it('无 property 用 label（操作列/序号列形态）', () => {
    expect(columnId(undefined, '操作')).toBe('操作')
    expect(columnId(null, '操作')).toBe('操作')
  })

  it('两者皆无或全空串返回 null（编程式空列跳过）', () => {
    expect(columnId(undefined, undefined)).toBeNull()
    expect(columnId(null, null)).toBeNull()
    expect(columnId('', '')).toBeNull()
    expect(columnId('', '操作')).toBe('操作')
  })
})

describe('sanitizeColumnWidths（读消毒）', () => {
  it('undefined / 数组 / 非对象按「没存过」处理返回空表', () => {
    expect(sanitizeColumnWidths(undefined)).toEqual({})
    expect(sanitizeColumnWidths(null)).toEqual({})
    expect(sanitizeColumnWidths([1, 2])).toEqual({})
    expect(sanitizeColumnWidths('180')).toEqual({})
  })

  it('值域防御：区间外丢弃、字符串数字合法化、NaN 丢弃', () => {
    expect(sanitizeColumnWidths({ ok: 180, zero: 0, neg: -5, huge: 1e9, str: '120', nan: 'abc' })).toEqual({
      ok: 180,
      str: 120
    })
  })

  it('合法边界 40 / 2000 收，39 / 2001 丢；超长列标识丢弃', () => {
    expect(sanitizeColumnWidths({ lo: 40, hi: 2000, belowLo: 39, aboveHi: 2001 })).toEqual({
      lo: 40,
      hi: 2000
    })
    expect(sanitizeColumnWidths({ ['x'.repeat(129)]: 100, short: 100 })).toEqual({ short: 100 })
  })
})

describe('mergeColumnWidth（合并纯函数）', () => {
  it('在既有表上合并新列，保留其它列', () => {
    expect(mergeColumnWidth({ userName: 180 }, '操作', 120)).toEqual({ userName: 180, 操作: 120 })
  })

  it('undefined 既有表从空开始', () => {
    expect(mergeColumnWidth(undefined, 'userName', 180)).toEqual({ userName: 180 })
  })

  it('区间外的宽度不写入（返回的表不含）', () => {
    expect(mergeColumnWidth({ userName: 180 }, 'weird', -20)).toEqual({ userName: 180 })
  })

  it('同一列重复合并覆盖旧值；不改动传入对象（纯函数）', () => {
    const base = { userName: 180 }
    const once = mergeColumnWidth(base, 'userName', 220)
    expect(once).toEqual({ userName: 220 })
    expect(base).toEqual({ userName: 180 })
    expect(mergeColumnWidth(once, 'userName', 240)).toEqual({ userName: 240 })
  })
})
