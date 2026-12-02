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
import { createPinia, setActivePinia } from 'pinia'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  flowPendingCount: vi.fn(),
  getDicts: vi.fn()
}))

vi.mock('@/utils/request', () => ({
  default: (...a: unknown[]) => hoisted.request(...a)
}))

// b445：`RecentOperLogWidget` 改由字典驱动状态列后，组件 setup 会经 `useDict` 发一次
// `/system/dict/data/type/sys_common_status` 请求——它也走 `@/utils/request`。
// 而本文件的 request mock 全是 `mockResolvedValueOnce`（按调用**顺序**出队），
// 字典请求会把本该给 `/dashboard/stats` 的那一份吃掉，于是 8 个用例里 3 个莫名变红
// （表现为"取数失败"）。真实插桩：按 URL 分流，未登记的 URL 由各用例自己的队列处理。
vi.mock('@/api/system/dict/data', () => ({
  getDicts: (type: string) => hoisted.getDicts(type)
}))

vi.mock('@/api/flow', () => ({
  flowPendingCount: (...a: unknown[]) => hoisted.flowPendingCount(...a)
}))

vi.mock('@/composables/useAutoRefresh', () => ({ useAutoRefresh: () => {} }))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

// b445：`RecentOperLogWidget` 的状态列改由 `sys_common_status` 字典驱动后，
// 组件 setup 里会调 `useDict` ⇒ 需要真实 Pinia。这里**不**打桩 `useDict`：
// 本轮的缺陷正是"字典没被用上"，打桩会让判据绕开被测链路（桩恒返回 []，
// 那"未知值不得冒充失败"的断言就永远测不到真实查表逻辑）。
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
  directives: { loading: {} },
  plugins: [createPinia()]
}

beforeEach(() => {
  vi.clearAllMocks()
  // useDict 走真实 store：每个用例都换一份干净 Pinia，避免上一个用例的字典缓存串味
  setActivePinia(createPinia())
  // 字典默认返回真实的两档（与后端 `governance::BUILTIN_DICT_ROWS` 的
  // `sys_common_status` 逐项一致：0 成功 / 1 失败）。用例若需要"字典没加载出来"，
  // 自行 `hoisted.getDicts.mockResolvedValueOnce({ data: [] })` 覆盖。
  hoisted.getDicts.mockResolvedValue({
    data: [
      { dictLabel: '成功', dictValue: '0', listClass: 'primary' },
      { dictLabel: '失败', dictValue: '1', listClass: 'danger' }
    ]
  })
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

  // b445 主案：状态文案与色档必须取 `sys_common_status` 字典，不得把未知值折成「失败」。
  //
  // 缺陷本体：原实现 `status: r.status === '0' ? 0 : 1` 在**加载时**就把后端值折成二元数字，
  // 于是后端将来加第三档（如 '2' 超时）时会被渲染成「失败」——与 b444 在导出侧批过的
  // "二元分支把未知值都说成失败"逐字同形。而数字比较还绕开了 statusDictSameRuler 的
  // 全站扫描锁（那把锁只认字符串字面量 `=== '0'`）。
  it('未知 status 不得被冒充成「失败」；已知值跟随字典', async () => {
    hoisted.request.mockResolvedValueOnce({
      data: {
        recentOperLogs: [
          { title: 'a', operName: 'admin', status: '0', costTime: 1 },
          { title: 'b', operName: 'admin', status: '1', costTime: 2 },
          { title: 'c', operName: 'admin', status: '2', costTime: 3 }
        ]
      }
    })
    const w = mount(RecentOperLogWidget, { global: globalOptions })
    await flushPromises()
    // el-table 在测试里是桩（无行渲染），故断言落在组件状态而不是 DOM 文本上：
    // 直接对 load 回来的行取值，验证"未被折叠成数字 + 未被冒充成失败"。
    const rows = (w.vm as unknown as { rows?: Array<{ status: string }> }).rows
    const statuses = (rows ?? []).map((r) => r.status)
    expect(statuses, "status 必须原样保留后端值（'0'/'1'/'2'），折叠成 0/1 会让未知值冒充失败").toEqual(['0', '1', '2'])
    expect(statuses, 'status 不得被折成数字（数字比较会绕开全站扫描锁）').not.toContain(0)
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
