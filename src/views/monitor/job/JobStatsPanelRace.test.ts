/**
 * JobStatsPanel「后发先回」竞态回归锁（b195）。
 *
 * 立的案：切换 days（7→14，两个 @change/@click 都会触发 load）时，若先发的旧请求
 * 响应晚于新请求到达，旧实现会在它的 try 分支里把 stats 写回旧天数的数据，并在 finally
 * 里关掉 loading；loadError 也可能被旧响应改写。结果是下拉框写着 14 天、统计卡却是
 * 7 天的数据（且失败条/骨架屏状态错乱）。本文件用可手动 resolve 的 Promise 模拟"旧响应
 * 晚于新响应到达"，断言面板最终只认最后一次请求的数据与状态。
 *
 * 证伪：把 load() 里的 loadGuard.begin()/isCurrent 三处判票去掉，第一例的 stats
 * 会被旧响应改回 windowDays=7 ⇒ 精确变红；第二例旧错误响应会重新点亮 loadError。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const hoisted = vi.hoisted(() => ({
  getJobLogStats: vi.fn()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  // b211：组件 watchEffect 读 locale.value 触发图表随语言重绘，桩须带上响应式 locale
  return { ...actual, useI18n: () => ({ t: (k: string) => k, locale: ref('zh-CN') }) }
})
vi.mock('@/api/monitor/jobLog', () => ({
  getJobLogStats: (...a: unknown[]) => hoisted.getJobLogStats(...a)
}))
vi.mock('@/utils/echarts', () => ({
  default: { init: () => ({ setOption: vi.fn(), dispose: vi.fn() }) }
}))
// b215：JobStatsPanel 的 isDark 重绘触发走 settingsStore；测试桩无 pinia，按全仓统一口径补 mock。
vi.mock('@/store/modules/settings', () => ({
  default: () => ({ isDark: false })
}))

import JobStatsPanel from './JobStatsPanel.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-button': { template: '<button><slot /></button>' },
  'el-alert': { template: '<div><slot name="title" /><slot /></div>' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-empty': { template: '<div />' },
  SkeletonTable: { template: '<div class="skeleton" />' }
}

type Deferred<T = unknown> = { resolve: (v: T) => void; reject: (e: unknown) => void }

const stats = (windowDays: number) => ({
  data: {
    windowDays,
    total: windowDays * 10,
    success: windowDays * 9,
    failed: windowDays,
    successRate: 90,
    avgMs: 100,
    maxMs: 500,
    truncated: false,
    daily: [],
    topFailures: []
  }
})

function mountPanel() {
  return shallowMount(JobStatsPanel, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('JobStatsPanel 统计切换竞态（b195）', () => {
  it('旧请求（7 天）晚于新请求（14 天）到达：面板最终只认最新的 14 天数据', async () => {
    const pending: Array<Deferred> = []
    hoisted.getJobLogStats.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          pending.push({ resolve, reject })
        })
    )

    const wrapper = mountPanel()
    await flushPromises() // onMounted 的 load() 发出第 1 个请求（7 天）
    const vm = wrapper.vm as unknown as { days: number; stats: { windowDays: number } | null; load: () => void }
    expect(pending).toHaveLength(1)

    // 切换 days 到 14 并触发新的 load（模拟 @change="load"）
    vm.days = 14
    vm.load()
    await flushPromises()
    expect(pending).toHaveLength(2)

    // 新请求（14 天）先返回
    pending[1].resolve(stats(14))
    await flushPromises()
    expect(vm.stats?.windowDays).toBe(14)

    // 旧请求（7 天）后返回——无守卫实现会在这里把 stats 改回 7 天
    pending[0].resolve(stats(7))
    await flushPromises()
    expect(vm.stats?.windowDays).toBe(14)
  })

  it('旧请求的失败响应晚到：不得重新点亮 loadError（新请求已成功）', async () => {
    const pending: Array<Deferred> = []
    hoisted.getJobLogStats.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          pending.push({ resolve, reject })
        })
    )

    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      days: number
      loadError: boolean
      load: () => void
    }

    vm.days = 14
    vm.load()
    await flushPromises()

    // 新请求成功
    pending[1].resolve(stats(14))
    await flushPromises()
    expect(vm.loadError).toBe(false)

    // 旧请求失败后到——无守卫实现会在 catch 里把 loadError 重新置 true
    pending[0].reject(new Error('stale failure'))
    await flushPromises()
    expect(vm.loadError).toBe(false)
  })

  it('正控：单次取数成功正常渲染，失败正常点亮 loadError', async () => {
    hoisted.getJobLogStats.mockResolvedValueOnce(stats(7))
    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as { stats: { windowDays: number } | null; loadError: boolean; load: () => void }
    expect(vm.stats?.windowDays).toBe(7)
    expect(vm.loadError).toBe(false)

    hoisted.getJobLogStats.mockRejectedValueOnce(new Error('boom'))
    vm.load()
    await flushPromises()
    expect(vm.loadError).toBe(true)
    // 失败保留旧统计（b109 分岔）
    expect(vm.stats?.windowDays).toBe(7)
    // b708：同窗口刷新失败说明屏上是几点的数据，而不是无时效的"加载失败"
    expect(wrapper.text()).toContain('common.staleDataHintAt')
  })

  it('b708 切换窗口后新请求失败：旧窗口统计必须清空，且不得回落骨架屏', async () => {
    hoisted.getJobLogStats.mockResolvedValueOnce(stats(7))
    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as {
      days: number
      stats: { windowDays: number } | null
      loadError: boolean
      loading: boolean
      lastSuccessAt: number | null
      load: () => void
    }
    expect(vm.stats?.windowDays).toBe(7)
    expect(vm.lastSuccessAt).not.toBeNull()

    vm.days = 14
    hoisted.getJobLogStats.mockRejectedValueOnce(new Error('down14'))
    vm.load()
    await flushPromises()

    expect(vm.stats).toBeNull()
    expect(vm.lastSuccessAt).toBeNull()
    expect(vm.loadError).toBe(true)
    expect(vm.loading).toBe(false)
    expect(wrapper.find('.skeleton').exists()).toBe(false)
    expect(wrapper.text()).toContain('common.loadFailed')
    expect(wrapper.text()).not.toContain('common.staleDataHintAt')
  })

  it('b708 首次取数失败：失败条可见，骨架屏不得一直转（旧实现 v-else 恒渲染骨架）', async () => {
    hoisted.getJobLogStats.mockRejectedValueOnce(new Error('down'))
    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as { stats: unknown; loadError: boolean; loading: boolean }
    expect(vm.stats).toBeNull()
    expect(vm.loadError).toBe(true)
    expect(vm.loading).toBe(false)
    expect(wrapper.find('.skeleton').exists()).toBe(false)
    expect(wrapper.text()).toContain('common.loadFailed')
  })

  it('b708 卸载后在途响应不得写回状态', async () => {
    let resolvePending!: (v: unknown) => void
    hoisted.getJobLogStats.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve
        })
    )
    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as { stats: unknown; loadError: boolean }
    wrapper.unmount()
    resolvePending(stats(7))
    await flushPromises()
    expect(vm.stats).toBeNull()
    expect(vm.loadError).toBe(false)
  })
})
