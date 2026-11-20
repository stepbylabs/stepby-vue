/**
 * 数据集参数的**单一实现**（b224）。
 *
 * 立的案：`params_schema` 的解析与"输入串 → 绑定值"的归型此前有两份拷贝——
 * 数据集页试跑（`p.type === 'number' ? Number(raw) : raw`）与设计器属性面板
 * （新写的同一件事），而 `__scope_tid` 这个保留参数名在 canvasLayout / 数据集页 / 设计器
 * 各写了一遍字面量。同一句纪律写几遍就有几个严格度（AGENTS ㉘）：
 * 一处补了 boolean、另一处没补，作者在 A 页面填 `true` 能查、在 B 页面填同样的值查不到。
 *
 * 这里把三件事收成一处：schema → 参数行、输入串 → 标量（按类型）、保留参数名。
 * 纯函数、无浏览器依赖，便于单测与在任意页面复用。
 */

/** 服务端保留参数：由后端按数据集归属租户注入，客户端传了也会被覆盖（b223） */
export const RESERVED_PARAM = '__scope_tid'

/** 参数行（由 `params_schema` 渲染成输入框） */
export interface ParamField {
  name: string
  /** 声明类型：string / number / boolean（未知值按 string 处理） */
  type: string
  required: boolean
}

type SchemaEntry = Record<string, unknown>

/**
 * `params_schema` → 参数行。
 *
 * 容错口径：非数组 ⇒ 无参数；非对象元素 / 空名字丢弃；保留参数不展示。
 * （脏 schema 是用户可写的 JSON，解析失败不得让整页崩——它只影响"能不能填参数"。）
 */
export function paramFieldsOf(schema: unknown): ParamField[] {
  if (!Array.isArray(schema)) return []
  return schema
    .filter((x): x is SchemaEntry => typeof x === 'object' && x !== null && !Array.isArray(x))
    .map((x) => ({
      name: String(x.name ?? '').trim(),
      type: String(x.type ?? 'string'),
      required: x.required === true
    }))
    .filter((p) => p.name !== '' && p.name !== RESERVED_PARAM)
}

/**
 * 输入串 → 绑定值（按声明类型归型）；空串/纯空白 ⇒ `undefined`（调用方据此"不传这个键"）。
 *
 * 为什么要归型：SQL 模板里的 `WHERE dept_id = :dept` 在 PG 上拿文本绑定会直接报类型错，
 * SQLite 靠列亲和性勉强能过——同一份数据集换库就坏，是最难查的一类"环境差异"。
 */
export function coerceParamValue(raw: string | undefined | null, type: string): string | number | boolean | undefined {
  const text = (raw ?? '').trim()
  if (text === '') return undefined
  if (type === 'number') {
    const n = Number(text)
    return Number.isFinite(n) ? n : text
  }
  if (type === 'boolean') {
    if (text === 'true') return true
    if (text === 'false') return false
    return text
  }
  return text
}
