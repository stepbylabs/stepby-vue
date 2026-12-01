/**
 * 静态守卫：前后端字段长度约束必须同源（b217 A1）。
 *
 * ## 立的案
 *
 * 后端 garde 是权威（user/dept/role/nick name 2..30、menu 2..50、roleKey 2..100、
 * password 5..20）；前端各表单 rules 的 min/max、模板 maxlength、i18n 文案里的数字
 * 曾各写一份——`userName` rule max=20 / 文案"2 和 20" / maxlength=30 三处矛盾，
 * `nickName` 等只 required，1 字放行被后端 400。本守卫把 `fieldLimits.ts` 钉到后端
 * garde 源码：任一侧改数字都被抓到，结构上不再能漂移。
 *
 * 三条腿（读不到 Rust 源码直接失败——"取不到"不得读成"没有约束"）：
 * - L1 每个 FIELD_LIMITS 项的 min/max 必须等于后端对应 pub 字段的 garde length；
 * - L2 后端字段 garde 值变化而前端未跟改 ⇒ L1 红（反向同理：前端改了后端没改也红）；
 * - L3 i18n 文案不得再写死长度数字（必须参数化 {min}/{max}）；
 * - L4 认证模块（登录/注册）的 username 规则必须引用 FIELD_LIMITS，不得再写死 max=20
 *   （b228：注册页 rule max=20 / maxlength=30 / 后端 garde 30 三方矛盾，登录页只 required）。
 * - L6 b275：passwordRule 四条密码规则必须全部从 FIELD_LIMITS.password 取 min/max，
 *   不得再写死 6/20；auth 两语言的 lengthRange 文案必须参数化 {min}/{max}（AJ-1）。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')
const AXUM_SRC = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'service')

/** 后端字段名 → 前端 FIELD_LIMITS 键（Rust snake_case → 前端 camelCase） */
const FIELD_MAP: Record<string, keyof typeof FIELD_LIMITS> = {
  user_name: 'userName',
  nick_name: 'nickName',
  dept_name: 'deptName',
  role_name: 'roleName',
  menu_name: 'menuName',
  role_key: 'roleKey',
  password: 'password',
  // b429：配置值进对账（后端 `ConfigAddDto` / `ConfigEditDto` 的 `max = 255`）。
  config_value: 'configValue'
}

/** 从 service 源码提取 `#[garde(length(min = X, max = Y))]\n pub field: T` 的第一个命中 */
function backendLimit(field: string): { min: number; max: number } | null {
  // 遍历所有 service 文件，收集该字段的所有 garde length（AddDto/EditDto 可能各一份）
  const files = readdirSync(AXUM_SRC).filter((f: string) => f.endsWith('.rs'))
  const found: { min: number; max: number }[] = []
  for (const file of files) {
    const text = readFileSync(resolve(AXUM_SRC, file), 'utf-8')
    // 抓整个 #[garde(...)] 属性体（允许一层嵌套括号，如 length(chars, max = 30)）。
    // b380 适配：属性内允许**多个并列 length 子句**（如 user_name/password 的
    // `length(chars, max = N), length(min = M)`——max 走 chars、min 走字节的混合语义），
    // 旧正则要求单子句内同时出现 min/max，多子句形态匹配失败 ⇒ 对账误报"无约束"。
    // 多个子句是 AND 语义，合并取 min 的最小值与 max 的最大值。
    const re = new RegExp('#\\[garde\\(\\s*((?:[^()]|\\([^()]*\\))*)\\)\\]\\s*\\n\\s*pub\\s+' + field + '\\s*:', 'g')
    for (const m of text.matchAll(re)) {
      const attrs = m[1]
      const mins = [...attrs.matchAll(/min\s*=\s*(\d+)/g)].map((x) => Number(x[1]))
      const maxs = [...attrs.matchAll(/max\s*=\s*(\d+)/g)].map((x) => Number(x[1]))
      if (!mins.length || !maxs.length) continue
      found.push({ min: Math.min(...mins), max: Math.max(...maxs) })
    }
  }
  if (!found.length) return null
  // 同一字段多个 DTO 的值必须一致；不一致时返回首个，交给调用方断言"后端自身也不一致"
  return found[0]
}

