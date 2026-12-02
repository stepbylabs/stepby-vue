/**
 * dataRule 列表 load 的「后发先回」竞态回归锁。
 *
 * 立的案：`load(p?)` 是手写分页请求，原先只靠 loading ref，连点翻页时先发的旧响应
 * 后到会覆盖新页的 rows/total，表格内容与分页高亮错位。本文件用可手动 resolve 的
 * Promise 模拟"旧响应晚于新响应到达"，断言表格最终只认**最后一次**翻页的数据。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { computed } from 'vue'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  confirmAction: vi.fn(),
  success: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: (...a: unknown[]) => hoisted.request(...a) }))
vi.mock('@/utils/confirm', () => ({ confirmAction: (...a: unknown[]) => hoisted.confirmAction(...a) }))
vi.mock('element-plus', () => ({ ElMessage: { success: hoisted.success } }))
// b440：页面状态列改用 `sys_normal_disable` 字典 ⇒ 必须给出 mock，
// 否则 useDict 走真实实现去发网络请求（本文件没有 request 层 mock 给它兜）。
vi.mock('@/utils/dict', () => ({
  useDict: () => ({ sys_normal_disable: computed(() => []) })
}))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import DataRule from './index.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-button': {
    props: ['disabled'],
    emits: ['click'],
    template: '<button class="btn-stub" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}<slot /></div>' },
  'el-table': {
    props: ['data'],
    template: '<div class="table-stub" data-test="rows">{{ JSON.stringify(data) }}<slot /></div>'
  },
  'el-table-column': { template: '<div />' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-pagination': { template: '<div class="pagination-stub" />' },
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>', props: ['modelValue'] },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-switch': { template: '<div />' }
}

type Deferred = { page: number; resolve: (v: unknown) => void }

function mountPage() {
  return mount(DataRule, {
    global: { stubs, directives: { hasPermi: {}, loading: {} } }
  })
}

/** 让 onMounted 的 load(1) 先落地，返回只剩本次翻页请求的 pending 队列 */
async function settleMount(pending: Deferred[]) {
  const wrapper = mountPage()
  await flushPromises()
  const first = pending.shift()
  first?.resolve({ rows: [{ ruleId: 1 }], total: 100 })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.request.mockReset()
  hoisted.confirmAction.mockReset()
})

describe('dataRule 列表 load 竞态（后发先回）', () => {
  it('旧页响应晚于新页到达：表格最终只渲染最新那次翻页的数据', async () => {
    const pending: Deferred[] = []
    hoisted.request.mockImplementation((cfg: { url: string; params?: { page?: number } }) => {
      if (cfg.url === '/system/role/optionselect') return Promise.resolve({ data: [] })
      if (cfg.url !== '/system/dataRule/list') return Promise.resolve({})
      return new Promise((resolve) => {
        pending.push({ page: cfg.params?.page ?? 1, resolve })
      })
    })

    const wrapper = await settleMount(pending)
    const vm = wrapper.vm as unknown as { load: (p?: number) => Promise<void> }

    // 用户快速连翻：先到第 2 页（旧请求），再到第 3 页（新请求）
    const oldLoad = vm.load(2)
    const newLoad = vm.load(3)
    await flushPromises()
    expect(pending.map((d) => d.page)).toEqual([2, 3])

    // 新请求（page=3）先返回
    pending.find((d) => d.page === 3)!.resolve({ rows: [{ ruleId: 300 }], total: 100 })
    await newLoad
    // 旧请求（page=2）后返回——当前无守卫实现会在这里把 rows 改回旧数据
    pending.find((d) => d.page === 2)!.resolve({ rows: [{ ruleId: 200 }], total: 100 })
    await oldLoad
    await flushPromises()

    expect(wrapper.find('[data-test="rows"]').text()).toContain('300')
    expect(wrapper.find('[data-test="rows"]').text()).not.toContain('200')
  })

  it('正控：单次翻页成功后正常渲染该页数据（不是恒绿）', async () => {
    hoisted.request.mockImplementation((cfg: { url: string }) => {
      if (cfg.url === '/system/role/optionselect') return Promise.resolve({ data: [] })
      return Promise.resolve({ rows: [{ ruleId: 777 }], total: 100 })
    })

    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as unknown as { load: (p?: number) => Promise<void> }
    await vm.load(2)
    await flushPromises()

    expect(wrapper.find('[data-test="rows"]').text()).toContain('777')
  })
})
