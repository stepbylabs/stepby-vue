import { describe, it, expect } from 'vitest'
import { nextFireTimes } from './cronPreview'

// 固定基准时刻：2026-03-15 10:30:20（周日，JS getDay()=0）
const FROM = new Date(2026, 2, 15, 10, 30, 20, 0)

describe('utils/cronPreview', () => {
  it('returns null for malformed expressions', () => {
    expect(nextFireTimes('', 5, FROM)).toBeNull()
    expect(nextFireTimes('* * * *', 5, FROM)).toBeNull() // 少于 6 段
    expect(nextFireTimes('* * * * * * * *', 5, FROM)).toBeNull() // 多于 7 段
    expect(nextFireTimes('60 * * * * *', 5, FROM)).toBeNull() // 秒越界
    expect(nextFireTimes('a b c d e f', 5, FROM)).toBeNull() // 非数字
    expect(nextFireTimes('0 0 0 * * 1-#', 5, FROM)).toBeNull() // 非法字符
    expect(nextFireTimes('0 0 0 * * MON', 5, FROM)).toBeNull() // 不支持英文名
  })

  it('computes next times for a fixed daily expression', () => {
    const times = nextFireTimes('0 0 8 * * ?', 3, FROM)!
    expect(times).toHaveLength(3)
    expect(times[0]).toEqual(new Date(2026, 2, 16, 8, 0, 0))
    expect(times[1]).toEqual(new Date(2026, 2, 17, 8, 0, 0))
    expect(times[2]).toEqual(new Date(2026, 2, 18, 8, 0, 0))
  })

  it('includes the same-day later slot and skips earlier slots', () => {
    const times = nextFireTimes('0 30 12 * * ?', 1, FROM)! // 今天 12:30
    expect(times[0]).toEqual(new Date(2026, 2, 15, 12, 30, 0))
  })

  it('supports lists, ranges and steps', () => {
    // 分钟单值 45 → 今天 10:45 晚于基准 10:30:20，即为下一次
    const t1 = nextFireTimes('0 45 10 * * *', 1, FROM)!
    expect(t1[0]).toEqual(new Date(2026, 2, 15, 10, 45, 0))
    // 步长 0/20 秒 → 基准秒 20 之后的下一个匹配秒为 40
    const t2 = nextFireTimes('0/20 30 10 * * *', 1, FROM)!
    expect(t2[0]).toEqual(new Date(2026, 2, 15, 10, 30, 40))
    // 范围 20-40 秒 → 下一匹配 21 秒
    const t3 = nextFireTimes('20-40 30 10 * * *', 1, FROM)!
    expect(t3[0]).toEqual(new Date(2026, 2, 15, 10, 30, 21))
  })

  it('rejects malformed slash forms and u16 step overflow like backend croner', () => {
    // croner handle_stepping 对空起点 `/5` 按单值 u16 解析空串失败；步长 > u16::MAX 也失败
    expect(nextFireTimes('/5 30 10 * * *', 1, FROM)).toBeNull()
    expect(nextFireTimes('*/99999 30 10 * * *', 1, FROM)).toBeNull()
    expect(nextFireTimes('*/65536 30 10 * * *', 1, FROM)).toBeNull()
    expect(nextFireTimes('*/99999999999999999999 30 10 * * *', 1, FROM)).toBeNull()
    // 正控：合法 `*/5`、`5/10` 与 u16 上限内步长仍可预览
    expect(nextFireTimes('*/5 30 10 * * *', 1, FROM)![0]).toEqual(new Date(2026, 2, 15, 10, 30, 25))
    expect(nextFireTimes('5/10 30 10 * * *', 1, FROM)![0]).toEqual(new Date(2026, 2, 15, 10, 30, 25))
    expect(nextFireTimes('*/65535 30 10 * * *', 1, FROM)![0]).toEqual(new Date(2026, 2, 16, 10, 30, 0))
  })

  it('Quartz day-of-week with ? shifts 1..7 to Sunday..Saturday like backend cron_compat', () => {
    // FROM 是周日（getDay()=0，10:30）：Quartz `1`=周日，下一次零点在下一个周日 2026-03-22
    const sun = nextFireTimes('0 0 0 ? * 1', 1, FROM)!
    expect(sun[0]).toEqual(new Date(2026, 2, 22, 0, 0, 0))
    // Quartz `2`=周一 → 2026-03-16；`3`=周二 → 2026-03-17（不是 croner 的周三）
    expect(nextFireTimes('0 0 0 ? * 2', 1, FROM)![0]).toEqual(new Date(2026, 2, 16, 0, 0, 0))
    expect(nextFireTimes('0 0 0 ? * 3', 1, FROM)![0]).toEqual(new Date(2026, 2, 17, 0, 0, 0))
    // Quartz `7`=周六 → 2026-03-21
    expect(nextFireTimes('0 0 0 ? * 7', 1, FROM)![0]).toEqual(new Date(2026, 2, 21, 0, 0, 0))
    // 区间 2-6（周一至周五）=> 2026-03-16
    expect(nextFireTimes('0 0 0 ? * 2-6', 1, FROM)![0]).toEqual(new Date(2026, 2, 16, 0, 0, 0))
    // 不含 ? 的 croner 表达式不平移：3=周三、7=周日
    expect(nextFireTimes('0 0 0 * * 3', 1, FROM)![0]).toEqual(new Date(2026, 2, 18, 0, 0, 0))
    expect(nextFireTimes('0 0 0 * * 7', 1, FROM)![0]).toEqual(new Date(2026, 2, 22, 0, 0, 0))
  })

  it('rejects ? outside day-of-month/day-of-week fields', () => {
    expect(nextFireTimes('0 ? 3 * * *', 1, FROM)).toBeNull()
    expect(nextFireTimes('? 0 0 * * *', 1, FROM)).toBeNull()
    expect(nextFireTimes('0 0 0 1,? * *', 1, FROM)).toBeNull()
  })

  it('filters by optional year field', () => {
    const times = nextFireTimes('0 0 0 1 1 * 2027', 1, FROM)!
    expect(times[0]).toEqual(new Date(2027, 0, 1, 0, 0, 0))
  })

  it('b540: explicit year beyond the five-year window is still previewed', () => {
    // 2032 距 2026 超过 5 年：旧实现只扫 5 年会误报「无触发」
    const times = nextFireTimes('0 0 0 1 1 * 2032', 2, FROM)!
    expect(times).toEqual([new Date(2032, 0, 1, 0, 0, 0)])
    // 非匹配年份整年跳过，不丢跨年后的后续年份
    const leap = nextFireTimes('0 0 0 29 2 * 2032', 3, FROM)!
    expect(leap).toEqual([new Date(2032, 1, 29, 0, 0, 0)])
    // 显式年份在窗口内时行为不变
    const within = nextFireTimes('0 0 0 1 1 * 2027', 1, FROM)!
    expect(within[0]).toEqual(new Date(2027, 0, 1, 0, 0, 0))
  })

  it('returns empty array for never-firing expressions and null for invalid day', () => {
    // 2 月 30 日不存在 → 5 年窗口内无触发
    expect(nextFireTimes('0 0 0 30 2 *', 5, FROM)).toEqual([])
    // 日越界直接判定非法
    expect(nextFireTimes('0 0 0 32 * *', 5, FROM)).toBeNull()
  })

  it('supports count=1 shortcut and honors the count parameter', () => {
    expect(nextFireTimes('* * * * * *', 1, FROM)).toHaveLength(1)
    expect(nextFireTimes('* * * * * *', 7, FROM)).toHaveLength(7)
  })

  it('invalid from or non-positive/non-finite count never scans or throws', () => {
    expect(nextFireTimes('* * * * * *', 5, new Date(NaN))).toBeNull()
    expect(nextFireTimes('* * * * * *', 5, null as unknown as Date)).toBeNull()
    expect(nextFireTimes('* * * * * *', Number.NaN, FROM)).toEqual([])
    expect(nextFireTimes('* * * * * *', Infinity, FROM)).toEqual([])
    expect(nextFireTimes('* * * * * *', 0, FROM)).toEqual([])
    expect(nextFireTimes('* * * * * *', -1, FROM)).toEqual([])
    // 小数向下取整；极大值钳到预览上限，避免 5 年窗口内枚举百万级触发点
    expect(nextFireTimes('* * * * * *', 2.9, FROM)).toHaveLength(2)
    expect(nextFireTimes('* * * * * *', 10000, FROM)).toHaveLength(100)
  })

  it('rejects non-string expression at runtime without throwing', () => {
    expect(nextFireTimes(null as unknown as string, 5, FROM)).toBeNull()
  })
})
