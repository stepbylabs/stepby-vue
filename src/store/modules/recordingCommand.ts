/**
 * 录制快捷命令 store
 *
 * 统一承载：命令列表加载/缓存、按当前路由 scope 过滤、执行命令。
 * 三个消费方（录制页配置、工作台任务卡、全局右键菜单）共用同一份数据与执行入口，
 * 避免"配置改了但右键菜单还显示旧的"这类多副本漂移。
 *
 * 进度展示：execute 成功后后台回放服务会经 WS `taskProgress` 定向推送给当前用户，
 * 全局唯一的 `<TaskProgress/>` 浮层会自动显示——本 store 不需要也没必要碰浮层内部。
 *
 * 会话隔离：命令是个人数据，登出时 clearLocal 必须清空（与 user store 同步）。
 */
import { defineStore } from 'pinia'
import {
  executeRecordingCommand,
  listRecordingCommands,
  type CommandReplayOptions,
  type RecordingCommand
} from '@/api/tool/recordingCommand'
import { commandMatchesScope } from '@/utils/recordingCommandScope'

/** 执行结果（透传给调用方，用于"已启动 N 步"提示） */
export interface CommandRunStarted {
  runId: number
  taskId: number
  total: number
}

interface RecordingCommandState {
  commands: RecordingCommand[]
  loaded: boolean
  loading: boolean
  /** 进行中的加载 Promise（并发去重；force 在途时排入下一轮并让调用方共同等待） */
  inFlight: Promise<void> | null
  /** 在途期间是否又来了强制刷新（b554：旧实现直接返回会吞掉保存后的 force 刷新） */
  reloadQueued: boolean
  /**
   * 本地写序号（b615）：保存/删除成功后经 `upsertLocal`/`removeLocal` 就地改列表时递增。
   * 在途 load 发起前快照该序号；响应落地前若序号变化，说明这份响应早于本地写，
   * 必须丢弃并自动补拉写后的服务端列表，避免旧快照覆盖刚保存/刚删除的命令。
   */
  localVersion: number
  /** 与 user store 的会话判活：登出后旧 promise 的结论不得写回 */
  sessionEpoch: number
}

const useRecordingCommandStore = defineStore('recordingCommand', {
  state: (): RecordingCommandState => ({
    commands: [],
    loaded: false,
    loading: false,
    inFlight: null,
    reloadQueued: false,
    localVersion: 0,
    sessionEpoch: 0
  }),

  getters: {
    /** 当前用户全部已启用命令 */
    enabledCommands(state): RecordingCommand[] {
      return state.commands.filter((c) => c.enabled)
    }
  },

  actions: {
    /**
     * 加载命令列表（并发去重：多个界面同时打开只发一次请求）。
     *
     * b554：在途期间收到 `load(true)`（保存/删除后强制刷新）不得像旧实现那样直接
     * return 被吞掉——当前轮结束后必须补拉一轮，且所有调用方共同等待包含补拉在内的
     * 同一个 Promise，避免 await `load(true)` 返回时读到的仍是旧列表。
     */
    async load(force = false): Promise<void> {
      if (this.inFlight) {
        if (force) this.reloadQueued = true
        return this.inFlight
      }
      if (this.loaded && !force) return
      const epoch = this.sessionEpoch
      this.inFlight = (async () => {
        try {
          do {
            this.reloadQueued = false
            this.loading = true
            const versionAtStart = this.localVersion
            const res = await listRecordingCommands()
            if (epoch !== this.sessionEpoch) return
            if (versionAtStart !== this.localVersion) {
              // b615：本响应发出后又有本地保存/删除成功落地，旧快照不得回写；
              // 立即排队补拉写后的服务端列表，让所有等待 load 的调用方看到最新事实。
              this.reloadQueued = true
              continue
            }
            this.commands = res?.data ?? []
            this.loaded = true
          } while (this.reloadQueued && epoch === this.sessionEpoch)
        } finally {
          if (epoch === this.sessionEpoch) {
            this.loading = false
            this.inFlight = null
            this.reloadQueued = false
          }
        }
      })()
      return this.inFlight
    },

    /** 供右键菜单用：命中当前路由 scope 的已启用命令 */
    commandsForRoute(routePath: string): RecordingCommand[] {
      return this.enabledCommands
        .filter((c) => c.placement === 'context' || c.placement === 'both')
        .filter((c) => commandMatchesScope(c.scope, routePath))
    },

    /** 供工作台用：声明了 workbench 放置位置的已启用命令 */
    workbenchCommands(): RecordingCommand[] {
      return this.enabledCommands.filter((c) => c.placement === 'workbench' || c.placement === 'both')
    },

    /**
     * 执行命令，返回启动结果；失败返回 null。
     * 错误提示由 request 拦截器统一处理（含 429 Retry-After / 403 缺权限），
     * 这里不重复弹通用错误，只做会话判活与状态维护。
     */
    async execute(commandId: number): Promise<CommandRunStarted | null> {
      const epoch = this.sessionEpoch
      try {
        const res = await executeRecordingCommand(commandId)
        if (epoch !== this.sessionEpoch) return null
        const data = res?.data
        if (!data || typeof data.runId !== 'number') return null
        return { runId: data.runId, taskId: data.taskId, total: data.total }
      } catch {
        // 拦截器已提示；迟到结论同样受会话判活保护
        return null
      }
    },

    /**
     * 本地新增/编辑成功后刷新或就地写入（调用方决定）。
     * 传入写前捕获的 `expectedEpoch` 可在登出/换号后丢弃迟到的旧会话写结论（b615）。
     */
    upsertLocal(command: RecordingCommand, expectedEpoch?: number): boolean {
      if (expectedEpoch !== undefined && expectedEpoch !== this.sessionEpoch) return false
      this.localVersion += 1
      const idx = this.commands.findIndex((c) => c.commandId === command.commandId)
      if (idx >= 0) this.commands.splice(idx, 1, command)
      else this.commands.push(command)
      this.loaded = true
      return true
    },

    removeLocal(commandId: number, expectedEpoch?: number): boolean {
      if (expectedEpoch !== undefined && expectedEpoch !== this.sessionEpoch) return false
      this.localVersion += 1
      this.commands = this.commands.filter((c) => c.commandId !== commandId)
      return true
    },

    /** 登出：清空个人数据并推进 epoch，使在途请求结论失效 */
    clearLocal(): void {
      this.commands = []
      this.loaded = false
      this.loading = false
      this.inFlight = null
      this.reloadQueued = false
      this.localVersion = 0
      this.sessionEpoch += 1
    }
  }
})

export default useRecordingCommandStore

/** 供类型引用：命令回放选项（re-export 便于消费方单一 import） */
export type { CommandReplayOptions }
