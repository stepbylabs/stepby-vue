/**
 * 报表图表卡的失败语义（b109）。
 *
 * 立的案：`ChartCard.load()` 失败时 `loadError` 只写进 ref、模板**从不渲染它**，同时
 * `rows.value = []` ⇒ 一次取数失败被显示成"无可渲染数据"（和真的没有数据一模一样），
 * 且已经画好的图/表连同旧结论一起被抹掉。本文件钉住：
 * ① 成功过再失败 ⇒ 旧值保留 + 横幅写明"几点的数据"（含 HH:mm:ss），不得出现空态/失败占位；
 * ② 从未成功过就失败 ⇒ 失败态 + 重试入口，不得伪装成空态；
 * ③ 换数据集（查询身份变了）⇒ 旧值先丢，失败时不得把上一个数据集的结果当成新的；
 * ④ 后发先回：旧请求的结局一律作废。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

const hoisted = vi.hoisted(() => {
  const setOption = vi.fn()
  return {
    previewDataset: vi.fn(),
    setOption,
    getChart: vi.fn(async (_el?: unknown) => ({ setOption })),
    dispose: vi.fn((_el?: unknown) => {})
  }
})

vi.mock('@/api/report', () => ({
  previewDataset: (...a: unknown[]) => hoisted.previewDataset(...a)
}))

vi.mock('@/composables/useChart', async (orig) => ({
  ...(await orig<typeof import('@/composables/useChart')>()), // b215：保留顶层纯函数 withDarkOption 真实实现
  useChart: () => ({
    getChart: (el: HTMLElement) => hoisted.getChart(el),
    resize: vi.fn(),
    dispose: (el?: HTMLElement) => hoisted.dispose(el)
  })
}))
// b215：ChartCard 的 isDark 重绘触发走 settingsStore；测试桩无 pinia，按全仓统一口径补 mock。
// withDarkOption 是 useChart 顶层纯函数（未被本 mock 覆盖），走真实实现读 document class，jsdom 安全。
vi.mock('@/store/modules/settings', () => ({
  default: () => ({ isDark: false })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${String(p.time)}` : k)
    })
  }
})

import ChartCard from './ChartCard.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-table': {
    props: ['data', 'size', 'maxHeight'],
    template: '<div class="table-stub">{{ JSON.stringify(data) }}</div>'
  },
  'el-table-column': { template: '<div />' },
  'el-button': { template: '<button><slot /></button>' },
  'el-alert': {
    props: ['title'],
    template: '<div class="alert-stub">{{ title }}<slot /></div>'
  }
}

// b449：`v-loading` 是 Element Plus 指令，jsdom 挂载时必须显式提供，
// 否则组件渲染不完整（`Failed to resolve directive: loading`）——
// 那样"加载态是否存在"就永远测不到，本文件新增的加载态判据会是假绿。
// 用最简实现：把 loading 值写到 data 属性上，断言可直接读。
const vLoading = {
  mounted(el: HTMLElement, binding: { value?: boolean }) {
    el.dataset.loading = String(binding.value === true)
  },
  updated(el: HTMLElement, binding: { value?: boolean }) {
    el.dataset.loading = String(binding.value === true)
  }
}

const globalOptions = { stubs, directives: { loading: vLoading } }

const chart = (datasetId: number) => ({
  chartId: 'c1',
  chartType: 'table' as const,
  datasetId,
  title: '明细',
  span: 12 as const
})

type Vm = { reload: () => Promise<void> }

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.getChart.mockReset()
  hoisted.getChart.mockImplementation(async () => ({ setOption: hoisted.setOption }))
  hoisted.previewDataset.mockResolvedValue({
    data: { columns: ['amount'], rows: [{ amount: 10 }] }
  })
})

async function mountCard(datasetId = 1): Promise<VueWrapper> {
  const w = mount(ChartCard, { props: { chart: chart(datasetId) }, global: globalOptions })
  await flushPromises()
  return w
}

function vmOf(w: VueWrapper): Vm {
  return w.vm as unknown as Vm
}

describe('报表图表卡：取数失败不得伪装成"没有数据"', () => {
  it('成功过再失败 ⇒ 旧值保留 + 横幅写明"几点的数据"', async () => {
    const w = await mountCard()
    expect(w.find('.table-stub').text()).toContain('"amount":10')
    expect(w.text()).not.toContain('rp.chartLoadFail')

    hoisted.previewDataset.mockRejectedValueOnce(new Error('down'))
    await vmOf(w).reload()
    await flushPromises()

    // 旧表格继续展示（断言表格内容，不用整页文本——时钟 HH:mm:ss 里也可能出现 "10"）
    expect(w.find('.table-stub').text()).toContain('"amount":10')
    // 横幅说明时效（含时刻），而不是空态或失败占位
    expect(w.text()).toContain('common.staleDataHintAt:')
    expect(w.text()).toMatch(/\d{2}:\d{2}:\d{2}/)
    expect(w.text()).not.toContain('rp.chartLoadFail')
    expect(w.text()).not.toContain('rp.chartEmptyHint')
  })

  it('从未成功过就失败 ⇒ 失败态 + 重试入口，不得伪装成空态', async () => {
    hoisted.previewDataset.mockRejectedValueOnce(new Error('down'))
    const w = await mountCard()

    expect(w.text()).toContain('rp.chartLoadFail')
    expect(w.text()).toContain('common.retry')
    expect(w.text()).not.toContain('rp.chartEmptyHint')
    expect(w.text()).not.toContain('common.staleDataHintAt:')
  })

  it('换数据集先丢快照：新数据集失败时不得展示上一个数据集的结果', async () => {
    const w = await mountCard(1)
    expect(w.find('.table-stub').text()).toContain('"amount":10')

    hoisted.previewDataset.mockRejectedValueOnce(new Error('down'))
    await w.setProps({ chart: chart(2) })
    await flushPromises()

    expect(w.find('.table-stub').text()).not.toContain('"amount":10')
    expect(w.text()).toContain('rp.chartLoadFail')
    expect(w.text()).not.toContain('common.staleDataHintAt:')
  })

  it('后发先回：先发的旧请求晚到也不得覆盖后发的结局', async () => {
    const w = await mountCard()
    const vm = vmOf(w)

    const slow = deferred<{ data: { columns: string[]; rows: Record<string, unknown>[] } }>()
    hoisted.previewDataset
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ data: { columns: ['amount'], rows: [{ amount: 99 }] } })
    const first = vm.reload()
    const second = vm.reload()
    await second
    await flushPromises()
    expect(w.text()).toContain('99')

    slow.resolve({ data: { columns: ['amount'], rows: [{ amount: 10 }] } })
    await first
    await flushPromises()
    expect(w.text()).toContain('99')
    expect(w.text()).not.toContain('"amount":10')
    expect(w.text()).not.toContain('common.staleDataHintAt:')
  })
})

describe('报表图表卡：展示字段与取数字段分开（b110）', () => {
  const barChart = () => ({
    chartId: 'c9',
    chartType: 'bar' as const,
    datasetId: 3,
    title: '标题A',
    span: 12 as const,
    xField: 'label',
    yField: 'amount'
  })

  async function mountReactive() {
    // bar 类型要真正画出 option，行里必须有 xField 指向的类目列（label 为空 ⇒ option 为 null）
    hoisted.previewDataset.mockResolvedValue({
      data: { columns: ['label', 'amount', 'total'], rows: [{ label: 'A', amount: 10, total: 20 }] }
    })
    // 设计器属性面板是「原地改字段」而不是整体替换，必须用同一个 reactive 对象复现
    const chartObj = reactive(barChart())
    const w = mount(ChartCard, { props: { chart: chartObj }, global: globalOptions })
    await flushPromises()
    return { w, chartObj }
  }

  it('只改标题：不重新取数、不重画图表（纯展示字段）', async () => {
    const { w, chartObj } = await mountReactive()
    expect(hoisted.previewDataset).toHaveBeenCalledTimes(1)
    const setOptionCalls = hoisted.setOption.mock.calls.length

    chartObj.title = '标题B'
    await flushPromises()
    // 标题是模板直接读的，必须立刻反映
    expect(w.text()).toContain('标题B')
    // 关键：属性面板每敲一个字都不该再打一次数据集查询
    expect(hoisted.previewDataset, '纯展示字段不得触发重新取数').toHaveBeenCalledTimes(1)
    expect(hoisted.setOption.mock.calls.length, '标题不参与 option 构建，无需重画').toBe(setOptionCalls)
  })

  it('改字段绑定：用已有行本地重画，不重新取数', async () => {
    const { chartObj } = await mountReactive()
    const setOptionCalls = hoisted.setOption.mock.calls.length

    chartObj.yField = 'total'
    await flushPromises()
    expect(hoisted.previewDataset, '换字段不等于换数据源').toHaveBeenCalledTimes(1)
    expect(hoisted.setOption.mock.calls.length, '绑定变了必须重画').toBeGreaterThan(setOptionCalls)
  })

  it('b546：字段快改时旧重绘晚到不得覆盖新图（容器就绪 await 后复核最新票）', async () => {
    const { chartObj } = await mountReactive()
    hoisted.setOption.mockClear()
    const slow = deferred<{ setOption: typeof hoisted.setOption }>()
    hoisted.getChart.mockReturnValueOnce(slow.promise)

    chartObj.yField = 'total'
    await flushPromises()
    expect(hoisted.setOption, '仍等容器就绪时尚未落图').not.toHaveBeenCalled()

    // 第二次改字段触发新重绘并立即拿到容器：新图先落
    chartObj.yField = 'amount'
    await flushPromises()
    expect(hoisted.setOption).toHaveBeenCalledTimes(1)
    const latestOption = hoisted.setOption.mock.calls[0]?.[0] as {
      series: Array<{ data: unknown[] }>
    }
    expect(latestOption.series[0]?.data).toEqual([10])

    // 旧重绘的 getChart 此时才返回：不得再把 total 的旧 option 盖到新图上
    slow.resolve({ setOption: hoisted.setOption })
    await flushPromises()
    expect(hoisted.setOption).toHaveBeenCalledTimes(1)
  })

  it('换数据集：必须重新取数（对照组，证明上面两条不是"什么都不听"）', async () => {
    const { chartObj } = await mountReactive()
    expect(hoisted.previewDataset).toHaveBeenCalledTimes(1)

    chartObj.datasetId = 4
    await flushPromises()
    expect(hoisted.previewDataset).toHaveBeenCalledTimes(2)
    expect(hoisted.previewDataset).toHaveBeenLastCalledWith(expect.objectContaining({ datasetId: 4 }))
  })

  it('参数化数据集：参数按图表配置传给 preview，参数变化重新取数（b224）', async () => {
    hoisted.previewDataset.mockResolvedValue({
      data: { columns: ['amount'], rows: [{ amount: 10 }] }
    })
    const chartObj = reactive({
      chartId: 'c1',
      chartType: 'table' as const,
      datasetId: 7,
      title: '明细',
      span: 12 as const,
      params: { days: 7 } as Record<string, string | number | boolean>
    })
    const w = mount(ChartCard, { props: { chart: chartObj }, global: globalOptions })
    await flushPromises()

    expect(hoisted.previewDataset).toHaveBeenCalledWith({ datasetId: 7, params: { days: 7 } })

    const before = hoisted.previewDataset.mock.calls.length
    chartObj.params = { days: 30 }
    await flushPromises()
    expect(
      hoisted.previewDataset.mock.calls.length,
      '参数是取数身份的一部分：改参数必须重新请求，否则界面写着 30 天、数据还是 7 天'
    ).toBe(before + 1)
    expect(hoisted.previewDataset).toHaveBeenLastCalledWith({ datasetId: 7, params: { days: 30 } })

    // 身份变了但取数失败：不得把"7 天的数"配着"30 天的配置"继续展示（b109 同一条规则）
    hoisted.previewDataset.mockRejectedValueOnce(new Error('down'))
    chartObj.params = { days: 60 }
    await flushPromises()
    expect(w.find('.table-stub').text()).not.toContain('"amount":10')
    expect(w.text()).toContain('rp.chartLoadFail')
    expect(w.text()).not.toContain('common.staleDataHintAt:')
  })
})

/**
 * b449：加载态不得冒充"没有数据"。
 *
 * 立的案：`ChartCard` 的 `loading` 原先只用于**隐藏**失败态与空态，
 * 三条渲染分支在加载期全都没有任何加载指示：
 * - `stat` 分支 `statValue ?? '—'` ⇒ 加载期画一个破折号，与"该指标真的没有值"同形；
 * - `table` 分支 `:data="rows"`（空数组）⇒ 空表，与"查不到数据"同形；
 * - echarts 分支 300px 容器 ⇒ 纯空白，与"渲染坏了"同形。
 *
 * 这与同文件失败态注释里立的规矩（"不得伪装成'没有数据'"）是同一条原则，
 * 只是加载态漏了。本判据钉住：**加载期间必须能看出"正在加载"**。
 *
 * 反向控制：加载完成后遮罩必须消失（否则就成了"永远转圈"的另一种伪装）。
 */
