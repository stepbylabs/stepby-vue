/**
 * utils/websocket 覆盖测试（批六十五覆盖率工程）。
 *
 * 覆盖真实行为：token 缺失短路 / 正常连接（子协议传 token）/ onopen 启动心跳 +
 * open 事件 / onmessage 对服务端 ping 回 pong、普通消息按 type 与 message 双派发、
 * 非法 JSON 容错 / onerror 派发 / onclose 手动与自动分支（自动走指数退避重连）/
 * 重连耗尽 → reconnectFailed / disconnect / forceReconnect / getReconnectInfo /
 * isConnected / on-off 订阅。
 *
 * 不 mock 任何业务逻辑——仅替换全局 WebSocket 为可控假实现 + 固定 getToken，
 * 断言均针对真实代码路径。
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- 需访问私有成员/注入假 WebSocket，测试便利（限定本文件） */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const hoisted = vi.hoisted(() => ({ token: 'tok-abc' as string | undefined }))

vi.mock('@/utils/auth', () => ({
  getToken: () => hoisted.token
}))

/** 可控假 WebSocket：记录构造参数与 send，暴露触发 onopen/onmessage/onerror/onclose 的入口 */
class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  url: string
  protocols: string | string[]
  sent: unknown[] = []
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null

  constructor(url: string, protocols?: string | string[]) {
    this.url = url
    this.protocols = protocols ?? []
    FakeWebSocket.instances.push(this)
  }

  send(data: unknown): void {
    this.sent.push(data)
  }

  close(code = 1000, reason = ''): void {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason } as CloseEvent)
  }

  /** 测试驱动：模拟握手成功 */
  fireOpen(): void {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.({})
  }

  fireMessage(data: string): void {
    this.onmessage?.({ data } as MessageEvent)
  }

  fireError(): void {
    this.onerror?.({})
  }

  fireClose(code = 1006, reason = 'abnormal'): void {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason } as CloseEvent)
  }
}

