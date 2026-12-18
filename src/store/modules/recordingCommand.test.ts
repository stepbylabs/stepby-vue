import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/api/tool/recordingCommand', () => ({
  listRecordingCommands: vi.fn(),
  executeRecordingCommand: vi.fn()
}))

import { listRecordingCommands, executeRecordingCommand, type RecordingCommand } from '@/api/tool/recordingCommand'
import useRecordingCommandStore from './recordingCommand'

const mocked = {
  list: vi.mocked(listRecordingCommands),
  execute: vi.mocked(executeRecordingCommand)
}

function cmd(over: Partial<RecordingCommand> = {}): RecordingCommand {
  return {
    commandId: 1,
    name: '测试任务',
    icon: '',
    recordingId: 10,
    recordingName: '某录制',
    placement: 'both',
    scope: '*',
    enabled: true,
    sort: 0,
    ...over
  }
}

describe('store/modules/recordingCommand', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('load 拉取并缓存命令，重复调用不重复请求', async () => {
    mocked.list.mockResolvedValue({ data: [cmd(), cmd({ commandId: 2 })] } as never)
    const store = useRecordingCommandStore()
    await store.load()
    await store.load()
    expect(mocked.list).toHaveBeenCalledTimes(1)
    expect(store.commands).toHaveLength(2)
    expect(store.loaded).toBe(true)
  })

  it('load(force) 强制重取', async () => {
    mocked.list.mockResolvedValue({ data: [cmd()] } as never)
    const store = useRecordingCommandStore()
    await store.load()
    await store.load(true)
    expect(mocked.list).toHaveBeenCalledTimes(2)
  })

  it('在途期间 load(true) 排队补拉并共同等待，保存后的新列表不被旧响应覆盖（b554）', async () => {
    let resolveFirst!: (v: unknown) => void
    mocked.list
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveFirst = r
        }) as never
      )
      .mockResolvedValueOnce({ data: [cmd({ commandId: 2, name: '保存后的新命令' })] } as never)
    const store = useRecordingCommandStore()
    const p1 = store.load()
    const p2 = store.load(true)
    expect(mocked.list).toHaveBeenCalledTimes(1)
    expect(store.loading).toBe(true)

    resolveFirst({ data: [cmd({ commandId: 1 })] })
    await Promise.all([p1, p2])
    expect(mocked.list).toHaveBeenCalledTimes(2)
    expect(store.commands.map((c) => c.commandId)).toEqual([2])
    expect(store.loading).toBe(false)
    expect(store.inFlight).toBeNull()
    expect(store.reloadQueued).toBe(false)
  })

  it('clearLocal 令在途 load 结论作废且不阻塞新会话加载（b554）', async () => {
    let resolveOld!: (v: unknown) => void
    mocked.list
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveOld = r
        }) as never
      )
      .mockResolvedValueOnce({ data: [cmd({ commandId: 9 })] } as never)
    const store = useRecordingCommandStore()
    const old = store.load()
    store.clearLocal()
    expect(store.inFlight).toBeNull()
    expect(store.loading).toBe(false)

    await store.load()
    expect(store.commands.map((c) => c.commandId)).toEqual([9])
    resolveOld({ data: [cmd({ commandId: 1 })] })
    await old
    expect(store.commands.map((c) => c.commandId)).toEqual([9])
    expect(store.loaded).toBe(true)
  })

  it('b615：在途 load 响应早于本地保存时丢弃旧快照并自动补拉写后列表', async () => {
    let resolveOld!: (v: unknown) => void
    mocked.list
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveOld = r
        }) as never
      )
      .mockResolvedValueOnce({
        data: [cmd({ commandId: 1 }), cmd({ commandId: 2, name: '保存后的新命令' })]
      } as never)
    const store = useRecordingCommandStore()
    const loading = store.load()
    expect(store.loading).toBe(true)
    expect(store.upsertLocal(cmd({ commandId: 2, name: '保存后的新命令' }))).toBe(true)
    expect(store.commands.map((c) => c.commandId)).toEqual([2])

    resolveOld({ data: [cmd({ commandId: 1 })] })
    await loading
    expect(mocked.list).toHaveBeenCalledTimes(2)
    expect(store.commands.map((c) => c.commandId)).toEqual([1, 2])
    expect(store.loading).toBe(false)
    expect(store.inFlight).toBeNull()
    expect(store.reloadQueued).toBe(false)
  })

  it('b615：在途 load 响应不得复活已删除命令并自动补拉写后列表', async () => {
    let resolveOld!: (v: unknown) => void
    mocked.list
      .mockResolvedValueOnce({ data: [cmd({ commandId: 1 }), cmd({ commandId: 2 })] } as never)
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveOld = r
        }) as never
      )
      .mockResolvedValueOnce({ data: [cmd({ commandId: 2 })] } as never)
    const store = useRecordingCommandStore()
    await store.load()
    const refreshing = store.load(true)
    expect(store.removeLocal(1)).toBe(true)
    expect(store.commands.map((c) => c.commandId)).toEqual([2])

    resolveOld({ data: [cmd({ commandId: 1 }), cmd({ commandId: 2 })] })
    await refreshing
    expect(mocked.list).toHaveBeenCalledTimes(3)
    expect(store.commands.map((c) => c.commandId)).toEqual([2])
    expect(store.loading).toBe(false)
    expect(store.inFlight).toBeNull()
  })

  it('b615：旧会话迟到的 upsertLocal/removeLocal 不得写进新会话 store', () => {
    const store = useRecordingCommandStore()
    const oldEpoch = store.sessionEpoch
    store.upsertLocal(cmd({ commandId: 8 }))
    store.clearLocal()
    expect(store.upsertLocal(cmd({ commandId: 1 }), oldEpoch)).toBe(false)
    expect(store.removeLocal(8, oldEpoch)).toBe(false)
    expect(store.commands).toEqual([])
    expect(store.localVersion).toBe(0)
  })

  it('commandsForRoute 只返回启用且 placement 含 context 且 scope 命中的命令', async () => {
    mocked.list.mockResolvedValue({
      data: [
        cmd({ commandId: 1, placement: 'context', scope: '*' }),
        cmd({ commandId: 2, placement: 'workbench', scope: '*' }),
        cmd({ commandId: 3, placement: 'both', scope: '/system' }),
        cmd({ commandId: 4, placement: 'context', enabled: false })
      ]
    } as never)
    const store = useRecordingCommandStore()
    await store.load()
    const onSystem = store.commandsForRoute('/system/user').map((c) => c.commandId)
    expect(onSystem).toEqual([1, 3]) // workbench-only 排除；停用排除；scope 命中
    const onOther = store.commandsForRoute('/monitor/online').map((c) => c.commandId)
    expect(onOther).toEqual([1])
  })

  it('workbenchCommands 只返回启用且 placement 含 workbench 的命令', async () => {
    mocked.list.mockResolvedValue({
      data: [
        cmd({ commandId: 1, placement: 'workbench' }),
        cmd({ commandId: 2, placement: 'both' }),
        cmd({ commandId: 3, placement: 'context' })
      ]
    } as never)
    const store = useRecordingCommandStore()
    await store.load()
    expect(store.workbenchCommands().map((c) => c.commandId)).toEqual([1, 2])
  })

  it('execute 成功返回启动结果，失败返回 null（拦截器已提示）', async () => {
    mocked.execute
      .mockResolvedValueOnce({ data: { runId: 5, taskId: 7, total: 12 } } as never)
      .mockRejectedValueOnce(new Error('429'))
    const store = useRecordingCommandStore()
    expect(await store.execute(1)).toEqual({ runId: 5, taskId: 7, total: 12 })
    expect(await store.execute(1)).toBeNull()
  })

  it('execute 迟到结论被会话判活拦截（登出后不返回）', async () => {
    let resolve!: (v: unknown) => void
    mocked.execute.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r
      }) as never
    )
    const store = useRecordingCommandStore()
    const p = store.execute(1)
    store.clearLocal()
    resolve({ data: { runId: 5, taskId: 7, total: 12 } })
    expect(await p).toBeNull()
    expect(store.commands).toHaveLength(0)
  })

  it('upsertLocal / removeLocal 就地维护列表', () => {
    const store = useRecordingCommandStore()
    store.upsertLocal(cmd({ commandId: 1 }))
    store.upsertLocal(cmd({ commandId: 1, name: '改名' }))
    expect(store.commands).toHaveLength(1)
    expect(store.commands[0].name).toBe('改名')
    store.removeLocal(1)
    expect(store.commands).toHaveLength(0)
  })
})
