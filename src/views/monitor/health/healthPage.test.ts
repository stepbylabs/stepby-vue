/**
 * 监控健康页失败可见性回归锁（b98）。
 *
 * 立的案：`/metrics` 与连接池状态是 best-effort 支路，失败时原先只在
 * `metricsData.available=false` / `dbPool=null` 上留一个"空白"，页面既不标错也不提示；
 * 首次加载失败还会一直停在"加载中"。运维看到的"指标空白/连接池 0"与真实采集结果同形。
 *
 * 本文件钉四件事：
 * 1. 全成功 ⇒ 不得出现错误条（对照组：修法不得把正常轮变成每轮告警）；
 * 2. 指标摘要失败 ⇒ 错误条可见，且主链路数据照常渲染（两件事互不吞没）；
 *    （b138：指标改走 `GET /monitor/metrics-summary`——`/metrics` 在配置运维令牌后
 *     对浏览器恒 401，用裸 fetch 的旧实现使这些部署上"永久空白"；夹具随之改为
 *     该接口的失败，而不是 `fetch` 的失败）
 * 3. 连接池失败 **或 200 而无载荷** ⇒ 错误条可见（分母是两路，不是"只看指标"；
 *    `!!data` 而非"没抛错"——后端 200 但没给数据同样是"没读到"）；
 * 4. 成功轮 ⇒ 卡片渲染的是这次响应的值（正向对照，证明前三条不是"永远报错"换来的）；
 * 5. 主链路失败 ⇒ 错误条可见；重试成功后错误条消失（提示必须有动作通道）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  getDbPool: vi.fn(),
  getMetricsSummary: vi.fn()
}))

vi.mock('@/utils/request', () => ({
  default: (...a: unknown[]) => hoisted.request(...a)
}))

vi.mock('@/api/monitor/server', () => ({
  getDbPool: (...a: unknown[]) => hoisted.getDbPool(...a),
  getMetricsSummary: (...a: unknown[]) => hoisted.getMetricsSummary(...a)
}))

vi.mock('@/composables/useMotion', () => ({
  useMotionPresets: () => ({ fadeInUp: {}, staggerChildren: () => ({}) })
}))

vi.mock('@/composables/useAutoRefresh', () => ({
  useAutoRefresh: () => {}
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import HealthPage from './index.vue'

const stubs = {
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-button': {
    props: ['disabled', 'loading'],
    emits: ['click'],
    template: '<button class="btn-stub" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': {
    props: ['title'],
    template: '<div class="alert-stub">{{ title }}<slot /></div>'
  },
  'el-tag': { template: '<span><slot /></span>' },
  'el-icon': { template: '<span><slot /></span>' },
  'el-descriptions': { template: '<div><slot /></div>' },
  'el-descriptions-item': { template: '<div><slot /></div>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-progress': { template: '<div />' },
  'el-switch': { template: '<div />' },
  'el-empty': { template: '<div />' }
}

const healthVo = { status: 'UP', db: 'UP', redis: 'UP', version: '0.3.0', diskSpace: 'UP' }
/**
 * `DbPoolInfo` 的真实形状（`src/api/monitor/server.ts` 与后端 `handler/monitor_server_handler.rs`
 * 的 `#[serde(rename_all = "camelCase")]` 逐字段对齐）。
 *
 * 这一枚夹具在 b156 之前是 `{ url, maxActive, active }`——那是 Druid 时代的形状，页面一个字段
 * 都不消费，于是"连接池这一格的取值到底有没有被模板读过"在单测里**结构性不可见**（㉓：
 * 按被测方的注释造夹具，而不是按它的产出码造）。
 */
const dbPoolVo = { dbKind: 'sqlite', poolSize: 5, numIdle: 3, busy: 2, maxConn: 10 }
const serverVo = {
  cpu: { cpuNum: 4, cpuUsage: 12.5, sys: 1, free: 3 },
  mem: { total: 16, used: 8, free: 8, usage: 50 },
  sys: { computerName: 'dev', osName: 'Windows', computerIp: '127.0.0.1', osArch: 'x64', userDir: 'D:/app' },
  jvm: { startTime: '2026-10-27 00:00:00', runTime: '1小时' },
  sysFiles: []
}

