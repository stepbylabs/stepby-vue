<template>
  <Transition name="fade-slide">
    <div v-if="visibleTasks.length > 0" class="task-progress-float" :style="{ zIndex: floatZ }">
      <div class="task-progress-header">
        <span class="title">
          <el-icon>
            <Loading v-if="hasRunning" class="is-loading" />
            <Finished v-else />
          </el-icon>
          {{ t('taskProgress.title') }}
        </span>
        <span class="count">{{ visibleTasks.length }}</span>
        <el-button
          link
          size="small"
          :aria-label="collapsed ? t('taskProgress.expand') : t('taskProgress.collapse')"
          :aria-expanded="!collapsed"
          @click="toggleCollapse"
        >
          <el-icon>
            <ArrowUp v-if="!collapsed" />
            <ArrowDown v-else />
          </el-icon>
        </el-button>
        <el-button link size="small" @click="clearCompleted">
          {{ t('taskProgress.clearCompleted') }}
        </el-button>
      </div>
      <TransitionGroup name="list" tag="div" v-show="!collapsed" class="task-progress-list overflow-y-auto py-2 px-3">
        <div v-for="task in visibleTasks" :key="task.taskId" class="task-progress-item">
          <div class="task-row">
            <span class="task-name" :title="task.taskName">{{ task.taskName }}</span>
            <el-tag size="small" :type="statusTagType(task.status)" effect="light">
              {{ statusText(task.status) }}
            </el-tag>
            <el-button
              v-if="task.status === 'success' || task.status === 'failed' || task.status === 'cancelled'"
              link
              size="small"
              :aria-label="t('taskProgress.dismissTask')"
              @click="dismiss(task.taskId)"
            >
              <el-icon><Close /></el-icon>
            </el-button>
          </div>
          <el-progress
            :percentage="task.progress"
            :status="progressStatus(task.status)"
            :stroke-width="6"
            :show-text="true"
          />
          <div v-if="task.resultMsg" class="task-result" :class="{ failed: task.status === 'failed' }">
            {{ task.resultMsg }}
          </div>
        </div>
      </TransitionGroup>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { Loading, Finished, ArrowUp, ArrowDown, Close } from '@element-plus/icons-vue'
import { useZIndex } from 'element-plus'
import { wsService, type WsMessage } from '@/utils/websocket'
import { listTask } from '@/api/system/task'
import useUserStore from '@/store/modules/user'

const { t } = useI18n()

interface TaskInfo {
  taskId: number
  taskType: string
  taskName: string
  status: string // pending / running / success / failed / cancelled
  progress: number
  total: number
  current: number
  resultMsg?: string
}

const tasks = ref<TaskInfo[]>([])
const collapsed = ref(false)
const dismissedIds = ref<Set<number>>(new Set())

/** 终态自动清理定时器（b321）：task_id → timer，unmount 时统一清理 */
const autoDismissTimers = new Map<number, ReturnType<typeof setTimeout>>()
/** 终态任务在浮层驻留多久后自动收走（用户可提前手动关闭/一键清理） */
const AUTO_DISMISS_MS = 30_000

const visibleTasks = computed(() => tasks.value.filter((t: TaskInfo) => !dismissedIds.value.has(t.taskId)))

// b347：全局悬浮件 z-index 走 EP 弹层池（useZIndex），**显示时**取号——后显示者在上
// （b321 WsReconnectNotice 同哲学）。原硬编码 z-index:2000 恰等于 EP 弹层基线，
// 有任务在跑时打开任意"新增/编辑"对话框（池内号更大）即把进度浮层整体压住，
// 看不到进度也点不了"清除已完成"。弹窗先开、浮层后现（后台任务完成）时浮层在上；
// 浮层先现、弹窗后开时弹窗在上（模态聚焦语义，与 EP 自身行为一致）。
const { nextZIndex } = useZIndex()
const floatZ = ref<number>(2000)
watch(
  () => visibleTasks.value.length > 0,
  (on) => {
    if (on) floatZ.value = nextZIndex()
  },
  { immediate: true }
)

const hasRunning = computed(() =>
  visibleTasks.value.some((t: TaskInfo) => t.status === 'pending' || t.status === 'running')
)

function statusText(s: string): string {
  switch (s) {
    case 'pending':
      return t('taskProgress.statusWaiting')
    case 'running':
      return t('taskProgress.statusRunning')
    case 'success':
      return t('taskProgress.statusCompleted')
    case 'failed':
      return t('taskProgress.statusFailed')
    case 'cancelled':
      return t('taskProgress.statusCancelled')
    default:
      return s
  }
}

function statusTagType(s: string): 'info' | 'warning' | 'success' | 'danger' {
  switch (s) {
    case 'pending':
      return 'info'
    case 'running':
      return 'warning'
    case 'success':
      return 'success'
    case 'failed':
      return 'danger'
    case 'cancelled':
      return 'info'
    default:
      return 'info'
  }
}

function progressStatus(s: string): '' | 'success' | 'exception' | 'warning' {
  switch (s) {
    case 'success':
      return 'success'
    case 'failed':
      return 'exception'
    case 'pending':
      return 'warning'
    case 'cancelled':
      return ''
    default:
      return ''
  }
}

