import type { Ref } from 'vue'

/**
 * Element Plus 表单控件的「宽写回」收窄器（b176）。
 *
 * 为什么需要它：EP 的 `el-radio-group` / `el-switch` / `el-checkbox-group` / `el-tabs` /
 * `el-collapse` 把 `update:modelValue` 声明成宽联合（如 radio-group 是
 * `string | number | boolean | undefined`，switch 是 `string | number | boolean`），
 * 而本仓的表单字段多是**窄值域**（`'1' | '0'`、`'view' | 'design'`、`true | false`）。
 * `v-model` 双向绑定时写回方向必然报 TS2322：宽联合不可赋给窄字段。
 *
 * 三条可选修法与取舍：
 * 1. 把字段放宽成 `string`/`any` —— **放弃值域**，DOM 里任何字符串都能进模型，回归面变大；
 * 2. 在模板里 `as` 断言 —— 把"运行时可能是非法值"藏起来，等同关闸；
 * 3. 这里：`:model-value` + `@update:model-value="writeIf(...)"`，**越界值丢弃**（不写模型，
 *    受控模式让控件自己弹回原值），DEV 下留一条可归因的告警。
 *
 * 选 3 的理由与 b133「读失败不得冒充默认值」同源：写入口必须是值域的守卫，而不是断言。
 * 这类"越界写回"在运行时的真实来源是后端枚举扩员（如新增 `status='2'`）而前端值域未同步 ——
 * 那时正确结局是"界面停在原值 + 有一条告警"，不是"模型被写成非法值、下一次保存把它发给后端"。
 */

/**
 * 用类型谓词收窄写回。
 *
 * @example
 * const writeTab = writeIf(activeTab, (v): v is 'keys' | 'stats' => v === 'keys' || v === 'stats')
 */
export function writeIf<T>(target: Ref<T>, accept: (value: unknown) => value is T) {
  return (value: unknown): void => {
    if (accept(value)) {
      target.value = value
      return
    }
    if (import.meta.env.DEV) {
      console.warn('[epModel] 丢弃值域外的写回', { value, accepted: target.value })
    }
  }
}

/**
 * 用显式值域收窄写回（`allowed` 必须列出全部合法值）。
 *
 * @example
 * const writeDays = writeWithin(days, [1, 7, 14, 30])
 */
export function writeWithin<T>(target: Ref<T>, allowed: readonly T[]) {
  const allow = new Set<unknown>(allowed)
  return writeIf(target, (value: unknown): value is T => allow.has(value))
}

export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
export const isString = (value: unknown): value is string => typeof value === 'string'

/** 纯布尔字段的 `v-model` 写回（switch 的常见形态）。 */
export function writeBoolean(target: Ref<boolean>) {
  return writeIf(target, isBoolean)
}

/**
 * 写 `ref` 对象里的某个字段。与 `writeIf` 的区别是：`target` 是表单对象本身，
 * 字段类型从 `T[K]` 推出来，因此 `v-model="form.xxx"` 也能拿到同一份值域守卫。
 *
 * @example
 * const writeEnabled = writeRefField(form, 'enabled', isBoolean)
 */
export function writeRefField<T extends object, K extends keyof T>(
  target: Ref<T>,
  key: K,
  accept: (value: unknown) => value is T[K]
) {
  return (value: unknown): void => {
    if (accept(value)) {
      target.value[key] = value
      return
    }
    if (import.meta.env.DEV) {
      console.warn('[epModel] 丢弃值域外的写回', { key, value, accepted: target.value[key] })
    }
  }
}

/**
 * `writeRefField` 的显式值域版本。
 *
 * @example
 * const writeStatus = writeRefWithin(form, 'status', ['1', '0'] as const)
 */
export function writeRefWithin<T extends object, K extends keyof T>(target: Ref<T>, key: K, allowed: readonly T[K][]) {
  const allow = new Set<unknown>(allowed)
  return writeRefField(target, key, (value: unknown): value is T[K] => allow.has(value))
}

/**
 * 写 `reactive` 对象的某个字段。本仓表单两种都有（`ref({...})` 与 `reactive({...})`），
 * 少了这一条就只能把 reactive 表单改回 ref——那是为了迁就工具而动数据结构。
 *
 * @example
 * const writeEnabled = writeReactiveField(form, 'enabled', isBoolean)
 */
export function writeReactiveField<T extends object, K extends keyof T>(
  target: T,
  key: K,
  accept: (value: unknown) => value is T[K]
) {
  return (value: unknown): void => {
    if (accept(value)) {
      target[key] = value
      return
    }
    if (import.meta.env.DEV) {
      console.warn('[epModel] 丢弃值域外的写回', { key, value, accepted: target[key] })
    }
  }
}
