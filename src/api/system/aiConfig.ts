import request from '@/utils/request'
import { CONNECTIVITY_TEST_TIMEOUT } from '@/utils/timeouts'
import type { AjaxResult } from '@/types'

export interface AiConfigMaskedVo {
  enabled: boolean
  provider: string
  baseUrl: string
  apiKeyMasked: string
  hasApiKey: boolean
  model: string
  allowedTables: string[]
  /** R6-Q 日配额（0 = 不限额） */
  dailyRequestLimit: number
  dailyTokenLimit: number
  tenantDailyRequestLimit: number
  tenantDailyTokenLimit: number
  /** R6-U 语义层配置（空串 = 关闭对应增强） */
  semanticNotes: string
  fewShotExamples: string
  promptTemplate: string
  dictMappings: string
}

export interface AiConfigUpdateForm {
  enabled: boolean
  provider: string
  baseUrl: string
  apiKey?: string
  model: string
  allowedTables: string[]
  /** R6-Q 日配额（缺省 = 不改已存值；页面始终提交四项） */
  dailyRequestLimit?: number
  dailyTokenLimit?: number
  tenantDailyRequestLimit?: number
  tenantDailyTokenLimit?: number
  /** R6-U 语义层配置（缺省 = 不改已存值；页面始终提交四项） */
  semanticNotes?: string
  fewShotExamples?: string
  promptTemplate?: string
  dictMappings?: string
}

// 读取有效配置（api_key 掩码回显）
export function getAiConfig(): Promise<AjaxResult<AiConfigMaskedVo>> {
  return request({
    url: '/system/aiConfig',
    method: 'get'
  })
}

// 更新配置（api_key 传空/缺省保留原值；热生效）
export function updateAiConfig(form: AiConfigUpdateForm): Promise<AjaxResult> {
  return request({
    url: '/system/aiConfig',
    method: 'put',
    data: form
  })
}

// 连通性测试（b704：统一连接测试上限；后端 probe 请求硬超时 10s，另含 SSRF 5s DNS 上限、
// DB 读取与审计开销，旧 15s 贴近服务端预算边界）。入参 = **屏上那份草稿**（与 update 同一个 DTO）。
// 改造前这个端点没有 body，只能测已保存配置——管理员改了 baseUrl/model 点"测试"拿到的是旧值
// 的结果，于是"测通了、保存后推理全挂"与"测失败了、但改的其实是对的"两种误导都无解。
// b341：空字段沿用已存值（apiKey 传空 = 保留原凭据），与 `uploadConfig` 的 draft 通道同一判据。
export function testAiConfig(form: AiConfigUpdateForm): Promise<AjaxResult<void>> {
  return request({
    url: '/system/aiConfig/test',
    method: 'post',
    data: form,
    timeout: CONNECTIVITY_TEST_TIMEOUT
  })
}
