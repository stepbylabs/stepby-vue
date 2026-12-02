/**
 * 静态守卫：入口页（登录 / 注册）的验证码开关**必须是三态 + 严格判**（b449）。
 *
 * ## 立的案
 *
 * b448 修了 `login.vue`：`captchaEnabled` 初值写死 `true`，真实值要等 `/captchaImage`
 * 返回 ⇒ 后端关闭验证码时，验证码输入框与图片位**先渲染再撤回**（用户原话
 * "密码框下面有个东西闪一下就消失"）。
 *
 * b449 做同类横向检索时发现 `register.vue` **是同一份代码的副本、缺陷一模一样**，
 * 只是当前"未开放注册"被外层挡住，测试面测不出——配置一改（管理员开放注册）就复现。
 * 这正是"修一处不是修一类"的典型漏网：**只修用户看到的那一页**。
 *
 * ## 判据
 *
 * 对每个入口页断言四件事：
 * 1. `captchaEnabled` 的类型允许 `null`（`ref<boolean | null>`），不得是裸 `ref<boolean>`；
 * 2. 初值必须是 `null`（不是 `true` / `false`）；
 * 3. 模板 `v-if` 必须严格判 `=== true`（`null` 才不渲染）；
 * 4. 至少存在一处 `=== true` 语义的读取（防止只改声明、读取处仍按真值）。
 *
 * ## 为什么必须是"逐页枚举 + 采集面自检"
 *
 * 入口页是**新增就会漏**的面（将来加 OAuth 登录页、SMS 登录页）。本判据用显式清单 +
 * 存在性断言：清单里的文件不存在 ⇒ 红（防止重命名后静默跳过），
 * 且断言清单至少 2 项（防止被清空后恒绿）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 带验证码开关的入口页清单（新增此类页面请登记） */
const ENTRY_PAGES = ['views/login.vue', 'views/register.vue'].map((p) => resolve(SRC, p))

describe('入口页验证码开关必须是三态（b449）', () => {
  it('采集面自检：清单非空且文件都存在', () => {
    expect(ENTRY_PAGES.length, '清单被清空 ⇒ 判据会恒绿').toBeGreaterThanOrEqual(2)
    for (const f of ENTRY_PAGES) {
      expect(() => readFileSync(f, 'utf8'), `入口页不存在（改名后判据静默跳过）：${f}`).not.toThrow()
    }
  })

  it('每个入口页的 captchaEnabled 都是三态且初值为 null', () => {
    for (const f of ENTRY_PAGES) {
      const src = readFileSync(f, 'utf8')
      const name = f.split(/[\\/]/).pop()
      // 声明必须是 `ref<boolean | null>(null)`
      const decl = src.match(/const captchaEnabled = ref<([^>]+)>\(([^)]*)\)/)
      expect(decl, `${name}: 找不到 captchaEnabled 声明`).toBeTruthy()
      expect(decl![1].replace(/\s/g, ''), `${name}: 类型必须是 boolean | null（当前 ${decl![1]}）`).toBe('boolean|null')
      expect(decl![2].trim(), `${name}: 初值必须是 null（写死 true 会导致渲染后撤回）`).toBe('null')
    }
  })

  it('模板 v-if 必须严格判 === true（null 才不渲染）', () => {
    for (const f of ENTRY_PAGES) {
      const src = readFileSync(f, 'utf8')
      const name = f.split(/[\\/]/).pop()
      // 验证码表单项的 v-if 必须带 === true
      const m = src.match(/<el-form-item prop="code" v-if="([^"]+)"/)
      expect(m, `${name}: 找不到验证码表单项的 v-if`).toBeTruthy()
      expect(m![1], `${name}: v-if 必须严格判 === true（当前 "${m![1]}"，null 会被当真值渲染）`).toContain('=== true')
    }
  })

  it('读取处不得留裸真值判断（null 会被当真值）', () => {
    const offenders = []
    for (const f of ENTRY_PAGES) {
      const src = readFileSync(f, 'utf8')
      const name = f.split(/[\\/]/).pop()
      // 匹配 `if (captchaEnabled.value)` / `captchaEnabled.value ?` / `&& captchaEnabled.value`
      const bare = [
        ...src.matchAll(/if \(captchaEnabled\.value\)/g),
        ...src.matchAll(/captchaEnabled\.value \?/g),
        ...src.matchAll(/&& captchaEnabled\.value(?!\s*===)/g)
      ]
      if (bare.length) offenders.push(`${name}: ${bare.length} 处裸真值判断`)
    }
    expect(offenders, `三态值不得用真值判断（null 会被当成"开启"）：\n${offenders.join('\n')}`).toEqual([])
  })

  it('反向控制组：把初值改回 true 必须能被判据识别', () => {
    // 用合成源码验证判据逻辑本身有效（不是恒绿）
    const synthetic = 'const captchaEnabled = ref<boolean>(true)'
    const decl = synthetic.match(/const captchaEnabled = ref<([^>]+)>\(([^)]*)\)/)
    expect(decl![2].trim()).not.toBe('null')
    expect(decl![1].replace(/\s/g, '')).not.toBe('boolean|null')
  })
})
