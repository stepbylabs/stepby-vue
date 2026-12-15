/**
 * 菜单 `query` 字段解析（单源）——菜单管理里配置的 query 是一个 JSON **对象**字符串，
 * 消费方有三处渲染分支：SidebarItem（侧边栏 app-link）、TopNav（联动菜单跳转）、
 * HeaderSearch（全局搜索跳转）。
 *
 * 历史：三处各自 `JSON.parse` + try/catch（早期 P1 修复只挡了"非法 JSON 抛错导致
 * 渲染崩溃/跳转中断"这一半）；b304 横查坐实另一半同族缺陷——**合法 JSON 但不是
 * plain object** 的形状照样穿透：
 * - `"5"`（数字）、`'"abc"'`（字符串）→ vue-router 把标量当可枚举对象序列化，
 *   产出 `?0=5` / `?0=a&1=b&2=c` 形态的垃圾参数；
 * - `"null"` → 行为等同没传，静默漂移；
 * - `"[1,2]"` → 下标键垃圾串。
 *
 * b304 判据（两层守卫，任一不过 = 整个 query 不可用）：
 * 1. **容器层**：解析成功且是 plain object（非 null、非数组、typeof object）；
 * 2. **值域层**：每个值必须是标量（string/number/boolean/null）或标量数组——
 *    嵌套对象/数组值会被 vue-router `String()` 化成 `[object Object]` 垃圾参数，
 *    与容器层穿透同族（同一渲染分支的下一层），一并挡掉（整体回落裸 push）。
 *
 * 返回类型即消费方契约 `LocationQueryRaw | undefined`（type-only import，零运行时依赖）；
 * 唯一一次类型放宽在守卫之后（运行时守卫保证 number/boolean 值经 vue-router
 * `String()` 化后语义正确，如 `{"page":1}` ⇒ `?page=1`），三处消费方零断言。
 *
 * 额外纵深（与 utils/queryUrl 同一组原型键纪律）：JSON.parse 会把 `"__proto__"`
 * 变成 own 数据属性，原样交给 vue-router 会污染查询对象/序列化出垃圾键；解析时
 * 跳过 `__proto__` / `prototype` / `constructor`，非有限数字（`1e999` ⇒ Infinity）
 * 与普通对象一样视为非法值整体拒绝。
 */
import type { LocationQueryRaw } from 'vue-router'
import { isQueryPrototypeKey } from '@/utils/queryUrl'

function isScalarQueryValue(v: unknown): boolean {
  if (v === null) return true
  if (typeof v === 'string' || typeof v === 'boolean') return true
  return typeof v === 'number' && Number.isFinite(v)
}

function isQueryValue(v: unknown): boolean {
  if (isScalarQueryValue(v)) return true
  if (Array.isArray(v)) return v.every(isScalarQueryValue)
  return false
}

export function parseMenuQuery(raw: string | undefined | null): LocationQueryRaw | undefined {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    // 容器层：必须 plain object（null/数组/标量一律拒绝）
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined
    }
    const obj = parsed as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(obj)) {
      if (isQueryPrototypeKey(key)) continue
      if (!isQueryValue(value)) return undefined
      out[key] = Array.isArray(value) ? [...value] : value
    }
    return out as LocationQueryRaw
  } catch {
    return undefined
  }
}
