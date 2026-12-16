/**
 * G-10 分片上传前端单元测试（批次十八）
 *
 * 覆盖：
 * - 纯函数：shouldChunk 阈值分流 / calcParts 分片数 / calcMissing 缺失索引 / sliceParts 切片
 * - 编排器 uploadFileChunked（mock axios 网络层——功能正确性由 e2e F98 真链路兜底验证）：
 *   快乐路径全链路 / 断点续传（首轮部分失败 → session 查缺失 → 补传）/ 最终失败 abort 清理
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

const axiosMock = vi.fn()

vi.mock('axios', () => ({
  default: {
    post: (...args: unknown[]) => axiosMock('POST', ...args),
    get: (...args: unknown[]) => axiosMock('GET', ...args),
    delete: (...args: unknown[]) => axiosMock('DELETE', ...args)
  }
}))

// getToken 依赖 cookie——测试环境无登录态，mock 返回固定 token
vi.mock('@/utils/auth', () => ({ getToken: () => 'test-token' }))

import { calcMissing, calcParts, shouldChunk, sliceParts, uploadFileChunked } from './upload'

describe('G-10 分片上传 · 纯函数', () => {
  it('shouldChunk：8MB 阈值边界（≤ 阈值单请求，> 阈值分片）', () => {
    expect(shouldChunk(8 * 1024 * 1024)).toBe(false)
    expect(shouldChunk(8 * 1024 * 1024 + 1)).toBe(true)
    expect(shouldChunk(1024 * 1024 * 1024)).toBe(true)
  })

  it('calcParts：向上取整且至少 1 片', () => {
    expect(calcParts(0)).toBe(1)
    expect(calcParts(1)).toBe(1)
    expect(calcParts(11 * 1024 * 1024)).toBe(3) // 5MB 片：5+5+1
    expect(calcParts(10 * 1024 * 1024)).toBe(2)
  })

  it('calcMissing：全部索引 - 已收索引（升序）', () => {
    expect(calcMissing(5, [0, 2, 4])).toEqual([1, 3])
    expect(calcMissing(3, [])).toEqual([0, 1, 2])
    expect(calcMissing(3, [0, 1, 2])).toEqual([])
  })

  it('sliceParts：末片可小于片大小', () => {
    const blob = new Blob(['A'.repeat(11)], { type: 'application/octet-stream' })
    const parts = sliceParts(blob, 3, 5)
    expect(parts).toHaveLength(3)
    expect(parts[0].size).toBe(5)
    expect(parts[1].size).toBe(5)
    expect(parts[2].size).toBe(1)
  })
})

describe('G-10 分片上传 · 编排器 uploadFileChunked', () => {
  /** 构造 axios mock 响应（AjaxResult 包套形状，与后端序列化一致） */
  function ok(data: unknown) {
    return Promise.resolve({ data: { code: 200, msg: 'ok', data } })
  }

  beforeEach(() => {
    axiosMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('快乐路径：init → 3 片（含索引与切片大小）→ complete，进度到达 100', async () => {
    const file = new File(['A'.repeat(11)], 'it-chunk.bin', { type: 'application/octet-stream' })
    // 4 字节片：11 = 4+4+3 → 3 片

    axiosMock.mockImplementation((method: string, url: string, body?: unknown) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-1', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        const form = body as FormData
        expect(form.get('sessionId')).toBe('sid-1')
        return ok({ sessionId: 'sid-1', received: 1, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-1', received: 3, totalParts: 3, complete: true, receivedIndexes: [0, 1, 2] })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        return ok({
          code: 200,
          msg: 'ok',
          url: '/uploads/file/x.bin',
          fileName: '/uploads/file/x.bin',
          newFileName: 'x.bin',
          originalFilename: 'it-chunk.bin'
        })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const progresses: number[] = []
    const result = await uploadFileChunked(file, { onProgress: (p) => progresses.push(p), partSize: 4 })

    expect(result.url).toBe('/uploads/file/x.bin')
    expect(result.code).toBe(200)
    // 3 片全部上传
    const partCalls = axiosMock.mock.calls.filter(([m, u]) => m === 'POST' && String(u).includes('/chunk/part'))
    expect(partCalls).toHaveLength(3)
    const indexes = partCalls.map(([, , body]) => Number((body as FormData).get('partIndex'))).sort((a, b) => a - b)
    expect(indexes).toEqual([0, 1, 2])
    // 首片内容与切片一致（multipart 里 blob 序列化不可直接比对——此处验证 file 字段存在）
    expect((partCalls[0][2] as FormData).get('file')).toBeTruthy()
    // 进度单调到最后 100
    expect(progresses[progresses.length - 1]).toBe(100)
  })

  it('断点续传：首轮部分片失败 → session 查缺失 → 只补缺失片 → complete', async () => {
    const file = new File(['B'.repeat(11)], 'it-resume.bin', { type: 'application/octet-stream' })
    // 服务端权威状态：part 成功即入集合（index=1 首次调用模拟网络失败不入集合）
    const receivedSet = new Set<number>()
    const attempted = new Set<number>()

    axiosMock.mockImplementation((method: string, url: string, body?: unknown) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-2', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        const form = body as FormData
        const idx = Number(form.get('partIndex'))
        if (idx === 1 && !attempted.has(idx)) {
          // 模拟 index=1 首次调用网络失败（与并发时序无关）
          attempted.add(idx)
          return Promise.reject(new Error('network glitch'))
        }
        receivedSet.add(idx)
        return ok({ sessionId: 'sid-2', received: receivedSet.size, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        const received = Array.from(receivedSet).sort((a, b) => a - b)
        return ok({
          sessionId: 'sid-2',
          received: received.length,
          totalParts: 3,
          complete: received.length === 3,
          receivedIndexes: received
        })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        expect(receivedSet.size).toBe(3)
        return ok({
          code: 200,
          msg: 'ok',
          url: '/uploads/file/y.bin',
          fileName: '/uploads/file/y.bin',
          newFileName: 'y.bin',
          originalFilename: 'it-resume.bin'
        })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const result = await uploadFileChunked(file, { partSize: 4 })
    expect(result.url).toBe('/uploads/file/y.bin')
    // index=1 的 part 调用恰好 2 次（首轮失败 1 次 + 续传补传 1 次）
    const part1Calls = axiosMock.mock.calls.filter(
      ([m, u, b]) => m === 'POST' && String(u).includes('/chunk/part') && Number((b as FormData).get('partIndex')) === 1
    )
    expect(part1Calls).toHaveLength(2)
    // 无 abort（最终成功）
    const aborts = axiosMock.mock.calls.filter(([m, u]) => m === 'DELETE' && String(u).includes('/chunk/'))
    expect(aborts).toHaveLength(0)
  })

  it('b117：失败片不得计入进度（否则"99%"是谎报）', async () => {
    const file = new File(['D'.repeat(11)], 'it-progress.bin', { type: 'application/octet-stream' })
    const receivedSet = new Set<number>()

    axiosMock.mockImplementation((method: string, url: string, body?: unknown) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-4', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        const idx = Number((body as FormData).get('partIndex'))
        // index=1 永远失败：断点续传轮也补不上
        if (idx === 1) return Promise.reject(new Error('always fails'))
        receivedSet.add(idx)
        return ok({ sessionId: 'sid-4', received: receivedSet.size, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        const received = Array.from(receivedSet).sort((a, b) => a - b)
        return ok({
          sessionId: 'sid-4',
          received: received.length,
          totalParts: 3,
          complete: received.length === 3,
          receivedIndexes: received
        })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        return Promise.resolve({ data: { code: 200, msg: 'ok' } })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const progresses: number[] = []
    await expect(uploadFileChunked(file, { onProgress: (p) => progresses.push(p), partSize: 4 })).rejects.toThrow()

    // 3 片只成功 2 片 ⇒ 进度上限 2/3×99 = 66；失败片若被计入会一路到 99
    expect(Math.max(...progresses)).toBe(66)
    expect(progresses).not.toContain(99)
  })

  it('最终失败：持续失败 → abort 清理会话（孤儿分片由服务端定时任务兜底）', async () => {
    const file = new File(['C'.repeat(11)], 'it-fail.bin', { type: 'application/octet-stream' })

    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-3', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        return Promise.reject(new Error('server down'))
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-3', received: 0, totalParts: 3, complete: false, receivedIndexes: [] })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        return Promise.resolve({ data: { code: 200, msg: 'ok' } })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    await expect(uploadFileChunked(file, { partSize: 4 })).rejects.toThrow()
    // 三轮（首轮 + RESUME_ROUNDS=2）后放弃 → abort 恰好 1 次
    const aborts = axiosMock.mock.calls.filter(([m, u]) => m === 'DELETE' && String(u).includes('/chunk/'))
    expect(aborts).toHaveLength(1)
    // 无 complete 调用（从未收齐）
    const completes = axiosMock.mock.calls.filter(([m, u]) => m === 'POST' && String(u).includes('/chunk/complete'))
    expect(completes).toHaveLength(0)
  })

  it('complete 429（闸门忙）会重试：第二次成功仍算成功', async () => {
    const file = new File(['D'.repeat(11)], 'it-429.bin', { type: 'application/octet-stream' })
    let completeCalls = 0
    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-5', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        return ok({ sessionId: 'sid-5', received: 1, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-5', received: 3, totalParts: 3, complete: true, receivedIndexes: [0, 1, 2] })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        completeCalls += 1
        if (completeCalls === 1) return Promise.reject({ response: { status: 429 } })
        return ok({
          code: 200,
          msg: 'ok',
          url: '/uploads/file/ok.bin',
          fileName: '/uploads/file/ok.bin',
          newFileName: 'ok.bin',
          originalFilename: 'it-429.bin'
        })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        return Promise.resolve({ data: { code: 200, msg: 'ok' } })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const result = await uploadFileChunked(file, { partSize: 4 })
    expect(result.url).toBe('/uploads/file/ok.bin')
    expect(completeCalls).toBe(2)
  }, 10_000)

  it('complete 400（确定性拒绝）立即抛出且只调一次——重试只会推迟失败反馈', async () => {
    const file = new File(['E'.repeat(11)], 'it-400.bin', { type: 'application/octet-stream' })
    let completeCalls = 0
    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-6', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        return ok({ sessionId: 'sid-6', received: 1, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-6', received: 3, totalParts: 3, complete: true, receivedIndexes: [0, 1, 2] })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        completeCalls += 1
        return Promise.reject({ response: { status: 400, data: { code: 400, msg: 'magic mismatch' } } })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        return Promise.resolve({ data: { code: 200, msg: 'ok' } })
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    await expect(uploadFileChunked(file, { partSize: 4 })).rejects.toBeTruthy()
    expect(completeCalls).toBe(1)
    const aborts = axiosMock.mock.calls.filter(([m, u]) => m === 'DELETE' && String(u).includes('/chunk/'))
    expect(aborts).toHaveLength(1)
  })
})

// ============================================================================
// b138：直连控制请求的超时契约（静态守卫）
// ============================================================================

describe('G-10 分片上传 · 直连请求必须带显式超时', () => {
  /**
   * 裸 axios 默认 `timeout: 0`（永不超时）——链路挂死时 `uploadFileChunked` 会永远停在
   * 「上传中」，用户只能刷新页面（b138 勘察：改造前五处直连**全都没有** timeout）。
   *
   * 判据取**数量关系**而不是某个具体值：每一处 `await axios.<verb>(` 都必须配一条
   * `timeout: <常量>`。新增直连端点忘了写超时 ⇒ 数量不等 ⇒ 红；把超时改回字面量
   * 同样红（字面量无法与 `utils/timeouts` 的口径对账）。
   */
  const readUploadSource = async (): Promise<string> => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    return fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'upload.ts'), 'utf8')
  }

  it('axios 调用数 === timeout 断言数（且各自 ≥5）', async () => {
    const src = await readUploadSource()
    const calls = src.match(/await axios\.(?:get|post|put|patch|delete|head|request)\(/g) ?? []
    const timeouts = src.match(/\btimeout:\s*(?:CHUNK_PART_TIMEOUT|CONTROL_REQUEST_TIMEOUT|LONG_TASK_TIMEOUT)\b/g) ?? []

    // 采集面自证：五条直连（init / part / session / complete / abort）都在这份文件里
    expect(calls.length, `直连调用数（实测 ${calls.length}）`).toBeGreaterThanOrEqual(5)
    expect(timeouts.length, '每一处直连都必须引用 utils/timeouts 的常量').toBe(calls.length)
  })

  it('三档上限各自落在正确的端点上（片 / 合并 / 控制）', async () => {
    const src = await readUploadSource()
    // 刀口必须落在**函数体**上：按路径字符串 `indexOf` 会命中文件头部的协议注释
    // （b138 实测第一版就是这么红的——判据自己的输入坏在"注释也在采集面里"）。
    const fnBlock = (name: string): string => {
      const start = src.indexOf(`export async function ${name}(`)
      expect(start, `${name} 必须存在（采集面失效）`).toBeGreaterThanOrEqual(0)
      const end = src.indexOf('\n}', start)
      expect(end, `${name} 的函数体边界找不到`).toBeGreaterThan(start)
      return src.slice(start, end)
    }
    // 单片上传是唯一按字节计时的通道
    expect(fnBlock('uploadChunkPart')).toContain('timeout: CHUNK_PART_TIMEOUT')
    // 合并要拼接 + 整对象扫描 + 校验链，与备份同属同步长任务
    expect(fnBlock('completeChunk')).toContain('timeout: LONG_TASK_TIMEOUT')
    // 控制请求（会话查询 / 放弃）与全局默认同口径
    expect(fnBlock('getChunkSession')).toContain('timeout: CONTROL_REQUEST_TIMEOUT')
    expect(fnBlock('abortChunk')).toContain('timeout: CONTROL_REQUEST_TIMEOUT')
    expect(fnBlock('initChunk')).toContain('timeout: CONTROL_REQUEST_TIMEOUT')
  })

  it('声明 signal 的四个请求都必须把信号传给 axios（b340：completeChunk 取消漏网）', async () => {
    const src = await readUploadSource()
    const fnBlock = (name: string): string => {
      const start = src.indexOf(`export async function ${name}(`)
      expect(start, `${name} 必须存在（采集面失效）`).toBeGreaterThanOrEqual(0)
      const end = src.indexOf('\n}', start)
      expect(end, `${name} 的函数体边界找不到`).toBeGreaterThan(start)
      return src.slice(start, end)
    }
    // 四个对外接受 AbortSignal 的端点：任一处声明了参数却没传给 axios，
    // 用户在长任务（尤其 complete 合并）期间点取消就会出现"前端已取消、后端仍在跑"的
    // 中间态——catch 里的 abortChunk 会删会话，而合并可能已写出最终对象。
    // abortChunk 不接受 signal（它是清理用的 best-effort 短请求），不在此列。
    for (const name of ['initChunk', 'uploadChunkPart', 'getChunkSession', 'completeChunk']) {
      const block = fnBlock(name)
      expect(block, `${name} 必须声明 signal 参数（采集面失效）`).toMatch(/signal\??:\s*AbortSignal/)
      // 剥掉函数签名（首个 `{` 之前）再判——否则参数声明会喂饱判据造成假绿
      const body = block.slice(block.indexOf('{') + 1)
      expect(body, `${name} 必须把 signal 传进 axios config，取消才能中断在飞请求`).toMatch(/\bsignal\b/)
    }
  })

  it('completeChunk 行为级：传入的 AbortSignal 必须出现在 axios config（可证伪）', async () => {
    // 本 describe 无 beforeEach(mockReset)，先清历史调用，避免 find 命中前面用例残留的
    // complete 请求（b321 教训：clearAllMocks 不清 once 队列，这里用 mockReset 彻底清）
    axiosMock.mockReset()
    const { completeChunk } = await import('./upload')
    const controller = new AbortController()
    axiosMock.mockImplementation(() =>
      Promise.resolve({ data: { code: 200, msg: 'ok', data: { url: '/uploads/final.bin', fileName: 'final.bin' } } })
    )
    await completeChunk('sid-signal', controller.signal)
    const call = axiosMock.mock.calls.find(([m, u]) => m === 'POST' && String(u).includes('/chunk/complete'))
    expect(call, 'complete 请求必须真的发出').toBeDefined()
    // mock 签名是 axiosMock('POST', url, body, config)——config 在第 4 参（index 3）
    const config = call?.[3] as { signal?: AbortSignal; timeout?: number }
    expect(config?.signal, 'signal 必须透传到 axios，否则取消时合并长任务仍在服务端跑').toBe(controller.signal)
    expect(config?.timeout).toBeDefined()
  })
})

// ============================================================================
// b188：会话失效（401）必须与小文件上传一致地弹"重新登录"框（静态守卫 + 纯函数双向）
// ============================================================================

describe('G-10 分片上传 · 会话失效 401 一致性', () => {
  it('isSessionExpiredError：只读 e.response.status===401，其它为假（双向）', async () => {
    const { isSessionExpiredError } = await import('./upload')
    expect(isSessionExpiredError({ response: { status: 401 } })).toBe(true)
    expect(isSessionExpiredError({ response: { status: 400 } })).toBe(false)
    expect(isSessionExpiredError({ response: { status: 503 } })).toBe(false)
    expect(isSessionExpiredError(null)).toBe(false)
    expect(isSessionExpiredError(new Error('401'))).toBe(false) // 文案不是事实
  })

  it('init 与前哨 catch、最终 catch 两处都必须识别 401（缺一即恒有通道漏提示）', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'upload.ts'), 'utf8')
    // 两处 401 识别点：init 单独 catch（此时无 sessionId 可 abort）+ 编排器最终 catch
    const checks = src.match(/if \(isSessionExpiredError\(err\)\) void notifyChunkSessionExpired\(\)/g) ?? []
    expect(checks.length, 'init 与最终 catch 两处都必须触发会话失效提示').toBe(2)
    const notifies = src.match(/void notifyChunkSessionExpired\(\)/g) ?? []
    expect(notifies.length).toBe(2)
    // 动态导入避开循环依赖（与 blobRequest 同口径），不得静态 import request
    expect(src).toContain("await import('@/utils/request')")
  })
})

