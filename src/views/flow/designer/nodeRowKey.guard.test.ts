/**
 * 静态守卫：设计器 v-for 的 key 不得用「可就地编辑的业务字段」（b477）。
 *
 * ## 立的案
 *
 * 节点行的 key 曾是 `:key="n.id"`，而 `n.id` 通过 `@update:model-value="onNodeIdChange"` 就地可改：
 * 用户改 id 时每敲一个字符 key 就变一次 ⇒ Vue 销毁并重建整张 el-card，输入框 DOM 被替换，
 * **焦点丢失**（每敲一个字都要重新点一次输入框）；把两个节点改成同一 id（或都清空）时出现
 * 重复 key，两卡按 key 复用补丁，审批人/多签模式/阈值显示到错误行上。
 *
 * 边早在 b273 就用 `uiKey` 修过同族缺陷，节点行漏改。
 *
 * ## 判据
 *
 * ① 节点 v-for 必须绑 `n.uiKey`，不得绑 `n.id`；
 * ② 边的 v-for 仍绑 `e.uiKey`（回归，防顺手改坏）；
 * ③ 存在稳定发号器（`nextUiKey`），且节点创建点确实调用它；
 * ④ 合成双向：坏形状必须被判出、合规形状必须放行。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const DESIGNER = resolve(HERE, 'index.vue')

/** 取出节点 el-card 那一行的 v-for key 表达式（取不到返回 null，响亮失败） */
export function nodeCardKey(src: string): string | null {
  const m = src.match(/v-for="\(n, i\) in formNodes"\s+:key="([^"]+)"/)
  return m ? m[1] : null
}

/** 取出边的 el-card 那一行的 v-for key 表达式 */
export function edgeCardKey(src: string): string | null {
  const m = src.match(/v-for="\(e, i\) in formEdges"\s+:key="([^"]+)"/)
  return m ? m[1] : null
}

describe('设计器节点/边 v-for key 稳定性（b477）', () => {
  const src = readFileSync(DESIGNER, 'utf8')

  it('真实树：节点与边都绑 UI 稳定 key，不绑可编辑业务字段', () => {
    expect(nodeCardKey(src), '找不到节点 el-card 的 v-for（承诺源消失）').not.toBeNull()
    expect(nodeCardKey(src)).toBe('n.uiKey')
    expect(edgeCardKey(src), '找不到边 el-card 的 v-for（承诺源消失）').not.toBeNull()
    expect(edgeCardKey(src)).toBe('e.uiKey')

    // 发号器存在，且节点的每个创建点都经 nodeRow / nextUiKey 发号
    expect(src).toContain('function nextUiKey(')
    expect(src.match(/uiKey:\s*nextUiKey\(\)/g)?.length ?? 0, '至少一处创建点用 nextUiKey 发号').toBeGreaterThan(0)
    expect(src, '节点骨架必须经 nodeRow 分配 uiKey').toContain('function nodeRow(')
  })

  it('合成双向：坏 key 必须被判出，合规放行', () => {
    // 反控：节点 key 用业务 id
    const bad = `<el-card v-for="(n, i) in formNodes" :key="n.id" shadow="never">`
    expect(nodeCardKey(bad)).toBe('n.id')
    // 正控：用 uiKey
    const good = `<el-card v-for="(n, i) in formNodes" :key="n.uiKey" shadow="never">`
    expect(nodeCardKey(good)).toBe('n.uiKey')
    // 源消失 fail-closed
    expect(nodeCardKey('<div v-for="x in y" :key="x.id" />')).toBeNull()
  })
})
