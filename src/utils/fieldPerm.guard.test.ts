/**
 * 静态守卫：字段级权限白名单必须与后端权威判据同源（b304）。
 *
 * 后端 `service/sys_role_field_perm_service.rs::FIELD_PERM_TABLES` 是权威
 * （table_key / field_key 均按白名单校验，未登记项拒绝写入）。前端
 * `utils/fieldPerm.ts::FIELD_PERM_TABLES` 是角色管理页授权矩阵的勾选来源——
 * 两端清单此前只有注释声称"一致"、无守锁：后端扩表前端不跟改 ⇒ 用户配了
 * 永远不生效的项；前端扩表后端不跟改 ⇒ 保存被 400 拒绝。
 *
 * 仿 `dataRuleRules.guard.test.ts` / `fieldLimits.guard.test.ts` 范式跨仓解析
 * 后端源码钉住（L1 集合相等；L2 读不到源码直接失败）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FIELD_PERM_TABLES } from '@/utils/fieldPerm'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')
const AXUM_SRC = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'service', 'sys_role_field_perm_service.rs')

describe('字段级权限白名单跨仓守卫（b304）', () => {
  it('L1：前端表/字段清单必须逐项等于后端 FIELD_PERM_TABLES', () => {
    const text = readFileSync(AXUM_SRC, 'utf-8')
    // 定位声明段（单行 const 声明到 `];` 为止）——外层 &[ ... ] 内嵌内层 &["…"]，
    // 一个全局正则圈不准两层方括号，先切出声明子串再逐表提取
    const declIdx = text.indexOf('FIELD_PERM_TABLES')
    expect(declIdx, '后端 FIELD_PERM_TABLES 缺失（读不到不得读成无约束）').toBeGreaterThan(-1)
    const endIdx = text.indexOf('];', declIdx)
    expect(endIdx, '后端 FIELD_PERM_TABLES 声明不完整').toBeGreaterThan(-1)
    const scope = text.slice(declIdx, endIdx + 2)
    // 逐表提取：("sys_user", &["phonenumber", "email"]) → { sys_user: [phonenumber, email] }
    const backend: Record<string, string[]> = {}
    for (const t of scope.matchAll(/\("([^"]+)",\s*&\[([^\]]*)\]/g)) {
      backend[t[1]] = [...t[2].matchAll(/"([^"]+)"/g)].map((x) => x[1])
    }
    expect(
      Object.keys(backend).length,
      '声明段提取到 0 张表 = 提取正则失配（守卫自身缺陷，不得读成后端为空）'
    ).toBeGreaterThan(0)
    const feTables = Object.keys(FIELD_PERM_TABLES).sort()
    expect(feTables).toEqual(Object.keys(backend).sort())
    for (const table of feTables) {
      expect(FIELD_PERM_TABLES[table].map((f) => f.fieldKey).sort(), `表 ${table} 的字段清单与后端漂移`).toEqual(
        [...backend[table]].sort()
      )
    }
  })
})