describe('前后端字段长度约束单一事实源（b217 A1）', () => {
  it('L1：每个前端常量必须等于后端 garde 权威值', () => {
    for (const [rustField, feKey] of Object.entries(FIELD_MAP)) {
      const backend = backendLimit(rustField)
      expect(backend, `后端找不到 ${rustField} 的 garde length（读不到源码不得读成"无约束"）`).not.toBeNull()
      expect(FIELD_LIMITS[feKey], `前端 ${feKey} 与后端 ${rustField}(${backend?.min}-${backend?.max}) 漂移`).toEqual({
        min: backend!.min,
        max: backend!.max
      })
    }
  })

  it('L3：i18n 长度文案必须参数化，不得写死数字', () => {
    for (const loc of ['zh-CN', 'en-US']) {
      const text = readFileSync(resolve(VUE_ROOT, 'src', 'i18n', 'locales', loc, 'system.ts'), 'utf-8')
      // userNameLength 必须含 {min}/{max} 占位符，不得再出现 "between 2 and 20" / "2 和 20"
      const line = text.split('\n').find((l) => l.includes('userNameLength:')) || ''
      expect(line, `${loc} userNameLength 未参数化`).toMatch(/\{min\}.*\{max\}/)
      expect(line, `${loc} userNameLength 仍写死长度`).not.toMatch(/2\s*(和|and)\s*20/)
    }
  })

  it('L4 b228：认证模块 username 规则必须引用 fieldLimits，不得写死 max=20 或只 required', () => {
    for (const page of ['login.vue', 'register.vue']) {
      const text = readFileSync(resolve(VUE_ROOT, 'src', 'views', page), 'utf-8')
      expect(text, `${page} 未引入 FIELD_LIMITS 单一事实源`).toContain('FIELD_LIMITS')
      // username 规则块内不得再有写死的 max: 20（b228 注册页原形）
      expect(text, `${page} username 规则仍写死 max: 20`).not.toMatch(/\bmax:\s*20\b/)
      // username 规则块必须引用 FIELD_LIMITS.userName（至少出现一次）
      expect(text, `${page} username 规则未引用 FIELD_LIMITS.userName`).toContain('FIELD_LIMITS.userName')
    }
  })

  it('L5 b232：个人资料页 nickName 规则必须引用 FIELD_LIMITS，不得只 required', () => {
    const text = readFileSync(resolve(VUE_ROOT, 'src', 'views', 'system', 'user', 'profile', 'userInfo.vue'), 'utf-8')
    expect(text, 'userInfo.vue 未引入 FIELD_LIMITS 单一事实源').toContain('FIELD_LIMITS')
    expect(text, 'userInfo.vue nickName 规则未引用 FIELD_LIMITS.nickName').toContain('FIELD_LIMITS.nickName')
    // 同一校验契约的姊妹页 UserFormDialog 也必须仍引用（防止一处被回退而守卫只盯另一处）
    const dialog = readFileSync(resolve(VUE_ROOT, 'src', 'views', 'system', 'user', 'UserFormDialog.vue'), 'utf-8')
    expect(dialog, 'UserFormDialog.vue nickName 规则未引用 FIELD_LIMITS.nickName').toContain('FIELD_LIMITS.nickName')
  })

  it('L6 b275 AJ-1：passwordRule 四条规则取 FIELD_LIMITS.password，不得写死 6/20', () => {
    const text = readFileSync(resolve(VUE_ROOT, 'src', 'utils', 'passwordRule.ts'), 'utf-8')
    expect(text, 'passwordRule.ts 未引入 FIELD_LIMITS 单一事实源').toContain('FIELD_LIMITS')
    // 四条规则统一从 PWD_MIN/PWD_MAX（源自 FIELD_LIMITS.password）取值——
    // 用"min: <数字>" / "< 数字 ||" 的写死形态作反例，任何一条回退都能抓到。
    expect(text, 'passwordRule.ts 仍有写死的 min: 6').not.toMatch(/\bmin:\s*6\b/)
    expect(text, 'passwordRule.ts 仍有写死的 max: 20').not.toMatch(/\bmax:\s*20\b/)
    expect(text, 'pwdPromptValidator 仍写死长度 6/20').not.toMatch(/length\s*[<>]=?\s*6|length\s*[<>]=?\s*20/)
    // 至少存在对 FIELD_LIMITS.password 的引用（期望恰为 min/max 两处取值）
    expect(text.match(/FIELD_LIMITS\.password\.(min|max)/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('L6 b275 AJ-1：两语言 auth 文案参数化 {min}/{max}，不含写死 6/20', () => {
    for (const loc of ['zh-CN', 'en-US']) {
      const text = readFileSync(resolve(VUE_ROOT, 'src', 'i18n', 'locales', loc, 'auth.ts'), 'utf-8')
      for (const key of ['lengthRange:', 'newLengthRange:', 'userLengthRange:']) {
        const line = text.split('\n').find((l) => l.includes(key)) || ''
        expect(line, `${loc} ${key} 未参数化`).toMatch(/\{min\}.*\{max\}/)
        expect(line, `${loc} ${key} 仍写死长度数字`).not.toMatch(/\b6\b|\b20\b/)
      }
    }
  })

  /**
   * L7（b429）：**模板 `maxlength` 与 `FIELD_LIMITS` 同源**。
   *
   * 本条补的是 L1–L6 的共同盲区：它们只比"常量与后端 garde"，而**输入框自己的上限**
   * 是模板里另写的一个数字。改 `FIELD_LIMITS.userName.max` 时 el-form 规则会跟着变、
   * 模板 `maxlength="30"` 不会——于是规则允许 40 而输入框只让打 30，用户填不满且无任何提示。
   *
   * 实测反例（本条立项时的真实命中）：`views/system/role/index.vue:280` 的
   * `:maxlength="100"`，而 `FIELD_LIMITS.roleName.max = 30`、后端 `role_name` 也是 30
   * ⇒ 用户能把角色名打到 100 字，提交时被 el-form 规则拦下——输入框承诺了规则不允许的长度。
   *
   * 判据：页面里每个 `<el-form-item prop="x">` 元素体内出现的 `maxlength="N"` /
   * `:maxlength="N"`（**静态数字**），若 `x` 在 `FIELD_LIMITS` 中有条目，则 N 必须等于
   * 该条目的 `max`；写成绑定（`:maxlength="FIELD_LIMITS.x.max"`）自然合规。
   * 不在 `FIELD_LIMITS` 里的字段（remark 500、phone 11 等纯前端上限）不参与——
   * 那些没有跨仓契约，硬塞进来会造出"每轮必红"的噪声。
   */
  it('L7 b429：模板 maxlength 必须与 FIELD_LIMITS 同源（静态数字须等于 max）', () => {
    const views = resolve(VUE_ROOT, 'src')
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const fp = resolve(dir, e.name)
        if (e.isDirectory()) {
          if (e.name === 'node_modules' || e.name === '__snapshots__') continue
          walk(fp)
        } else if (e.name.endsWith('.vue')) {
          files.push(fp)
        }
      }
    }
    walk(views)

    const offences: string[] = []
    let checked = 0
    for (const fp of files) {
      const text = readFileSync(fp, 'utf-8')
      const rel = fp.slice(VUE_ROOT.length).replace(/\\/g, '/')
      for (const m of text.matchAll(/<el-form-item\b([^>]*)>/g)) {
        const prop = /prop="(\w+)"/.exec(m[1])?.[1]
        if (!prop || !(prop in FIELD_LIMITS)) continue
        const start = (m.index ?? 0) + m[0].length
        const close = text.indexOf('</el-form-item>', start)
        const body = text.slice(start, close < 0 ? start + 3000 : close)
        for (const ml of body.matchAll(/:?maxlength="(\d+)"/g)) {
          checked += 1
          const n = Number(ml[1])
          const want = (FIELD_LIMITS as Record<string, { max: number }>)[prop].max
          if (n !== want) {
            const line = text.slice(0, start + (ml.index ?? 0)).split('\n').length
            offences.push(`${rel}:${line} prop="${prop}" maxlength=${n}，FIELD_LIMITS.max=${want}`)
          }
        }
      }
    }
    // 体量下限：一条都没扫到 ⇒ 采集面塌陷（模板结构改名？），不得读成"没有漂移"
    expect(checked, '采集面塌陷：一个受约束字段的 maxlength 都没扫到').toBeGreaterThanOrEqual(3)
    expect(offences.length, `模板 maxlength 与 FIELD_LIMITS 漂移：\n${offences.join('\n')}`).toBe(0)
  })
})
