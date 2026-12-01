/**
 * 表单字段长度约束的**单一事实源**（b217 A1）。
 *
 * 每个值对齐后端 garde `#[garde(length(min = …, max = …))]`：
 * - `user_name` / `nick_name` / `dept_name` / `role_name`：`2..30`
 * - `menu_name`：`2..50`
 * - `role_key`：`2..100`
 * - `password`：`5..20`
 *
 * 为什么集中在这里：此前各表单 rules 的 min/max、模板 `maxlength`、i18n 文案里的数字
 * 各写一份——实测 `userName` rule max=20 / 文案"2 和 20" / 模板 maxlength=30 三处自相矛盾，
 * 而后端是 2..30；`nickName` 等只 required，1 字输入前端放行、后端 400。三处口径漂移
 * 都源于"没有单一事实源"。本模块由 `fieldLimits.guard.test.ts` 跨仓解析后端 garde 源码
 * 钉住：任一侧改数字，守卫立刻红，结构上不再能漂移。
 *
 * 注意：这里只放**前后端共享**的字段约束；纯前端字段（如备注 500）仍就近写在表单里。
 */
export interface FieldLimit {
  min: number
  max: number
}

export const FIELD_LIMITS = {
  userName: { min: 2, max: 30 },
  nickName: { min: 2, max: 30 },
  deptName: { min: 2, max: 30 },
  roleName: { min: 2, max: 30 },
  menuName: { min: 2, max: 50 },
  roleKey: { min: 2, max: 100 },
  password: { min: 5, max: 20 },
  // b429：`sys_config.config_value` 是 `varchar(255)`，后端 garde 已补 `max = 255`。
  // 此前前端 `maxlength` 写死 500（照抄 RuoYi 的 `varchar(500)`）⇒ 三处口径互不一致
  // （前端 500 / schema 255 / 后端无约束），用户能输入 300 字并得到 200——SQLite 上
  // 碰巧成功、严格方言上 500。现在三处都是 255。
  configValue: { min: 0, max: 255 }
} as const satisfies Record<string, FieldLimit>

export type LimitedField = keyof typeof FIELD_LIMITS
