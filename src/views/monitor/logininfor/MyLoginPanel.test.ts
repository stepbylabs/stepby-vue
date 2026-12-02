/**
 * MyLoginPanel（b102）：登录历史"失败不得冒充暂无数据 / 不得冒充刷新成功"。
 *
 * 立的案（改造前）：
 * 1. `getList` 的 catch 是空的 ⇒ 失败后列表落回"暂无数据"，用户无法与真的没有记录区分；
 * 2. `refreshAnalysis` 先弹"重新分析成功"再发请求 ⇒ 失败也报成功，且旧数据冒充最新。
 *
 * 本文件钉：空列表失败 → `ListEmpty` 收到 loadError；有旧数据刷新失败 → 顶部告警条
 * 出现且旧数据保留；"重新分析"只在请求成功时提示。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ListEmpty from '@/components/ListEmpty/index.vue'

const hoisted = vi.hoisted(() => ({
  list: vi.fn(),
  msgSuccess: vi.fn()
}))

// b431：面板在 b426 已改调 `listMyLogin`（`/monitor/my-login/list`，属主恒为登录态）。
// 旧 mock 只导出 `list`，于是 `listMyLogin` 是 undefined ⇒ 每次调用抛 TypeError
// 被 catch 吃成"网络失败"，**"空列表失败"那条用例因此一直假绿**（它观察到的
// 是缺 mock，不是用例声称的 rejected promise），而"成功加载"那条直接红。
vi.mock('@/api/monitor/logininfor', () => ({ listMyLogin: (...a: unknown[]) => hoisted.list(...a) }))
vi.mock('@/utils/dict', () => ({ useDict: () => ({ sys_common_status: [] }) }))
vi.mock('@/store/modules/user', () => ({ default: () => ({ name: 'tester' }) }))
vi.mock('@/plugins/modal', () => ({
  default: { msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a), msgError: vi.fn() }
}))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import MyLoginPanel from './MyLoginPanel.vue'

const stubs = {
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-card': { template: '<div><slot /></div>' },
  'el-alert': {
    props: ['title'],
    template: '<div class="alert-stub" :data-test="$attrs[\'data-test\']">{{ title }}<slot /></div>'
  },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-date-picker': { template: '<div />' },
  'el-button': { emits: ['click'], template: '<button class="btn" @click="$emit(\'click\')"><slot /></button>' },
  'el-table': {
    props: ['data'],
    template:
      '<div class="table-stub" :data-rows="(data || []).length"><slot /><slot v-if="!data || data.length === 0" name="empty" /></div>'
  },
  'el-table-column': { template: '<div />' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-empty': { props: ['description'], template: '<div class="empty-stub">{{ description }}</div>' },
  pagination: { template: '<div />' },
  'right-toolbar': { template: '<div />' },
  'svg-icon': { template: '<i />' }
}

const row = { infoId: 1, userName: 'tester', ipaddr: '10.0.0.1', status: '0', loginTime: '2026-10-27 10:00:00' }

function mountPanel() {
  return mount(MyLoginPanel, {
    global: { stubs, components: { ListEmpty }, directives: { hasPermi: {}, loading: {} } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.list.mockReset()
  hoisted.msgSuccess.mockReset()
})

describe('MyLoginPanel 失败态与刷新提示', () => {
  it('空列表加载失败：ListEmpty 收到 loadError（不再冒充"暂无数据"）', async () => {
    hoisted.list.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountPanel()
    await flushPromises()
    // 反向自证：这条用例必须真的**调用到被 mock 的 API** 再失败。
    // 少了这一条，mock 里少导出一个函数（TypeError）也会让 loadError 变 true，
    // 于是"失败可见"的断言在"根本没发请求"时同样绿——b431 实测过一次。
    expect(hoisted.list, '失败必须来自被注入的 reject，而不是面板调用了未 mock 的函数').toHaveBeenCalledTimes(1)
    expect(wrapper.findComponent(ListEmpty).props('loadError')).toBe(true)
    // 列表为空时顶部告警条不出现（没有旧数据可提示"是旧数据"），由空态承担失败展示
    expect(wrapper.find('[data-test="my-login-load-error"]').exists()).toBe(false)
  })

  it('有旧数据刷新失败：告警条可见且旧数据保留（不得清空成暂无数据）', async () => {
    hoisted.list.mockResolvedValueOnce({ rows: [row], total: 1 })
    const wrapper = mountPanel()
    await flushPromises()
    expect(hoisted.list).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.table-stub').attributes('data-rows')).toBe('1')

    hoisted.list.mockRejectedValueOnce(new Error('offline'))
    await (wrapper.vm as unknown as { getList: () => Promise<boolean> }).getList()
    await flushPromises()

    expect(wrapper.find('[data-test="my-login-load-error"]').exists()).toBe(true)
    expect(wrapper.find('.table-stub').attributes('data-rows'), '失败不得清空旧数据').toBe('1')
  })

  it('重新分析：只在请求成功时提示成功（失败不报成功）', async () => {
    hoisted.list.mockResolvedValueOnce({ rows: [row], total: 1 })
    const wrapper = mountPanel()
    await flushPromises()
    const vm = wrapper.vm as unknown as { refreshAnalysis: () => Promise<void> }

    hoisted.list.mockResolvedValueOnce({ rows: [row], total: 1 })
    await vm.refreshAnalysis()
    expect(hoisted.msgSuccess).toHaveBeenCalledTimes(1)

    hoisted.list.mockRejectedValueOnce(new Error('offline'))
    await vm.refreshAnalysis()
    expect(hoisted.msgSuccess, '失败回合不得再弹成功').toHaveBeenCalledTimes(1)
  })
})

describe('b439 状态列与筛选下拉同尺（同一页不得有两套字典判据）', () => {
  // 为什么用源码判据而不是渲染断言：本文件的 `el-table-column` stub 是 `<div />`，
  // 单元格内容根本不进 DOM ⇒ 渲染断言在这里恒真（观察不到东西的判据比没有更糟）。
  // 这里要守的也正是"**不得回退成手写分支**"这件事本身，源码形态是直接观测对象。
  const source = readFileSync(resolve(__dirname, 'MyLoginPanel.vue'), 'utf-8')
  // 去掉注释再判：把说明文字里的 "status === '0' ? t(...)" 当证据是自吞
  // （b438 实测过同类：判据读到自己的说明段）。
  const code = source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

  it('状态列取字典，而不是硬编码成功/失败二分支', () => {
    expect(
      code,
      '状态列必须走 selectDictLabel(sys_common_status, …)：与上方筛选下拉共用同一份字典，' +
        '否则字典被改名/加档后此列不跟随（同页两套文案）'
    ).toContain('selectDictLabel(sys_common_status')
    expect(code, "不得再用 `status === '0' ? t('myLogin.success') : t('myLogin.failed')` 这类手写分支").not.toMatch(
      /status\s*===\s*'0'\s*\?\s*t\(/
    )
  })

  it('该页确实加载了 sys_common_status 字典（否则 selectDictLabel 拿不到数据）', () => {
    expect(code).toMatch(/useDict\(\s*'sys_common_status'\s*\)/)
  })
})
