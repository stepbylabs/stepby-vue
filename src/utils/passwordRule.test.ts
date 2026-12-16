import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PwdCharSetRule, PwdFormRules, PwdLengthRule, PwdRequiredRule } from './passwordRule'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

// Mock @/i18n：passwordRule 内部 t() 直接取 i18n.global.t
const { t } = vi.hoisted(() => ({
  t: vi.fn((key: string) => `T:${key}`)
}))
vi.mock('@/i18n', () => ({
  default: { global: { t } }
}))

// Mock @/plugins/cache：pwdChrtype 模块级初值从 cache.session 读取
const { sessionGet, sessionSet } = vi.hoisted(() => ({
  sessionGet: vi.fn((): string | null => null),
  sessionSet: vi.fn()
}))
vi.mock('@/plugins/cache', () => ({
  default: { session: { get: sessionGet, set: sessionSet } }
}))

// 模块级 pwdChrType 状态跨用例共享，重置注册表后动态导入保证隔离
let mod: typeof import('./passwordRule')

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  sessionGet.mockReturnValue(null)
  mod = await import('./passwordRule')
})

describe('utils/passwordRule 密码强度规则', () => {
  describe('setPwdChrType', () => {
    it('写入模块级状态并同步到 sessionStorage', () => {
      mod.setPwdChrType('3')
      expect(mod.usePasswordRule().pwdChrType.value).toBe('3')
      expect(sessionSet).toHaveBeenCalledWith('pwdChrtype', '3')
    })

    it('空值回落为 0（任意字符）', () => {
      mod.setPwdChrType('')
      expect(mod.usePasswordRule().pwdChrType.value).toBe('0')
      expect(sessionSet).toHaveBeenCalledWith('pwdChrtype', '0')
    })

    it('模块初值来自 cache.session（pwdChrtype 已缓存时生效）', async () => {
      vi.resetModules()
      sessionGet.mockReturnValue('4')
      mod = await import('./passwordRule')
      expect(mod.usePasswordRule().pwdChrType.value).toBe('4')
    })
  })

  describe('pwdValidator（默认密码校验）', () => {
    it('包含必填、长度、字符集、复杂度四条规则，消息来自 i18n', () => {
      const rules = mod.usePasswordRule().pwdValidator.value
      expect(rules).toHaveLength(4)
      expect(rules[0]).toMatchObject({ required: true, message: 'T:passwordRule.required', trigger: 'blur' })
      expect(rules[1]).toMatchObject({
        min: FIELD_LIMITS.password.min,
        max: FIELD_LIMITS.password.max,
        message: 'T:passwordRule.lengthRange',
        trigger: 'blur'
      })
      expect(rules[2].message).toBe('T:passwordRule.illegalChars')
      // 后端 validate_password_complexity 要求同时包含字母与数字：前端同判据提前拦截
      expect(rules[3].message).toBe('T:passwordRule.lettersAndDigits')
      expect(rules[3].pattern.test('abcdef')).toBe(false)
      expect(rules[3].pattern.test('123456')).toBe(false)
      expect(rules[3].pattern.test('abc123')).toBe(true)
    })

    it('chrtype=1（纯数字）与后端强制字母+数字冲突 → 规避无解规则，回落 0 并交由复杂度把关', () => {
      mod.setPwdChrType('1')
      const rules = mod.usePasswordRule().pwdValidator.value
      // 不能同时要求"纯数字"与"必须含字母"：任何输入都会至少撞一条
      expect(rules[2].pattern.test('abc123')).toBe(true)
      expect(rules[2].pattern.test('abc123!')).toBe(true)
      expect(rules[2].pattern.test('abc<1')).toBe(false)
      expect(rules[2].message).toBe('T:passwordRule.illegalChars')
      expect(rules[3].pattern.test('123456')).toBe(false)
      expect(rules[3].pattern.test('abc123')).toBe(true)
    })

    it('chrtype=2（纯字母）与后端强制字母+数字冲突 → 规避无解规则，回落 0 并交由复杂度把关', () => {
      mod.setPwdChrType('2')
      const rules = mod.usePasswordRule().pwdValidator.value
      expect(rules[2].pattern.test('abc123')).toBe(true)
      expect(rules[2].pattern.test('abcABC')).toBe(true)
      expect(rules[2].message).toBe('T:passwordRule.illegalChars')
      expect(rules[3].pattern.test('abcABC')).toBe(false)
      expect(rules[3].pattern.test('abc123')).toBe(true)
    })

    it('chrtype=3 → 字母 + 数字同时包含', () => {
      mod.setPwdChrType('3')
      const rule = mod.usePasswordRule().pwdValidator.value[2]
      expect(rule.pattern.test('abc123')).toBe(true)
      expect(rule.pattern.test('abcdef')).toBe(false)
      expect(rule.pattern.test('123456')).toBe(false)
      expect(rule.pattern.test('abc12_')).toBe(false)
      expect(rule.message).toBe('T:passwordRule.lettersAndDigits')
    })

    it('chrtype=4 → 字母 + 数字 + 特殊字符同时包含', () => {
      mod.setPwdChrType('4')
      const rule = mod.usePasswordRule().pwdValidator.value[2]
      expect(rule.pattern.test('abc123@')).toBe(true)
      expect(rule.pattern.test('abc123')).toBe(false)
      expect(rule.pattern.test('abc@#')).toBe(false)
      expect(rule.pattern.test('123@#')).toBe(false)
      // 特殊字符白名单外的字符（如 <）不允许
      expect(rule.pattern.test('abc123<')).toBe(false)
      expect(rule.message).toBe('T:passwordRule.lettersDigitsSpecial')
    })

    it('未知 chrtype → 回落 0（任意字符但禁非法符号）', () => {
      mod.setPwdChrType('9')
      const rule = mod.usePasswordRule().pwdValidator.value[2]
      expect(rule.pattern.test('abc123!')).toBe(true)
      expect(rule.pattern.test('abc<1')).toBe(false)
      expect(rule.message).toBe('T:passwordRule.illegalChars')
    })
  })

  describe('pwdPromptValidator（prompt 弹窗校验函数）', () => {
    it(`空值或长度不在 ${FIELD_LIMITS.password.min}-${FIELD_LIMITS.password.max} → 长度提示`, () => {
      const fn = mod.usePasswordRule().pwdPromptValidator
      const min = FIELD_LIMITS.password.min
      const max = FIELD_LIMITS.password.max
      expect(fn('')).toBe('T:passwordRule.lengthRange')
      expect(fn('a'.repeat(min - 1))).toBe('T:passwordRule.lengthRange')
      expect(fn('a'.repeat(max + 1))).toBe('T:passwordRule.lengthRange')
    })

    it('包含非法字符（chrtype=0 规则）→ 非法字符提示', () => {
      const fn = mod.usePasswordRule().pwdPromptValidator
      expect(fn('abc123"x')).toBe('T:passwordRule.illegalChars')
      expect(fn('abc123|x')).toBe('T:passwordRule.illegalChars')
    })

    it('合法密码 → 返回 true（通过；EP 契约要求 boolean）', () => {
      const fn = mod.usePasswordRule().pwdPromptValidator
      expect(fn('abc123')).toBe(true)
    })

    it('b275 AJ-1：恰好 min 位的合法密码必须放行（后端 garde 5..20 接受；写死 6 会误拦）', () => {
      const fn = mod.usePasswordRule().pwdPromptValidator
      // 用 FIELD_LIMITS 推导而非写死：后端 min 调整为 7 时本用例自动跟随，
      // 若 passwordRule 仍写死 6 则 min-1/max 边界断言与这里同时红（可证伪）。
      const minPassword = 'a'.repeat(FIELD_LIMITS.password.min - 1) + '1'
      expect(fn(minPassword)).toBe(true)
    })

    it('始终执行后端复杂度下限（字母 + 数字），不随 pwdChrType 变化', () => {
      mod.setPwdChrType('1') // 即便全局策略是纯数字，后端仍会拒绝纯数字弱口令
      const fn = mod.usePasswordRule().pwdPromptValidator
      expect(fn('123456')).toBe('T:passwordRule.lettersAndDigits')
      expect(fn('abcdef')).toBe('T:passwordRule.lettersAndDigits')
      expect(fn('abc123')).toBe(true)
    })
  })

  describe('infoPwdValidator（个人中心密码校验）', () => {
    it('使用 new 前缀消息与当前 chrtype 的正则，并带后端复杂度下限', () => {
      mod.setPwdChrType('3')
      const rules = mod.usePasswordRule().infoPwdValidator.value
      expect(rules[0]).toMatchObject({ required: true, message: 'T:passwordRule.newRequired', trigger: 'blur' })
      expect(rules[1]).toMatchObject({
        min: FIELD_LIMITS.password.min,
        max: FIELD_LIMITS.password.max,
        message: 'T:passwordRule.newLengthRange',
        trigger: 'blur'
      })
      expect(rules[2].pattern.test('abc123')).toBe(true)
      expect(rules[2].pattern.test('abcdef')).toBe(false)
      expect(rules[3].pattern.test('abcdef')).toBe(false)
      expect(rules[3].pattern.test('abc123')).toBe(true)
    })
  })

  describe('registerPwdValidator（注册页密码校验）', () => {
    it('固定强制字母 + 数字，且允许后端接受的特殊字符（不随全局 pwdChrType 变化）', () => {
      mod.setPwdChrType('0')
      const rules = mod.usePasswordRule().registerPwdValidator.value
      expect(rules[0]).toMatchObject({ required: true, message: 'T:passwordRule.pleaseEnter', trigger: 'blur' })
      expect(rules[1]).toMatchObject({
        min: FIELD_LIMITS.password.min,
        max: FIELD_LIMITS.password.max,
        message: 'T:passwordRule.userLengthRange',
        trigger: 'blur'
      })
      // 纯数字/纯字母：字符集放行，但必须被复杂度规则拦下（与后端 validate_password_complexity 同判据）
      expect(rules[2].pattern.test('123456')).toBe(true)
      expect(rules[3].pattern.test('123456')).toBe(false)
      expect(rules[2].pattern.test('abcdef')).toBe(true)
      expect(rules[3].pattern.test('abcdef')).toBe(false)
      expect(rules[2].pattern.test('abc123')).toBe(true)
      // 后端接受 Stepby@2026 等含特殊字符的强密码，前端不得用 [a-zA-Z0-9]+ 误拦
      expect(rules[2].pattern.test('Stepby@2026')).toBe(true)
      expect(rules[3].pattern.test('Stepby@2026')).toBe(true)
      expect(rules[2].pattern.test('abc<123')).toBe(false)
    })
  })

  describe('类型层的位置契约（b151 #22）', () => {
    // 上面那些 `rule.pattern.test(...)` 在改造前**必须**靠 `as` 或 `!` 才写得出来：
    // 不写返回类型时，TS 把三条不同形状的字面量归一成"每个属性都可选"的单一对象类型，
    // 于是 `rules[0].pattern`、`rules[1].required` 都照常编译（实测）。元组之后方向反过来，
    // 下面这几条编译期断言把两个方向都钉住：键在**该出现的那一条**上一定是 RegExp，
    // 在**不该出现的那两条**上一定不存在。将来有人放开注解或给某条加多余键 ⇒ 本文件红在编译，
    // 而不是等到界面上少一条规则没人发现。
    it('第 3、4 条的 pattern 在类型上就是 RegExp（不是 RegExp | undefined）', () => {
      expect<PwdCharSetRule['pattern'] extends RegExp ? true : false>(true)
      const rules = mod.usePasswordRule().pwdValidator.value
      expect(rules[2].pattern).toBeInstanceOf(RegExp)
      expect(rules[3].pattern).toBeInstanceOf(RegExp)
    })

    it('第 1、2 条在类型上不存在 pattern ⇒ 读它会编译失败（归一化推断时代不会）', () => {
      expect<'pattern' extends keyof PwdRequiredRule ? true : false>(false)
      expect<'pattern' extends keyof PwdLengthRule ? true : false>(false)
      // 反向同理：长度规则上的 min/max 必须存在，必填规则上的 required 必须存在
      expect<'min' extends keyof PwdLengthRule ? true : false>(true)
      expect<'required' extends keyof PwdRequiredRule ? true : false>(true)
    })

    it('元组长度是 4（写成数组就丢了位置契约）', () => {
      expect<PwdFormRules['length']>(4)
    })
  })
})
