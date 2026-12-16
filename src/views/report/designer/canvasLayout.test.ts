/* eslint-disable @typescript-eslint/no-explicit-any -- 图表 option 结构断言需宽松索引访问，属测试断言便利（限定本文件） */
import { describe, expect, it } from 'vitest'
import {
  appendChart,
  clampChartType,
  clampSpan,
  cycleSpan,
  moveChart,
  nextChartId,
  parseLayout,
  removeChart,
  sanitizeParams
} from './canvasLayout'
import { buildChartOption, buildStatValue, pickLabels, pickValues } from './chartOption'
import type { DashboardChart } from '@/api/report'

const chart = (over: Partial<DashboardChart> = {}): Omit<DashboardChart, 'chartId'> => ({
  chartType: 'bar',
  datasetId: 1,
  title: 't',
  span: 12,
  xField: 'day',
  yField: 'cnt',
  ...over
})

describe('canvasLayout', () => {
  it('clampSpan：非法回退最近档位，缺省 12', () => {
    expect(clampSpan(12)).toBe(12)
    expect(clampSpan(10)).toBe(12)
    expect(clampSpan(99)).toBe(24)
    expect(clampSpan('x')).toBe(12)
  })

  it('clampSpan：布尔/null/空串/负数不得被 Number 强转成合法档位', () => {
    expect(clampSpan(true)).toBe(12)
    expect(clampSpan(false)).toBe(12)
    expect(clampSpan(null)).toBe(12)
    expect(clampSpan('')).toBe(12)
    expect(clampSpan('  ')).toBe(12)
    expect(clampSpan(-5)).toBe(12)
    expect(clampSpan('16')).toBe(16)
  })

  it('clampChartType：非法回退 bar', () => {
    expect(clampChartType('pie')).toBe('pie')
    expect(clampChartType('banana')).toBe('bar')
  })

  it('nextChartId：跳过已占用', () => {
    const used = [
      { ...chart(), chartId: 'chart_1' },
      { ...chart(), chartId: 'chart_2' }
    ]
    expect(nextChartId(used)).toBe('chart_3')
    expect(nextChartId([])).toBe('chart_1')
  })

  it('parseLayout：脏数据清洗 + 无绑定卡片丢弃 + chartId 重复重排', () => {
    const layout = parseLayout({
      schemaVersion: 9,
      charts: [
        { chartId: 'chart_1', chartType: 'line', datasetId: 3, span: 16, xField: 'd', yField: 'v' },
        { chartType: 'pie', datasetId: 'not-a-number' }, // 无有效 datasetId → 丢弃
        { chartId: 'chart_1', chartType: 'banana', datasetId: 5 }, // 重复 id + 非法类型
        'garbage'
      ]
    })
    expect(layout.schemaVersion).toBe(2)
    expect(layout.charts).toHaveLength(2)
    expect(layout.charts[0].chartType).toBe('line')
    expect(layout.charts[1].chartType).toBe('bar') // 非法类型回退
    expect(layout.charts[1].chartId).not.toBe('chart_1')
  })

  it('parseLayout：datasetId 只接受正整数（数字或数字串），拒绝布尔/数组/浮点/空串', () => {
    const layout = parseLayout({
      charts: [
        { datasetId: true },
        { datasetId: [12] },
        { datasetId: 1.5 },
        { datasetId: '' },
        { datasetId: null },
        { datasetId: '12' }
      ]
    })
    expect(layout.charts).toHaveLength(1)
    expect(layout.charts[0].datasetId).toBe(12)
  })

  it('parseLayout：非对象输入 → 空布局', () => {
    expect(parseLayout(null).charts).toHaveLength(0)
    expect(parseLayout('junk').charts).toHaveLength(0)
  })

  it('cycleSpan：档位循环', () => {
    const charts = [{ ...chart(), chartId: 'a', span: 24 as const }]
    expect(cycleSpan(charts, 'a')[0].span).toBe(8)
    expect(cycleSpan(charts, 'missing')).toEqual(charts)
  })

  it('moveChart：交换与越界', () => {
    const charts = [
      { ...chart(), chartId: 'a' },
      { ...chart(), chartId: 'b' }
    ]
    expect(moveChart(charts, 'b', -1).map((c) => c.chartId)).toEqual(['b', 'a'])
    expect(moveChart(charts, 'a', -1)).toEqual(charts)
    expect(moveChart(charts, 'a', 1).map((c) => c.chartId)).toEqual(['b', 'a'])
  })

  it('removeChart / appendChart', () => {
    let charts = [{ ...chart(), chartId: 'chart_1' }]
    charts = removeChart(charts, 'chart_1')
    expect(charts).toHaveLength(0)
    charts = appendChart(charts, chart())
    expect(charts[0].chartId).toBe('chart_1')
  })
})

