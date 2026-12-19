import type { AsyncImportTemplateField } from '@/api/system/asyncImport'

/** 字段元数据按当前界面语言取标签（b641） */
export function templateFieldLabel(field: AsyncImportTemplateField, locale: string): string {
  return locale === 'en-US' ? field.labelEn || field.labelZh : field.labelZh || field.labelEn
}

/**
 * 依据已保存偏好解析当前字段选择（b641）：
 * - 未保存或保存值无效（未知字段/缺少必填列）回落全部字段默认顺序；
 * - 合法保存值过滤未知字段后保留用户顺序。
 */
export function resolveTemplateSelection(fields: AsyncImportTemplateField[], saved: string[] | undefined): string[] {
  if (!fields.length) return []
  const allKeys = fields.map((f) => f.key)
  if (!saved?.length) return allKeys
  const known = new Set(allKeys)
  const deduped: string[] = []
  for (const raw of saved) {
    const key = String(raw).trim()
    if (key && known.has(key) && !deduped.includes(key)) deduped.push(key)
  }
  const required = fields.filter((f) => f.required).map((f) => f.key)
  if (!deduped.length || required.some((key) => !deduped.includes(key))) {
    return allKeys
  }
  return deduped
}

/** 上移/下移选中字段；越界或位移 0 时原样返回（b641） */
export function moveTemplateField(keys: string[], index: number, delta: number): string[] {
  const target = index + delta
  if (index < 0 || index >= keys.length || target < 0 || target >= keys.length || delta === 0) {
    return keys.slice()
  }
  const next = keys.slice()
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item as string)
  return next
}
