/**
 * 公告「已读用户」查看器的关闭/切换取消语义（b707）。
 *
 * 改造前 handleClose 只清列表行与总数：关闭弹窗时在途查询不被中止也不作废——
 * 迟到的响应回来后仍会回填已关闭的弹窗；重新打开另一条公告时，若旧响应尚未返回，
 * 新请求的 loading/结果还会与旧票据互相打架。这里用真实挂载 + 真实 el-dialog close
 * 事件验证：关闭即 abort 在途请求、作废旧票、行/总数/loading/失败态立即复位。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'

const hoisted = vi.hoisted(() => ({ listNoticeReadUsers: vi.fn() }))

vi.mock('@/api/system/notice', () => ({
  listNoticeReadUsers: (...a: unknown[]) => hoisted.listNoticeReadUsers(...a)
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import ReadUsers from './ReadUsers.vue'

const TableStub = defineComponent({
  name: 'ElTable',
  template: '<div><slot /><slot name="empty" /></div>',
  methods: {
    clearSort() {
      /* stub */
    }
  }
})

const stubs = {
  'el-dialog': { name: 'ElDialog', template: '<div><slot /></div>' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<div />' },
  'el-button': { template: '<button><slot /></button>' },
  'el-table': TableStub,
  'el-table-column': { template: '<div />' },
  pagination: { template: '<div />' },
  'list-empty': { template: '<div />' }
}

function mountDialog() {
  return mount(ReadUsers, {
    global: {
      stubs,
      directives: { loading: {} }
    }
  })
}

type SetupState = {
  visible: boolean
  loading: boolean
  loadError: boolean
  userList: { userName?: string }[]
  total: number
}

function setupOf(wrapper: ReturnType<typeof mountDialog>): SetupState {
  return (wrapper.vm as unknown as { $: { setupState: SetupState } }).$.setupState
}

describe('ReadUsers 查看器关闭取消在途查询（b707）', () => {
  beforeEach(() => {
    hoisted.listNoticeReadUsers.mockReset()
  })

  it('关闭弹窗：中止在途请求并作废票据，迟到响应不得回填已关闭的弹窗', async () => {
    let signal: AbortSignal | undefined
    let resolveFirst!: (v: { rows: { userName: string }[]; total: number }) => void
    hoisted.listNoticeReadUsers.mockImplementation((_q: unknown, s?: AbortSignal) => {
      signal = s
      return new Promise((resolve) => (resolveFirst = resolve))
    })
    const wrapper = mountDialog()
    const vm = wrapper.vm as unknown as { open: (row: { noticeId: number; noticeTitle: string }) => void }

    vm.open({ noticeId: 1, noticeTitle: '公告一' })
    await flushPromises()
    const state = setupOf(wrapper)
    expect(state.visible).toBe(true)
    expect(state.loading).toBe(true)
    expect(signal?.aborted).toBe(false)

    // 通过 el-dialog 的 @close 通道关闭（与真实用户点 × / 遮罩 / Esc 同一路径）
    const dialogs = wrapper.findAllComponents({ name: 'ElDialog' })
    expect(dialogs.length).toBe(1)
    dialogs[0].vm.$emit('close')
    await flushPromises()

    expect(signal?.aborted, '关闭弹窗后在途查询必须被中止').toBe(true)
    expect(state.loading, '关闭后 loading 必须立即落下').toBe(false)
    expect(state.userList).toEqual([])
    expect(state.total).toBe(0)

    // 即使被中止的请求仍以 resolve 形式迟到（模拟竞态），也不得回填
    resolveFirst({ rows: [{ userName: 'zhangsan' }], total: 1 })
    await flushPromises()
    expect(state.userList).toEqual([])
    expect(state.total).toBe(0)
    expect(state.loading).toBe(false)
    wrapper.unmount()
  })

  it('连续打开不同公告：旧请求被中止且旧响应不覆盖新公告结果', async () => {
    const calls: {
      query: { noticeId: number }
      signal?: AbortSignal
      resolve: (v: { rows: unknown[]; total: number }) => void
    }[] = []
    hoisted.listNoticeReadUsers.mockImplementation((q: { noticeId: number }, s?: AbortSignal) => {
      return new Promise((resolve) => calls.push({ query: q, signal: s, resolve }))
    })
    const wrapper = mountDialog()
    const vm = wrapper.vm as unknown as { open: (row: { noticeId: number; noticeTitle: string }) => void }
    const state = setupOf(wrapper)

    vm.open({ noticeId: 1, noticeTitle: '公告一' })
    await flushPromises()
    expect(calls).toHaveLength(1)
    // 注意 queryParams 是同一 reactive 对象，后续 open 会改写 noticeId；这里只验证信号与响应归属
    vm.open({ noticeId: 2, noticeTitle: '公告二' })
    await flushPromises()
    expect(calls).toHaveLength(2)
    expect(calls[0].signal?.aborted, '新查询开始前必须中止旧请求').toBe(true)
    expect(calls[1].signal?.aborted).toBe(false)

    // 旧响应先迟到：不得覆盖新公告的数据与 loading
    calls[0].resolve({ rows: [{ userName: 'old-row' }], total: 99 })
    await flushPromises()
    expect(state.userList).toEqual([])
    expect(state.total).toBe(0)
    expect(state.loading).toBe(true)

    // 新响应返回后正常展示
    calls[1].resolve({ rows: [{ userName: 'new-row' }], total: 1 })
    await flushPromises()
    expect(state.userList).toEqual([{ userName: 'new-row' }])
    expect(state.total).toBe(1)
    expect(state.loading).toBe(false)
    wrapper.unmount()
  })
})
