/**
 * 数据集参数单一实现（`src/views/report/params.ts`）的回归锁（b224）。
 *
 * 立的案：`params_schema` 解析与"输入串 → 绑定值"此前有两份拷贝（数据集页试跑、设计器属性面板），
 * 严格度不同：一处只认 number，另一处（新写的）还认 boolean。同一份数据集在两个入口填同样的值，
 * 一个能查、一个查不到。本文件钉住合并后的语义，并守住"保留参数不展示"这条安全口径。
 */
import { describe, expect, it } from 'vitest'
import { coerceParamValue, paramFieldsOf, RESERVED_PARAM } from './params'

describe('params 单一实现（b224）', () => {
  it('paramFieldsOf：脏 schema 容错 + 保留参数剔除 + 名字去空白', () => {
    expect(paramFieldsOf(undefined)).toEqual([])
    expect(paramFieldsOf({})).toEqual([])
    expect(
      paramFieldsOf([
        { name: ' days ', type: 'number', required: true },
        { name: RESERVED_PARAM, type: 'string', required: true },
        { name: '', required: true },
        'junk',
        null,
        ['x'],
        { name: 'flag', type: 'boolean' }
      ])
    ).toEqual([
      { name: 'days', type: 'number', required: true },
      { name: 'flag', type: 'boolean', required: false }
    ])
  })

  it('coerceParamValue：number/boolean 归型，空串不传，非法数字保留原文（交给后端报错）', () => {
    expect(coerceParamValue(' 42 ', 'number')).toBe(42)
    expect(coerceParamValue('4.5', 'number')).toBe(4.5)
    expect(coerceParamValue('abc', 'number')).toBe('abc')
    expect(coerceParamValue('true', 'boolean')).toBe(true)
    expect(coerceParamValue('false', 'boolean')).toBe(false)
    expect(coerceParamValue('yes', 'boolean')).toBe('yes')
    expect(coerceParamValue(' x ', 'string')).toBe('x')
    for (const empty of ['', '   ', undefined, null]) {
      expect(coerceParamValue(empty, 'string')).toBeUndefined()
      expect(coerceParamValue(empty, 'number')).toBeUndefined()
    }
  })
})
