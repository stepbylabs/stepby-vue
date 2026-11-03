/**
 * 构建器动态配置值归一的回归锁（b151）。
 *
 * 立案的两件事：
 * 1. 原模板写法 `$event ? $event : undefined` 把 `0` 折成「未设置」——「最少勾选 0 项」
 *    存进去是空，生成的校验配置与屏幕上写的不一致；
 * 2. `Number(x)` / `String(x)` 的隐式转换会把形状错的值洗成看起来合法的值
 *    （`Number(true) === 1`、`Number([]) === 0`、`String({}) === '[object Object]'`）。
 */
import { describe, expect, it } from 'vitest'
import { asArray, asBoolean, asNumber, asString } from './activeValue'

describe('asNumber：未设置与形状错都得是 undefined，而 0 必须留下', () => {
  it('0 是合法配置值（原写法会把它吞成 undefined）', () => {
    expect(asNumber(0)).toBe(0)
    expect(asNumber('0')).toBe(0)
  })

  it('正常数字与数字字符串照常取值（含首尾空白）', () => {
    expect(asNumber(5)).toBe(5)
    expect(asNumber(' 12 ')).toBe(12)
    expect(asNumber(-3)).toBe(-3)
  })

  it('四种「未设置」写法一律 undefined', () => {
    for (const value of [undefined, null, '', '   ']) {
      expect(asNumber(value)).toBeUndefined()
    }
  })

  it('非有限数字一律 undefined（NaN / Infinity 不进控件）', () => {
    expect(asNumber(Number.NaN)).toBeUndefined()
    expect(asNumber(Number.POSITIVE_INFINITY)).toBeUndefined()
    expect(asNumber('abc')).toBeUndefined()
    expect(asNumber('1e999')).toBeUndefined()
  })

  it('布尔与数组/对象不得被隐式转换洗成数字', () => {
    // 这三条是 `Number(x)` 的静默陷阱：true→1、[]→0、[7]→7
    expect(asNumber(true)).toBeUndefined()
    expect(asNumber([])).toBeUndefined()
    expect(asNumber([7])).toBeUndefined()
    expect(asNumber({ valueOf: () => 3 })).toBeUndefined()
  })
})

describe('asString：只有文本与数字给字面量', () => {
  it('文本原样、数字转文本（0 不是空）', () => {
    expect(asString('YYYY-MM-DD')).toBe('YYYY-MM-DD')
    expect(asString(0)).toBe('0')
    expect(asString(12)).toBe('12')
  })

  it('未设置、布尔与对象/数组都给 undefined', () => {
    for (const value of [undefined, null, true, {}, [], ['a']]) {
      expect(asString(value)).toBeUndefined()
    }
    // 反证：`String({})` 本身确实是 '[object Object]'，说明"给它字面量"这一步必须显式拒绝
    expect(String({})).toBe('[object Object]')
  })

  it('非有限数字不进文本框', () => {
    expect(asString(Number.NaN)).toBeUndefined()
    expect(asString(Number.POSITIVE_INFINITY)).toBeUndefined()
  })
})

describe('asBoolean / asArray：形状必须真是那个形状', () => {
  it('布尔只认两个真值', () => {
    expect(asBoolean(true)).toBe(true)
    expect(asBoolean(false)).toBe(false)
    for (const value of [undefined, null, 'true', 1, 0, {}]) {
      expect(asBoolean(value)).toBeUndefined()
    }
  })

  it('数组原样透传（同一引用，构建器就地改它），非数组按未设置', () => {
    const list = [1, 2]
    expect(asArray(list)).toBe(list)
    expect(asArray([])).toEqual([])
    for (const value of [undefined, null, 'a', {}, 0]) {
      expect(asArray(value)).toBeUndefined()
    }
  })
})
