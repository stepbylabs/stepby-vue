/**
 * 密码强度规则
 * 根据参数 chrtype 动态生成校验规则
 *
 * chrtype 说明：
 *   0 - 任意字符（默认）
 *   1 - 纯数字（0-9）
 *   2 - 纯字母（a-z / A-Z）
 *   3 - 字母 + 数字（必须同时包含）
 *   4 - 字母 + 数字 + 特殊字符（必须同时包含，特殊字符：~!@#$%^&*()-=_+）
 */

import { computed, ref, type Ref } from 'vue'
import cache from '@/plugins/cache'
import i18n from '@/i18n'
import { reportPersistWrite } from '@/utils/persistResult'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

/**
 * b275（AJ-1）：密码长度 5..20 的**唯一事实源**是 `FIELD_LIMITS.password`
 * （由 `fieldLimits.guard.test.ts` L1 钉到后端 garde）。本模块此前把 min 写死为 6，
 * 与后端 5..20 漂移——5 位合法密码被前端误拦（"前端拦后端放=误导"），且 i18n 文案
 * 同样写死 6。现四处规则全部从 FIELD_LIMITS 取值，文案改参数化，杜绝再次漂移。
 */
const PWD_MIN = FIELD_LIMITS.password.min
const PWD_MAX = FIELD_LIMITS.password.max

/** 第 1 条：必填。 */
export interface PwdRequiredRule {
  required: true
  message: string
  trigger: string
}
/** 第 2 条：长度区间。 */
export interface PwdLengthRule {
  min: number
  max: number
  message: string
  trigger: string
}
/** 第 3 条：字符集（按 chrtype 取那一支正则）。 */
export interface PwdCharSetRule {
  pattern: RegExp
  message: string
  trigger: string
}
/** 第 4 条：后端密码复杂度下限（必须同时含 ASCII 字母与数字，与后端同判据）。 */
export type PwdComplexityRule = PwdCharSetRule
/**
 * 四条规则的**位置契约**（0 必填 → 1 长度 → 2 字符集 → 3 复杂度，数组顺序即 el-form 的执行顺序）。
 *
 * 为什么不靠推断：不写返回类型时，TS 把多条不同形状的字面量**归一成一个"每个属性都可选"的
 * 对象类型**（实测：`rules[1].required` 与 `rules[0].pattern` 都照常编译，而第 3 条的
 * `pattern` 是 `RegExp | undefined`）。于是消费方拿到的尺比生产码真实产出的形状松——
 * 少写一条规则不会红，读到不该存在的键也不会红（AGENTS ㉓ 的镜像：类型也必须等于产出形状）。
 * 元组把"第 3、4 条一定带 pattern"签进类型，测试与页面都不必再靠断言或 `as` 说服编译器。
 */
export type PwdFormRules = [PwdRequiredRule, PwdLengthRule, PwdCharSetRule, PwdComplexityRule]

/**
 * 后端 `validate_password_complexity` 的结构性下限：至少一个 ASCII 字母 + 一个 ASCII 数字。
 * 弱口令黑名单由后端权威判定，前端只镜像稳定的结构规则，避免两份黑名单漂移。
 */
const COMPLEXITY_PATTERN = /^(?=.*[A-Za-z])(?=.*[0-9])/

function complexityRule(): PwdComplexityRule {
  return {
    pattern: COMPLEXITY_PATTERN,
    message: i18n.global.t('passwordRule.lettersAndDigits'),
    trigger: 'blur'
  }
}

// 密码限制类型（模块级 ref，初次从 cache 读取；后续登录后通过 setPwdChrType 同步）
const pwdChrType: Ref<string> = ref(cache.session.get('pwdChrtype') || '0')

/**
 * 更新密码字符类型（user store 在 getInfo 后调用，确保登录后规则实时生效）
 * 同时同步到 sessionStorage，避免刷新后丢失
 */
export function setPwdChrType(val: string): void {
  const v = val || '0'
  pwdChrType.value = v
  // 会话存储写不进去（隐私模式）时，刷新后规则会退回登录前的值——这句只能由写入结局说（b126 ⑤）。
  // 本次会话的规则仍以接口响应为准，所以内存镜像照常推进。
  reportPersistWrite('pwdChrtype', cache.session.set('pwdChrtype', v))
}

/**
 * b351：登出/跨页签会话结束时重置——与侧栏主题标记（b343）同族。
 * pwdChrtype 是会话级标记（模块 ref + sessionStorage 镜像）：账号 A 的强制复杂度
 * 档位残留在内存里，账号 B 登录后（同一标签页不刷新）改密/校验规则仍按 A 的档位
 * 判，直到 B 的 getInfo 才被覆盖——窗口内弱口令可过校验。单一清理出口挂
 * clearLocalSession，新增清理项不再有第二份清单。
 */
export function resetPwdChrTypeForLogout(): void {
  pwdChrType.value = '0'
  cache.session.remove('pwdChrtype')
}

/** chrtype → 该档的正则与提示（不带 `trigger`：它只在组装成规则数组时补上） */
type CharSetPolicy = { pattern: RegExp; message: string }

