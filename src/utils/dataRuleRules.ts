/**
 * 数据权限规则表单校验的**单一事实源**（b234）。
 *
 * 对齐后端 `service/data_rule_service.rs::DataRuleService::validate_dto`：
 * - 规则名 `rule_name`：trim 后非空、字符数 <= 64（后端按 `chars().count()`）；
 * - 目标表 `table_name` / 目标列 `field_name`：后端 `is_valid_identifier` —— 非空、不以数字
 *   开头（允许 `_` 开头）、仅 `[a-z0-9_]`；
 * - 操作符 `op`：后端 `OPS` 白名单；值类型 `valueType`：后端 `VALUE_TYPES` 白名单；
 * - `like` 操作符要求值类型必须为 `fixed`（后端 `like_requires_fixed`）；
 * - `current_dept_children` 仅支持 `in` 操作符（动态部门子树 IN）；`in` 仅支持
 *   `fixed` 或 `current_dept_children`（后端 `dept_children_requires_in` /
 *   `in_requires_fixed_or_dept_children`）；
 * - `fixed` 值类型时，`rule_value` trim 后必填；长度 <= 500 字符；
 * - 规则名与规则值长度按 Unicode 码点计数（对齐后端 `chars().count()`，不能用 UTF-16 `length`/`max`）。
 *
 * 为什么集中在这里：此前 dataRule 弹窗的 `<el-form>` 无 `:rules`、五个 `el-form-item`
 * 无 `prop`、`submitRule` 直接发请求——用户填完点保存才收到后端 400，且没有字段级红字
 * 定位哪一格错。把判据写在这里并由 `dataRuleRules.guard.test.ts` 跨仓解析后端源码钉住，
 * 任一侧改判据都会让守卫转红，结构上不再能漂移。
 *
 * 注意：`roleIds` 在后端是 `Option<Vec<i64>>`，空集是合法的"解绑全部"语义（见 submitRule
 * 注释），因此**不是必填**，这里不给它 required 规则。
 */
export const IDENTIFIER_PATTERN = /^[a-z_][a-z0-9_]*$/

/** 操作符白名单——与后端 `OPS` 逐项对齐（守卫校验集合相等，非仅包含）。 */
export const DATA_RULE_OPS = ['eq', 'ne', 'like', 'gt', 'lt', 'ge', 'le', 'in'] as const

/** 值类型白名单——与后端 `VALUE_TYPES` 逐项对齐。 */
export const DATA_RULE_VALUE_TYPES = [
  'fixed',
  'current_user',
  'current_dept',
  'current_dept_children',
  'current_tenant'
] as const

/** 规则名最大字符数（后端 `chars().count() > 64`）。 */
export const RULE_NAME_MAX = 64

/** 规则值最大字符数（后端 `RULE_VALUE_MAX`）。 */
export const RULE_VALUE_MAX = 500

export type TFunction = (key: string, params?: Record<string, unknown>) => string

/** 按 Unicode 码点计数（对齐后端 Rust `chars().count()`，避免 emoji 等增补平面字符被算成 2）。 */
function unicodeLength(value: unknown): number {
  return [...String(value ?? '')].length
}

/** 条件必填判据：与后端 `value_type == "fixed"` 同形。
 * current_dept_children 的 in 列表来自服务端部门子树，不需要手填规则值。
 */
export function ruleValueRequired(valueType: string): boolean {
  return valueType === 'fixed'
}

/**
 * 生成 Element Plus 表单规则。判据全部取自本模块常量，不在页面内重写正则/长度数字。
 *
 * `getForm` 回调用于在 `ruleValue`/`valueType` 的 validator 里读取当前 op/valueType——
 * Element Plus 的 validator 签名拿不到整个表单，用一个读取闭包避免规则对象与表单实例双向引用。
 */
export function buildDataRuleRules(t: TFunction, getForm: () => { op: string; valueType: string }) {
  return {
    ruleName: [
      {
        required: true,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.nameRequired')
      },
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          const text = String(value ?? '')
          if (!text.trim()) {
            callback(new Error(t('dataRule.validation.nameRequired')))
          } else if (unicodeLength(text) > RULE_NAME_MAX) {
            callback(new Error(t('dataRule.validation.nameMax', { max: RULE_NAME_MAX })))
          } else {
            callback()
          }
        },
        trigger: 'blur' as const
      }
    ],
    tableName: [
      {
        required: true,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.tableRequired')
      },
      {
        pattern: IDENTIFIER_PATTERN,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.identifier', { field: t('dataRule.table') })
      }
    ],
    fieldName: [
      {
        required: true,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.fieldRequired')
      },
      {
        pattern: IDENTIFIER_PATTERN,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.identifier', { field: t('dataRule.field') })
      }
    ],
    op: [
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          if (!DATA_RULE_OPS.includes(value as (typeof DATA_RULE_OPS)[number])) {
            callback(new Error(t('dataRule.validation.opInvalid')))
          } else {
            callback()
          }
        },
        trigger: 'change' as const
      }
    ],
    valueType: [
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          const op = getForm().op
          if (!DATA_RULE_VALUE_TYPES.includes(value as (typeof DATA_RULE_VALUE_TYPES)[number])) {
            callback(new Error(t('dataRule.validation.valueTypeInvalid')))
          } else if (op === 'like' && value !== 'fixed') {
            // 与后端 like_requires_fixed 同判据：like 是字面子串匹配，只允许 fixed 值。
            callback(new Error(t('dataRule.validation.likeRequiresFixed')))
          } else if (value === 'current_dept_children' && op !== 'in') {
            // 与后端 dept_children_requires_in 同判据：子树是 IN 语义，标量比较会生成非法 SQL。
            callback(new Error(t('dataRule.validation.deptChildrenRequiresIn')))
          } else if (op === 'in' && value !== 'fixed' && value !== 'current_dept_children') {
            // 与后端 in_requires_fixed_or_dept_children 同判据：标量动态类型 + in 语义漂移。
            callback(new Error(t('dataRule.validation.inRequiresFixedOrDeptChildren')))
          } else {
            callback()
          }
        },
        trigger: 'change' as const
      }
    ],
    ruleValue: [
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          if (unicodeLength(value) > RULE_VALUE_MAX) {
            callback(new Error(t('dataRule.validation.valueMax', { max: RULE_VALUE_MAX })))
          } else {
            callback()
          }
        },
        trigger: 'blur' as const
      },
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          const f = getForm()
          if (ruleValueRequired(f.valueType) && !String(value ?? '').trim()) {
            callback(new Error(t('dataRule.validation.valueRequired')))
          } else {
            callback()
          }
        },
        trigger: 'blur' as const
      }
    ]
  }
}