function handleTaskProgress(msg: WsMessage) {
  const data = msg.data as unknown as TaskInfo
  if (!data || !data.taskId) return
  mergeTask(data)
}

/** b350：进度钳制（对齐 monitor/server 的 progressPercent 先例）。WS 帧与服务端
 * 快照的 progress 字段在运行时不可信：NaN / 负数 / >100 都会让 el-progress 抛
 * "invalid percentage" 控制台错误且渲染异常。入口单点归一，下游全部消费合法值。 */
function clampPercent(v: unknown): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, Math.round(n)))
}

/** b613：未结束态与后端 SysTaskRepository::OPEN_STATUSES 同口径。 */
function isOpenStatus(status: string): boolean {
  return status === 'pending' || status === 'running'
}

/** 合并一条任务状态（WS 帧与服务端快照共用同一入口），并维护终态自动清理 */
function mergeTask(data: TaskInfo) {
  const idx = tasks.value.findIndex((t: TaskInfo) => t.taskId === data.taskId)
  const existing = idx >= 0 ? tasks.value[idx] : undefined
  const incomingOpen = isOpenStatus(data.status)
  // b613：终态是终点（后端 settle_if_open 同口径）。对账请求在途时 WS 可能已把同一任务
  // 推到 success/failed；随后到达的旧快照仍写着 running，直接覆盖会把进度条重新点成
  // Loading，并且因为 status 又变成未结束态而永远不再自动收走。终态行只接受终态更新。
  if (existing && !isOpenStatus(existing.status) && incomingOpen) return
  const wasTerminal = existing !== undefined && !isOpenStatus(existing.status)
  const normalized = { ...data, progress: clampPercent(data.progress) }
  if (idx >= 0) {
    tasks.value[idx] = { ...tasks.value[idx], ...normalized }
  } else {
    tasks.value.unshift(normalized)
  }
  // 限制最大显示数量
  if (tasks.value.length > 20) {
    // P2 修复: 被截断的任务若其 ID 已在 dismissedIds 中，同步清理避免 Set 无界增长
    const removed = tasks.value.slice(20)
    for (const t of removed) {
      dismissedIds.value.delete(t.taskId)
      clearAutoDismiss(t.taskId)
    }
    tasks.value = tasks.value.slice(0, 20)
  }
  // b321：进入终态时安排自动收走（WS 正常时浮层 tag + 任务消息并存已足够；
  // 断线期间靠轮询兜底的结论也一样经此合并）。此前终态条目永久驻留，
  // 只能逐条手动 ×，长会话里浮层被历史终态填满。
  const isTerminal = !incomingOpen
  if (isTerminal && !wasTerminal && !dismissedIds.value.has(data.taskId)) {
    scheduleAutoDismiss(data.taskId)
  }
}

/** b613：服务端已查无此任务（例如断线期间已结束并被清理）时移除本地孤儿条目。 */
function removeTask(taskId: number): void {
  tasks.value = tasks.value.filter((t: TaskInfo) => t.taskId !== taskId)
  dismissedIds.value.delete(taskId)
  clearAutoDismiss(taskId)
}

function scheduleAutoDismiss(taskId: number): void {
  clearAutoDismiss(taskId)
  autoDismissTimers.set(
    taskId,
    setTimeout(() => {
      autoDismissTimers.delete(taskId)
      dismissedIds.value.add(taskId)
    }, AUTO_DISMISS_MS)
  )
}

function clearAutoDismiss(taskId: number): void {
  const timer = autoDismissTimers.get(taskId)
  if (timer !== undefined) {
    clearTimeout(timer)
    autoDismissTimers.delete(taskId)
  }
}

/** b613：对账请求代次；新对账/卸载后旧响应不得再写入本地列表。 */
let reconcileTicket = 0
let reconcileDisposed = false

/**
 * b321/b613：与服务端对账（WS 断线期间的权威来源）。
 *
 * 立案：进度帧全部经 WS 定向推送，断线窗口内的帧**不可重放**（ws_queue 的口径：
 * 帧是提示、权威在库里）——重连后"运行中"条目停在断线那一刻的进度，任务实际早已
 * 终态却永远挂着 Loading 图标；页面刷新更是全量丢失。对账在挂载时 + 每次 WS 重连
 * 成功时各跑一次：
 * 1. 拉 pending/running 两态快照 merge 进本地列表；
 * 2. 两态快照都成功时，本地在途但不在开放态快照里的任务，按 taskIds 精确回查终态
 *    （b613：此前只合并开放态返回，断线期间已落 success/failed 的任务从响应里消失，
 *    本地条目因此永久停在"进行中"）；
 * 3. 服务端查无此任务（断线期间已终态并被清理）则移除本地孤儿条目。
 */
