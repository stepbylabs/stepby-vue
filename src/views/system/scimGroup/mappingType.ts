/**
 * SCIM 组「映射类型 ↔ 绑定目标」联动（b331）。
 *
 * # 立的案
 *
 * 编辑抽屉里 role / dept 两个 `v-if/v-else` 分支共用同一个 `v-model="bindingTargetIds"`。
 * 同一整数在角色域与部门域指向**不同实体**（ID 5 可能是角色 5，也可能是部门 5），
 * 因此切换映射类型时若不同步清空目标 ID，就会出现：
 *   选了角色 5 → 切到 dept（ID 仍是 [5]，界面显示部门 5，看似正常）→ 保存
 *   ⇒ 后端按 `effective_type='dept'` 校验：部门 5 不存在则报误导性错误；
 *     部门 5 恰好存在则**静默绑定到错误部门**，经 grant_member_targets
 *     落成全组成员的错误授权（写侧事故，非显示错位）。
 *
 * 旧实现用 `writeReactiveField` 只做「宽联合写回越界丢弃」，它管的是**单字段值域**，
 * 不管**跨字段联动清理**——这正是本项要补的那一维。
 *
 * # 判据
 *
 * - 值域外的值（如 `admin`）一律丢弃，与 `writeReactiveField` 既有语义一致；
 * - 值相同（重复点击当前档位）不清空——幂等，不制造无谓的脏状态；
 * - 值真的切换才清空 `bindingTargetIds`，且原地赋新数组（不 mutate 传入的旧引用，
 *   与 openEdit 里 `[...detail.bindingTargetIds]` 的复制口径一致）。
 */
export type ScimMappingType = 'role' | 'dept'

export interface ScimMappingForm {
  mappingType: ScimMappingType
  bindingTargetIds: number[]
}

function isMappingType(value: unknown): value is ScimMappingType {
  return value === 'role' || value === 'dept'
}

/**
 * 把 EP radio-group 写回的映射类型落到表单，切换时清空绑定目标。
 *
 * @returns 是否真的发生了切换（供调用方在需要时提示；当前 UI 静默，故仅返回供测试断言）
 */
export function applyMappingType(form: ScimMappingForm, value: unknown): boolean {
  if (!isMappingType(value)) {
    if (import.meta.env.DEV) {
      console.warn('[scimGroup] 丢弃值域外的映射类型写回', { value, accepted: form.mappingType })
    }
    return false
  }
  if (value === form.mappingType) return false
  form.mappingType = value
  form.bindingTargetIds = []
  return true
}