// 各类型对应的正则、错误提示（使用函数确保 i18n 响应式）
function getPwdRules(): Record<string, CharSetPolicy> {
  const t = i18n.global.t
  return {
    '0': { pattern: /^[^<>"'|\\]+$/, message: t('passwordRule.illegalChars') },
    '1': { pattern: /^[0-9]+$/, message: t('passwordRule.digitsOnly') },
    '2': { pattern: /^[a-zA-Z]+$/, message: t('passwordRule.lettersOnly') },
    '3': { pattern: /^(?=.*[a-zA-Z])(?=.*[0-9])[a-zA-Z0-9]+$/, message: t('passwordRule.lettersAndDigits') },
    '4': {
      pattern: /^(?=.*[A-Za-z])(?=.*\d)(?=.*[~!@#$%^&*()\-=_+])[A-Za-z\d~!@#$%^&*()\-=_+]+$/,
      message: t('passwordRule.lettersDigitsSpecial')
    }
  }
}

/**
 * 当前 chrtype 对应的字符集规则。
 *
 * 后端 `validate_password_complexity` 始终强制"字母 + 数字"，它与 chrtype 1（纯数字）/
 * chrtype 2（纯字母）的交集为空。若仍把 1/2 的纯字符集正则与复杂度规则同时挂到表单上，
 * 任何输入都会至少撞一条（旧策略下改密/重置表单直接不可提交）——以后端判据为准：
 * 1/2 回落到 0（仅禁非法符号），由紧随其后的复杂度规则把关"字母 + 数字"。
 */
function effectiveCharSetRule(chrType: string, rules: Record<string, CharSetPolicy>): CharSetPolicy {
  if (chrType === '1' || chrType === '2') return rules['0']
  return rules[chrType] || rules['0']
}

export function usePasswordRule() {
  // 默认密码校验
  const pwdValidator = computed<PwdFormRules>(() => {
    const rules = getPwdRules()
    const rule = effectiveCharSetRule(pwdChrType.value, rules)
    return [
      { required: true, message: i18n.global.t('passwordRule.required'), trigger: 'blur' },
      {
        min: PWD_MIN,
        max: PWD_MAX,
        message: i18n.global.t('passwordRule.lengthRange', { min: PWD_MIN, max: PWD_MAX }),
        trigger: 'blur'
      },
      { pattern: rule.pattern, message: rule.message, trigger: 'blur' },
      complexityRule()
    ]
  })
  // 校验prompt的inputValidator函数
  // `ElMessageBox.prompt` 的 inputValidator 契约是 `(value: string) => string | boolean`：
  // 只有 false 与字符串算失败，通过时必须显式返回 true（返回 undefined 运行时也能过，
  // 但类型上不符契约，所有调用点都会在 vue-tsc 里报 TS2769）。
  const pwdPromptValidator = (value: string): string | true => {
    const rules = getPwdRules()
    const rule = rules['0']
    if (!value || value.length < PWD_MIN || value.length > PWD_MAX) {
      return i18n.global.t('passwordRule.lengthRange', { min: PWD_MIN, max: PWD_MAX })
    }
    if (!rule.pattern.test(value)) {
      return rule.message
    }
    if (!COMPLEXITY_PATTERN.test(value)) {
      return i18n.global.t('passwordRule.lettersAndDigits')
    }
    return true
  }
  // 个人中心密码校验
  const infoPwdValidator = computed<PwdFormRules>(() => {
    const rules = getPwdRules()
    const rule = effectiveCharSetRule(pwdChrType.value, rules)
    return [
      { required: true, message: i18n.global.t('passwordRule.newRequired'), trigger: 'blur' },
      {
        min: PWD_MIN,
        max: PWD_MAX,
        message: i18n.global.t('passwordRule.newLengthRange', { min: PWD_MIN, max: PWD_MAX }),
        trigger: 'blur'
      },
      { pattern: rule.pattern, message: rule.message, trigger: 'blur' },
      complexityRule()
    ]
  })
  // 注册页面密码校验
  // 后端 validate_password_complexity 对注册只强制"字母 + 数字"（不再限制必须纯字母数字：
  // `Stepby@2026` 等含常见特殊字符的密码后端接受）。字符集用 rules['0']（仅禁非法符号），
  // 复杂度交给第 4 条，避免前端用 chrtype 3 的 `[a-zA-Z0-9]+` 把合法密码误拦。
  const registerPwdValidator = computed<PwdFormRules>(() => {
    const rules = getPwdRules()
    const rule = rules['0']
    return [
      { required: true, message: i18n.global.t('passwordRule.pleaseEnter'), trigger: 'blur' },
      {
        min: PWD_MIN,
        max: PWD_MAX,
        message: i18n.global.t('passwordRule.userLengthRange', { min: PWD_MIN, max: PWD_MAX }),
        trigger: 'blur'
      },
      { pattern: rule.pattern, message: rule.message, trigger: 'blur' },
      complexityRule()
    ]
  })

  return {
    pwdChrType,
    pwdValidator,
    infoPwdValidator,
    pwdPromptValidator,
    registerPwdValidator
  }
}
