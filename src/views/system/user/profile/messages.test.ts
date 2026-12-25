/**
 * b678：站内信收件箱「我的消息」组件行为锁。
 *
 * 覆盖四条真实链路判据：
 * 1. 加载失败 ⇒ 失败提示可见、空态不出现（失败与空可区分，且可重试）；
 * 2. 重试成功后列表渲染、未读角标与未读标记来自接口；
 * 3. 点击未读消息 ⇒ 调用 markMyMessagesRead，行变已读且未读数下降；
 * 4. 点「全部已读」⇒ 调用 markAllMyMessagesRead，本地全部转已读且未读清零；
 * 5. 对已读消息再次点击 ⇒ 不重复发标已读请求（幂等闸）；
 * 6. 并发会话先标已读（affected=0）⇒ 本地行仍转已读、未读数回读权威值；
 * 7. 快速翻页 ⇒ 只认最后一次响应，迟到的旧页响应不得覆盖当前页。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listMyMessages: vi.fn(),
  getMyMessageUnreadCount: vi.fn(),
  markMyMessagesRead: vi.fn(),
  markAllMyMessagesRead: vi.fn()
}))

vi.mock('@/api/system/msg', () => ({
  listMyMessages: (...a: unknown[]) => hoisted.listMyMessages(...a),
  getMyMessageUnreadCount: (...a: unknown[]) => hoisted.getMyMessageUnreadCount(...a),
  markMyMessagesRead: (...a: unknown[]) => hoisted.markMyMessagesRead(...a),
  markAllMyMessagesRead: (...a: unknown[]) => hoisted.markAllMyMessagesRead(...a)
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn() }
}))

// b679：站内信实时提醒订阅（帧只作「有变化」信号，组件必须回源拉取）
const wsHoisted = vi.hoisted(() => ({
  listeners: new Map<string, Set<(...args: unknown[]) => void>>()
}))
vi.mock('@/utils/websocket', () => ({
  wsService: {
    on(type: string, cb: (...args: unknown[]) => void) {
      if (!wsHoisted.listeners.has(type)) wsHoisted.listeners.set(type, new Set())
      wsHoisted.listeners.get(type)!.add(cb)
    },
    off(type: string, cb: (...args: unknown[]) => void) {
      wsHoisted.listeners.get(type)?.delete(cb)
    }
  }
}))

function emitWs(type: string, payload?: unknown): void {
  wsHoisted.listeners.get(type)?.forEach((cb) => cb(payload))
}

function wsListenerCount(type: string): number {
  return wsHoisted.listeners.get(type)?.size ?? 0
}

import ProfileMessages from './messages.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-tag': { template: '<span class="tag-stub"><slot /></span>' },
  'el-alert': { template: '<div class="alert-stub" v-bind="$attrs"><slot /></div>' },
  'el-empty': { props: ['description'], template: '<div class="empty-stub">{{ description }}</div>' },
  'el-pagination': {
    props: ['currentPage'],
    emits: ['current-change'],
    template: '<button class="page-next-stub" @click="$emit(\'current-change\', currentPage + 1)" />'
  },
  'el-dialog': {
    props: ['modelValue', 'title'],
    template: '<div v-if="modelValue" class="dialog-stub"><slot /><slot name="footer" /></div>'
  },
  'el-button': {
    props: ['loading', 'disabled'],
    emits: ['click'],
    template: '<button class="btn-stub" :data-disabled="String(!!disabled)" @click="$emit(\'click\')"><slot /></button>'
  }
}

function mountPage() {
  return mount(ProfileMessages, {
    global: {
      stubs: { ...stubs, Message: true },
      directives: { loading: () => {} }
    }
  })
}

const row = (id: number, isRead = false) => ({
  logId: id,
  subject: `主题${id}`,
  content: `内容${id}`,
  sendTime: '2026-12-25 10:00:00',
  readTime: isRead ? '2026-12-25 10:05:00' : null,
  isRead
})

beforeEach(() => {
  vi.clearAllMocks()
  wsHoisted.listeners.clear()
  hoisted.listMyMessages.mockResolvedValue({ total: 2, rows: [row(1), row(2)] })
  hoisted.getMyMessageUnreadCount.mockResolvedValue({ data: { unreadCount: 2 } })
  hoisted.markMyMessagesRead.mockResolvedValue({ data: 1 })
  hoisted.markAllMyMessagesRead.mockResolvedValue({ data: 2 })
})

describe('我的消息收件箱（b678）', () => {
  it('加载失败 ⇒ 失败提示可见且不渲染空态；重试成功后渲染列表与未读数', async () => {
    hoisted.listMyMessages.mockRejectedValueOnce(new Error('network down'))
    const w = mountPage()
    await flushPromises()

    expect(w.find('[data-test="my-messages-load-error"]').exists()).toBe(true)
    expect(w.find('[data-test="my-messages-empty"]').exists()).toBe(false)
    expect(hoisted.getMyMessageUnreadCount).toHaveBeenCalledTimes(1)

    // 失败提示里的重试按钮（在失败提示容器内，避免误点页头的「全部已读」）
    await w.find('[data-test="my-messages-load-error"] .btn-stub').trigger('click')
    await flushPromises()
    expect(hoisted.listMyMessages).toHaveBeenCalledTimes(2)
    expect(w.find('[data-test="my-messages-load-error"]').exists()).toBe(false)
    expect(w.findAll('.message-item')).toHaveLength(2)
    expect(w.find('[data-test="my-messages-unread-count"]').exists()).toBe(true)
  })

  it('点击未读消息 ⇒ 标已读、行转已读、未读数下降；再次点击不重复请求', async () => {
    const w = mountPage()
    await flushPromises()

    await w.find('[data-test="my-message-1"]').trigger('click')
    await flushPromises()
    expect(hoisted.markMyMessagesRead).toHaveBeenCalledTimes(1)
    expect(hoisted.markMyMessagesRead).toHaveBeenCalledWith(1)
    expect(w.find('[data-test="my-messages-unread-count"]').exists()).toBe(true)
    expect(w.find('[data-test="my-message-1"]').classes()).not.toContain('is-unread')

    await w.find('[data-test="my-message-1"]').trigger('click')
    await flushPromises()
    expect(hoisted.markMyMessagesRead, '已读消息不应重复发标已读请求').toHaveBeenCalledTimes(1)
  })

  it('点「全部已读」⇒ 调 read-all、本地全部已读、未读清零；失败则不改本地状态', async () => {
    hoisted.markAllMyMessagesRead.mockRejectedValueOnce(new Error('boom'))
    const w = mountPage()
    await flushPromises()

    await w.find('[data-test="my-messages-mark-all"]').trigger('click')
    await flushPromises()
    expect(hoisted.markAllMyMessagesRead).toHaveBeenCalledTimes(1)
    expect(w.findAll('.message-item.is-unread')).toHaveLength(2)
    expect(w.find('[data-test="my-messages-unread-count"]').exists()).toBe(true)

    await w.find('[data-test="my-messages-mark-all"]').trigger('click')
    await flushPromises()
    expect(w.findAll('.message-item.is-unread')).toHaveLength(0)
    expect(w.find('[data-test="my-messages-unread-count"]').exists()).toBe(false)
  })

  it('空列表 ⇒ 渲染空态而不是失败提示', async () => {
    hoisted.listMyMessages.mockResolvedValue({ total: 0, rows: [] })
    hoisted.getMyMessageUnreadCount.mockResolvedValue({ data: { unreadCount: 0 } })
    const w = mountPage()
    await flushPromises()

    expect(w.find('[data-test="my-messages-empty"]').exists()).toBe(true)
    expect(w.find('[data-test="my-messages-load-error"]').exists()).toBe(false)
  })

  it('并发会话已先标已读（affected=0）⇒ 本行仍转已读并回读未读数', async () => {
    hoisted.markMyMessagesRead.mockResolvedValueOnce({ data: 0 })
    const w = mountPage()
    await flushPromises()
    // 初始未读 2；回读权威未读数 1（另一会话已先标掉一条）
    hoisted.getMyMessageUnreadCount.mockResolvedValueOnce({ data: { unreadCount: 1 } })

    await w.find('[data-test="my-message-1"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-test="my-message-1"]').classes()).not.toContain('is-unread')
    expect(hoisted.getMyMessageUnreadCount).toHaveBeenCalledTimes(2)
  })

  it('全部已读 affected=0（其它会话已标完）⇒ 本地行全部转已读并重拉列表对齐', async () => {
    hoisted.markAllMyMessagesRead.mockResolvedValueOnce({ data: 0 })
    const w = mountPage()
    await flushPromises()
    expect(hoisted.listMyMessages).toHaveBeenCalledTimes(1)

    await w.find('[data-test="my-messages-mark-all"]').trigger('click')
    await flushPromises()

    expect(w.findAll('.message-item.is-unread')).toHaveLength(0)
    expect(hoisted.listMyMessages).toHaveBeenCalledTimes(2)
  })

  it('快速翻页 ⇒ 只认最后一次响应，迟到的旧页不覆盖当前页且 loading 正确结束', async () => {
    const deferred = () => {
      let resolve!: (v: unknown) => void
      const promise = new Promise((r) => (resolve = r))
      return { promise, resolve }
    }
    const page2 = deferred()
    const page3 = deferred()
    hoisted.listMyMessages
      .mockResolvedValueOnce({ total: 30, rows: [row(1), row(2)] })
      .mockImplementationOnce(() => page2.promise)
      .mockImplementationOnce(() => page3.promise)
    const w = mountPage()
    await flushPromises()

    await w.find('.page-next-stub').trigger('click') // 第 2 页（挂起）
    await w.find('.page-next-stub').trigger('click') // 第 3 页（挂起）
    expect(hoisted.listMyMessages).toHaveBeenCalledTimes(3)

    page3.resolve({ total: 30, rows: [row(30)] })
    await flushPromises()
    page2.resolve({ total: 30, rows: [row(20)] })
    await flushPromises()

    const items = w.findAll('.message-item')
    expect(items).toHaveLength(1)
    expect(items[0].attributes('data-test')).toBe('my-message-30')
  })

  it('收到 siteMessage 帧 ⇒ 回源刷新未读数与列表；卸载后取消订阅', async () => {
    const w = mountPage()
    await flushPromises()
    expect(hoisted.listMyMessages).toHaveBeenCalledTimes(1)
    expect(hoisted.getMyMessageUnreadCount).toHaveBeenCalledTimes(1)
    expect(wsListenerCount('siteMessage'), '挂载后应订阅 siteMessage').toBe(1)

    hoisted.listMyMessages.mockResolvedValue({ total: 3, rows: [row(3), row(1), row(2)] })
    hoisted.getMyMessageUnreadCount.mockResolvedValue({ data: { unreadCount: 3 } })
    emitWs('siteMessage', { action: 'received', logId: 3 })
    await flushPromises()

    expect(hoisted.listMyMessages, '收到提醒应回源拉列表').toHaveBeenCalledTimes(2)
    expect(hoisted.getMyMessageUnreadCount, '收到提醒应回源刷新角标').toHaveBeenCalledTimes(2)
    expect(w.find('[data-test="my-message-3"]').exists()).toBe(true)

    w.unmount()
    expect(wsListenerCount('siteMessage'), '卸载后不应残留监听').toBe(0)
  })
})
