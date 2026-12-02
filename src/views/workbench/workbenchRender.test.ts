/**
 * 工作台页面渲染冒烟（b107）。
 *
 * 立案：本轮把三个统计源迁到 `useWidgetLoad` 时，模板里还留着一处对旧变量
 * `unreadNotices` 的引用（`unreadNotices.length`）——`vue-tsc` 在非 strictTemplates
 * 下不报未定义标识符，页面在真机上被 ErrorBoundary 整页卸载。
 * 这条用例不测样式，只钉两件事：
 * ① 模板引用的每个状态都真的存在（挂载即可暴露 undefined 取值）；
 * ② 取数全失败时页面仍渲染失败态（statsPartialFail / unreadLoadFail），不炸页。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computed } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import type { Component } from 'vue'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  listNoticeTop: vi.fn(),
  listOnline: vi.fn()
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }),
  useRoute: () => ({ fullPath: '/workbench/index' })
}))

vi.mock('@/store/modules/user', () => ({
  default: () => ({ id: 1, name: 'admin', nickName: 'Admin', avatar: '', deptName: '', roles: ['admin'] })
}))

vi.mock('@/store/modules/recordingCommand', () => ({
  // b319 起两页挂载 RecordingCommandManager/工作台任务卡 → setup 期即取本 store；
  // 本夹具不装 pinia，模块级 mock 拦在 pinia 之前（与其余 store mock 同款风格）。
  default: () => ({
    commands: [],
    loaded: true,
    loading: false,
    workbenchCommands: () => [],
    commandsForRoute: () => [],
    load: () => Promise.resolve(),
    execute: () => Promise.resolve(null),
    clearLocal: () => {}
  })
}))

vi.mock('@/store/modules/lock', () => ({ default: () => ({ lockScreen: vi.fn() }) }))

vi.mock('@/composables/useMenuFavorites', () => ({
  useMenuFavorites: () => ({ favorites: { value: [] } })
}))

vi.mock('@/composables/useRecentViews', () => ({
  useRecentViews: () => ({ recentViews: { value: [] } })
}))

vi.mock('@/composables/useMenuTitle', () => ({
  translateTitle: (item: { title: string }) => item.title
}))

vi.mock('@/api/system/notice', () => ({ listNoticeTop: () => hoisted.listNoticeTop() }))
// b440：noticeType 标签改取 `sys_notice_type` 字典（与全站同尺）。
// 这里给出**真值**而不是空数组：本文件的 b343 用例靠它钉住"1=通知、2=公告"的
// 分支方向（空数组会让 selectDictLabel 回落到原始值，判据就失去意义）。
vi.mock('@/utils/dict', () => ({
  useDict: () => ({
    sys_notice_type: computed(() => [
      // `label` 是页面直接读的字段（`useDict` 被 mock，不会经过 resolveDictOptions）
      { label: '通知', labelZh: '通知', labelEn: 'Notice', value: '1' },
      { label: '公告', labelZh: '公告', labelEn: 'Announcement', value: '2' }
    ])
  })
}))
vi.mock('@/api/monitor/online', () => ({ list: () => hoisted.listOnline() }))
vi.mock('@/utils/request', () => ({ default: () => hoisted.request() }))
vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn() },
  ElMessageBox: { confirm: vi.fn(() => Promise.resolve()) }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => true }) }
})

import Workbench from './index.vue'

const iconStub: Component = { template: '<i />' }
// 原先写的是 `Record<string, unknown>`：VTU 的 `stubs?: Stubs = Record<string, Stub> | string[]`，
// 而 `unknown` 不满足 `Stub = boolean | Component | Directive` ⇒ 整份 global 选项在类型上不可用。
// `Stub` 本身没从 VTU 的公开入口导出（只有复数形式 `Stubs`），所以取它成员里唯一在本文件出现的那一支
// ——Vue 的 `Component`：这一张表全是选项对象，值域比 `Stub` 更窄也更贴近事实（AGENTS ㉘）。
const stubs: Record<string, Component> = {
  'el-card': { template: '<section><slot name="header" /><slot /></section>' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-empty': { props: ['description'], template: '<div class="empty-stub">{{ description }}<slot /></div>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}<slot /></div>' },
  'el-badge': { template: '<span><slot /></span>' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-divider': { template: '<span />' },
  'el-avatar': { props: ['src', 'alt'], template: '<img :src="src" :alt="alt" />' },
  Transition: { template: '<div><slot /></div>' },
  transition: { template: '<div><slot /></div>' },
  // b319 起 workbench 挂载 RecordingCommandManager（对话框内含 info 提示条 el-alert）；
  // 本用例钉的是工作台自身的状态完整性，manager 是独立组件（有自己的守卫覆盖面），
  // stub 掉避免其对话框内容把"正常取数无告警条"的断言搅浑。
  RecordingCommandManager: { template: '<span />' }
}
for (const name of [
  'Calendar',
  'OfficeBuilding',
  'User',
  'UserFilled',
  'Bell',
  'Histogram',
  'Monitor',
  'StarFilled',
  'Clock',
  'Delete',
  'Grid',
  'Document',
  'Setting',
  'Lock',
  'Edit'
]) {
  stubs[name] = iconStub
}

// `ObjectDirective` 全是可选成员 ⇒ 它是 TS 的"弱类型"，字面量 `{}` 因为
// "no properties in common"被拒；而 Vue 真正支持的无操作指令就是函数形态
// （`Directive = ObjectDirective | DirectiveHook`，函数式在 mounted/updated 都跑）。
const noopDirective = () => {}
const globalOptions = { stubs, directives: { loading: noopDirective } }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Workbench：模板状态完整性与失败态', () => {
  it('正常取数：页面渲染统计与区块（模板引用的变量全部存在）', async () => {
    hoisted.request.mockResolvedValue({ data: [] })
    hoisted.listNoticeTop.mockResolvedValue({ data: [] })
    hoisted.listOnline.mockResolvedValue({ rows: [] })
    const w = mount(Workbench, { global: globalOptions })
    await flushPromises()
    const text = w.text()
    for (const key of [
      'workbench.weekLogins',
      'workbench.unreadNotices',
      'workbench.activeSessions',
      'workbench.favorites',
      'workbench.unreadTitle',
      'workbench.shortcutTitle'
    ]) {
      expect(text, `缺少区块 ${key}`).toContain(key)
    }
    expect(w.find('.alert-stub').exists()).toBe(false)
  })

  it('b440：noticeType 标签取字典（1=通知、2=公告），不得对调', async () => {
    // b440 起该标签改由 `sys_notice_type` 字典渲染（与 notice-center / HeaderNotice
    // 语义基准对齐），所以判据从"i18n 键名"改成"字典标签"：
    // 上方 mock 里 value='1' 的 labelZh 是"通知"、value='2' 是"公告"，
    // 单条 noticeType='1' 的数据即可钉住分支方向。
    // 变异靶心不变：把两支文案对调（或改成取 '2'）⇒ 立即红。
    hoisted.request.mockResolvedValue({ data: [] })
    hoisted.listNoticeTop.mockResolvedValue({
      data: [{ noticeId: 1, noticeType: '1', noticeTitle: 'n1' }]
    })
    hoisted.listOnline.mockResolvedValue({ rows: [] })
    const w = mount(Workbench, { global: globalOptions })
    await flushPromises()
    const text = w.text()
    expect(text, 'noticeType=1 必须显示字典里 value=1 的标签（通知）').toContain('通知')
    expect(text, 'noticeType=1 不得显示成"公告"（旧实现把两支写反过）').not.toContain('公告')
  })

  it('三项取数全失败：仍渲染失败态与重试，不崩溃', async () => {
    hoisted.request.mockRejectedValue(new Error('down'))
    hoisted.listNoticeTop.mockRejectedValue(new Error('down'))
    hoisted.listOnline.mockRejectedValue(new Error('down'))
    const w = mount(Workbench, { global: globalOptions })
    await flushPromises()
    const text = w.text()
    expect(text).toContain('workbench.statsPartialFail')
    expect(text).toContain('workbench.unreadLoadFail')
    expect(text).toContain('common.retry')
    // 统计值在从未加载成功时显示 `—`，不得把失败写成 0
    expect(text).toContain('—')
  })
})