describe('chartOption', () => {
  const rows = [
    { day: '周一', cnt: 5, kind: '登录', ratio: 62 },
    { day: '周二', cnt: 8, kind: '操作', ratio: 41 }
  ]

  it('bar/line：labels + values 合成', () => {
    const opt = buildChartOption({ ...chart(), chartId: 'x', chartType: 'bar' }, rows) as Record<string, any>
    expect(opt.xAxis.data).toEqual(['周一', '周二'])
    expect(opt.series[0].data).toEqual([5, 8])
  })

  it('pie：name/value 组对', () => {
    const opt = buildChartOption(
      { ...chart(), chartId: 'x', chartType: 'pie', xField: undefined, nameField: 'kind', valueField: 'cnt' },
      rows
    ) as Record<string, any>
    expect(opt.series[0].data).toEqual([
      { name: '登录', value: 5 },
      { name: '操作', value: 8 }
    ])
  })

  it('gauge：取首行数值', () => {
    const opt = buildChartOption(
      { ...chart(), chartId: 'x', chartType: 'gauge', xField: undefined, yField: undefined, valueField: 'ratio' },
      rows
    ) as Record<string, any>
    expect(opt.series[0].data[0].value).toBe(62)
  })

  it('缺字段绑定或 stat/table → null（组件自渲染/空态）', () => {
    expect(buildChartOption({ ...chart(), chartId: 'x', yField: undefined }, rows)).toBeNull()
    expect(buildChartOption({ ...chart(), chartId: 'x', chartType: 'table' }, rows)).toBeNull()
    expect(buildChartOption({ ...chart(), chartId: 'x', chartType: 'stat' }, rows)).toBeNull()
    expect(buildStatValue({ ...chart(), chartId: 'x', chartType: 'stat', valueField: 'cnt' }, rows)).toBe(5)
    expect(buildStatValue({ ...chart(), chartId: 'x', chartType: 'stat' }, rows)).toBeNull()
  })

  it('pickValues 过滤非有限值', () => {
    expect(pickValues([{ v: 1 }, { v: 'x' }, {}], 'v')).toEqual([1])
    expect(pickLabels([{ k: 'a' }, { k: '' }], 'k')).toEqual(['a'])
  })

  it('b556：bar/line 按行成对过滤，坏值行不得让后续数值错位到前一个类目', () => {
    const mixed = [
      { day: 'A', cnt: 5 },
      { day: 'B', cnt: 'bad' },
      { day: 'C', cnt: 7 }
    ]
    const opt = buildChartOption({ ...chart(), chartId: 'x', chartType: 'bar' }, mixed) as Record<string, any>
    expect(opt.xAxis.data).toEqual(['A', 'C'])
    expect(opt.series[0].data).toEqual([5, 7])
  })

  it('b556：null/空串/布尔不得被转成 0/1，空标签行整行跳过', () => {
    const dirty = [
      { day: 'A', cnt: null },
      { day: 'B', cnt: '' },
      { day: 'C', cnt: true },
      { day: '', cnt: 9 },
      { day: 'D', cnt: ' 6 ' }
    ]
    const opt = buildChartOption({ ...chart(), chartId: 'x', chartType: 'line' }, dirty) as Record<string, any>
    expect(opt.xAxis.data).toEqual(['D'])
    expect(opt.series[0].data).toEqual([6])
    expect(pickValues(dirty, 'cnt')).toEqual([9, 6])
  })

  it('b556：pie 单行坏值只跳过该行，不再因长度不等把整张图判空', () => {
    const mixed = [
      { kind: '登录', cnt: 5 },
      { kind: '异常', cnt: 'bad' },
      { kind: '操作', cnt: 8 }
    ]
    const opt = buildChartOption(
      { ...chart(), chartId: 'x', chartType: 'pie', xField: undefined, nameField: 'kind', valueField: 'cnt' },
      mixed
    ) as Record<string, any>
    expect(opt.series[0].data).toEqual([
      { name: '登录', value: 5 },
      { name: '操作', value: 8 }
    ])
  })

  it('b556：gauge/stat 取首行，首行缺失或无效时返回 null 而不是跳到下一行或当成 0', () => {
    const dirty = [{ cnt: null }, { cnt: 5 }]
    expect(
      buildChartOption(
        { ...chart(), chartId: 'x', chartType: 'gauge', xField: undefined, yField: undefined, valueField: 'cnt' },
        dirty
      )
    ).toBeNull()
    expect(buildStatValue({ ...chart(), chartId: 'x', chartType: 'stat', valueField: 'cnt' }, dirty)).toBeNull()
    expect(
      buildStatValue({ ...chart(), chartId: 'x', chartType: 'stat', valueField: 'cnt' }, [{ cnt: true }])
    ).toBeNull()
  })
})

describe('canvasLayout · 图表参数（b224）', () => {
  it('parseLayout：参数只留标量，保留参数/对象/数组/非有限数一律丢弃', () => {
    const layout = parseLayout({
      schemaVersion: 2,
      charts: [
        {
          chartId: 'c1',
          chartType: 'bar',
          datasetId: 1,
          params: {
            days: 7,
            name: 'a',
            flag: true,
            bad: { x: 1 },
            list: [1],
            nan: Number.NaN,
            __scope_tid: 0
          }
        }
      ]
    })
    expect(layout.charts[0].params).toEqual({ days: 7, name: 'a', flag: true })
  })

  it('parseLayout：没有有效参数时不留空对象（脏判定/快照不被空对象扰动）', () => {
    expect(parseLayout({ charts: [{ datasetId: 1 }] }).charts[0].params).toBeUndefined()
    expect(parseLayout({ charts: [{ datasetId: 1, params: {} }] }).charts[0].params).toBeUndefined()
    expect(parseLayout({ charts: [{ datasetId: 1, params: { __scope_tid: 9 } }] }).charts[0].params).toBeUndefined()
  })

  it('sanitizeParams：空白/超长键丢弃，超长值截断，最多 32 个', () => {
    const many: Record<string, number> = {}
    for (let i = 0; i < 40; i++) many[`p${i}`] = i
    const out = sanitizeParams({ '  ': 1, ['k'.repeat(65)]: 1, s: 'x'.repeat(600), ...many })
    expect(out).toBeTruthy()
    expect(Object.keys(out as Record<string, unknown>)).toHaveLength(32)
    expect((out as Record<string, string>).s).toHaveLength(512)
    expect(Object.keys(out as Record<string, unknown>)).not.toContain('')
    expect(Object.keys(out as Record<string, unknown>)).not.toContain('k'.repeat(65))
  })
})
