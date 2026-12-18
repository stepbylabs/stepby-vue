import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { NotificationItem } from './notification'

// --- mock collaborators so no real websocket / api / i18n / notice store loads ---
const h = vi.hoisted(() => {
  const handlers = new Map<string, (msg?: unknown) => void>()
  const wsService = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    forceReconnect: vi.fn(),
    on: vi.fn((type: string, handler: (msg: never) => void) => {
      handlers.set(type, handler as unknown as (msg?: unknown) => void)
    }),
    off: vi.fn((type: string) => {
      handlers.delete(type)
    })
  }
  const getToken = vi.fn(() => 'test-token')
  const refreshTopNotices = vi.fn(() => Promise.resolve())
  const i18n = { global: { t: (key: string) => `T:${key}` } }
  return { handlers, wsService, getToken, refreshTopNotices, i18n }
})

vi.mock('@/utils/websocket', () => ({ wsService: h.wsService }))
vi.mock('@/utils/auth', () => ({ getToken: h.getToken }))
vi.mock('@/i18n', () => ({ default: h.i18n }))
vi.mock('@/store/modules/notice', () => ({
  default: () => ({ refreshTopNotices: h.refreshTopNotices })
}))

const { default: useNotificationStore } = await import('./notification')

describe('store/modules/notification', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    h.handlers.clear()
    h.wsService.connect.mockClear()
    h.wsService.disconnect.mockClear()
    h.wsService.forceReconnect.mockClear()
    h.wsService.on.mockClear()
    h.wsService.off.mockClear()
    h.refreshTopNotices.mockClear()
    h.getToken.mockReturnValue('test-token')
    // ensure module-level listenersRegistered resets between tests
    useNotificationStore().disconnect()
  })

  it('init early-returns without a token', () => {
    h.getToken.mockReturnValue('')
    const store = useNotificationStore()
    store.init()
    expect(h.wsService.connect).not.toHaveBeenCalled()
    expect(h.wsService.on).not.toHaveBeenCalled()
  })

  it('init connects and registers all six listeners once', () => {
    const store = useNotificationStore()
    store.init()
    expect(h.wsService.connect).toHaveBeenCalledTimes(1)
    expect(h.wsService.on).toHaveBeenCalledTimes(6)
    expect(h.handlers.has('open')).toBe(true)
    expect(h.handlers.has('close')).toBe(true)
    expect(h.handlers.has('notice')).toBe(true)
    expect(h.handlers.has('operLog')).toBe(true)
    expect(h.handlers.has('system')).toBe(true)
    // b255：重连耗尽事件必须有订阅者（此前 emit 无人收，WS 静默失效）
    expect(h.handlers.has('reconnectFailed')).toBe(true)
  })

  it('init registers listeners before connect (sync open cannot be missed)', () => {
    let sawOpenListener = false
    h.wsService.connect.mockImplementationOnce(() => {
      sawOpenListener = h.handlers.has('open')
    })
    const store = useNotificationStore()
    store.init()
    expect(sawOpenListener).toBe(true)
    store.disconnect()
  })

  it('malformed frames without data do not throw and keep defaults', () => {
    const store = useNotificationStore()
    store.init()
    expect(() => h.handlers.get('notice')!({ type: 'notice', timestamp: 11 })).not.toThrow()
    expect(() => h.handlers.get('operLog')!({ type: 'operLog', timestamp: 12 })).not.toThrow()
    expect(() => h.handlers.get('system')!({ type: 'system', timestamp: 13 })).not.toThrow()
    expect(store.list).toHaveLength(3)
    expect(store.list[2]).toMatchObject({
      type: 'notice',
      title: 'T:notification.newNotice',
      content: '{}',
      timestamp: 11
    })
    expect(store.list[1]).toMatchObject({ type: 'operLog', content: ' - ', timestamp: 12 })
    expect(store.list[0]).toMatchObject({ type: 'system', content: '{}', timestamp: 13 })
    store.disconnect()
  })

  it('b255 重连耗尽 → 置标记 + 通知中心留痕；open 恢复 → 清标记', () => {
    const store = useNotificationStore()
    store.init()
    expect(store.reconnectFailed).toBe(false)
    h.handlers.get('reconnectFailed')!()
    expect(store.reconnectFailed).toBe(true)
    expect(store.list[0]).toMatchObject({
      type: 'system',
      content: 'T:notification.wsReconnectFailed'
    })
    h.handlers.get('open')!()
    expect(store.reconnectFailed).toBe(false)
    store.disconnect()
  })

  it('b255 reconnect action → 清标记并触发手动重连', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('reconnectFailed')!()
    expect(store.reconnectFailed).toBe(true)
    store.reconnect()
    expect(store.reconnectFailed).toBe(false)
    expect(h.wsService.forceReconnect).toHaveBeenCalledTimes(1)
    store.disconnect()
  })

  it('init skips re-registering listeners but reconnects on second call', () => {
    const store = useNotificationStore()
    store.init()
    h.wsService.on.mockClear()
    h.wsService.connect.mockClear()
    store.init()
    expect(h.wsService.on).not.toHaveBeenCalled()
    expect(h.wsService.connect).toHaveBeenCalledTimes(1)
    // cleanup so subsequent tests start from listenersRegistered=false
    store.disconnect()
  })

  it('open callback flips connected and refreshes top notices', async () => {
    const store = useNotificationStore()
    store.init()
    expect(store.connected).toBe(false)
    h.handlers.get('open')!()
    expect(store.connected).toBe(true)
    await Promise.resolve()
    expect(h.refreshTopNotices).toHaveBeenCalled()
    // b116：连接建立不是"公告有变更"，不得带 trailing——否则首屏挂载的那次刷新若还在途，
    // 每次进页面都会多补一轮请求（request-storm 会把它记成密度退步）
    expect(h.refreshTopNotices).toHaveBeenCalledWith()
    store.disconnect()
  })

  it('close callback flips connected off', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('open')!()
    h.handlers.get('close')!()
    expect(store.connected).toBe(false)
    store.disconnect()
  })

  it('notice callback ingests a notification with title/content', async () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('notice')!({ data: { title: 'Hi', content: 'Body' }, timestamp: 123 })
    expect(store.list).toHaveLength(1)
    expect(store.list[0]).toMatchObject({ type: 'notice', title: 'Hi', content: 'Body', read: false, timestamp: 123 })
    expect(store.unreadCount).toBe(1)
    await Promise.resolve()
    expect(h.refreshTopNotices).toHaveBeenCalled()
    // b116：WS 帧是"新事件"，刷新在途时必须补取一轮（否则连续两条公告时第二条被复用吞掉）
    expect(h.refreshTopNotices).toHaveBeenCalledWith(true)
    store.disconnect()
  })

  it('notice callback falls back to i18n title and message/JSON content', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('notice')!({ data: { message: 'fromMessage' }, timestamp: 1 })
    expect(store.list[0].title).toBe('T:notification.newNotice')
    expect(store.list[0].content).toBe('fromMessage')
    h.handlers.get('notice')!({ data: { title: 'OnlyTitle' }, timestamp: 2 })
    expect(store.list[0].content).toBe('OnlyTitle')
    h.handlers.get('notice')!({ data: { foo: 'bar' }, timestamp: 3 })
    expect(store.list[0].content).toBe(JSON.stringify({ foo: 'bar' }))
    store.disconnect()
  })

  it('notice callback：updated/closed/deleted 只刷新铃铛，不进通知中心', async () => {
    const store = useNotificationStore()
    store.init()
    for (const action of ['updated', 'closed', 'deleted']) {
      h.handlers.get('notice')!({ data: { action, noticeId: 9 }, timestamp: 1 })
      expect(store.list).toHaveLength(0)
    }
    await Promise.resolve()
    expect(h.refreshTopNotices).toHaveBeenCalledTimes(3)
    store.disconnect()
  })

  // b116：公告数据变更信号——横幅（只关心"最新一条公告"）据此重取，口径与铃铛的
  // listTop 不同，因此信号必须由"服务端改过公告数据"这一事实驱动
  it('noticeEventSeq：每个 notice 帧都递增（published 与可见性变化同权）', () => {
    const store = useNotificationStore()
    store.init()
    expect(store.noticeEventSeq).toBe(0)
    for (const action of ['published', 'updated', 'closed', 'deleted']) {
      const before = store.noticeEventSeq
      h.handlers.get('notice')!({ data: { action, title: 'x' }, timestamp: 1 })
      expect(store.noticeEventSeq).toBe(before + 1)
    }
    store.disconnect()
  })

  it('noticeEventSeq：首次连接不递增，重连（第二次 open）才补一记', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('open')!()
    expect(store.noticeEventSeq).toBe(0)
    // 断线重连不经过 disconnect()（走 onclose → scheduleReconnect），open 再发一次
    h.handlers.get('close')!()
    h.handlers.get('open')!()
    expect(store.noticeEventSeq).toBe(1)
    store.disconnect()
  })

  it('b614: 重连（第二次 open）以 trailing 刷新顶部公告，不吞断线期间的新公告', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('open')!()
    expect(h.refreshTopNotices).toHaveBeenLastCalledWith()
    h.refreshTopNotices.mockClear()
    // 断线重连走 close → 自动重连 → open，不经过显式 disconnect()
    h.handlers.get('close')!()
    h.handlers.get('open')!()
    expect(h.refreshTopNotices).toHaveBeenCalledWith(true)
    store.disconnect()
  })

  it('noticeEventSeq：显式 disconnect 是会话边界——下次连接不再算重连', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('open')!()
    store.disconnect()
    store.init()
    h.handlers.get('open')!()
    expect(store.noticeEventSeq).toBe(0)
    store.disconnect()
  })

  it('operLog callback builds a composite content string', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('operLog')!({ data: { title: 'Export', businessType: 'export' }, timestamp: 5 })
    expect(store.list[0].type).toBe('operLog')
    expect(store.list[0].title).toBe('T:notification.operLogTitle')
    expect(store.list[0].content).toBe('Export - export')
    store.disconnect()
  })

  it('system callback stores messages but skips kind=connected/sessionExpired', () => {
    const store = useNotificationStore()
    store.init()
    // b100：按稳定 kind 过滤，不再比较本地化文案（文案漂移不得变成假通知）
    h.handlers.get('system')!({ data: { kind: 'connected', message: 'whatever' }, timestamp: 1 })
    expect(store.list).toHaveLength(0)
    h.handlers.get('system')!({ data: { kind: 'sessionExpired', message: 'x' }, timestamp: 2 })
    expect(store.list).toHaveLength(0)
    h.handlers.get('system')!({ data: { message: 'Deploy finished' }, timestamp: 3 })
    expect(store.list[0]).toMatchObject({ type: 'system', content: 'Deploy finished' })
    h.handlers.get('system')!({ data: { detail: 'x' }, timestamp: 4 })
    expect(store.list[0].content).toBe(JSON.stringify({ detail: 'x' }))
    store.disconnect()
  })

  it('addNotification caps the list at 50 and recomputes unread count', () => {
    const store = useNotificationStore()
    for (let i = 0; i < 55; i++) {
      store.addNotification({ type: 'system', title: `t${i}`, content: `c${i}`, timestamp: i })
    }
    expect(store.list).toHaveLength(50)
    expect(store.unreadCount).toBe(50)
    // newest first
    expect(store.list[0].title).toBe('t54')
  })

  it('markRead decrements unread once and ignores unknown/already-read', () => {
    const store = useNotificationStore()
    store.addNotification({ type: 'system', title: 'a', content: 'a', timestamp: 1 })
    store.addNotification({ type: 'system', title: 'b', content: 'b', timestamp: 2 })
    expect(store.unreadCount).toBe(2)
    const idA = store.list[1].id
    store.markRead(idA)
    expect(store.unreadCount).toBe(1)
    store.markRead(idA) // already read -> no double decrement
    expect(store.unreadCount).toBe(1)
    store.markRead('does-not-exist')
    expect(store.unreadCount).toBe(1)
  })

  it('markAllRead clears unread and read flags the whole list', () => {
    const store = useNotificationStore()
    store.addNotification({ type: 'system', title: 'a', content: 'a', timestamp: 1 })
    store.addNotification({ type: 'system', title: 'b', content: 'b', timestamp: 2 })
    store.markAllRead()
    expect(store.unreadCount).toBe(0)
    expect(store.list.every((n: NotificationItem) => n.read)).toBe(true)
  })

  it('clearAll empties list and unread', () => {
    const store = useNotificationStore()
    store.addNotification({ type: 'system', title: 'a', content: 'a', timestamp: 1 })
    store.clearAll()
    expect(store.list).toEqual([])
    expect(store.unreadCount).toBe(0)
  })

  it('disconnect tears down socket, resets connected and unregisters listeners', () => {
    const store = useNotificationStore()
    store.init()
    h.handlers.get('open')!()
    h.wsService.disconnect.mockClear()
    h.wsService.off.mockClear()
    store.disconnect()
    expect(h.wsService.disconnect).toHaveBeenCalledTimes(1)
    expect(store.connected).toBe(false)
    expect(h.wsService.off).toHaveBeenCalledTimes(6)
  })

  describe('requestBrowserPermission', () => {
    const restoreDescriptor = () => {
      // @ts-expect-error delete for test isolation
      delete window.Notification
    }

    function installMockNotification(permission: string, requestPermission?: () => Promise<string>) {
      const Ctor = function (this: unknown) {
        /* mock */
      } as unknown as { permission: string; requestPermission?: () => Promise<string> }
      Ctor.permission = permission
      if (requestPermission) Ctor.requestPermission = requestPermission
      // @ts-expect-error assign to global for test
      window.Notification = Ctor
      return Ctor
    }

    it('returns false when Notification is unsupported', async () => {
      restoreDescriptor()
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(false)
    })

    it('returns true when already granted', async () => {
      installMockNotification('granted')
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(true)
      restoreDescriptor()
    })

    it('returns false when denied', async () => {
      installMockNotification('denied')
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(false)
      restoreDescriptor()
    })

    it('prompts and reflects the granted result', async () => {
      installMockNotification('default', async () => 'granted')
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(true)
      restoreDescriptor()
    })

    it('prompts and returns false when the result is not granted', async () => {
      installMockNotification('default', async () => 'denied')
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(false)
      restoreDescriptor()
    })

    it('returns false when requestPermission throws', async () => {
      installMockNotification('default', async () => {
        throw new Error('blocked')
      })
      const store = useNotificationStore()
      await expect(store.requestBrowserPermission()).resolves.toBe(false)
      restoreDescriptor()
    })
  })

  describe('原生通知通道（b112）', () => {
    const restoreDescriptor = () => {
      // @ts-expect-error delete for test isolation
      delete window.Notification
    }

    it('构造器抛错（移动端 Chrome / 权限被撤）不得打断站内通知', () => {
      const Ctor = function () {
        throw new Error('Illegal constructor')
      } as unknown as { permission: string }
      Ctor.permission = 'granted'
      // @ts-expect-error assign to global for test
      window.Notification = Ctor
      try {
        const store = useNotificationStore()
        expect(() => store.addNotification({ type: 'system', title: 't', content: 'c', timestamp: 1 })).not.toThrow()
        // 站内列表与未读数照常写入（原生通知只是附加通道）
        expect(store.list).toHaveLength(1)
        expect(store.unreadCount).toBe(1)
      } finally {
        restoreDescriptor()
      }
    })

    it('点击系统通知必须聚焦应用并关闭通知（此前 onclick 为空）', () => {
      const instance: { onclick?: () => void; close?: () => void } = {}
      // 构造函数返回对象 ⇒ `new Notification(...)` 拿到的就是 instance。
      // 刻意不用 `this` 别名（ESLint no-this-alias），也确实不需要：产品代码只把
      // onclick 挂到构造结果上，共享一个对象足以观测。
      const Ctor = function () {
        return instance
      } as unknown as { permission: string }
      Ctor.permission = 'granted'
      // @ts-expect-error assign to global for test
      window.Notification = Ctor
      const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
      try {
        const store = useNotificationStore()
        store.addNotification({ type: 'system', title: 't', content: 'c', timestamp: 1 })
        expect(typeof instance.onclick).toBe('function')
        const close = vi.fn()
        instance.close = close
        instance.onclick!()
        expect(focus).toHaveBeenCalledTimes(1)
        expect(close).toHaveBeenCalledTimes(1)
      } finally {
        focus.mockRestore()
        restoreDescriptor()
      }
    })
  })
})