function mountPage() {
  return mount(HealthPage, {
    global: {
      stubs,
      directives: { motion: {}, loading: {} }
    }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.request.mockReset()
  hoisted.getDbPool.mockReset()
  hoisted.getMetricsSummary.mockReset()
  hoisted.request.mockImplementation(async (cfg: { url: string }) =>
    cfg.url === '/health' ? { data: healthVo } : { data: serverVo }
  )
  hoisted.getDbPool.mockResolvedValue({ data: dbPoolVo })
  hoisted.getMetricsSummary.mockResolvedValue({
    data: { dbBackend: 'sqlite', dbConnected: true, uptimeSeconds: 100, rssBytes: 1, vmsBytes: 2 }
  })
})

describe('监控健康页：运行时长读数来自「采样 + 墙钟差」（b156 项 #51）', () => {
  /**
   * 这一组的立项不是"换个更优雅的写法"：旧实现是页内 `setInterval` 每秒 `+1`，
   * 于是隐藏标签页被节流时读数**偏小**、keep-alive 切走不卸载时**偏大**——两个方向都由
   * 环境决定，而屏上没有任何一处说得出来（AGENTS ④ 那条"不得由环境决定结论"在展示面上）。
   * 这里判的是"页面上那个数是不是这次采样的值往下走"，通道本身的行为由
   * `composables/useUptimeClock.test.ts` 逐条钉住，两侧不互相顶班。
   */
  function mountWithClock() {
    // 假定时器必须同时接管 Date 与 setTimeout：这一族的结论是"墙钟走了几秒"，
    // 只 fake 一边就变成"用真墙钟配假拍子"，红出来的是夹具不是产品。
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    return mount(HealthPage, { global: { stubs, directives: { motion: {}, loading: {} } } })
  }

  afterEach(() => {
    // 复位必须无条件：断言红在中间时若靠用例自己收尾，假定时器会被带进下一支，
    // 下一支的 `flushPromises` 就永远等不到（"上一支红、下一支假红"是同一枚事故的两个面）。
    vi.useRealTimers()
  })

  it('采样成功后按墙钟推进，且模板消费的是这条通道（不是页内自己数的拍）', async () => {
    const wrapper = mountWithClock()
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as unknown as { uptimeSeconds: number }
    // 夹具给的是 100 秒：读数必须以这次采样为基准，而不是从 0 数起
    expect(vm.uptimeSeconds).toBe(100)
    expect(
      wrapper.find('.uptime').text(),
      '有读数时模板必须走格式化分支（旧形状里这里由本地 tick 决定，采样值根本不参与）'
    ).not.toMatch(/-$/)

    await vi.advanceTimersByTimeAsync(3000)
    expect(vm.uptimeSeconds, '采样之后每秒按墙钟差前进').toBe(103)
    wrapper.unmount()
  })

  it('指标摘要失败 ⇒ 读数停在 0 并显示占位（一次失败的采样不得被数成"已经在跑"）', async () => {
    hoisted.getMetricsSummary.mockRejectedValue(new Error('metrics summary failed'))
    const wrapper = mountWithClock()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(30_000)
    const vm = wrapper.vm as unknown as { uptimeSeconds: number }
    // 本地自增的形状在这里会给出 30——那是把"没取到"显示成"运行了 30 秒"（㊷ 的镜像）
    expect(vm.uptimeSeconds, '没采样成功就没有基准：不得凭空造秒数').toBe(0)
    // 占位由通道那一维（`calibrated`）决定，**不是**由"读数是不是 0"决定——见下面两支。
    expect(wrapper.find('.uptime').text(), '从未采样成功 ⇒ 才是占位').toMatch(/-$/)
    wrapper.unmount()
  })

  it('成功采样且真的是 0 秒 ⇒ 屏上不得是占位（把"有"说成"没有"是同族的反方向）', async () => {
    // 服务端刚起来不到一秒：`stepby_uptime_seconds` 的真实值就是 0。旧模板写
    // `if (s <= 0) return '-'`，于是这一次**成功**采样被显示成"没读到"——
    // 与上面那支共用同一个 0，只有 `calibrated` 能分开两者（㉔：判据的参考面
    // 必须能区分两个形状，否则两支用例在同一实现上同绿）。
    hoisted.getMetricsSummary.mockResolvedValue({
      data: { dbBackend: 'sqlite', dbConnected: true, uptimeSeconds: 0, rssBytes: 1, vmsBytes: 2 }
    })
    const wrapper = mountWithClock()
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as unknown as { uptimeSeconds: number }
    expect(vm.uptimeSeconds, '采到了 0 就是 0，通道不得把它当成"没采到"').toBe(0)
    expect(wrapper.find('.uptime').text(), '0 秒也要走格式化分支（屏上是时长，不是占位）').not.toMatch(/-$/)
    await vi.advanceTimersByTimeAsync(2000)
    expect(vm.uptimeSeconds, '0 秒基准照常按墙钟走').toBe(2)
    wrapper.unmount()
  })

  it('成功后再失败 ⇒ 不得把旧样本配新时刻重新钉锚（每失败一轮就往后钉一次）', async () => {
    const wrapper = mountWithClock()
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as unknown as { uptimeSeconds: number; loadHealth?: () => Promise<void> }
    expect(vm.uptimeSeconds).toBe(100)
    await vi.advanceTimersByTimeAsync(5000)
    expect(vm.uptimeSeconds).toBe(105)
    expect(typeof vm.loadHealth, '取不到"再跑一轮"的入口 ⇒ 这一支什么都没判（零捕获不得读成通过，⑥）').toBe('function')

    // 第二轮采样失败：`loadMetrics` 只把 available 置假，`uptimeSeconds` 保留上一次成功的 100
    //（㊷①"失败且已有旧值"要保留旧值）。旧写法在这里仍会拿那条旧样本调 calibrate(100)，
    // 等于给 5 秒前的读数配一个**新的采样时刻**——每失败一轮往后钉一次，屏上的数就停在
    // 故障前那一刻而页面看起来"还在往前走"，把"没采到"显示成"还在跑"。
    hoisted.getMetricsSummary.mockRejectedValue(new Error('metrics summary failed'))
    await vm.loadHealth!()
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-test="health-load-error"]').exists(), '这一轮确实失败了（活性自证）').toBe(true)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(vm.uptimeSeconds, '失败轮不重钉锚点：从最后一次真采样继续走（105 + 10）').toBe(115)
    expect(wrapper.find('.uptime').text(), '已有旧读数时失败轮不得退回占位（那是把"有"清成"没有"）').not.toMatch(/-$/)
    wrapper.unmount()
  })
})

