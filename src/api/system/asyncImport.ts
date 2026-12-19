import request from '@/utils/request'
import type { AjaxResult } from '@/types'

/** 异步导入支持的模块编码（与后端 AsyncImportModule serde rename 逐字一致；b638 扩员部门/角色，b639 扩员参数配置） */
export type AsyncImportModule = 'user' | 'post' | 'dict_type' | 'dict_data' | 'dept' | 'role' | 'config'

/** 预检失败行（与后端 ImportErrorItem 一致） */
export interface AsyncImportErrorItem {
  rowNum: number
  error: string
}

/** 结构预检结果（不落库、不创建任务） */
export interface AsyncImportPrecheckResult {
  module: AsyncImportModule
  totalRows: number
  validRows: number
  invalidRows: number
  errorList: AsyncImportErrorItem[]
}

/** 提交结果：只返回后台任务 ID */
export interface AsyncImportSubmitResult {
  taskId: number
}

/** 导入模板字段元数据（b641，与后端 ImportTemplateFieldVo 一致） */
export interface AsyncImportTemplateField {
  key: string
  labelZh: string
  labelEn: string
  required: boolean
  sensitive: boolean
}

/** 模块模板字段元数据响应（b641） */
export interface AsyncImportTemplateFieldsResult {
  module: AsyncImportModule
  fields: AsyncImportTemplateField[]
}

/** 当前用户导入模板字段偏好响应（b641：仅含显式保存过的模块） */
export interface AsyncImportTemplatePrefsResult {
  prefs: Partial<Record<AsyncImportModule, string[]>>
}

/** 查询模块模板字段元数据（b641） */
export function getImportTemplateFields(
  module: AsyncImportModule
): Promise<AjaxResult<AsyncImportTemplateFieldsResult>> {
  return request({
    url: `/system/async-import/${module}/template-fields`,
    method: 'get'
  })
}

/** 查询当前用户已保存的导入模板字段偏好（b641） */
export function getImportTemplatePrefs(): Promise<AjaxResult<AsyncImportTemplatePrefsResult>> {
  return request({
    url: '/system/profile/import-template-prefs',
    method: 'get'
  })
}

/** 保存/清除当前用户某模块模板字段偏好（b641；空数组 = 恢复默认） */
export function saveImportTemplatePref(
  module: AsyncImportModule,
  fields: string[]
): Promise<AjaxResult<AsyncImportTemplatePrefsResult>> {
  return request({
    url: `/system/profile/import-template-prefs/${module}`,
    method: 'put',
    data: { fields }
  })
}

function buildFormData(file: File, updateSupport: boolean): FormData {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('updateSupport', updateSupport ? '1' : '0')
  return fd
}

/**
 * 上传文件做结构预检（b636/b637）：解析 + 行级校验 + 批内重复键检查。
 * 只读不落库；数据库冲突（唯一键占用、引用缺失、越权等）在真正导入后进入失败行报告。
 */
export function precheckAsyncImport(
  module: AsyncImportModule,
  file: File,
  updateSupport: boolean
): Promise<AjaxResult<AsyncImportPrecheckResult>> {
  return request({
    url: `/system/async-import/${module}/precheck`,
    method: 'post',
    data: buildFormData(file, updateSupport)
  })
}

/**
 * 提交后台异步导入任务（b636）。返回 taskId 后在任务中心查看进度，
 * 成功后下载失败行报告（`download.asyncImportReport`）。
 */
export function submitAsyncImport(
  module: AsyncImportModule,
  file: File,
  updateSupport: boolean
): Promise<AjaxResult<AsyncImportSubmitResult>> {
  return request({
    url: `/system/async-import/${module}/submit`,
    method: 'post',
    data: buildFormData(file, updateSupport)
  })
}
