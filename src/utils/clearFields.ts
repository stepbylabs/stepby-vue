/**
 * 「显式清空」声明的派生工具（b372）。
 *
 * 背景：后端一批 update 接口采用**部分更新**语义——「字段缺省 = 保持现值」，
 * 清空必须显式声明 `clearFields: ["contactName", …]`（见
 * `stepby-axum/src/common/clear_fields.rs`）。这套契约是默认安全的，但它要求
 * **前端把"用户清空了这个格子"翻译成一条声明**；表单里空输入框序列化成
 * `undefined`（"不想改"），后端只能保持旧值 ⇒ 用户看到"保存成功"而值没变。
 *
 * 判据刻意取「**原来有值、现在空**」：
 * - 原来就空、现在也空 → 不发声明（避免每次保存都写一条无意义的清空审计）；
 * - 原来有值、改成新值 → 不发声明（普通更新）；
 * - 原来有值、现在空 → 声明清空（这才是用户唯一的"删掉它"手势）。
 *
 * 纯函数，便于单测；字段名必须是**线上 camelCase**（与 DTO 白名单一致）。
 */
export function collectClearedFields<T extends object>(
  current: Partial<T>,
  original: Partial<T> | null | undefined,
  fields: readonly (keyof T & string)[]
): string[] {
  const cur = current as Record<string, unknown>
  const org = original as Record<string, unknown> | null | undefined
  const cleared: string[] = []
  for (const field of fields) {
    if (!hadValue(org?.[field])) continue
    if (!isBlank(cur[field])) continue
    cleared.push(field)
  }
  return cleared
}

/** 有值 = 非 null/undefined；字符串再看是否非空白（纯空格视为"空"，与后端 `value_is_present` 同口径） */
function hadValue(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim() !== ''
  return true
}

/** 当前提交值是否为空：null/undefined/空白串都算空（空串正是"清空输入框"的产物） */
function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  return false
}
