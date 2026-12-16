import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/api/tool/recording', () => ({ getRun: vi.fn() }))
vi.mock('@/api/tool/recordingCommand', () => ({
  listRecordingCommands: vi.fn(),
  executeRecordingCommand: vi.fn(),
  parseCommandOptions: vi.fn()
}))
// b406：notifyOutcome 收敛进 composable 后，终态提示经 EP 弹层组件——测试直调
// useCommandRun()（无组件上下文），ElNotification/useRouter 必须桩掉。
vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  ElNotification: vi.fn()
}))
vi.mock('vue-router', () => ({ useRouter: () => undefined }))

import { getRun } from '@/api/tool/recording'
import { executeRecordingCommand } from '@/api/tool/recordingCommand'
import type { RecordingCommand } from '@/api/tool/recordingCommand'
import { ElMessage, ElNotification } from 'element-plus'
import { useCommandRun } from './useCommandRun'

const mockGetRun = vi.mocked(getRun)
const mockExecute = vi.mocked(executeRecordingCommand)
const mockNotify = vi.mocked(ElNotification)
const mockMsgSuccess = vi.mocked(ElMessage.success)
const mockMsgWarning = vi.mocked(ElMessage.warning)

const cmd: RecordingCommand = {
  commandId: 1,
  name: '测试任务',
  icon: '',
  recordingId: 10,
  placement: 'both',
  scope: '*',
  enabled: true,
  sort: 0
}

/**
 * 确定性冲掉启动链路的微任务（execute mock → store.execute → runAndWatch 回调）。
 * 不用固定次数的 await Promise.resolve() 猜链深：10 轮足以覆盖本链路全部微任务层级，
 * 且不触碰 fake timers（断言"即时回调先于任何轮询"时不得推进时钟）。
 */
async function flushStartupMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

