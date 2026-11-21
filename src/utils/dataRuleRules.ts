/**
 * 数据权限规则表单校验的**单一事实源**（b234）。
 *
 * 对齐后端 `service/data_rule_service.rs::DataRuleService::validate_dto`：
 * - 规则名 `rule_name`：trim 后非空、字符数 <= 64（后端按 `chars().count()`）；
 * - 目标表 `table_name` / 目标列 `field_name`：后端 `is_valid_identifier` —— 非空、不以数字
 *   开头、仅 `[a-z0-9_]`；
 * - 操作符 `op`：后端 `OPS` 白名单；值类型 `valueType`：后端 `VALUE_TYPES` 白名单；
 * - `fixed` 值类型或 `in` 操作符时，`rule_value` trim 后必填；长度 <= 500 字符。
 *
 * 为什么集中在这里：此前 dataRule 弹窗的 `<el-form>` 无 `:rules`、五个 `el-form-item`
 * 无 `prop`、`submitRule` 直接发请求——用户填完点保存才收到后端 400，且没有字段级红字
 * 定位哪一格错。把判据写在这里并由 `dataRuleRules.guard.test.ts` 跨仓解析后端源码钉住，
 * 任一侧改判据都会让守卫转红，结构上不再能漂移。
 *
 * 注意：`roleIds` 在后端是 `Option<Vec<i64>>`，空集是合法的"解绑全部"语义（见 submitRule
 * 注释），因此**不是必填**，这里不给它 required 规则。
 */
export const IDENTIFIER_PATTERN = /^[a-z][a-z0-9_]*$/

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

/** 条件必填判据：与后端 `value_type == "fixed" || op == "in"` 同形。 */
export function ruleValueRequired(valueType: string, op: string): boolean {
  return valueType === 'fixed' || op === 'in'
}

/**
 * 生成 Element Plus 表单规则。判据全部取自本模块常量，不在页面内重写正则/长度数字。
 *
 * `getForm` 回调用于在 `ruleValue` 的 validator 里读取当前 valueType/op——Element Plus 的
 * validator 签名拿不到整个表单，用一个读取闭包避免规则对象与表单实例双向引用。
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
        max: RULE_NAME_MAX,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.nameMax', { max: RULE_NAME_MAX })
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
          if (!DATA_RULE_VALUE_TYPES.includes(value as (typeof DATA_RULE_VALUE_TYPES)[number])) {
            callback(new Error(t('dataRule.validation.valueTypeInvalid')))
          } else {
            callback()
          }
        },
        trigger: 'change' as const
      }
    ],
    ruleValue: [
      {
        max: RULE_VALUE_MAX,
        trigger: 'blur' as const,
        message: () => t('dataRule.validation.valueMax', { max: RULE_VALUE_MAX })
      },
      {
        validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
          const f = getForm()
          if (ruleValueRequired(f.valueType, f.op) && !String(value ?? '').trim()) {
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
