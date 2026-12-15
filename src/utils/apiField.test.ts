/**
 * 「取不到」与「就是空的」的通道判据（b156）。
 *
 * 后端把看板的每个聚合读点收进 `resolve_read` 之后，单个读失败只让那一个字段变成 `null`。
 * 这一族的缺陷从来不在后端，而在前端把 `null` 折成 `0` / `[]`（b90 → b107 → b118 → b133
 * 同一条纪律的第四次断面，这一次是后端已经交对了、界面又把它改回去）。
 *
 * 因此两侧都要钉：
 * ① `requireField` 只把 `null` / `undefined` 当"取不到"，`0` / `''` / `[]` / `false` 是事实，
 *    必须原样返回——把它们也抛出去，就等于让"今天确实零次登录"永远显示成加载失败；
 * ② `formatMetric` 的 `-` 只在 `null` 时出现，`0` 必须打成 `0`。
 */
import { describe, it, expect } from 'vitest'
import { requireField, formatMetric, UNKNOWN_METRIC } from '@/utils/apiField'

describe('requireField：只有缺席才算取不到', () => {
  it('读到了的假值一律原样返回（0 / 空串 / 空数组 / false）', () => {
    expect(requireField(0, 'totalUsers')).toBe(0)
    expect(requireField('', 'title')).toBe('')
    expect(requireField([], 'recentOperLogs')).toEqual([])
    expect(requireField(false, 'flag')).toBe(false)
  })

  it('null 与 undefined 都抛错，且错误串点名是哪个字段', () => {
    expect(() => requireField(null, 'createTrend')).toThrow(/createTrend/)
    expect(() => requireField(undefined, 'onlineCount')).toThrow(/onlineCount/)
  })

  it('抛错而不是返回兜底值——兜底正是本通道要消除的形状', () => {
    // 对照组：合法值不得抛；这条与上一条一起才排除"requireField 恒抛"这种假修复
    expect(() => requireField([1, 2], 'recentOperLogs')).not.toThrow()
    let threw = false
    try {
      requireField<number>(null, 'x')
    } catch {
      threw = true
    }
    expect(threw).toBe(true)
  })
})

describe('formatMetric：null/undefined 给未知标记，0 给 0', () => {
  it('null/undefined ⇒ -；0 与负数照常显示', () => {
    expect(formatMetric(null)).toBe(UNKNOWN_METRIC)
    expect(formatMetric(undefined)).toBe(UNKNOWN_METRIC)
    expect(formatMetric(0)).toBe('0')
    expect(formatMetric(-3)).toBe('-3')
    expect(formatMetric(15247)).toBe('15247')
  })

  it('未知标记不是数字（组件不得拿它参与比较）', () => {
    expect(Number.isNaN(Number(UNKNOWN_METRIC))).toBe(true)
  })
})
