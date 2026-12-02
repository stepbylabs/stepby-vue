import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * b447：yn 语义字段（`'0'`/`'1'`）不得用 `sys_yes_no`（`'Y'`/`'N'`）字典渲染。
 *
 * ## 立的案
 *
 * 站内有**两套**布尔字典，值域不同、用途不同：
 *
 * | 字典 | 值域 | 用于 |
 * | --- | --- | --- |
 * | `sys_normal_disable` | `'0'` / `'1'` | yn 状态（正常/停用），后端 `ensure_yn_status` 只放行这两档 |
 * | `sys_yes_no` | `'Y'` / `'N'` | 是/否标记（如 `sys_config.config_type`：`Y`=内置 `N`=非内置） |
 *
 * `sys_oauth_client.consent_required` 与 `sys_oauth_provider.auto_create_user`
 * 都是 **`'0'`/`'1'`**（实体注释逐字写明，服务层 `ensure_yn_status` 强制），
 * 前端却用 `sys_yes_no` 渲染。后果是**两条静默故障叠加**：
 *
 * 1. **列表显示裸码**：字典里没有 `'0'`/`'1'` 这两档 ⇒ `DictTag` 的 `showValue`
 *    回落成原值。真机 `sys_oauth_provider.auto_create_user` 4 行全是 `'1'`
 *    ⇒ 「自动创建账号」整列显示 `1`。
 * 2. **编辑回填被丢弃**：回填走 `writeRefField(form, key, isYesNo)`，
 *    `isYesNo` 只接受 `'Y'`/`'N'` ⇒ `'0'`/`'1'` 被判值域外而**静默丢弃**
 *    （`utils/epModel.ts:72-80`，仅 DEV `console.warn`）⇒ 开关恒空，
 *    管理员看不到当前值，一提交还可能把有效配置覆盖掉。
 *
 * 「默认值写的是 `'1'`/`'0'`」正是自证：表单默认值与会话提交值都按 0/1 走，
 * 唯独字典与值域守卫抄了 Y/N——**同一字段两套判据**。
 *
 * ## 判据怎么守
 *
 * 不逐个点名页面（新页面不会进名单），改扫**字段名**：任何 `:value` / `v-model`
 * 绑到 yn 语义字段的 `dict-tag`/`el-radio`，若 options 是 `sys_yes_no` 即为红。
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(HERE, '..')

function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

function collectVue(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = resolve(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__snapshots__') continue
      collectVue(fp, out)
    } else if (e.name.endsWith('.vue') && !e.name.includes('.test.')) {
      out.push(fp)
    }
  }
  return out
}

/**
 * 后端确证为 `'0'`/`'1'` 的字段名（实体注释 + 服务层 `ensure_yn_status` 双证）。
 * 新增同类字段时补进这里——判据会自动覆盖它在全站的所有渲染点。
 */
const YN01_FIELDS = ['consentRequired', 'autoCreateUser']

describe('b447 yn 语义字段不得用 sys_yes_no 渲染', () => {
  it('没有页面把 0/1 字段交给 Y/N 字典', () => {
    const files = collectVue(SRC)
    expect(files.length, '采集面异常：扫到的 .vue 太少，目录可能不对').toBeGreaterThan(100)

    const offenders: string[] = []
    for (const fp of files) {
      const code = stripComments(readFileSync(fp, 'utf-8'))
      const rel = fp
        .slice(SRC.length + 1)
        .split('\\')
        .join('/')
      for (const field of YN01_FIELDS) {
        // dict-tag / el-radio 的 options 是 sys_yes_no，而 value/model 绑到 yn 字段
        const reOptionsThenField = new RegExp(
          'sys_yes_no[\\s\\S]{0,200}?\\b' + field + '\\b|\\b' + field + '\\b[\\s\\S]{0,200}?sys_yes_no'
        )
        if (reOptionsThenField.test(code)) {
          offenders.push(`${rel}（${field} × sys_yes_no）`)
        }
      }
    }
    expect(
      offenders,
      '这些位置用 `sys_yes_no`（Y/N）渲染 `0/1` 字段 —— 列表会显示裸码，' +
        '编辑回填还会被 writeRefField 静默丢弃。应改用 `sys_normal_disable`（0/1 字典）'
    ).toEqual([])
  })

  it('反向控制组：真正是 Y/N 的字段仍必须用 sys_yes_no', () => {
    // `sys_config.config_type` 的值域是 Y/N（`entity/sys_config.rs:4` 注释），
    // 改成 0/1 字典反而是错的。这条防"全站统一"式误改。
    const code = stripComments(readFileSync(resolve(SRC, 'views/system/config/index.vue'), 'utf-8'))
    expect(code, 'config_type 是 Y/N 语义，必须继续用 sys_yes_no').toMatch(
      /<dict-tag[^>]*:options="sys_yes_no"[^>]*:value="[^"]*configType/
    )
  })

  it('两页 OAuth 表单的写回守卫必须按 0/1 而不是 Y/N', () => {
    for (const rel of ['views/system/oauth/client/index.vue', 'views/system/oauth/provider/index.vue']) {
      const code = readFileSync(resolve(SRC, rel), 'utf-8')
      expect(code, `${rel} 的写回守卫仍按 Y/N —— 回填会被静默丢弃`).not.toMatch(/v === 'Y' \|\| v === 'N'/)
      expect(code, `${rel} 缺少 0/1 写回守卫`).toMatch(/v === '0' \|\| v === '1'/)
    }
  })

  it('两页的 yesNo01 选项必须是 0/1，且文案取既有 i18n 键', () => {
    // `yesNo01` 是「0/1 值域 + 是/否文案」的本页专用选项（见各页注释里的三案取舍）。
    // 它容易被顺手"改回" sys_yes_no 的 Y/N —— 那正是本轮缺陷的形状，故钉住值域与文案来源。
    for (const rel of ['views/system/oauth/client/index.vue', 'views/system/oauth/provider/index.vue']) {
      const code = readFileSync(resolve(SRC, rel), 'utf-8')
      const at = code.indexOf('const yesNo01')
      expect(at, `${rel} 缺少 yesNo01`).toBeGreaterThan(0)
      const block = code.slice(at, at + 500)
      expect(block, `${rel} 的 yesNo01 值域必须是 0/1`).toMatch(/value:\s*'1'/)
      expect(block, `${rel} 的 yesNo01 值域必须是 0/1`).toMatch(/value:\s*'0'/)
      expect(block, `${rel} 的 yesNo01 不得回退到 Y/N`).not.toMatch(/value:\s*'Y'/)
      expect(block, `${rel} 的 yesNo01 必须复用 common.yes`).toContain("t('common.yes')")
      expect(block, `${rel} 的 yesNo01 必须复用 common.no`).toContain("t('common.no')")
    }
  })
})