describe('监控健康页：支路失败必须可见', () => {
  it('全成功：不出现错误条（对照组）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('UP')
    wrapper.unmount()
  })

  it('指标摘要失败：错误条可见且主链路数据照常渲染', async () => {
    hoisted.getMetricsSummary.mockRejectedValue(new Error('metrics summary failed'))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('UP')
    wrapper.unmount()
  })

  it('连接池失败：错误条同样可见（两路都算失败）', async () => {
    hoisted.getDbPool.mockRejectedValue(new Error('db pool failed'))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('连接池 200 但没有载荷：同样算没读到，错误条必须可见（b133 ②：loaded 取 `!!data`）', async () => {
    // 夹具形状就是"后端 200 而 data 缺席"：旧实现 `return true` 把这一支签成成功，
    // 于是页面既不标错也不提示，而连接池那一格整块消失——"没读到"被显示成"这一项不存在"。
    hoisted.getDbPool.mockResolvedValue({ code: 200, msg: '操作成功' })
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('连接池成功：卡片与占比取的是这次响应的值（夹具形状 = 生产产出形状，㉓）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(false)
    expect(wrapper.text(), 'dbKind 必须真渲染出来（旧夹具的字段一个都不被模板消费，绿着假）').toContain('sqlite')
    const vm = wrapper.vm as unknown as { busyPercent: number; idlePercent: number }
    expect(vm.busyPercent, '忙碌占比取这次的 2 / 5').toBe(40)
    expect(vm.idlePercent, '空闲占比取这次的 3 / 5').toBe(60)
    wrapper.unmount()
  })

  it('主链路失败：错误条可见，重试成功后消失', async () => {
    let fail = true
    hoisted.request.mockImplementation(async (cfg: { url: string }) => {
      if (fail) throw new Error('network down')
      return cfg.url === '/health' ? { data: healthVo } : { data: serverVo }
    })
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(true)

    fail = false
    const retryBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.retry'))
    expect(retryBtn).toBeTruthy()
    await retryBtn!.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('UP')
    wrapper.unmount()
  })

  it('并发轮：旧轮指标/连接池迟到失败不得覆盖新轮成功读数（b611）', async () => {
    let resolveOldMetrics: (v: unknown) => void = () => {}
    let rejectOldDbPool: (e: unknown) => void = () => {}
    hoisted.getMetricsSummary.mockImplementationOnce(() => new Promise((resolve) => (resolveOldMetrics = resolve)))
    hoisted.getDbPool.mockImplementationOnce(() => new Promise((_, reject) => (rejectOldDbPool = reject)))

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as { loadHealth: () => Promise<void> }

    // 第二轮（手动重试/定时轮询）先完成：拿到新库种与旧接口地址完全不同的快照
    hoisted.getMetricsSummary.mockResolvedValueOnce({
      data: { dbBackend: 'postgresql', dbConnected: true, uptimeSeconds: 222, rssBytes: 9, vmsBytes: 10 }
    })
    hoisted.getDbPool.mockResolvedValueOnce({
      data: { dbKind: 'postgresql', poolSize: 8, numIdle: 6, busy: 2, maxConn: 8 }
    })
    const second = vm.loadHealth()
    await flushPromises()
    expect(wrapper.text()).toContain('postgresql')
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(false)

    // 第一轮迟到：指标带旧值成功、连接池失败，均不得污染第二轮已落地的状态
    resolveOldMetrics({
      data: { dbBackend: 'sqlite', dbConnected: false, uptimeSeconds: 11, rssBytes: 1, vmsBytes: 2 }
    })
    rejectOldDbPool(new Error('old db pool failed'))
    await second
    await flushPromises()

    expect(wrapper.text()).toContain('postgresql')
    expect(wrapper.text()).not.toContain('sqlite')
    expect(wrapper.find('[data-test="health-load-error"]').exists()).toBe(false)
    const state = wrapper.vm as unknown as {
      metricsData: { available: boolean; uptimeSeconds: number | null }
      dbPool: { dbKind: string } | null
    }
    expect(state.metricsData.available).toBe(true)
    expect(state.metricsData.uptimeSeconds).toBe(222)
    expect(state.dbPool?.dbKind).toBe('postgresql')
    wrapper.unmount()
  })
})
