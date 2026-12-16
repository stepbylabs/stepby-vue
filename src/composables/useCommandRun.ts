/**
 * 快捷命令执行 + 进度兜底（b320）
 *
 * 背景：execute 只返回 runId/taskId，进度展示依赖 WS `taskProgress` 驱动的全局
 * `<TaskProgress/>` 浮层。WS 断线/未连接时，用户点了命令只看到"已启动 N 步"，
 * 之后再无反馈——任务死活未知。录制页有 `pollRun` 有界轮询兜底，命令链却没有。
 *
 * 本 composable 把「执行 + 有界轮询取终态」收敛为单一实现，供右键菜单与工作台共用，
 * 避免两个消费方各写一份轮询（同类横向检索：同一渲染分支不能有副本）。
 * WS 正常时轮询只是补充结论提示，与浮层不冲突；WS 断线时它是唯一的反馈通道。
 *
 * b406：① 绑定的录制 archived 时直接拦截（后端 replay::start 也会 400，前端
 * 先拦让用户不进轮询就知道原因）；② 终态通知收敛为本模块单源 `notifyOutcome`——
 * 菜单与工作台此前各写一份同款映射（副本漂移温床），且失败终态带"查看回放明细"
 * 的通知跳转（录制页 `?recordingId=` 预填，逐步明细/失败原因一步可达）。
 */
import { reactive } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElNotification } from 'element-plus'
import i18n from '@/i18n'
import { createLatestGuard } from '@/composables/latestRequest'
import { getRun } from '@/api/tool/recording'
import type { RecordingCommand } from '@/api/tool/recordingCommand'
import useRecordingCommandStore from '@/store/modules/recordingCommand'

const POLL_INTERVAL_MS = 2000
// b320 深审 #4：后端回放逐步预算 600s（含重试）+ 记录页 pollRun 同量级兜底。
// 轮询窗口必须 ≥ 后端预算，否则任务还在跑、轮询先放弃 ⇒ 终态提示误报"仍在运行"，
// 且在途互斥提前解除，用户重复点击会撞 409（活动运行唯一索引）。
// 350 × 2s = 700s > 600s 预算 + 轮询间隔/网络余量。
const MAX_POLLS = 350

interface ActiveCommandRun {
  guard: ReturnType<typeof createLatestGuard>
  wake: (() => void) | null
}

/** axios 错误里的 HTTP 状态（拦截器保留 response，见 request.ts） */
function httpStatusOf(err: unknown): number | undefined {
  return (err as { response?: { status?: number } } | null | undefined)?.response?.status
}

/**
 * 调用方回调只用于同步展示，异常不得反向污染轮询状态机：
 * onProgress 抛错不能被当成一次网络失败，onStarted 抛错不能中断已启动任务的收口。
 */
function invokeCallbackSafely(label: string, invoke: () => void): void {
  try {
    invoke()
  } catch (e) {
    if (import.meta.env.DEV) console.error(`[useCommandRun] ${label} error:`, e)
  }
}

/**
 * 在途执行的命令集合（模块级：右键菜单与工作台各自 useCommandRun() 得到独立
 * 实例，实例级 Set 挡不住"菜单点了、又去工作台点同一个"的跨组件重复执行）。
 * execute 触发真实回放写操作（sys_task + sys_op_recording_run 各一行），
 * 重复点击 = 重复副作用；资源闸只限并发总量，不提供按命令的幂等。
 * reactive：供调用方渲染在途态（工作台任务卡转圈/禁点）。
 */
const runningCommandIds = reactive(new Set<number>())

/** 终态结论（供调用方决定是否弹提示、文案由调用方按 i18n 决定） */
export type RunOutcome = 'success' | 'failed' | 'timeout' | 'error'

export interface CommandRunResult {
  started: boolean
  /** true = 同一命令已有在途执行，本次点击被忽略（调用方按 i18n 提示"执行中"） */
  duplicate?: boolean
  /** true = 绑定的录制已归档，本次点击被拦截（b406：前端先拦，后端另有 400 兜底） */
  archived?: boolean
  outcome?: RunOutcome
}