describe('composables/useCommandRun', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // mockReset 清掉实现与 mockResolvedValueOnce 队列：clearAllMocks 不清 once 队列，
    // 上一条用例中途断言失败时残留的排队响应会泄入下一条（实测把 running/failed
    // 队列顶成 success 开头，终态误判）——这里按实现级重置杜绝跨用例污染。
    mockGetRun.mockReset()
    mockExecute.mockReset()
    mockNotify.mockReset()
    mockMsgSuccess.mockReset()
    mockMsgWarning.mockReset()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('b406：绑定录制 archived 时直接拦截——不发 execute、返回 archived 标记并告警', async () => {
    const archivedCmd: RecordingCommand = { ...cmd, recordingStatus: 'archived' }
    const { runAndWatch } = useCommandRun()
    const onStarted = vi.fn()
    const result = await runAndWatch(archivedCmd, onStarted)
    expect(result).toEqual({ started: false, archived: true })
    expect(onStarted).not.toHaveBeenCalled()
    expect(mockExecute).not.toHaveBeenCalled()
    expect(mockMsgWarning).toHaveBeenCalledTimes(1)
    // i18n 全局实例在测试环境同步加载 zh-CN ⇒ 断言落在真实文案（含命令名）上
    expect(String(mockMsgWarning.mock.calls[0]?.[0])).toContain('已归档')
    expect(String(mockMsgWarning.mock.calls[0]?.[0])).toContain(cmd.name)
  })

  it('b406：终态通知单源——success 走轻量 toast，failed 走可跳详情的通知', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValueOnce({ data: { status: 'failed', succeeded: 1, failed: 2 } } as never)
    const { runAndWatch } = useCommandRun()
    const p = runAndWatch(cmd)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'failed' })
    expect(mockNotify).toHaveBeenCalledTimes(1)
    const n = mockNotify.mock.calls[0]?.[0] as { title: string; message: string; onClick: () => void }
    expect(n.title).toContain('执行完毕')
    expect(n.title).toContain(cmd.name)
    expect(n.message).toContain('回放明细')
    // 点击通知卡跳录制详情（?recordingId= 预填）；测试环境 router 为 undefined（防御式不炸）
    expect(() => n.onClick()).not.toThrow()
    expect(mockMsgSuccess).not.toHaveBeenCalled()
  })

  it('b406：success 终态不走通知（保持轻量 toast，不打扰）', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValueOnce({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    const { runAndWatch } = useCommandRun()
    const p = runAndWatch(cmd)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'success' })
    expect(mockNotify).not.toHaveBeenCalled()
    expect(mockMsgSuccess).toHaveBeenCalledTimes(1)
  })

  it('启动失败返回 started=false，不轮询', async () => {
    mockExecute.mockResolvedValueOnce(null as never)
    const { runAndWatch } = useCommandRun()
    const onStarted = vi.fn()
    const p = runAndWatch(cmd, onStarted)
    await flushStartupMicrotasks()
    const result = await p
    expect(result.started).toBe(false)
    expect(onStarted).not.toHaveBeenCalled()
    expect(mockGetRun).not.toHaveBeenCalled()
  })

  it('成功终态：即时回调 onStarted + 轮询到 success', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValueOnce({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    const { runAndWatch } = useCommandRun()
    const onStarted = vi.fn()
    const onProgress = vi.fn()
    const p = runAndWatch(cmd, onStarted, onProgress)
    await flushStartupMicrotasks()
    // 即时性：onStarted 在任何轮询发生之前已被调用
    expect(onStarted).toHaveBeenCalledTimes(1)
    expect(onStarted).toHaveBeenCalledWith({ runId: 5, taskId: 7, total: 3 })
    expect(mockGetRun).not.toHaveBeenCalled()
    // 第一轮轮询取到 success 终态：runAllTimersAsync 在计时器间让出微任务，
    // 覆盖"sleep 到期 → getRun → 判终态 → 返回"整链，不依赖手工数微任务
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'success' })
    expect(onProgress).toHaveBeenCalledWith('success', { succeeded: 3, failed: 0 })
    expect(mockGetRun).toHaveBeenCalledTimes(1) // 终态即收敛，不空转
  })

  it('running → failed 两轮轮询收敛到 failed', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun
      .mockResolvedValueOnce({ data: { status: 'running', succeeded: 1, failed: 0 } } as never)
      .mockResolvedValueOnce({ data: { status: 'failed', succeeded: 1, failed: 2 } } as never)
    const { runAndWatch } = useCommandRun()
    const p = runAndWatch(cmd)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'failed' })
    expect(mockGetRun).toHaveBeenCalledTimes(2)
  })

  it('未知终态串不误报成败（显式映射 → error）', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    // 后端未来新增状态串（如 "cancelled"）：宁可"进度暂不可查"，不可误报成功/失败
    mockGetRun.mockResolvedValueOnce({ data: { status: 'cancelled', succeeded: 0, failed: 0 } } as never)
    const { runAndWatch } = useCommandRun()
    const p = runAndWatch(cmd)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'error' })
  })

  it('连续三次轮询失败返回 error（网络抖动容忍两次）', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun
      .mockRejectedValueOnce(new Error('net'))
      .mockRejectedValueOnce(new Error('net'))
      .mockRejectedValueOnce(new Error('net'))
    const { runAndWatch } = useCommandRun()
    const p = runAndWatch(cmd)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ started: true, outcome: 'error' })
    expect(mockGetRun).toHaveBeenCalledTimes(3)
  })

  it('invalidate 后迟到轮询不再落地（返回 started=true 且无 outcome，不误报失败）', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValue({ data: { status: 'running', succeeded: 0, failed: 0 } } as never)
    const { runAndWatch, invalidate } = useCommandRun()
    const p = runAndWatch(cmd)
    await flushStartupMicrotasks()
    invalidate()
    await vi.runAllTimersAsync()
    const result = await p
    expect(result.started).toBe(true)
    // b475：作废 ≠ 失败。任务已在跑但本组件不再关心结局 ⇒ 不得产出 outcome
    // （否则会弹一条"执行出错"通知，把"用户自己走了"报成"任务挂了"）
    expect(result.outcome).toBeUndefined()
  })

  it('onStarted 回调抛错不得中断已启动任务的轮询与终态收口', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValueOnce({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { runAndWatch } = useCommandRun()
      const p = runAndWatch(cmd, () => {
        throw new Error('onStarted boom')
      })
      await flushStartupMicrotasks()
      expect(mockGetRun).not.toHaveBeenCalled()
      await vi.runAllTimersAsync()
      expect(await p).toEqual({ started: true, outcome: 'success' })
      expect(mockMsgSuccess).toHaveBeenCalledTimes(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('onProgress 回调抛错不得被误记为网络失败（连续两次后仍能等到 success）', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    const running = { data: { status: 'running', succeeded: 1, failed: 0 } } as never
    mockGetRun
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { runAndWatch } = useCommandRun()
      const p = runAndWatch(cmd, undefined, () => {
        throw new Error('onProgress boom')
      })
      await vi.runAllTimersAsync()
      expect(await p).toEqual({ started: true, outcome: 'success' })
      expect(mockGetRun, '三次回调异常不得让轮询提前按 error 退出').toHaveBeenCalledTimes(4)
    } finally {
      spy.mockRestore()
    }
  })

  it('b535：同一实例并发执行两条不同命令互不作废，两条都收敛并各自提示', async () => {
    mockExecute.mockResolvedValue({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValue({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    const cmdB: RecordingCommand = { ...cmd, commandId: 2, recordingId: 20, name: '第二条命令' }
    const { runAndWatch, isRunning } = useCommandRun()
    const pA = runAndWatch(cmd)
    await flushStartupMicrotasks()
    expect(isRunning(cmd.commandId)).toBe(true)
    // 第一条命令已进入轮询等待，此时在同一工作台启动第二条命令
    const pB = runAndWatch(cmdB)
    await flushStartupMicrotasks()
    expect(mockExecute).toHaveBeenCalledTimes(2)
    expect(isRunning(cmd.commandId)).toBe(true)
    expect(isRunning(cmdB.commandId)).toBe(true)

    await vi.runAllTimersAsync()
    // 旧实现共享一个 latest guard：pB 的 begin() 会把 pA 作废 ⇒ pA 静默无 outcome
    await expect(pA).resolves.toEqual({ started: true, outcome: 'success' })
    await expect(pB).resolves.toEqual({ started: true, outcome: 'success' })
    expect(mockGetRun).toHaveBeenCalledTimes(2)
    expect(mockMsgSuccess).toHaveBeenCalledTimes(2)
    expect(isRunning(cmd.commandId)).toBe(false)
    expect(isRunning(cmdB.commandId)).toBe(false)
  })

  it('b535：invalidate 立即唤醒轮询等待并释放命令互斥，无需等满一个轮询周期', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValue({ data: { status: 'running', succeeded: 0, failed: 0 } } as never)
    const { runAndWatch, invalidate, isRunning } = useCommandRun()
    const p = runAndWatch(cmd)
    await flushStartupMicrotasks()
    expect(isRunning(cmd.commandId)).toBe(true)
    expect(mockGetRun).not.toHaveBeenCalled()

    invalidate()
    await expect(p).resolves.toEqual({ started: true })
    expect(isRunning(cmd.commandId)).toBe(false)
    // 剩余轮询计时器已被清除，推进时钟也不会再发请求
    await vi.advanceTimersByTimeAsync(10_000)
    expect(mockGetRun).not.toHaveBeenCalled()
  })

  it('b546：invalidate 时 getRun 仍在途，迟到的终态响应不得落地或发通知', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    let resolveRun!: (v: unknown) => void
    mockGetRun.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRun = resolve
      }) as never
    )
    const { runAndWatch, invalidate, isRunning } = useCommandRun()
    const onProgress = vi.fn()
    const p = runAndWatch(cmd, undefined, onProgress)
    await flushStartupMicrotasks()
    await vi.advanceTimersByTimeAsync(2000)
    expect(mockGetRun).toHaveBeenCalledTimes(1)

    invalidate()
    resolveRun({ data: { status: 'success', succeeded: 3, failed: 0 } })
    await expect(p).resolves.toEqual({ started: true })
    expect(onProgress).not.toHaveBeenCalled()
    expect(mockMsgSuccess).not.toHaveBeenCalled()
    expect(mockNotify).not.toHaveBeenCalled()
    expect(isRunning(cmd.commandId)).toBe(false)
  })

  it('b546：invalidate 时 getRun 仍在途，迟到的请求失败不得落成 error 通知', async () => {
    mockExecute.mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    let rejectRun!: (e: unknown) => void
    mockGetRun.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectRun = reject
      }) as never
    )
    const { runAndWatch, invalidate } = useCommandRun()
    const p = runAndWatch(cmd)
    await flushStartupMicrotasks()
    await vi.advanceTimersByTimeAsync(2000)
    expect(mockGetRun).toHaveBeenCalledTimes(1)

    invalidate()
    rejectRun(new Error('net'))
    await expect(p).resolves.toEqual({ started: true })
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('在途互斥：同一命令执行中再点返回 duplicate（跨实例共享），完成后解除', async () => {
    mockExecute.mockResolvedValue({ data: { runId: 5, taskId: 7, total: 3 } } as never)
    mockGetRun.mockResolvedValue({ data: { status: 'success', succeeded: 3, failed: 0 } } as never)
    // 两个独立实例模拟"右键菜单组件"与"工作台组件"——互斥必须跨实例生效，
    // 这正是互斥集合放模块级而不是实例内的原因
    const menu = useCommandRun()
    const workbench = useCommandRun()
    const p1 = menu.runAndWatch(cmd)
    await flushStartupMicrotasks()
    // 执行中（含轮询期）的另一实例点击：不重复发起 execute
    const second = await workbench.runAndWatch(cmd)
    expect(second).toEqual({ started: false, duplicate: true })
    expect(mockExecute).toHaveBeenCalledTimes(1)
    await vi.runAllTimersAsync()
    expect(await p1).toEqual({ started: true, outcome: 'success' })
    // 终态后互斥解除：可重新发起
    const p2 = workbench.runAndWatch(cmd)
    await flushStartupMicrotasks()
    expect(mockExecute).toHaveBeenCalledTimes(2)
    await vi.runAllTimersAsync()
    expect(await p2).toEqual({ started: true, outcome: 'success' })
  })
})
