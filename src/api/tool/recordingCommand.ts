/**
 * 录制快捷命令 API
 *
 * 把一条录制好的操作固化成可跨界面调用的快捷命令：录制页/工作台配置、任意界面右键调用。
 * 路径与后端 `router/recording_command_router.rs` 一一对应。
 *
 * 安全契约：CRUD 为个人数据（仅登录），execute 由服务端重新校验
 * `tool:recording:replay` 权限与录制可见性——前端配置命令不代表获得回放授权。
 */
import request from '@/utils/request'
import type { AjaxResult } from '@/types'

/** 放置位置 */
export type CommandPlacement = 'context' | 'workbench' | 'both'

/** 命令回放选项（写入 optionsJson，不含 dryRun——命令执行恒为真跑） */
export interface CommandReplayOptions {
  stopOnError?: boolean
  vars?: Record<string, string>
  timeoutSecs?: number
  maxSteps?: number
}

/** 快捷命令 VO */
export interface RecordingCommand {
  commandId: number
  name: string
  icon: string
  recordingId: number
  /** 录制名称（列表展示；录制被删后可能为空） */
  recordingName?: string | null
  /** 录制状态（b406：ready/draft/archived——archived 时菜单/工作台禁点） */
  recordingStatus?: string | null
  placement: CommandPlacement
  /** `*` 或逗号分隔的路由前缀 */
  scope: string
  /** 回放选项 JSON 字符串 */
  optionsJson?: string | null
  enabled: boolean
  sort: number
  createTime?: string | null
  updateTime?: string | null
}

/** 命令写入载荷 */
export interface CommandWritePayload {
  name: string
  icon?: string
  recordingId: number
  placement: CommandPlacement
  scope: string
  optionsJson?: string | null
  enabled: boolean
  sort?: number
}

/** 列出当前用户的命令 */
export function listRecordingCommands(): Promise<AjaxResult<RecordingCommand[]>> {
  return request({ url: '/tool/recording-command/list', method: 'get' })
}

/** 新建命令 */
export function addRecordingCommand(data: CommandWritePayload): Promise<AjaxResult<RecordingCommand>> {
  return request({ url: '/tool/recording-command', method: 'post', data })
}

/** 编辑命令 */
export function updateRecordingCommand(
  commandId: number,
  data: CommandWritePayload
): Promise<AjaxResult<RecordingCommand>> {
  return request({ url: '/tool/recording-command/' + commandId, method: 'put', data })
}

/** 删除命令 */
export function delRecordingCommand(commandId: number): Promise<AjaxResult<Record<string, never>>> {
  return request({ url: '/tool/recording-command/' + commandId, method: 'delete' })
}

/** 执行命令（= 触发一次回放，返回 runId/taskId/total） */
export function executeRecordingCommand(
  commandId: number
): Promise<AjaxResult<{ runId: number; taskId: number; total: number }>> {
  return request({ url: '/tool/recording-command/' + commandId + '/execute', method: 'post' })
}

/**
 * 解析命令的 optionsJson 为回放选项；空/非法返回默认值（不抛错——展示与提交都容错）。
 * `dryRun` 恒 false：命令执行是真跑。
 */
export function parseCommandOptions(raw?: string | null): CommandReplayOptions {
  if (!raw) return { stopOnError: true }
  try {
    const parsed = JSON.parse(raw) as CommandReplayOptions
    return {
      stopOnError: parsed.stopOnError !== false,
      vars: parsed.vars && typeof parsed.vars === 'object' ? parsed.vars : undefined,
      timeoutSecs: typeof parsed.timeoutSecs === 'number' ? parsed.timeoutSecs : undefined,
      maxSteps: typeof parsed.maxSteps === 'number' ? parsed.maxSteps : undefined
    }
  } catch {
    return { stopOnError: true }
  }
}