/**
 * 终态通知的单源实现（b406）：菜单与工作台的终态映射此前是两份逐行同款的副本；
 * 失败/超时/进度不可查三态改用 ElNotification（整卡可点跳录制页 `?recordingId=`
 * 预填详情——runId 所在详情抽屉逐步状态/失败原因一步可达）。成功保持轻量 toast。
 * message 一律纯文本（name 是用户输入，不得经 dangerouslyUseHTMLString 拼 HTML）。
 */
export function useCommandRun() {
  const store = useRecordingCommandStore()
  // b406：i18n 走全局实例（useI18n 在非组件上下文抛错——本 composable 的测试
  // 以 pinia 直调，无 setup 环境；先例 useGlobalHotkeys 同法）。router 是注入式
  // （非组件上下文 undefined）⇒ notify 的跳转用防御式调用：测试环境无路由，
  // onClick 不触发；组件环境（菜单/工作台）正常跳转。
  const t = i18n.global.t
  const router = useRouter()
  // b535：在途运行按条独立持闸。旧实现整个 composable 共用一个 latest guard：
  // 同一页面并发执行两条不同命令（runningCommandIds 本就按 commandId 分键允许并行）
  // 时，后启动的 run 调 begin() 会把先启动的 run 作废——先启动的任务真实在服务端运行，
  // 但轮询与终态提示被静默丢弃。现在每条 run 自持 guard，invalidate() 统一作废全部。
  const activeRuns = new Set<ActiveCommandRun>()

  function waitForNextPoll(run: ActiveCommandRun): Promise<void> {
    return new Promise((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (): void => {
        if (settled) return
        settled = true
        if (timer !== null) clearTimeout(timer)
        if (run.wake === finish) run.wake = null
        resolve()
      }
      timer = setTimeout(finish, POLL_INTERVAL_MS)
      run.wake = finish
    })
  }

  function notifyOutcome(cmd: RecordingCommand, outcome: RunOutcome): void {
    const key =
      outcome === 'success'
        ? 'doneSuccess'
        : outcome === 'failed'
          ? 'doneFailed'
          : outcome === 'timeout'
            ? 'doneTimeout'
            : 'doneError'
    if (outcome === 'success') {
      ElMessage.success(t('recordingCommand.' + key, { name: cmd.name }))
      return
    }
    ElNotification({
      title: t('recordingCommand.' + key, { name: cmd.name }),
      message: t('recordingCommand.viewDetailHint'),
      type: 'warning',
      // 整卡可点跳详情（录制页支持 ?recordingId= 预填并打开该录制的详情抽屉）
      onClick: () => {
        router?.push(`/tool/recording?recordingId=${cmd.recordingId}`)
      }
    })
  }

  /**
   * 执行一条命令并轮询到终态（终态通知由本函数统一发出，调用方无需再弹）。
   * @param cmd 命令（含 recordingId，轮询 getRun 需要两级归属）
   * @param onStarted 可选：启动成功即时回调（用于"已启动 N 步"即时提示，不等轮询）
   * @param onProgress 可选：每次轮询拿到状态时回调（调用方可据此更新自己的状态展示）
   */
  async function runAndWatch(
    cmd: RecordingCommand,
    onStarted?: (started: { runId: number; taskId: number; total: number }) => void,
    onProgress?: (status: string, detail: { succeeded: number; failed: number }) => void
  ): Promise<CommandRunResult> {
    // b406：archived 前端先拦（后端 replay::start 400 兜底）——菜单/工作台的禁点
    // 是 UI 层防误点，这里是编排层兜底（历史缓存的 store 数据可能滞后于录制状态）。
    if (cmd.recordingStatus === 'archived') {
      ElMessage.warning(t('recordingCommand.archivedBlocked', { name: cmd.name }))
      return { started: false, archived: true }
    }
    // 在途互斥：同一命令在上一次执行（含轮询）结束前不接受重复发起。
    // duplicate 与 started=false 分开：调用方需区分"启动失败"与"已在执行中"。
    // b406：duplicate / 启动失败的提示同样收敛进本函数（消费方零提示逻辑）。
    if (runningCommandIds.has(cmd.commandId)) {
      ElMessage.info(t('recordingCommand.running'))
      return { started: false, duplicate: true }
    }
    runningCommandIds.add(cmd.commandId)
    try {
      const result = await runAndWatchInner(cmd, onStarted, onProgress)
      if (result.started && result.outcome) {
        notifyOutcome(cmd, result.outcome)
      }
      return result
    } finally {
      runningCommandIds.delete(cmd.commandId)
    }
  }

  async function runAndWatchInner(
    cmd: RecordingCommand,
    onStarted?: (started: { runId: number; taskId: number; total: number }) => void,
    onProgress?: (status: string, detail: { succeeded: number; failed: number }) => void
  ): Promise<CommandRunResult> {
    const run: ActiveCommandRun = { guard: createLatestGuard(), wake: null }
    activeRuns.add(run)
    try {
      const guard = run.guard
      const ticket = guard.begin()
      const started = await store.execute(cmd.commandId)
      // b475：作废（invalidate）不是任务失败。原实现返回 outcome='error' ⇒ 用户切走页面/
      // 关掉工作台后仍弹一条"执行出错"的 ElNotification（整卡可点跳录制页），把
      // "自己走了"报成"任务挂了"，且这提示与在飞请求的实际结局无关。作废一律返回
      // 无终态（outcome 缺省），runAndWatch 不会 notifyOutcome。
      if (!guard.isCurrent(ticket)) return { started: false }
      if (!started) {
        ElMessage.error(t('recordingCommand.startFailed'))
        return { started: false }
      }
      if (onStarted) {
        invokeCallbackSafely('onStarted', () => onStarted(started))
      }

      // 有界轮询取终态：status 非 running 即收敛。单次失败容忍（连续 3 次才放弃），
      // 与录制页 pollRun 同款容错，避免一次网络抖动就把"仍在跑"误报成失败。
      let consecutiveErrors = 0
      for (let i = 0; i < MAX_POLLS; i += 1) {
        // 作废：任务已在跑（started=true），但本组件不再关心结局 ⇒ 无 outcome 静默收场
        if (!guard.isCurrent(ticket)) return { started: true }
        await waitForNextPoll(run)
        if (!guard.isCurrent(ticket)) return { started: true }
        try {
          const res = await getRun(cmd.recordingId, started.runId)
          // b546：等待取数期间也可能被 invalidate（切走页面/卸载/换上下文）。
          // 迟到的响应同样不得回写进度或产出终态，否则又变成"人走了才弹通知"。
          if (!guard.isCurrent(ticket)) return { started: true }
          consecutiveErrors = 0
          const data = res?.data
          if (!data) continue
          if (onProgress) {
            invokeCallbackSafely('onProgress', () =>
              onProgress(data.status, { succeeded: data.succeeded, failed: data.failed })
            )
          }
          if (data.status !== 'running') {
            // 显式映射，不走宽 else：后端新增状态串时宁可报"进度暂不可查"也不误报成败
            const outcome: RunOutcome =
              data.status === 'success' ? 'success' : data.status === 'failed' ? 'failed' : 'error'
            return { started: true, outcome }
          }
        } catch (err) {
          // b546：作废后在飞请求的失败同样不是任务失败，不得落成 error 通知。
          if (!guard.isCurrent(ticket)) return { started: true }
          // b320 深审 #6：轮询端点（runs/{runId}）按 tool:recording:query 鉴权——
          // 仅有 replay 权限的用户每次轮询都 403，3 次重试注定全败（不是网络抖动）。
          // 快速退出，避免连发 3 个注定失败的请求；进度仍可经 WS 浮层查看。
          if (httpStatusOf(err) === 403) return { started: true, outcome: 'error' }
          consecutiveErrors += 1
          if (consecutiveErrors >= 3) return { started: true, outcome: 'error' }
        }
      }
      return { started: true, outcome: 'timeout' }
    } finally {
      activeRuns.delete(run)
    }
  }

  /** 切换上下文/组件卸载时作废旧请求，避免迟到结论写回 */
  function invalidate(): void {
    for (const run of [...activeRuns]) {
      run.guard.invalidate()
      run.wake?.()
    }
    activeRuns.clear()
  }

  /** 命令是否在途（跨组件共享视图；工作台任务卡据此禁点 + 转圈） */
  function isRunning(commandId: number): boolean {
    return runningCommandIds.has(commandId)
  }

  return { runAndWatch, invalidate, isRunning }
}
