import { describe, it, expect } from 'vitest'
import { normalizePhoneNumber, isValidPhoneByRegion } from './phone'

describe('normalizePhoneNumber', () => {
  it('去除分隔符仅保留数字与开头的 +', () => {
    expect(normalizePhoneNumber('138 0013 8000')).toBe('13800138000')
    expect(normalizePhoneNumber('+86 138-0013-8000')).toBe('+8613800138000')
    expect(normalizePhoneNumber('(010) 1234-5678')).toBe('01012345678')
  })

  it('中间的 + 与重复 + 不得残留；只有首字符（忽略前导空白）的单个 + 生效', () => {
    expect(normalizePhoneNumber('138+0013+8000')).toBe('13800138000')
    expect(normalizePhoneNumber('++86 138-0013-8000')).toBe('+8613800138000')
    expect(normalizePhoneNumber('  +86 138 0013 8000')).toBe('+8613800138000')
    expect(normalizePhoneNumber('86+138')).toBe('86138')
  })

  it('纯空白与无数字输入归一为空串（不得留下孤立 +）', () => {
    expect(normalizePhoneNumber('   ')).toBe('')
    expect(normalizePhoneNumber('+')).toBe('')
    expect(normalizePhoneNumber('---')).toBe('')
  })

  it('含字母或非法字符时 fail-closed 返回空串（不得静默清洗成合法号码）', () => {
    for (const bad of ['abc13800138000', '13800138000x', '138/0013/8000', '13800138000#1', '１３８００１３８０００']) {
      expect(normalizePhoneNumber(bad)).toBe('')
      expect(isValidPhoneByRegion(bad, 'CN')).toBe(false)
    }
  })
})

describe('isValidPhoneByRegion - 各地区合法/非法样例', () => {
  it('CN', () => {
    expect(isValidPhoneByRegion('13800138000', 'CN')).toBe(true)
    expect(isValidPhoneByRegion('12345', 'CN')).toBe(false)
  })
  it('HK', () => {
    expect(isValidPhoneByRegion('51234567', 'HK')).toBe(true)
    expect(isValidPhoneByRegion('123', 'HK')).toBe(false)
  })
  it('US', () => {
    expect(isValidPhoneByRegion('2015550123', 'US')).toBe(true)
    expect(isValidPhoneByRegion('123', 'US')).toBe(false)
  })
  it('MO', () => {
    expect(isValidPhoneByRegion('66123456', 'MO')).toBe(true)
    expect(isValidPhoneByRegion('123', 'MO')).toBe(false)
  })
  it('TW', () => {
    expect(isValidPhoneByRegion('0912345678', 'TW')).toBe(true)
    expect(isValidPhoneByRegion('123', 'TW')).toBe(false)
  })
  it('GB', () => {
    expect(isValidPhoneByRegion('7400123456', 'GB')).toBe(true)
    expect(isValidPhoneByRegion('123', 'GB')).toBe(false)
  })
  it('JP', () => {
    expect(isValidPhoneByRegion('09012345678', 'JP')).toBe(true)
    expect(isValidPhoneByRegion('123', 'JP')).toBe(false)
  })
  it('缺省地区回退 CN', () => {
    expect(isValidPhoneByRegion('13800138000', '')).toBe(true)
    expect(isValidPhoneByRegion('', 'CN')).toBe(false)
  })
})

describe('phone - 异常地区/非法输入走 catch 兜底', () => {
  it('未知地区代码时 isValidPhoneByRegion 返回 false（不抛异常）', () => {
    expect(isValidPhoneByRegion('13800138000', 'XX')).toBe(false)
  })

  it('空串输入直接返回 false（归一化后为空）', () => {
    expect(isValidPhoneByRegion('', 'CN')).toBe(false)
  })
})
