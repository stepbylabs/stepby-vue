/**
 * b607：AI 面板历史删除的行级闸。
 *
 * 旧实现 `removeHistory` 弹确认框后直接 DELETE，无在途标志/按钮 loading：
 * 确认后请求在途时再次点击会再次弹框并重复删除（第二次 404 提示）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  confirmAction: vi.fn(async () => true)
}))

vi.mock('@/utils/request', () => ({ default: (...a: unknown[]) => hoisted.request(...a) }))
vi.mock('@/utils/confirm', () => ({ confirmAction: () => hoisted.confirmAction() }))
vi.mock('@/api/ai/chat', () => ({
  aiChat: vi.fn(),
  aiTables: vi.fn(),
  listAiFavorites: vi.fn(async () => ({ code: 200, data: [] })),
  saveAiFavorite: vi.fn(async () => ({ code: 200, data: null })),
  deleteAiFavorite: vi.fn(async () => ({ code: 200, data: null }))
}))
vi.mock('@/utils/saveBlob', () => ({ saveBlob: vi.fn(() => true) }))
vi.mock('@/utils/permission', () => ({ checkPermi: () => true }))
vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return { ...actual, useRouter: () => ({ push: vi.fn() }) }
})
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import AiPanel from './index.vue'

const stubs = {
  'el-card': { template: '<div><slot /><slot name="header" /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-button-group': { template: '<div><slot /></div>' },
  'el-switch': true,
  'el-input': true,
  'el-tag': true,
  'el-alert': true,
  'el-skeleton': true,
  'el-empty': true,
  'el-table': true,
  'el-table-column': true
}
const globalOptions = {
  stubs,
  directives: { hasPermi: () => {}, loading: () => {} }
}

type Vm = {
  removingHistoryIds: number[]
  removeHistory: (id: number) => Promise<void>
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.request.mockImplementation((opts: { method?: string }) => {
    if (opts?.method === 'get') return Promise.resolve({ data: { items: [] } })
    return Promise.resolve({ code: 200, data: {} })
  })
})

describe('AI 面板历史删除行级闸（b607）', () => {
  it('双击删除：只弹一次确认、只发一次 DELETE，在途期间该行显示 loading', async () => {
    let resolveDel: ((v: unknown) => void) | undefined
    hoisted.request.mockImplementation((opts: { method?: string; url?: string }) => {
      if (opts?.method === 'get') return Promise.resolve({ data: { items: [] } })
      if (opts?.url?.includes('/history/')) {
        return new Promise((r) => {
          resolveDel = r
        })
      }
      return Promise.resolve({ code: 200, data: {} })
    })
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as Vm
    const p1 = vm.removeHistory(7)
    const p2 = vm.removeHistory(7)
    await flushPromises()

    const deleteCalls = hoisted.request.mock.calls.filter((c) => (c[0] as { method?: string })?.method === 'delete')
    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(deleteCalls).toHaveLength(1)
    expect(vm.removingHistoryIds).toContain(7)
    resolveDel?.({ code: 200, data: null })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vm.removingHistoryIds).not.toContain(7)
  })
})