describe('utils/websocket（WebSocketService）', () => {
  let wsService: typeof import('@/utils/websocket').wsService

  beforeEach(async () => {
    vi.resetModules()
    FakeWebSocket.instances = []
    hoisted.token = 'tok-abc'
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)
    vi.useFakeTimers()
    const mod = await import('@/utils/websocket')
    wsService = mod.wsService
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('无 token 时 connect 短路（不建立连接）', () => {
    hoisted.token = undefined
    wsService.connect()
    expect(FakeWebSocket.instances).toHaveLength(0)
    expect(wsService.isConnected).toBe(false)
  })

  it('有 token 时连接：URL 用当前 host + 子协议 bearer.<token>', () => {
    wsService.connect()
    expect(FakeWebSocket.instances).toHaveLength(1)
    const ws = FakeWebSocket.instances[0]
    expect(ws.url).toMatch(/^ws:\/\/[^/]+\/ws$/)
    expect(ws.protocols).toEqual(['bearer.tok-abc'])
  })

  /**
   * b364：WS 地址必须与 HTTP 层同一取源。
   *
   * 跨域分离部署（`VITE_APP_BASE_API` 配绝对地址，服务端 `cors_origins` 就是为它准备的）下，
   * 旧实现把 WS 硬拼到页面 host ⇒ REST 走 A 域名、WS 连前端域名 ⇒ 通知/强制下线/任务进度
   * 全部静默失效（不报错、界面上也看不出实时通道没连上）。
   */
  it('绝对 base 时 WS 跟随其主机（跨域部署）', () => {
    vi.stubEnv('VITE_APP_BASE_API', 'https://api.example.com/prod-api')
    wsService.connect()
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(FakeWebSocket.instances[0].url).toBe('wss://api.example.com/ws')
  })

  it('相对 base（推荐同源部署）保持页面 host 不变', () => {
    vi.stubEnv('VITE_APP_BASE_API', '/prod-api')
    wsService.connect()
    expect(FakeWebSocket.instances[0].url).toMatch(/^ws:\/\/[^/]+\/ws$/)
  })

  it('已 OPEN 时重复 connect 不新建连接', () => {
    wsService.connect()
    FakeWebSocket.instances[0].fireOpen()
    wsService.connect()
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(wsService.isConnected).toBe(true)
  })

  it('CONNECTING 期间重复 connect 也不新建连接（b100）', () => {
    wsService.connect()
    // 握手未完成时 readyState=CONNECTING；旧实现只挡 OPEN，会开出第二条 socket
    wsService.connect()
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('onopen → 启动心跳（30s 发 ping）+ 派发 open 事件', () => {
    const onOpen = vi.fn()
    wsService.on('open', onOpen)
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    expect(onOpen).toHaveBeenCalledTimes(1)

    // 心跳：推进 30s 应发送 'ping'
    vi.advanceTimersByTime(30000)
    expect(ws.sent).toContain('ping')
  })

  it('onmessage：服务端 ping → 回 pong 且不派发', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onPing = vi.fn()
    wsService.on('ping', onPing)
    ws.fireMessage(JSON.stringify({ type: 'ping', data: {}, timestamp: 1 }))
    expect(ws.sent).toContain(JSON.stringify({ type: 'pong' }))
    expect(onPing).not.toHaveBeenCalled()
  })

  it('心跳发送同步抛错不得冒成全局未捕获异常（连接状态竞争）', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    ws.send = () => {
      throw new Error('socket closing')
    }
    expect(() => vi.advanceTimersByTime(30000)).not.toThrow()
  })

  it('退避窗口内手动 connect 后旧重连定时器被撤销，不叠加孤儿重连', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      wsService.connect()
      const first = FakeWebSocket.instances[0]
      first.fireOpen()
      first.fireClose()
      expect(wsService.getReconnectInfo().count).toBe(1)

      // 用户在退避窗口内手动重连，新连接又失败：旧 1s 定时器必须已被撤销
      wsService.connect()
      const second = FakeWebSocket.instances[1]
      expect(second).toBeDefined()
      second.fireClose()
      expect(wsService.getReconnectInfo().count).toBe(2)

      vi.advanceTimersByTime(1000)
      expect(FakeWebSocket.instances, '旧 1s 定时器不得再开第三条连接').toHaveLength(2)
      vi.advanceTimersByTime(1000)
      expect(FakeWebSocket.instances, '新定时器按第 2 次退避 2s 触发').toHaveLength(3)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('onmessage：普通消息按 type 与 message 双派发', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onNotice = vi.fn()
    const onMessage = vi.fn()
    wsService.on('notice', onNotice)
    wsService.on('message', onMessage)
    const payload = { type: 'notice', data: { title: 't' }, timestamp: 2 }
    ws.fireMessage(JSON.stringify(payload))
    expect(onNotice).toHaveBeenCalledWith(payload)
    expect(onMessage).toHaveBeenCalledWith(payload)
  })

  it('onmessage：非法 JSON 容错（不抛出、不派发）', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onMessage = vi.fn()
    wsService.on('message', onMessage)
    expect(() => ws.fireMessage('{not json')).not.toThrow()
    expect(onMessage).not.toHaveBeenCalled()
  })

  it('onerror → 派发 error 事件', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    const onError = vi.fn()
    wsService.on('error', onError)
    ws.fireError()
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('off 取消订阅后不再收到事件', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onNotice = vi.fn()
    wsService.on('notice', onNotice)
    wsService.off('notice', onNotice)
    ws.fireMessage(JSON.stringify({ type: 'notice', data: {}, timestamp: 3 }))
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('非手动关闭 → 指数退避重连（基值 1s + 抖动后新建连接，计数 +1）', () => {
    // b415：重连加了 0~1s 抖动。桩住 Math.random=0.5 ⇒ 抖动恰 500ms，总延迟 1500ms。
    // 双向断言：advance 1000（只够基值）不得新建（证明抖动真的在生效），
    // advance 1500（基值+抖动）必须新建（证明退避没有因抖动而丢失）。
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    try {
      wsService.connect()
      FakeWebSocket.instances[0].fireOpen()
      FakeWebSocket.instances[0].fireClose()
      expect(wsService.getReconnectInfo().count).toBe(1)
      vi.advanceTimersByTime(1000)
      expect(FakeWebSocket.instances).toHaveLength(1)
      vi.advanceTimersByTime(500)
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('重连抖动在 0~1s 内（random=0 ⇒ 恰为基值 1s）', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      wsService.connect()
      FakeWebSocket.instances[0].fireOpen()
      FakeWebSocket.instances[0].fireClose()
      vi.advanceTimersByTime(1000)
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('重连耗尽 → 派发 reconnectFailed 且不再新建连接', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onFailed = vi.fn()
    wsService.on('reconnectFailed', onFailed)
    // 直接置满计数（等价于连续断连 10 次）
    ;(wsService as any).reconnectCount = (wsService as any).maxReconnectCount
    ws.fireClose()
    expect(onFailed).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('disconnect：手动关闭不再重连，计数归零', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    wsService.disconnect()
    expect(wsService.isConnected).toBe(false)
    expect(wsService.getReconnectInfo().count).toBe(0)
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('forceReconnect：清理后立即重连（计数归零 → 新连接）', () => {
    wsService.connect()
    FakeWebSocket.instances[0].fireOpen()
    ;(wsService as any).reconnectCount = 5
    wsService.forceReconnect()
    expect(wsService.getReconnectInfo().count).toBe(0)
    expect(FakeWebSocket.instances).toHaveLength(2)
  })

  it('forceReconnect 后旧 socket 的异步 onclose 不得再排重连（b100）', () => {
    wsService.connect()
    const old = FakeWebSocket.instances[0]
    old.fireOpen()
    wsService.forceReconnect()
    const next = FakeWebSocket.instances[1]
    next.fireOpen()

    // 真实环境里旧 socket 的 onclose 是异步派发的：此时 isManualClose 已复位
    old.fireClose()
    vi.advanceTimersByTime(60000)

    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(wsService.getReconnectInfo().count).toBe(0)
    // 旧连接的消息也不得进入总线
    const onNotice = vi.fn()
    wsService.on('notice', onNotice)
    old.fireMessage(JSON.stringify({ type: 'notice', data: {}, timestamp: 1 }))
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('换 socket 后心跳定时器不叠加（b100）', () => {
    wsService.connect()
    FakeWebSocket.instances[0].fireOpen()
    vi.advanceTimersByTime(30000) // 第一条连接的第一次心跳
    wsService.forceReconnect()
    const next = FakeWebSocket.instances[1]
    next.fireOpen()
    vi.advanceTimersByTime(30000)
    expect(next.sent.filter((x) => x === 'ping')).toHaveLength(1)
  })

  it('disconnect 主动断开仍派发 close（身份校验不得吞掉连接态收口）', () => {
    wsService.connect()
    FakeWebSocket.instances[0].fireOpen()
    const onClose = vi.fn()
    wsService.on('close', onClose)
    wsService.disconnect()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(wsService.isConnected).toBe(false)
  })

  it('收到 sessionExpired 派发语义事件且不得拿过期令牌自动重连（b100/b101）', () => {
    wsService.connect()
    const ws = FakeWebSocket.instances[0]
    ws.fireOpen()
    const onExpired = vi.fn()
    wsService.on('sessionExpired', onExpired)
    // 其他 system 子类型不得触发到期通道
    ws.fireMessage(JSON.stringify({ type: 'system', data: { kind: 'connected' }, timestamp: 1 }))
    expect(onExpired).not.toHaveBeenCalled()
    ws.fireMessage(JSON.stringify({ type: 'system', data: { kind: 'sessionExpired' }, timestamp: 2 }))
    expect(onExpired).toHaveBeenCalledTimes(1)
    ws.fireClose(1000, 'session expired')
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('getReconnectInfo：isExhausted 与 max 一致', () => {
    const info = wsService.getReconnectInfo()
    expect(info.max).toBe(10)
    expect(info.count).toBe(0)
    expect(info.isExhausted).toBe(false)
  })
})

describe('utils/websocket resolveWsUrl（纯函数）', () => {
  const loc = { protocol: 'https:', host: 'app.example.com' }

  it('相对前缀 / 空值 / undefined ⇒ 页面 host，协议按页面协议映射', async () => {
    const { resolveWsUrl } = await import('@/utils/websocket')
    expect(resolveWsUrl('/prod-api', loc)).toBe('wss://app.example.com/ws')
    expect(resolveWsUrl('', loc)).toBe('wss://app.example.com/ws')
    expect(resolveWsUrl(undefined, loc)).toBe('wss://app.example.com/ws')
    expect(resolveWsUrl('/prod-api', { protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/ws')
  })

  it('绝对 http(s) base ⇒ 同主机 ws(s)://<host>/ws（含尾斜杠/带路径前缀）', async () => {
    const { resolveWsUrl } = await import('@/utils/websocket')
    expect(resolveWsUrl('https://api.example.com/prod-api', loc)).toBe('wss://api.example.com/ws')
    expect(resolveWsUrl('http://localhost:8080', loc)).toBe('ws://localhost:8080/ws')
    expect(resolveWsUrl('https://api.example.com/', loc)).toBe('wss://api.example.com/ws')
    // 首尾空白容忍（env 文件里粘贴常见）
    expect(resolveWsUrl('  https://api.example.com  ', loc)).toBe('wss://api.example.com/ws')
  })

  it('畸形绝对 base 回退页面 host（一个笔误不该让实时通道彻底不可用）', async () => {
    const { resolveWsUrl } = await import('@/utils/websocket')
    expect(resolveWsUrl('https://', loc)).toBe('wss://app.example.com/ws')
  })
})