// ============================================================================
// b310：分片上传取消（长任务必须有真实的取消语义）
// ============================================================================

describe('b310 分片上传 · 取消', () => {
  // 本 describe 独立清账：上一个 describe 的 beforeEach 只作用于它自己，
  // `mock.calls` 会跨块累积 ⇒ 不清会把他人的分片请求算进"取消后不得再发"。
  beforeEach(() => {
    axiosMock.mockReset()
  })

  /** 与上方编排器用例同形状的 AjaxResult 包套（本 describe 独立作用域，不复用外部 helper） */
  function ok(data: unknown) {
    return Promise.resolve({ data: { code: 200, msg: 'ok', data } })
  }

  it('isUploadAborted 双向：DOMException(AbortError) 与 axios CanceledError 都算取消，网络失败不算', async () => {
    const { isUploadAborted } = await import('@/utils/uploadAbort')
    expect(isUploadAborted(new DOMException('x', 'AbortError'))).toBe(true)
    expect(isUploadAborted({ name: 'CanceledError', code: 'ERR_CANCELED' })).toBe(true)
    expect(isUploadAborted({ code: 'ERR_CANCELED' })).toBe(true)
    expect(isUploadAborted(new Error('network down'))).toBe(false)
    expect(isUploadAborted({ response: { status: 500 } })).toBe(false)
    expect(isUploadAborted(null)).toBe(false)
  })

  it('isRetryableCompleteError：取消类错误不可重试，429/503/无响应才可重试', async () => {
    const { isRetryableCompleteError } = await import('./upload')
    expect(isRetryableCompleteError({ response: { status: 429 } })).toBe(true)
    expect(isRetryableCompleteError({ response: { status: 503 } })).toBe(true)
    expect(isRetryableCompleteError(new Error('network down'))).toBe(true)
    // 取消是用户意图，不能当网络暂态失败重试
    expect(isRetryableCompleteError(new DOMException('x', 'AbortError'))).toBe(false)
    expect(isRetryableCompleteError({ name: 'CanceledError', code: 'ERR_CANCELED' })).toBe(false)
    expect(isRetryableCompleteError({ code: 'ERR_CANCELED' })).toBe(false)
    expect(isRetryableCompleteError({ response: { status: 400 } })).toBe(false)
  })

  it('complete 在飞时取消：立即抛取消错误且不重试（不把 AbortError 吞进 800ms 退避）', async () => {
    const file = new File(['H'.repeat(11)], 'it-cancel-complete-inflight.bin', { type: 'application/octet-stream' })
    const ctrl = new AbortController()
    let completeCalls = 0
    let aborted = false

    axiosMock.mockImplementation((method: string, url: string, _body?: unknown, config?: { signal?: AbortSignal }) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-ci', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        return ok({ sessionId: 'sid-ci', received: 1, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-ci', received: 3, totalParts: 3, complete: true, receivedIndexes: [0, 1, 2] })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        completeCalls += 1
        return new Promise((_resolve, reject) => {
          const canceled = (): void => {
            const err = new Error('canceled')
            err.name = 'CanceledError'
            ;(err as Error & { code?: string }).code = 'ERR_CANCELED'
            reject(err)
          }
          if (config?.signal?.aborted) canceled()
          else config?.signal?.addEventListener('abort', canceled, { once: true })
        })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        aborted = true
        return ok({})
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const started = Date.now()
    const promise = uploadFileChunked(file, { partSize: 4, signal: ctrl.signal })
    await vi.waitFor(() => expect(completeCalls).toBe(1))
    const abortAt = Date.now()
    ctrl.abort()
    const thrown = await promise.then(
      () => null,
      (e: unknown) => e
    )
    const elapsedAfterAbort = Date.now() - abortAt
    const { isUploadAborted } = await import('@/utils/uploadAbort')
    expect(isUploadAborted(thrown), '取消必须抛出可识别的取消错误').toBe(true)
    expect(thrown, '取消必须抛错而不是成功').not.toBeNull()
    expect(completeCalls, '取消后不得再重试 complete').toBe(1)
    expect(aborted, '取消必须 best-effort 清理会话').toBe(true)
    expect(
      elapsedAfterAbort,
      `取消应在退避窗口前立即返回（实测 ${elapsedAfterAbort}ms，起点 ${started}）`
    ).toBeLessThan(500)
  })

  it('信号在 init 后已中止：不发任何分片、调用 abort 清理、抛 AbortError', async () => {
    const file = new File(['C'.repeat(11)], 'it-cancel.bin', { type: 'application/octet-stream' })
    const ctrl = new AbortController()
    let aborted = false

    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        // 真实 axios 会在发请求前就因已中止的信号 reject；这里模拟"init 之后才中止"
        ctrl.abort()
        return ok({ sessionId: 'sid-c', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        aborted = true
        return ok({})
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const thrown = await uploadFileChunked(file, { partSize: 4, signal: ctrl.signal }).then(
      () => null,
      (e: unknown) => e
    )
    expect(thrown, '取消必须抛出而不是静默成功').not.toBeNull()
    expect(
      (thrown as { name?: string }).name,
      `取消必须抛 AbortError（调用方据此区分"用户取消"与"上传失败"），实际: ${String(thrown)}`
    ).toBe('AbortError')

    const partCalls = axiosMock.mock.calls.filter(([m, u]) => m === 'POST' && String(u).includes('/chunk/part'))
    expect(partCalls, '取消后不得再发任何分片').toHaveLength(0)
    expect(aborted, '取消必须清理服务端会话与暂存分片（否则留下孤儿目录）').toBe(true)
  })

  it('取消不等待 abort 清理：清理端点挂死时仍立即抛 AbortError', async () => {
    const file = new File(['F'.repeat(11)], 'it-cancel-fast.bin', { type: 'application/octet-stream' })
    const ctrl = new AbortController()
    let deleteStarted = false

    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        ctrl.abort()
        return ok({ sessionId: 'sid-fast', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        deleteStarted = true
        // 模拟清理端点网络挂死：旧实现 await 这条 Promise ⇒ 调用方永远等不到取消错误，
        // 关弹窗后的全屏遮罩会一直挂到控制请求超时。
        return new Promise(() => {})
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), 100)
    })
    try {
      const outcome = await Promise.race([
        uploadFileChunked(file, { partSize: 4, signal: ctrl.signal }).then(
          () => 'resolved' as const,
          (e: unknown) =>
            (e as { name?: string }).name === 'AbortError' ? ('rejected' as const) : ('wrong-error' as const)
        ),
        timeout
      ])
      expect(outcome, '取消必须在清理请求完成前返回，否则遮罩会被网络挂死拖住').toBe('rejected')
      expect(deleteStarted, '取消仍应发起 best-effort 清理').toBe(true)
    } finally {
      if (timer) clearTimeout(timer)
    }
  })

  it('complete 返回后才中止：不得把已取消的上传当成功', async () => {
    const file = new File(['G'.repeat(11)], 'it-cancel-complete.bin', { type: 'application/octet-stream' })
    const ctrl = new AbortController()
    let aborted = false

    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-late', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        return ok({ sessionId: 'sid-late', received: 1, totalParts: 3, complete: false })
      }
      if (method === 'GET' && url.includes('/chunk/session/')) {
        return ok({ sessionId: 'sid-late', received: 3, totalParts: 3, complete: true, receivedIndexes: [0, 1, 2] })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        // 取消恰好落在合并响应回来之后、调用方写屏之前
        ctrl.abort()
        return ok({ code: 200, msg: 'ok', url: '/uploads/x', fileName: '/uploads/x' })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        aborted = true
        return ok({})
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const thrown = await uploadFileChunked(file, { partSize: 4, signal: ctrl.signal }).then(
      () => null,
      (e: unknown) => e
    )
    expect((thrown as { name?: string } | null)?.name, 'complete 返回后已取消，必须抛 AbortError').toBe('AbortError')
    expect(aborted, '取消仍需 best-effort 清理会话').toBe(true)
  })

  it('传片途中取消：本批之后立即停止，不再续传、不调 complete', async () => {
    const file = new File(['D'.repeat(20)], 'it-cancel-mid.bin', { type: 'application/octet-stream' })
    const ctrl = new AbortController()
    let completeCalled = false
    let aborted = false

    axiosMock.mockImplementation((method: string, url: string) => {
      if (method === 'POST' && url.includes('/chunk/init')) {
        return ok({ sessionId: 'sid-m', chunkSize: 4, ttlSecs: 7200 })
      }
      if (method === 'POST' && url.includes('/chunk/part')) {
        // 第一片发出后用户按 Esc：后续批次必须停在这里
        ctrl.abort()
        return ok({ sessionId: 'sid-m', received: 1, totalParts: 5, complete: false })
      }
      if (method === 'POST' && url.includes('/chunk/complete')) {
        completeCalled = true
        return ok({ code: 200, msg: 'ok', url: '/uploads/x', fileName: '/uploads/x' })
      }
      if (method === 'DELETE' && url.includes('/chunk/')) {
        aborted = true
        return ok({})
      }
      return Promise.reject(new Error(`unexpected ${method} ${url}`))
    })

    const progresses: number[] = []
    await expect(
      uploadFileChunked(file, { partSize: 4, signal: ctrl.signal, onProgress: (p) => progresses.push(p) })
    ).rejects.toBeTruthy()

    expect(completeCalled, '取消后不得合并落盘').toBe(false)
    expect(aborted, '取消必须清理服务端会话').toBe(true)
    expect(progresses, '取消后不得再刷遮罩进度（组件可能已经销毁）').toHaveLength(0)
  })
})
