import { describe, expect, it } from 'vitest'
import { buildAiChartOption, inferAiChart, toChartNumber, type AiChartType } from './aiChart'

interface SeriesShape {
  type?: string
  name?: string
  data?: Array<number | null | { name?: string; value?: number }>
}

interface OptionShape {
  xAxis?: { data?: string[] }
  series?: SeriesShape[]
}

describe('aiChart（b701 R6-X1）', () => {
  it('toChartNumber 只接受有限数字或可解析数字字符串，拒绝布尔/空值/非数字', () => {
    expect(toChartNumber(12)).toBe(12)
    expect(toChartNumber(' 3.5 ')).toBe(3.5)
    expect(toChartNumber('')).toBeNull()
    expect(toChartNumber(null)).toBeNull()
    expect(toChartNumber(undefined)).toBeNull()
    expect(toChartNumber(true)).toBeNull()
    expect(toChartNumber('12abc')).toBeNull()
    expect(toChartNumber(Number.NaN)).toBeNull()
    expect(toChartNumber(Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('时间/日期维度推荐折线图；占比单指标小表推荐饼图；普通维度推荐柱状图', () => {
    const timeRows = [
      { 日期: '2026-12-01', 新增用户: 3 },
      { 日期: '2026-12-02', 新增用户: 5 }
    ]
    expect(inferAiChart(['日期', '新增用户'], timeRows)).toMatchObject({
      type: 'line',
      categoryField: '日期',
      valueFields: ['新增用户']
    })

    const shareRows = [
      { 部门: '研发部', 用户占比: '40' },
      { 部门: '市场部', 用户占比: '60' }
    ]
    expect(inferAiChart(['部门', '用户占比'], shareRows)).toMatchObject({
      type: 'pie',
      categoryField: '部门',
      valueFields: ['用户占比']
    })

    const normalRows = [
      { 部门: '研发部', 用户数: 10 },
      { 部门: '市场部', 用户数: 20 }
    ]
    expect(inferAiChart(['部门', '用户数'], normalRows)).toMatchObject({
      type: 'bar',
      categoryField: '部门',
      valueFields: ['用户数']
    })
  })

  it('数据不足或缺少维度/指标时返回 null，不强行画图', () => {
    expect(inferAiChart([], [])).toBeNull()
    expect(inferAiChart(['部门', '用户数'], [{ 部门: '研发部', 用户数: 10 }])).toBeNull()
    expect(
      inferAiChart(
        ['部门', '状态'],
        [
          { 部门: 'a', 状态: 'on' },
          { 部门: 'b', 状态: 'off' }
        ]
      )
    ).toBeNull()
    expect(inferAiChart(['用户数'], [{ 用户数: 1 }, { 用户数: 2 }])).toBeNull()
  })

  it('多指标合并为多系列（最多 4 个），布尔列不会被当作指标', () => {
    const rows = [
      { 部门: 'A', 用户数: 1, 启用数: 2, 登录数: 3, 活跃数: 4, 其他数: 5, 通过: true },
      { 部门: 'B', 用户数: 2, 启用数: 3, 登录数: 4, 活跃数: 5, 其他数: 6, 通过: false }
    ]
    const suggestion = inferAiChart(['部门', '用户数', '启用数', '登录数', '活跃数', '其他数', '通过'], rows)
    expect(suggestion?.type).toBe('bar')
    expect(suggestion?.valueFields).toEqual(['用户数', '启用数', '登录数', '活跃数'])
    const option = buildAiChartOption(
      ['部门', '用户数', '启用数', '登录数', '活跃数', '其他数', '通过'],
      rows,
      'bar'
    ) as unknown as OptionShape
    expect(option.series).toHaveLength(4)
    expect(option.series?.map((s) => s.name)).toEqual(['用户数', '启用数', '登录数', '活跃数'])
  })

  it('buildAiChartOption 构造柱状/折线 option，空值保留 null 不被当 0', () => {
    const rows = [
      { month: '2026-01', total: 10 },
      { month: '2026-02', total: null },
      { month: '2026-03', total: '30' }
    ]
    const line = buildAiChartOption(['month', 'total'], rows, 'line') as unknown as OptionShape
    expect(line.xAxis?.data).toEqual(['2026-01', '2026-02', '2026-03'])
    expect(line.series?.[0]?.type).toBe('line')
    expect(line.series?.[0]?.data).toEqual([10, null, 30])

    const bar = buildAiChartOption(['month', 'total'], rows, 'bar') as unknown as OptionShape
    expect(bar.series?.[0]?.type).toBe('bar')
  })

  it('饼图过滤非正数与空值；全部非正数时返回 null 交给空态', () => {
    const rows = [
      { 部门: '研发部', 占比: 40 },
      { 部门: '市场部', 占比: 0 },
      { 部门: '销售部', 占比: -5 },
      { 部门: '客服部', 占比: '20' }
    ]
    const pie = buildAiChartOption(['部门', '占比'], rows, 'pie') as unknown as OptionShape
    expect(pie.series?.[0]?.type).toBe('pie')
    expect(pie.series?.[0]?.data).toEqual([
      { name: '研发部', value: 40 },
      { name: '客服部', value: 20 }
    ])
    const noPositive = buildAiChartOption(
      ['部门', '占比'],
      [
        { 部门: 'A', 占比: 0 },
        { 部门: 'B', 占比: -1 }
      ],
      'pie'
    )
    expect(noPositive).toBeNull()
  })

  it('无法推荐时 buildAiChartOption 返回 null；超过 200 行只画前 200 行', () => {
    expect(buildAiChartOption(['a', 'b'], [{ a: 'x', b: 1 }], 'bar')).toBeNull()
    const rows = Array.from({ length: 205 }, (_, i) => ({ 部门: `D${i}`, 用户数: i }))
    const option = buildAiChartOption(['部门', '用户数'], rows, 'bar' as AiChartType) as unknown as OptionShape
    expect(option.series?.[0]?.data).toHaveLength(200)
    expect(option.xAxis?.data).toHaveLength(200)
  })
})