async function reconcileWithServer(): Promise<void> {
  if (!useUserStore().token) return
  const ticket = ++reconcileTicket
  const openRows = new Map<number, TaskInfo>()
  let openSnapshotComplete = true
  for (const status of ['running', 'pending']) {
    try {
      const res = await listTask({ pageNum: 1, pageSize: 20, status })
      for (const row of res?.rows ?? []) {
        const task = row as unknown as TaskInfo
        if (task && typeof task.taskId === 'number') openRows.set(task.taskId, task)
      }
    } catch {
      // 对账失败保持静默：WS 正常时帧流仍是主通道；任务页是权威视图
      openSnapshotComplete = false
    }
  }
  if (reconcileDisposed || ticket !== reconcileTicket) return
  for (const row of openRows.values()) mergeTask(row)
  if (!openSnapshotComplete) return

  const missingIds = tasks.value
    .filter((task: TaskInfo) => isOpenStatus(task.status) && !openRows.has(task.taskId))
    .map((task: TaskInfo) => task.taskId)
  if (missingIds.length === 0) return

  try {
    const res = await listTask({
      pageNum: 1,
      pageSize: missingIds.length,
      taskIds: missingIds.join(',')
    })
    if (reconcileDisposed || ticket !== reconcileTicket) return
    const resolved = new Map<number, TaskInfo>()
    for (const row of res?.rows ?? []) {
      const task = row as unknown as TaskInfo
      if (task && typeof task.taskId === 'number') resolved.set(task.taskId, task)
    }
    for (const taskId of missingIds) {
      const row = resolved.get(taskId)
      if (row) {
        mergeTask(row)
      } else {
        removeTask(taskId)
      }
    }
  } catch {
    // 回查失败保持静默：下一轮挂载/重连会再次对账
  }
}

function dismiss(taskId: number) {
  dismissedIds.value.add(taskId)
  clearAutoDismiss(taskId)
  // P2 修复: 限制 dismissedIds Set 大小，避免长期运行后无界增长
  // 当 Set 超过 100 时，清理已不在 tasks 列表中的无效 ID
  if (dismissedIds.value.size > 100) {
    const activeIds = new Set(tasks.value.map((t: TaskInfo) => t.taskId))
    for (const id of dismissedIds.value) {
      if (!activeIds.has(id)) {
        dismissedIds.value.delete(id)
      }
    }
  }
}

function clearCompleted() {
  tasks.value = tasks.value.filter((t: TaskInfo) => t.status === 'pending' || t.status === 'running')
  // P2 修复: 同步清理 dismissedIds 中已不在 tasks 列表的 ID
  const activeIds = new Set(tasks.value.map((t: TaskInfo) => t.taskId))
  for (const id of dismissedIds.value) {
    if (!activeIds.has(id)) {
      dismissedIds.value.delete(id)
    }
  }
  for (const [id] of autoDismissTimers) {
    if (!activeIds.has(id)) clearAutoDismiss(id)
  }
}

function toggleCollapse() {
  collapsed.value = !collapsed.value
}

// b337：回调必须具名。`wsService` 是模块级单例，登出只断连接、不清监听器；
// 原来这里传的是匿名闭包，`onBeforeUnmount` 里拿不到同一引用 ⇒ `off` 摘不掉。
// 于是每「登出→登录」一次就多留一个孤儿监听（布局重建 → TaskProgress 重新挂载），
// 第 N 次登录后每次 WS 重连会跑 N 遍对账（每遍 2 个 GET /system/task），
// 旧闭包还把结果写进已卸载组件的 ref（对象无法回收）。
function onWsOpen(): void {
  void reconcileWithServer()
}

onMounted(() => {
  // 仅登录用户监听
  if (useUserStore().token) {
    wsService.on('taskProgress', handleTaskProgress)
    // b321：挂载即对账一次（页面刷新 = WS 帧历史全丢），WS 每次重连成功再对账
    void reconcileWithServer()
    wsService.on('open', onWsOpen)
  }
})

onBeforeUnmount(() => {
  reconcileDisposed = true
  reconcileTicket++
  wsService.off('taskProgress', handleTaskProgress)
  wsService.off('open', onWsOpen)
  for (const timer of autoDismissTimers.values()) {
    clearTimeout(timer)
  }
  autoDismissTimers.clear()
})
</script>

<style lang="scss" scoped>
.task-progress-float {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 360px;
  max-height: 60vh;
  background: var(--el-bg-color, #fff);
  border-radius: 8px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.15);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-light, #ebeef5);
}

.task-progress-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: var(--el-fill-color-light, #f5f7fa);
  border-bottom: 1px solid var(--el-border-color-light, #ebeef5);
  font-size: 13px;
  font-weight: 500;

  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
  }

  .count {
    background: var(--el-color-primary, #409eff);
    color: var(--el-color-white);
    border-radius: 10px;
    padding: 0 8px;
    font-size: 11px;
    line-height: 16px;
    min-width: 18px;
    text-align: center;
  }
}

.task-progress-item {
  padding: 8px 0;
  border-bottom: 1px dashed var(--el-border-color-lighter, #f0f0f0);
  &:last-child {
    border-bottom: none;
  }
}

.task-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  .task-name {
    flex: 1;
    font-size: 13px;
    color: var(--el-text-color-primary, #303133);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.task-result {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
  &.failed {
    color: var(--el-color-danger, #f56c6c);
  }
}
</style>
