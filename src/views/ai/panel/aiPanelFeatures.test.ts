/**
 * b701（R6-X1）：AI 面板多轮会话与常用问题收藏的接线判据。
 *
 * 判据落在「请求载荷」这一调用点上：
 * - 多轮开启时首次提问自动生成 conversationId，后续追问复用同一个 ID；
 * - “新对话”后重新生成不同的 conversationId；
 * - 关闭多轮后请求不携带 conversationId（单轮语义）；
 * - 收藏/取消收藏调用新接口并更新列表。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  aiChat: vi.fn(),
  aiChatStream: vi.fn(),
  listAiFavorites: vi.fn(),
  saveAiFavorite: vi.fn(),
  deleteAiFavorite: vi.fn()
}))

vi.mock('@/utils/request', () => ({ default: (...a: unknown[]) => hoisted.request(...a) }))
vi.mock('@/utils/confirm', () => ({ confirmAction: vi.fn(async () => true) }))
vi.mock('@/api/ai/chat', () => ({
  aiChat: (...a: unknown[]) => hoisted.aiChat(...a),
  aiChatStream: (...a: unknown[]) => hoisted.aiChatStream(...a),
  aiTables: vi.fn(async () => ({ code: 200, data: [] })),
  listAiFavorites: (...a: unknown[]) => hoisted.listAiFavorites(...a),
  saveAiFavorite: (...a: unknown[]) => hoisted.saveAiFavorite(...a),
  deleteAiFavorite: (...a: unknown[]) => hoisted.deleteAiFavorite(...a)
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
const globalOptions = { stubs, directives: { hasPermi: () => {}, loading: () => {} } }

interface Vm {
  question: string
  multiTurn: boolean
  conversationId: string
  result: unknown
  favorites: Array<{ id: string; question: string; createdAt: number }>
  ask: () => Promise<void>
  startNewConversation: () => void
  favoriteCurrent: () => Promise<void>
  removeFavorite: (fav: { id: string; question: string; createdAt: number }) => Promise<void>
}

interface StreamVm extends Vm {
  loading: boolean
  errorMsg: string
  streamEnabled: boolean
  streamStage: string
  streamPreview: string
  streamNotice: string
  streamAbortController: AbortController | null
  stopStream: () => void
}

const chatOk = {
  code: 200,
  data: {
    answer: '',
    sql: 'SELECT 1',
    tables: [],
    columns: [],
    rows: [],
    rowCount: 0
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.request.mockResolvedValue({ data: { items: [] } })
  hoisted.aiChat.mockResolvedValue(chatOk)
  hoisted.aiChatStream.mockResolvedValue(chatOk.data)
  hoisted.listAiFavorites.mockResolvedValue({
    code: 200,
    data: [{ id: 'fav_1', question: '旧收藏', createdAt: 1 }]
  })
  hoisted.saveAiFavorite.mockResolvedValue({ code: 200, data: { id: 'fav_2', question: '新问题', createdAt: 2 } })
  hoisted.deleteAiFavorite.mockResolvedValue({ code: 200, data: null })
})

describe('AI 面板多轮会话（b701）', () => {
  it('多轮开启：首次生成 conversationId，追问复用；新对话后换新；关闭后不携带', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as Vm

    vm.question = '第一问'
    await vm.ask()
    const first = hoisted.aiChatStream.mock.calls[0][0] as { question: string; conversationId?: string }
    expect(first.question).toBe('第一问')
    expect(first.conversationId).toMatch(/^conv_[a-z0-9]+$/)
    const cid = first.conversationId
    expect(vm.conversationId).toBe(cid)

    vm.question = '第二问'
    await vm.ask()
    const second = hoisted.aiChatStream.mock.calls[1][0] as { conversationId?: string }
    expect(second.conversationId).toBe(cid)

    vm.startNewConversation()
    expect(vm.conversationId).toBe('')
    expect(vm.result).toBeNull()
    vm.question = '新会话第一问'
    await vm.ask()
    const third = hoisted.aiChatStream.mock.calls[2][0] as { conversationId?: string }
    expect(third.conversationId).toMatch(/^conv_/)
    expect(third.conversationId).not.toBe(cid)

    vm.multiTurn = false
    await flushPromises()
    expect(vm.conversationId).toBe('')
    vm.question = '单轮问题'
    await vm.ask()
    const fourth = hoisted.aiChatStream.mock.calls[3][0] as { conversationId?: string }
    expect(fourth.conversationId).toBeUndefined()
  })

  it('b702 流式：进度/增量实时展示，终态清空预览并应用结果；关闭流式回退 /ai/chat', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as StreamVm
    let resolveStream: ((value: unknown) => void) | undefined
    hoisted.aiChatStream.mockImplementationOnce(
      (
        _payload: unknown,
        callbacks: {
          onStage?: (stage: string) => void
          onDelta?: (text: string, attempt: number) => void
        }
      ) => {
        callbacks.onStage?.('generating')
        callbacks.onDelta?.('SELECT ', 1)
        callbacks.onDelta?.('1', 1)
        expect(vm.streamStage).toBe('generating')
        expect(vm.streamPreview).toBe('SELECT 1')
        return new Promise((resolve) => {
          resolveStream = resolve
        })
      }
    )
    vm.question = '流式问题'
    const asking = vm.ask()
    await flushPromises()
    expect(vm.streamPreview).toBe('SELECT 1')
    resolveStream?.({
      answer: '完成',
      sql: 'SELECT 1',
      tables: [],
      columns: [],
      rows: [],
      rowCount: 0,
      conversationId: 'conv_stream'
    })
    await asking
    expect(vm.streamPreview).toBe('')
    expect(vm.streamStage).toBe('')
    expect(vm.result).toMatchObject({ answer: '完成', conversationId: 'conv_stream' })
    expect(hoisted.aiChat).not.toHaveBeenCalled()

    vm.streamEnabled = false
    await flushPromises()
    vm.question = '非流式问题'
    await vm.ask()
    expect(hoisted.aiChat).toHaveBeenCalledTimes(1)
    expect(hoisted.aiChatStream).toHaveBeenCalledTimes(1)
  })

  it('b702 流式取消：停止按钮 abort 请求，保留预览且不显示错误横幅', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as StreamVm
    hoisted.aiChatStream.mockImplementationOnce(
      (_payload: unknown, callbacks: { onDelta?: (text: string, attempt: number) => void }, signal?: AbortSignal) => {
        callbacks.onDelta?.('部分结果', 1)
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
      }
    )
    vm.question = '可取消问题'
    const asking = vm.ask()
    await flushPromises()
    expect(vm.streamAbortController).not.toBeNull()
    vm.stopStream()
    await asking
    expect(vm.streamAbortController).toBeNull()
    expect(vm.loading).toBe(false)
    expect(vm.streamPreview).toBe('部分结果')
    expect(vm.streamNotice).toBe('aiPanel.streamStopped')
    expect(vm.errorMsg).toBe('')
  })

  it('b704 卸载：流式在途请求 abort，且收尾不再刷新已卸载组件的历史', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    expect(hoisted.request).toHaveBeenCalledTimes(1)
    const vm = w.vm as unknown as StreamVm
    let captured: AbortSignal | undefined
    hoisted.aiChatStream.mockImplementationOnce(
      (_payload: unknown, callbacks: { onDelta?: (text: string, attempt: number) => void }, signal?: AbortSignal) => {
        captured = signal
        callbacks.onDelta?.('部分结果', 1)
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
      }
    )
    vm.question = '关闭页签中的流式问题'
    const asking = vm.ask()
    await flushPromises()
    expect(captured?.aborted).toBe(false)
    expect(vm.streamAbortController).not.toBeNull()
    w.unmount()
    expect(captured?.aborted).toBe(true)
    await asking
    expect(hoisted.request).toHaveBeenCalledTimes(1)
  })

  it('b704 卸载：非流式请求同样携带 AbortSignal 并在卸载时取消', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as StreamVm
    vm.streamEnabled = false
    await flushPromises()
    let captured: AbortSignal | undefined
    hoisted.aiChat.mockImplementationOnce((_payload: unknown, signal?: AbortSignal) => {
      captured = signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          const err = new Error('canceled')
          err.name = 'CanceledError'
          reject(err)
        })
      })
    })
    vm.question = '关闭页签中的非流式问题'
    const asking = vm.ask()
    await flushPromises()
    expect(captured?.aborted).toBe(false)
    w.unmount()
    expect(captured?.aborted).toBe(true)
    await asking
    expect(hoisted.request).toHaveBeenCalledTimes(1)
  })

  it('收藏：加载列表、收藏当前问题、移除收藏', async () => {
    const w = shallowMount(AiPanel, { global: globalOptions })
    await flushPromises()
    const vm = w.vm as unknown as Vm
    expect(hoisted.listAiFavorites).toHaveBeenCalledTimes(1)
    expect(vm.favorites).toEqual([{ id: 'fav_1', question: '旧收藏', createdAt: 1 }])

    vm.question = ' 新问题 '
    await vm.favoriteCurrent()
    expect(hoisted.saveAiFavorite).toHaveBeenCalledWith('新问题')
    expect(hoisted.listAiFavorites).toHaveBeenCalledTimes(2)

    hoisted.listAiFavorites.mockResolvedValueOnce({
      code: 200,
      data: [
        { id: 'fav_1', question: '旧收藏', createdAt: 1 },
        { id: 'fav_2', question: '新问题', createdAt: 2 }
      ]
    })
    await vm.favoriteCurrent()
    await flushPromises()
    expect(vm.favorites).toHaveLength(2)

    await vm.removeFavorite(vm.favorites[0])
    expect(hoisted.deleteAiFavorite).toHaveBeenCalledWith('fav_1')
  })
})
