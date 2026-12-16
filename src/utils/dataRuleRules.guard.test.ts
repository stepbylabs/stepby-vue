/**
 * 静态守卫：数据权限规则表单校验的单一事实源必须与后端权威判据同源（b234）。
 *
 * 后端 `service/data_rule_service.rs::validate_dto` 是权威：
 * - `is_valid_identifier`：非空、不以数字开头、仅 `[a-z0-9_]`；
 * - `OPS` 白名单、`VALUE_TYPES` 白名单、`RULE_VALUE_MAX = 500`、规则名 64；
 * - `fixed` 时规则值必填；`like` 只允许 `fixed` 值类型；
 * - `current_dept_children` 只允许 `in`；`in` 只允许 `fixed` 或 `current_dept_children`；
 * - 规则名与规则值按 Unicode 码点计数（后端 `chars().count()`）。
 *
 * 四条腿：
 * - L1 前端白名单/上限常量必须逐项等于后端源码里的集合与数字（集合相等，非仅包含）；
 * - L2 表单页必须引用单一事实源并绑定 prop + :rules + validateForm（不得写死本地白名单）；
 * - L3 规则值输入框可见性与必填判据共用 `ruleValueRequired`（仅 fixed 需要手填）；
 * - L4 读不到后端源码直接失败（"取不到"不得读成"没有约束"）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DATA_RULE_OPS,
  DATA_RULE_VALUE_TYPES,
  IDENTIFIER_PATTERN,
  RULE_NAME_MAX,
  RULE_VALUE_MAX,
  buildDataRuleRules,
  ruleValueRequired
} from '@/utils/dataRuleRules'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')
const AXUM_SRC = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'service', 'data_rule_service.rs')
const PAGE = resolve(VUE_ROOT, 'src', 'views', 'system', 'dataRule', 'index.vue')

/** 从 Rust 源码提取 `const NAME: &[&str] = &[...];` 的字符串数组。 */
function backendArray(name: string): string[] {
  const text = readFileSync(AXUM_SRC, 'utf-8')
  const re = new RegExp(`const\\s+${name}\\s*:\\s*&\\[&str\\]\\s*=\\s*&\\[([^\\]]*)\\]`)
  const m = re.exec(text)
  if (!m) throw new Error(`后端找不到常量 ${name}（读不到不得读成无约束）`)
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}

/** 从 Rust 源码提取 `const NAME: usize = N;`。 */
function backendNumber(name: string): number {
  const text = readFileSync(AXUM_SRC, 'utf-8')
  const re = new RegExp(`const\\s+${name}\\s*:\\s*usize\\s*=\\s*(\\d+)`)
  const m = re.exec(text)
  if (!m) throw new Error(`后端找不到数字常量 ${name}`)
  return Number(m[1])
}