describe('报表图表卡：加载态不得冒充没有数据（b449）', () => {
  beforeEach(() => {
    hoisted.previewDataset.mockReset()
    hoisted.setOption.mockReset()
  })

  it('stat 分支：加载期显示加载态、且不画占位破折号', async () => {
    let resolvePreview: ((v: unknown) => void) | null = null
    hoisted.previewDataset.mockImplementation(
      () =>
        new Promise((r) => {
          resolvePreview = r
        })
    )
    const chartObj = { chartId: 'c9', chartType: 'stat' as const, datasetId: 1, title: '总数', span: 12 as const }
    const w = mount(ChartCard, { props: { chart: chartObj }, global: globalOptions })
    await flushPromises()

    // 加载中：容器必须带 loading 标记
    const loadingHost = w.find('[data-loading="true"]')
    expect(loadingHost.exists(), '加载期间必须有加载指示（否则用户分不清"在加载"与"没有值"）').toBe(true)
    // 且不得显示占位破折号
    expect(w.text()).not.toContain('—')

    resolvePreview!({ data: { columns: ['total'], rows: [{ total: 42 }] } })
    await flushPromises()
    // 加载完成：遮罩必须消失。
    // 不断言具体数值——`statValue` 的解析由 `buildStatValue` 负责、已有其它用例覆盖；
    // 本判据只钉"加载态能不能看出在加载"，把数据解析混进来会让失败原因不可分辨。
    expect(w.find('[data-loading="true"]').exists(), '加载完成后遮罩必须消失').toBe(false)
    // 但"加载中不画占位破折号"这条必须保留：完成后可以重新出现破折号（真的没值时）
    expect(hoisted.previewDataset).toHaveBeenCalledTimes(1)
  })

  it('table 分支：加载期带加载标记，完成后消失', async () => {
    let resolvePreview: ((v: unknown) => void) | null = null
    hoisted.previewDataset.mockImplementation(
      () =>
        new Promise((r) => {
          resolvePreview = r
        })
    )
    const w = mount(ChartCard, { props: { chart: chart(7) }, global: globalOptions })
    await flushPromises()
    expect(w.find('[data-loading="true"]').exists(), '空表会冒充"查不到数据"，加载期必须有指示').toBe(true)

    resolvePreview!({ data: { columns: ['amount'], rows: [{ amount: 10 }] } })
    await flushPromises()
    expect(w.find('[data-loading="true"]').exists(), '加载完成后遮罩必须消失').toBe(false)
    expect(w.find('.table-stub').text(), '加载完成后数据必须落到表格').toContain('"amount":10')
  })
})
