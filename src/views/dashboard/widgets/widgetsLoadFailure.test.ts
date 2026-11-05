/**
 * 看板小组件的"取数失败不骗人"回归锁（b107）。
 *
 * 立的案：StatCards / RecentOperLog / FlowTodo 三个组件此前在请求失败时分别表现为
 * "全是 0" / "一张空表" / "整块隐藏"，三者都与"真的没有数据"同形。
 * 本文件在组件层钉住三件事：
 * ① 首载失败 ⇒ 出现失败文案 + 重试入口（不是 0 / 不是空表 / 不是隐藏）；
 * ② 点重试且请求成功 ⇒ 恢复真实内容；
 * ③ 失败不会把页面炸掉（load 自己不抛）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  flowPendingCount: vi.fn()
}))

vi.mock('@/utils/request', () => ({
  default: (...a: unknown[]) => hoisted.request(...a)
}))

vi.mock('@/api/flow', () => ({
  flowPendingCount: (...a: unknown[]) => hoisted.flowPendingCount(...a)
}))

vi.mock('@/composables/useAutoRefresh', () => ({ useAutoRefresh: () => {} }))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      // 带参的文案必须把参数也带进可读文本，否则"有几项没取到"那条判据只能判到键名
      t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k),
      te: () => true
    })
  }
})

import StatCardsWidget from './StatCardsWidget.vue'
import RecentOperLogWidget from './RecentOperLogWidget.vue'
import FlowTodoWidget from './FlowTodoWidget.vue'

const stubs = {
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-button': { emits: ['click'], template: '<button class="btn-stub" @click="$emit(\'click\')"><slot /></button>' },
  'el-empty': { props: ['description'], template: '<div class="empty-stub">{{ description }}<slot /></div>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}<slot /></div>' },
  'el-table': {
    props: ['data'],
    template: '<div class="table-stub"><slot /></div>'
  },
  'el-table-column': { template: '<div />' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-icon': { template: '<span><slot /></span>' },
  SkeletonTable: { template: '<div class="skeleton-stub" />' },
  StatCards: { props: ['stats'], template: '<div class="stat-cards-stub">{{ JSON.stringify(stats) }}</div>' }
}

const globalOptions = {
  stubs,
  directives: { loading: {} }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('StatCardsWidget：失败不得显示成 0', () => {
  it('首载失败 ⇒ 失败文案 + 重试；重试成功后显示真实数据', async () => {
    hoisted.request.mockRejectedValueOnce(new Error('down'))
    const w = mount(StatCardsWidget, { global: globalOptions })
    await flushPromises()
    expect(w.find('.empty-stub').text()).toContain('dashboard.statsLoadFail')
    expect(w.find('.stat-cards-stub').exists()).toBe(false)
    const retry = w.find('.empty-stub .btn-stub')
    expect(retry.exists()).toBe(true)

    hoisted.request.mockResolvedValueOnce({ data: { totalUsers: 5, totalRoles: 2 } })
    await retry.trigger('click')
    await flushPromises()
    expect(w.find('.empty-stub').exists()).toBe(false)
    expect(w.find('.stat-cards-stub').text()).toContain('"totalUsers":5')
  })

  // b156：后端逐字段可空。整卡请求成功 ≠ 八项都读到了；`null` 一路必须走到底，
  // 否则后端刚分开的两种事实又被界面合成一个数（`EMPTY_STATS` + `|| 0` 就是这次的病灶）。
  it('个别指标为 null ⇒ 交 null 给卡片并给出"有几项没取到"的告警（整卡不得失败）', async () => {
    hoisted.request.mockResolvedValueOnce({
      data: {
        totalUsers: 5,
        newUsersThisWeek: null,
        totalRoles: 2,
        activeRoles: null,
        todayLogins: 9,
        loginFail: 0,
        onlineCount: null,
        todayAnomalyIps: 0
      }
    })
    const w = mount(StatCardsWidget, { global: globalOptions })
    await flushPromises()
    const cards = w.find('.stat-cards-stub').text()
    // 读到了的值一字不改（0 仍是 0，不是 null）
    expect(cards).toContain('"totalUsers":5')
    expect(cards).toContain('"loginFail":0')
    expect(cards).toContain('"todayAnomalyIps":0')
    // 没读到的项保持 null —— 这里没有任何 `|| 0`
    expect(cards).toContain('"newUsers":null')
    expect(cards).toContain('"activeRoles":null')
    expect(cards).toContain('"onlineCount":null')
    // 告警点名数量；整卡不显示成失败态
    const alert = w.find('.alert-stub')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('dashboard.statsPartialMissing')
    expect(alert.text()).toContain('{"count":3}')
    expect(w.find('.empty-stub').exists()).toBe(false)
  })

  it('全部读到 ⇒ 不给告警（对照组：这条判据不是"永远报缺"）', async () => {
    hoisted.request.mockResolvedValueOnce({
      data: {
        totalUsers: 5,
        newUsersThisWeek: 0,
        totalRoles: 2,
        activeRoles: 0,
        todayLogins: 9,
        loginFail: 0,
        onlineCount: 0,
        todayAnomalyIps: 0
      }
    })
    const w = mount(StatCardsWidget, { global: globalOptions })
    await flushPromises()
    expect(w.find('.alert-stub').exists()).toBe(false)
    expect(w.find('.stat-cards-stub').text()).toContain('"newUsers":0')
  })

  it('载荷整体缺席 ⇒ 走失败通道而不是 8 项 null（缺 data 是契约坏了，不是个别读失败）', async () => {
    hoisted.request.mockResolvedValueOnce({})
    const w = mount(StatCardsWidget, { global: globalOptions })
    await flushPromises()
    expect(w.find('.empty-stub').text()).toContain('dashboard.statsLoadFail')
    expect(w.find('.stat-cards-stub').exists()).toBe(false)
  })
})

describe('RecentOperLogWidget：失败不得显示成空表', () => {
  it('首载失败 ⇒ 失败文案 + 重试；重试成功后渲染表格', async () => {
    hoisted.request.mockRejectedValueOnce(new Error('down'))
    const w = mount(RecentOperLogWidget, { global: globalOptions })
    await flushPromises()
    expect(w.find('.empty-stub').text()).toContain('dashboard.recentOperLogLoadFail')
    expect(w.find('.table-stub').exists()).toBe(false)

    hoisted.request.mockResolvedValueOnce({
      data: { recentOperLogs: [{ title: 'x', operName: 'admin', status: 0, costTime: 12 }] }
    })
    await w.find('.empty-stub .btn-stub').trigger('click')
    await flushPromises()
    expect(w.find('.empty-stub').exists()).toBe(false)
    expect(w.find('.table-stub').exists()).toBe(true)
  })

  // b156：后端这一项读失败交的是 `recentOperLogs: null`（`resolve_read` 通道）。
  // 折成 `|| []` 之后，屏幕上的"一张空表"会被运维读成"今天没人操作过"——
  // 与"取数失败"逐像素同形，正是 b90/b107 立的那条纪律在最后一个未覆盖入口上的断面。
  it('字段为缺席/null ⇒ 失败态；空数组 ⇒ 照常渲染表格（两种事实不得同屏）', async () => {
    hoisted.request.mockResolvedValueOnce({ data: {} })
    const failed = mount(RecentOperLogWidget, { global: globalOptions })
    await flushPromises()
    expect(failed.find('.empty-stub').text()).toContain('dashboard.recentOperLogLoadFail')
    expect(failed.find('.table-stub').exists()).toBe(false)

    // 对照组：真的零条日志必须照常出表，否则上面那条判据可以是"这个入口永远失败"
    hoisted.request.mockResolvedValueOnce({ data: { recentOperLogs: [] } })
    const empty = mount(RecentOperLogWidget, { global: globalOptions })
    await flushPromises()
    expect(empty.find('.empty-stub').exists()).toBe(false)
    expect(empty.find('.table-stub').exists()).toBe(true)
  })
})

describe('FlowTodoWidget：失败不得整块消失', () => {
  it('首载失败 ⇒ 组件仍在、给出失败文案 + 重试；重试成功后显示数量', async () => {
    hoisted.flowPendingCount.mockRejectedValueOnce(new Error('down'))
    const w = mount(FlowTodoWidget, { global: globalOptions })
    await flushPromises()
    expect(w.find('.empty-stub').text()).toContain('dashboard.flowTodoLoadFail')
    expect(w.find('.flow-todo').exists()).toBe(false)

    hoisted.flowPendingCount.mockResolvedValueOnce({ data: 4 })
    await w.find('.empty-stub .btn-stub').trigger('click')
    await flushPromises()
    expect(w.find('.empty-stub').exists()).toBe(false)
    expect(w.find('.flow-todo__count').text()).toBe('4')
  })
})
