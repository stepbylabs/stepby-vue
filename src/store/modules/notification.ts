import { defineStore } from 'pinia'
import { wsService, type WsMessage, type WsMessageData } from '@/utils/websocket'
import { getToken } from '@/utils/auth'
import i18n from '@/i18n'
import useNoticeStore from '@/store/modules/notice'

export interface NotificationItem {
  id: string
  type: 'notice' | 'operLog' | 'system'
  title: string
  content: string
  read: boolean
  timestamp: number
}

interface NotificationState {
  list: NotificationItem[]
  unreadCount: number
  connected: boolean
  /** b255：WS 自动重连耗尽后为 true，UI 可据此显示"连接中断"并给手动恢复入口 */
  reconnectFailed: boolean
  /**
   * 公告数据变更序号（b116）
   *
   * 只在"服务端可能改动过公告数据"时递增：WS 的 notice 帧（增/改/关/删）与**重连**
   * （断线期间会漏帧）。首次连接不递增——首屏取数由各消费方挂载时自己完成，
   * 在这里加一记就是给全站每次导航多打一次请求（request-storm 会记成密度退步）。
   * AnnouncementBanner 据此重取"最新一条公告"，它与铃铛读的是不同口径（只取公告类型
   * 且服务端只回 1 条），不能共用 listTop 的列表。
   */
  noticeEventSeq: number
}

let notificationId = 0
// 防止 init() 重复注册事件监听导致回调累积
let listenersRegistered = false
// 是否已经连上过一次（b116）：第二次及以后的 open 才是"重连"，此时断线期间可能漏过公告帧
let hasConnectedOnce = false

// P1 修复: 监听器使用具名函数，便于 disconnect 时 off 移除，避免回调累积
const onOpen = () => {
  const store = useNotificationStore()
  store._setConnected(true)
  // b255：手动重试或任何原因重新连上后清除耗尽标记（横幅随之消失）
  store._setReconnectFailed(false)
  const isReconnect = hasConnectedOnce
  if (isReconnect) store._markNoticeDataChanged()
  hasConnectedOnce = true
  // R12：重连后补全断线期间错过的通知（首次连接也会加载顶部公告，幂等无副作用）
  // b614：重连是"服务端可能已变更"的新事件。若断线前的顶部公告刷新仍在途，它读的是
  // 断线前的数据集；直接复用会把重连补刷吞掉（铃铛角标停在旧值直到用户手动打开弹层）。
  // 首次连接仍不带 trailing，避免首屏挂载并发刷新被多补一轮请求。
  const refresh = isReconnect ? useNoticeStore().refreshTopNotices(true) : useNoticeStore().refreshTopNotices()
  refresh.catch(() => {})
}
const onClose = () => {
  useNotificationStore()._setConnected(false)
}
// b255 P1：自动重连耗尽（10 次约 95s）后 websocket.ts 只 emit('reconnectFailed')，
// 此前无任何订阅者 ⇒ WS 通知永久静默而用户浑然不觉。这里接住它：置状态供全局横幅
// 显示"连接中断 + 手动重试"，并在通知中心留一条可追溯的系统消息。
const onReconnectFailed = () => {
  const store = useNotificationStore()
  store._setReconnectFailed(true)
  store.addNotification({
    type: 'system',
    title: i18n.global.t('notification.systemTitle'),
    content: i18n.global.t('notification.wsReconnectFailed'),
    timestamp: Date.now()
  })
}
// 收到帧时归一 data/timestamp：单条畸形帧（缺 data / data 非对象）不得在事件总线里抛
// TypeError 中断后续订阅者派发（websocket.ts 的 catch 只能兜住单次 emit）。
function messageData(msg: WsMessage): WsMessageData {
  const data = msg?.data
  return data && typeof data === 'object' ? data : {}
}
function messageTimestamp(msg: WsMessage): number {
  return typeof msg?.timestamp === 'number' && Number.isFinite(msg.timestamp) ? msg.timestamp : Date.now()
}
const onNotice = (msg: WsMessage) => {
  const data = messageData(msg)
  // b100：公告推送带 action。只有"新发布"进通知中心；updated/closed/deleted 只刷铃铛。
  // 缺省按 published 处理（旧后端不带 action 时保持原行为）。
  const action = data.action ?? 'published'
  if (action === 'published') {
    useNotificationStore().addNotification({
      type: 'notice',
      title: data.title || i18n.global.t('notification.newNotice'),
      content: data.content || data.message || data.title || JSON.stringify(data),
      timestamp: messageTimestamp(msg)
    })
  }
  // 联动 HeaderNotice 铃铛角标：任何可见性变化都要重新取顶部公告与未读数。
  // trailing=true：这是一次**新事件**，若刷新正在途，在途结果可能早于本帧，必须补取一轮
  // （否则连续两条公告时第二条会被 promise 复用吞掉，角标少 1 直到下次交互）。
  useNotificationStore()._markNoticeDataChanged()
  useNoticeStore()
    .refreshTopNotices(true)
    .catch(() => {})
}
const onOperLog = (msg: WsMessage) => {
  const data = messageData(msg)
  useNotificationStore().addNotification({
    type: 'operLog',
    title: i18n.global.t('notification.operLogTitle'),
    content: `${data.title || ''} - ${data.businessType || ''}`,
    timestamp: messageTimestamp(msg)
  })
}
const onSystem = (msg: WsMessage) => {
  const data = messageData(msg)
  // b100：按后端下发的稳定 kind 判定，不再比较本地化文案。
  // 旧实现比 "message === t('notification.wsConnected')"：语言/文案一漂移，
  // 每次连接成功都会在通知中心塞一条假"系统消息"。sessionExpired 同理不该入库
  // （连接随后会被服务端关闭，登录态由 401 链路统一收口）。
  const kind = data.kind
  if (kind === 'connected' || kind === 'sessionExpired') return
  useNotificationStore().addNotification({
    type: 'system',
    title: i18n.global.t('notification.systemTitle'),
    content: data.message || JSON.stringify(data),
    timestamp: messageTimestamp(msg)
  })
}

