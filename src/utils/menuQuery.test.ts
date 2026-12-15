/**
 * menuQuery 单源测试（b304）：
 * 三处渲染分支（SidebarItem / TopNav / HeaderSearch）的菜单 query 解析必须共用
 * `parseMenuQuery`；判据 = 非法 JSON 或合法但非 plain object 一律回落 undefined。
 * 同族缺陷形状（b304 横查坐实）：`"5"`/`'"abc"'`/`"[1,2]"`/`"null"` 穿透旧判据。
 */
import { describe, expect, it } from 'vitest'
import { parseMenuQuery } from './menuQuery'

describe('utils/menuQuery parseMenuQuery', () => {
  it('合法 plain object → 原样返回', () => {
    expect(parseMenuQuery('{"page":1,"tab":"a"}')).toEqual({ page: 1, tab: 'a' })
    expect(parseMenuQuery('{}')).toEqual({})
  })

  it('非法 JSON → undefined（旧 P1 行为保持）', () => {
    expect(parseMenuQuery('not-json')).toBeUndefined()
    expect(parseMenuQuery('{')).toBeUndefined()
  })

  it('合法但非对象形状一律拒绝（b304 新判据）', () => {
    expect(parseMenuQuery('5')).toBeUndefined()
    expect(parseMenuQuery('"abc"')).toBeUndefined()
    expect(parseMenuQuery('null')).toBeUndefined()
    expect(parseMenuQuery('true')).toBeUndefined()
    expect(parseMenuQuery('[1,2]')).toBeUndefined()
    expect(parseMenuQuery('[]')).toBeUndefined()
  })

  it('值域层守卫：嵌套对象/数组值产出 [object Object] 垃圾参数 ⇒ 整体拒绝（b304 纵深）', () => {
    expect(parseMenuQuery('{"filter":{"a":1}}')).toBeUndefined()
    expect(parseMenuQuery('{"rows":[["x"]]}')).toBeUndefined()
    expect(parseMenuQuery('{"ok":1,"bad":{}}')).toBeUndefined()
  })

  it('值域层放行：标量与标量数组（vue-router String() 化语义正确）', () => {
    expect(parseMenuQuery('{"page":1,"tab":"a","on":true,"x":null,"ids":[1,2]}')).toEqual({
      page: 1,
      tab: 'a',
      on: true,
      x: null,
      ids: [1, 2]
    })
  })

  it('空输入 → undefined', () => {
    expect(parseMenuQuery('')).toBeUndefined()
    expect(parseMenuQuery(undefined)).toBeUndefined()
    expect(parseMenuQuery(null)).toBeUndefined()
  })

  it('非有限数字（1e999 → Infinity）与含非有限数字的数组整体拒绝', () => {
    expect(parseMenuQuery('{"page":1e999}')).toBeUndefined()
    expect(parseMenuQuery('{"page":-1e999}')).toBeUndefined()
    expect(parseMenuQuery('{"ids":[1,1e999]}')).toBeUndefined()
  })

  it('原型相关键被剔除，不污染返回对象也不破坏其它合法键', () => {
    const parsed = parseMenuQuery('{"__proto__":"x","constructor":"y","prototype":"z","ok":1}')
    expect(parsed).toEqual({ ok: 1 })
    expect(Object.keys(parsed ?? {})).toEqual(['ok'])
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype)
    expect(parseMenuQuery('{"__proto__":{"polluted":true}}')).toEqual({})
  })
})
