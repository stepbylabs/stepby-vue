/**
 * 静态守卫：**租户状态开关的确认框文案必须与即将执行的目标状态一致**（b228 F2）。
 *
 * ## 立的案
 *
 * `el-switch` 的 `@change` 回调里，`v-model` 绑定的 `row.status` 已经是**翻转后的目标值**：
 * 后端 `common/tenant.rs` 契约 `TENANT_STATUS_NORMAL = "0"`（启用）、`TENANT_STATUS_DISABLED = "1"`
 * （停用）。旧代码 `row.status === '1' ? enableConfirm : disableConfirm` 判断用反了：管理员
 * 点"停用"（新值 '1'）时确认框却问"确认启用？启用后可登录"——文案与破坏性动作完全相反，
 * 是高危误导（确认框是用户最后一道确认关口）。
 *
 * 三条腿：
 * - L1 el-switch 的 active/inactive 值必须是 '0'/'1'（与后端契约对齐，防编码漂移）；
 * - L2 `handleStatusChange` 的确认框文案判据必须是 `=== '0' ? enableConfirm : disableConfirm`
 *   （新值 '0'=启用 → 启用文案；新值 '1'=停用 → 停用文案）；
 * - L3 提交给后端的 `next` 值判据必须与文案判据同向（都是 `=== '0' ? '0' : '1'`），
 *   杜绝"文案说启用、实际提交停用"的分裂。
 *
 * 任一侧被改坏即红；不依赖运行 DOM（纯静态源码对账），覆盖所有使用点。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')
const TENANT_INDEX = resolve(VUE_ROOT, 'src', 'views', 'system', 'tenant', 'index.vue')
const AXUM_TENANT_RS = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'common', 'tenant.rs')

describe('租户状态开关确认框口径（b228 F2）', () => {
  const text = readFileSync(TENANT_INDEX, 'utf-8')
  const rust = readFileSync(AXUM_TENANT_RS, 'utf-8')

  it('L1 后端契约常量未被改动（0=正常/启用，1=停用）', () => {
    expect(rust).toMatch(/TENANT_STATUS_NORMAL:\s*&str\s*=\s*"0"/)
    expect(rust).toMatch(/TENANT_STATUS_DISABLED:\s*&str\s*=\s*"1"/)
  })

  it('L2 el-switch active/inactive 值必须是 0/1', () => {
    expect(text).toMatch(/active-value="0"/)
    expect(text).toMatch(/inactive-value="1"/)
  })

  it(`L3 确认框文案判据必须与目标状态同向（'0'→启用，'1'→停用）`, () => {
    // 取 handleStatusChange 函数体，避免全文件匹配误判
    const start = text.indexOf('async function handleStatusChange')
    expect(start, 'handleStatusChange 必须存在').toBeGreaterThan(-1)
    const body = text.slice(start, start + 1400)
    expect(body, "不得再用反判据 row.status === '1' ? enable : disable").not.toMatch(
      /status\s*===\s*'1'\s*\?\s*t\('tenant\.enableConfirm'/
    )
    expect(body, '确认框判据必须是 === 0 ? enableConfirm : disableConfirm').toMatch(
      /status\s*===\s*'0'\s*\?\s*t\('tenant\.enableConfirm'[^)]*\)\s*:\s*t\('tenant\.disableConfirm'/
    )
  })

  it(`L4 提交值 next 判据与文案同向（'0'→'0' 启用，否则 '1' 停用）`, () => {
    const start = text.indexOf('async function handleStatusChange')
    const body = text.slice(start, start + 1400)
    expect(body, "next 必须是 status === '0' ? '0' : '1'（与确认文案同向）").toMatch(
      /const\s+next\s*=\s*row\.status\s*===\s*'0'\s*\?\s*'0'\s*:\s*'1'/
    )
  })
})