describe('数据权限规则校验单一事实源（b234）', () => {
  it('L1：前端 op / valueType 白名单、长度上限必须逐项等于后端判据', () => {
    // 集合相等（顺序无关），任一侧增删一项都会红。
    expect([...DATA_RULE_OPS].sort()).toEqual([...backendArray('OPS')].sort())
    expect([...DATA_RULE_VALUE_TYPES].sort()).toEqual([...backendArray('VALUE_TYPES')].sort())
    expect(RULE_VALUE_MAX).toBe(backendNumber('RULE_VALUE_MAX'))
    // 规则名上限：后端 `dto.rule_name.chars().count() > 64` 字面量。
    const text = readFileSync(AXUM_SRC, 'utf-8')
    const m = /rule_name\.chars\(\)\.count\(\)\s*>\s*(\d+)/.exec(text)
    expect(m, '后端规则名长度判据缺失').not.toBeNull()
    expect(RULE_NAME_MAX).toBe(Number(m![1]))
  })

  it('L1b：标识符正则必须与后端 is_valid_identifier 的三条判据一致', () => {
    const text = readFileSync(AXUM_SRC, 'utf-8')
    // 后端判据：!starts_with(digit) + chars().all(lowercase || digit || '_')
    expect(text, '后端标识符判据丢失').toMatch(/is_ascii_digit\(\)/)
    expect(text).toMatch(/is_ascii_lowercase\(\)/)
    // 前端正则：首字符非数字且仅 [a-z0-9_] —— 允许 `_` 开头（后端只拒数字开头）。
    expect('sys_user').toMatch(IDENTIFIER_PATTERN)
    expect('_user').toMatch(IDENTIFIER_PATTERN)
    expect('_').toMatch(IDENTIFIER_PATTERN)
    expect('9user').not.toMatch(IDENTIFIER_PATTERN)
    expect('User').not.toMatch(IDENTIFIER_PATTERN)
    expect('a-b').not.toMatch(IDENTIFIER_PATTERN)
  })

  it('L2：表单页绑定真实 prop + :rules + validateForm，不再写死本地白名单', () => {
    const page = readFileSync(PAGE, 'utf-8')
    expect(page, '未引入单一事实源').toContain('buildDataRuleRules')
    expect(page, '未绑定 form ref').toContain('ref="formRef"')
    expect(page, '未绑定 :rules').toContain(':rules="rules"')
    expect(page, '提交前未 validateForm').toContain('validateForm(formRef.value)')
    // 五个可校验字段都必须有 prop（roleIds/status 非校验字段）。
    for (const prop of ['ruleName', 'tableName', 'fieldName', 'op', 'valueType', 'ruleValue']) {
      expect(page, `${prop} 缺少 prop`).toContain(`prop="${prop}"`)
    }
    expect(page, '仍写死本地 op 白名单').not.toMatch(/const\s+ops\s*=\s*\[/)
    expect(page, '仍写死本地 valueTypes 白名单').not.toMatch(/const\s+valueTypes\s*=\s*\[/)
  })

  it('L3：规则值必填判据与可见性同源（仅 fixed）', () => {
    expect(ruleValueRequired('fixed')).toBe(true)
    expect(ruleValueRequired('current_user')).toBe(false)
    expect(ruleValueRequired('current_dept_children')).toBe(false)
    const page = readFileSync(PAGE, 'utf-8')
    expect(page, '输入框可见性未用单一判据').toContain('v-if="ruleValueRequired(form.valueType)"')
    expect(page, '仍只认 fixed 显示规则值框').not.toContain('v-if="form.valueType === \'fixed\'"')
    // b235 L3b：提交时规则值必须与可见性同源——非必填态不得把隐藏的旧值写回库。
    expect(page, '提交规则值未走 ruleValueRequired 判据（隐藏旧值会落库）').toMatch(
      /ruleValue:\s*ruleValueRequired\(form\.valueType\)/
    )
    expect(page, '提交仍裸发 form.ruleValue（隐藏旧值残留）').not.toMatch(
      /ruleValue:\s*form\.ruleValue\s*\|\|\s*undefined/
    )
  })

  it('L4：规则对象里 ruleValue 条件必填 validator 与判据同源', () => {
    const fixedRules = buildDataRuleRules(
      (k) => k,
      () => ({ op: 'in', valueType: 'fixed' })
    )
    const valueRule = (
      fixedRules.ruleValue as unknown as Array<{ validator?: (r: unknown, v: string, cb: (e?: Error) => void) => void }>
    )[1]
    expect(valueRule.validator, 'ruleValue 缺少条件必填 validator').toBeTypeOf('function')
    let err: Error | undefined
    valueRule.validator!({}, '', (e) => {
      err = e
    })
    expect(err, 'fixed 空值必须报错').toBeInstanceOf(Error)
    err = undefined
    valueRule.validator!({}, 'a,b', (e) => {
      err = e
    })
    expect(err, 'fixed 且填了值必须放行').toBeUndefined()

    const childrenRules = buildDataRuleRules(
      (k) => k,
      () => ({ op: 'in', valueType: 'current_dept_children' })
    )
    const childrenValueRule = (
      childrenRules.ruleValue as unknown as Array<{
        validator?: (r: unknown, v: string, cb: (e?: Error) => void) => void
      }>
    )[1]
    let childrenErr: Error | undefined
    childrenValueRule.validator!({}, '', (e) => {
      childrenErr = e
    })
    expect(childrenErr, 'current_dept_children + in 不要求手填规则值').toBeUndefined()
  })

  it('L5：ruleName 纯空白拒绝、Unicode 字符按码点计数（与后端 chars().count() 同尺）', () => {
    const rules = buildDataRuleRules(
      (k) => k,
      () => ({ op: 'eq', valueType: 'fixed' })
    )
    const run = (rule: { validator?: (r: unknown, v: string, cb: (e?: Error) => void) => void }, value: string) => {
      let err: Error | undefined
      rule.validator!({}, value, (e) => {
        err = e
      })
      return err
    }
    const nameRules = rules.ruleName as unknown as Array<{
      required?: boolean
      validator?: (r: unknown, v: string, cb: (e?: Error) => void) => void
    }>
    expect(nameRules[0].required).toBe(true)
    expect(run(nameRules[1], '   ')?.message, '纯空白规则名必须前端拦截').toBe('dataRule.validation.nameRequired')
    expect(run(nameRules[1], '😀'.repeat(RULE_NAME_MAX))).toBeUndefined()
    expect(run(nameRules[1], '😀'.repeat(RULE_NAME_MAX + 1))?.message).toBe('dataRule.validation.nameMax')

    const valueRules = rules.ruleValue as unknown as Array<{
      validator?: (r: unknown, v: string, cb: (e?: Error) => void) => void
    }>
    expect(run(valueRules[0], '😀'.repeat(RULE_VALUE_MAX))).toBeUndefined()
    expect(run(valueRules[0], '😀'.repeat(RULE_VALUE_MAX + 1))?.message).toBe('dataRule.validation.valueMax')
  })

  it('L6：like 操作符要求 fixed 值类型（与后端 like_requires_fixed 同源）', () => {
    const axumText = readFileSync(AXUM_SRC, 'utf-8')
    expect(axumText, '后端 like_requires_fixed 判据丢失').toMatch(
      /dto\.op\s*==\s*"like"\s*&&\s*dto\.value_type\s*!=\s*"fixed"/
    )
    const makeRules = (op: string, valueType: string) =>
      buildDataRuleRules(
        (k) => k,
        () => ({ op, valueType })
      )
    const runValueType = (rules: ReturnType<typeof makeRules>, value: string) => {
      const rule = (
        rules.valueType as unknown as Array<{ validator: (r: unknown, v: string, cb: (e?: Error) => void) => void }>
      )[0]
      let err: Error | undefined
      rule.validator({}, value, (e) => {
        err = e
      })
      return err
    }
    const bad = makeRules('like', 'current_user')
    expect(runValueType(bad, 'current_user')?.message).toBe('dataRule.validation.likeRequiresFixed')
    const good = makeRules('like', 'fixed')
    expect(runValueType(good, 'fixed')).toBeUndefined()
    const eq = makeRules('eq', 'current_user')
    expect(runValueType(eq, 'current_user')).toBeUndefined()
  })

  it('L7：current_dept_children 只允许 in，in 只允许 fixed/current_dept_children（与后端同源）', () => {
    const axumText = readFileSync(AXUM_SRC, 'utf-8')
    expect(axumText, '后端 dept_children_requires_in 判据丢失').toMatch(
      /dto\.value_type\s*==\s*"current_dept_children"\s*&&\s*dto\.op\s*!=\s*"in"/
    )
    expect(axumText, '后端 in_requires_fixed_or_dept_children 判据丢失').toMatch(
      /dto\.op\s*==\s*"in"\s*&&\s*!matches!\(\s*dto\.value_type\.as_str\(\),\s*"fixed"\s*\|\s*"current_dept_children"\s*\)/
    )
    const runValueType = (op: string, valueType: string, value: string) => {
      const rules = buildDataRuleRules(
        (k) => k,
        () => ({ op, valueType })
      )
      const rule = (
        rules.valueType as unknown as Array<{ validator: (r: unknown, v: string, cb: (e?: Error) => void) => void }>
      )[0]
      let err: Error | undefined
      rule.validator({}, value, (e) => {
        err = e
      })
      return err
    }
    expect(runValueType('eq', 'current_dept_children', 'current_dept_children')?.message).toBe(
      'dataRule.validation.deptChildrenRequiresIn'
    )
    expect(runValueType('in', 'current_dept_children', 'current_dept_children')).toBeUndefined()
    expect(runValueType('in', 'current_user', 'current_user')?.message).toBe(
      'dataRule.validation.inRequiresFixedOrDeptChildren'
    )
    expect(runValueType('in', 'fixed', 'fixed')).toBeUndefined()
    expect(runValueType('eq', 'current_user', 'current_user')).toBeUndefined()
  })
})
