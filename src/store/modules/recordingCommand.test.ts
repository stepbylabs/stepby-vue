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
