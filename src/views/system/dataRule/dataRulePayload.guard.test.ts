/**
 * 静态守卫：数据规则保存的 roleIds 载荷必须带**完整选择集**（b181）。
 *
 * ## 立的案
 *
 * `submitRule` 原用 `roleIds: form.roleIds.length > 0 ? form.roleIds : undefined`：
 * 编辑一条已绑角色的规则后取消全选（空集），载荷被折成 `undefined`（字段缺失）。
 * 后端 `data_rule_service.rs` 是 `if let Some(role_ids) = &dto.role_ids` —— None 直接
 * 跳过全量覆盖，旧绑定残留；用户以为已解绑、实际未解绑。
 *
 * "空集合"与"未提供"是两个不同事实：`Some([])` 会 delete_many 清空全部绑定（正确解绑），
 * `None` 是"这次不碰绑定"。用 `length > 0 ? x : undefined` 把两者压成一个值，
 * 正是本仓反复警告的标志位双语义在载荷层的变体。
 *
 * ## 判据
 *
 * 定位 `submitRule` 函数体 → 取 `roleIds:` 载荷表达式 → 三查：
 * ① 必须是 `form.roleIds`（完整选择集）；② 不得出现 `undefined`；③ 不得用 `length>0 ?` 折叠。
 * 另配合成双向（合规不误报、三种坏形状逐条点名、站点消失响亮失败）与差异法活性。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { functionBody, maskVueScript } from '@/utils/listPageSurface'

const DATA_RULE = resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue')

/** 纯函数：单份 submitRule 函数体的载荷违规清单（真实树与合成夹具共用） */
export function auditRoleIdsPayload(body: string | null): string[] {
  if (body === null) return ['找不到 submitRule 函数体（承诺站点消失，本轮不作数）']
  const m = body.match(/roleIds\s*:\s*([^,\n}]+)/)
  if (!m) return ['submitRule 载荷里找不到 roleIds 字段（承诺站点消失）']
  const expr = m[1].trim()
  const out: string[] = []
  if (expr !== 'form.roleIds') {
    out.push(`roleIds 载荷必须是完整选择集 form.roleIds，实际：${expr}`)
  }
  if (/\bundefined\b/.test(expr)) {
    out.push(`roleIds 载荷出现 undefined（把空集折叠成未提供）：${expr}`)
  }
  if (/\blength\s*>\s*0\s*\?/.test(expr)) {
    out.push(`roleIds 用 length>0 三元折叠空集（空选解绑会失效）：${expr}`)
  }
  return out
}

describe('数据规则 roleIds 载荷语义（b181）', () => {
  const raw = readFileSync(DATA_RULE, 'utf8')
  const masked = maskVueScript(raw)

  it('① 真实树：submitRule 的 roleIds 载荷必须是完整选择集', () => {
    const body = functionBody(masked, 'submitRule')
    expect(
      auditRoleIdsPayload(body),
      `dataRule::submitRule 载荷违规：\n${(auditRoleIdsPayload(body) || []).join('\n')}`
    ).toEqual([])
  })

  it('② 合成双向：合规不误报，三种坏形状逐条点名，站点消失响亮失败', () => {
    const sfc = (payload: string) =>
      `<script setup lang="ts">
async function submitRule() {
  await request({ url: '/system/dataRule', data: { roleIds: ${payload} } })
}
</script>`
    // 合规：完整选择集
    expect(auditRoleIdsPayload(functionBody(maskVueScript(sfc('form.roleIds')), 'submitRule'))).toEqual([])
    // 坏 ①：折叠成 undefined
    expect(
      auditRoleIdsPayload(
        functionBody(maskVueScript(sfc('form.roleIds.length > 0 ? form.roleIds : undefined')), 'submitRule')
      ).join()
    ).toContain('undefined')
    // 坏 ②：length 三元折叠（保留完整的 expr 才能同时命中 length 判据）
    const bad2 = auditRoleIdsPayload(
      functionBody(maskVueScript(sfc('form.roleIds.length > 0 ? form.roleIds : []')), 'submitRule')
    ).join()
    expect(bad2).toContain('length>0')
    // 坏 ③：换成别的表达式（张冠李戴）
    expect(auditRoleIdsPayload(functionBody(maskVueScript(sfc('otherRoleIds')), 'submitRule')).join()).toContain(
      'form.roleIds'
    )
    // 站点消失：响亮失败，不得读成合规
    expect(auditRoleIdsPayload(functionBody(maskVueScript(sfc('form.roleIds')), 'gone')).join()).toContain(
      '找不到 submitRule'
    )
  })

  it('③ 差异法活性：把真实载荷改坏必须被抓（判据不得恒绿）', () => {
    const broken = raw
      .split('roleIds: form.roleIds')
      .join('roleIds: form.roleIds.length > 0 ? form.roleIds : undefined')
    const body = functionBody(maskVueScript(broken), 'submitRule')
    const violations = auditRoleIdsPayload(body)
    expect(violations.join(), `改坏载荷后必须点名，实际：${violations.join()}`).toContain('undefined')
  })
})