const useNotificationStore = defineStore('notification', {
  state: (): NotificationState => ({
    list: [],
    unreadCount: 0,
    connected: false,
    reconnectFailed: false,
    noticeEventSeq: 0
  }),
  actions: {
    /** 内部使用：更新连接状态（供模块级回调调用） */
    _setConnected(val: boolean) {
      this.connected = val
    },
    /** 内部使用：更新自动重连耗尽标记（供模块级回调调用） */
    _setReconnectFailed(val: boolean) {
      this.reconnectFailed = val
    },
    /** b255：手动重试 WS（全局横幅"重新连接"按钮调用） */
    reconnect() {
      this._setReconnectFailed(false)
      wsService.forceReconnect()
    },
    /** 内部使用：标记"服务端可能改动过公告数据"（WS notice 帧 / 重连） */
    _markNoticeDataChanged() {
      this.noticeEventSeq += 1
    },
    /** 初始化 WebSocket 连接并订阅消息 */
    init() {
      if (!getToken()) return
      // 避免重复注册监听器：init() 可能在重连等场景被多次调用
      if (listenersRegistered) {
        wsService.connect()
        return
      }
      listenersRegistered = true

      // 先挂监听再建连接：即使底层连接/替身在 connect() 内同步派发 open，回调也已就位。
      wsService.on('open', onOpen)
      wsService.on('close', onClose)
      wsService.on('notice', onNotice)
      wsService.on('operLog', onOperLog)
      wsService.on('system', onSystem)
      wsService.on('reconnectFailed', onReconnectFailed)
      wsService.connect()
      // forceLogout 事件由 layout/index.vue 统一处理（含跳转登录页逻辑），
      // 此处不再注册，避免重复弹窗与重复登出
    },

    /** 添加通知（最多保留 50 条） */
    addNotification(data: Omit<NotificationItem, 'id' | 'read'>) {
      const item: NotificationItem = {
        id: `n${++notificationId}_${Date.now()}`,
        type: data.type,
        title: data.title,
        content: data.content,
        read: false,
        timestamp: data.timestamp
      }
      this.list.unshift(item)
      if (this.list.length > 50) {
        this.list = this.list.slice(0, 50)
      }
      this.unreadCount = this.list.filter((n: NotificationItem) => !n.read).length

      // 浏览器原生通知（已授权时）
      // b112：构造器本身是**会抛错的通道**——移动端 Chrome 禁止在页面上下文 `new Notification`
      // （须走 ServiceWorkerRegistration.showNotification），部分内核/权限撤销后同样抛。
      // 站内通知列表在上面已经写入，这里失败只留痕，绝不让它打断 WS 消息派发链。
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          const native = new Notification(item.title, { body: item.content })
          // 点击系统通知要回到应用——此前 onclick 为空，用户点通知毫无反应
          native.onclick = () => {
            window.focus()
            native.close()
          }
        } catch (e) {
          if (import.meta.env.DEV) console.warn('[notification] native notification unavailable:', e)
        }
      }
    },

    /** 标记单条为已读 */
    markRead(id: string) {
      const item = this.list.find((n: NotificationItem) => n.id === id)
      if (item && !item.read) {
        item.read = true
        this.unreadCount = Math.max(0, this.unreadCount - 1)
      }
    },

    /** 全部标记已读 */
    markAllRead() {
      this.list.forEach((n: NotificationItem) => {
        n.read = true
      })
      this.unreadCount = 0
    },

    /** 清空通知 */
    clearAll() {
      this.list = []
      this.unreadCount = 0
    },

    /** 断开连接 */
    disconnect() {
      wsService.disconnect()
      this.connected = false
      this.reconnectFailed = false
      // 显式断开是会话边界：下一次连接不是"重连"，不该记一笔"可能漏了公告帧"
      // （断网重连走的是 onclose → scheduleReconnect，不经过这里）
      hasConnectedOnce = false
      // P1 修复: 移除事件监听器，避免 disconnect→init 循环后回调累积
      if (listenersRegistered) {
        wsService.off('open', onOpen)
        wsService.off('close', onClose)
        wsService.off('notice', onNotice)
        wsService.off('operLog', onOperLog)
        wsService.off('system', onSystem)
        wsService.off('reconnectFailed', onReconnectFailed)
        listenersRegistered = false
      }
    },

    /** 按需请求浏览器通知权限（U13 优化：替代加载时自动请求） */
    async requestBrowserPermission(): Promise<boolean> {
      if (!('Notification' in window)) return false
      if (Notification.permission === 'granted') return true
      if (Notification.permission === 'denied') return false
      try {
        const result = await Notification.requestPermission()
        return result === 'granted'
      } catch {
        return false
      }
    }
  }
})

export default useNotificationStore
