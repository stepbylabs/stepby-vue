/**
 * 静态守卫：**流程设计器"新增连线"弹窗的必填端点必须有真实校验**（b229）。
 *
 * ## 立的案
 *
 * `confirmAddEdge` 原为 `if (!from || !to) return`——必填留空时静默返回、弹窗不关、零反馈。
 * 模板里 `<el-form-item required>` 只是红色星号（Element Plus 中 `required` 属性仅渲染样式，
 * 不产生校验，必须有 `prop` + 所在 `<el-form :rules>`）；这套"假星号"让用户以为有校验保护，
 * 实际点了没反应。
 *
 * 三条腿（改坏任一条即红）：
 * - L1 新增边弹窗的 el-form 必须绑 `ref` + `:model` + `:rules`（真实校验三件套）；
 * - L2 起点/终点两个 form-item 必须用 `prop`（而非裸 `required` 星号）；
 * - L3 `confirmAddEdge` 必须 `await validateForm(...)`，不得退回静默 `if (!…) return`。
 *
 * 纯静态源码对账，覆盖所有使用点，不依赖运行 DOM。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')
const DESIGNER = resolve(VUE_ROOT, 'src', 'views', 'flow', 'designer', 'index.vue')

/**
 * 取 `function NAME(` 起的花括号配平函数体（容忍嵌套，止于函数结束）。
 * 与 Editor/uploadGuard.guard.test.ts 同款——**取代固定长度窗口**：
 * b380 实测固定 600 字符窗口被 b366 补的占闸注释挤爆（`await validateForm`
 * 恰好落在切片边缘被截断 ⇒ 判据被注释长度而非代码本身决定，注释再加长会再度误红）。
 */
function fnBody(src: string, name: string): string {
  const at = src.indexOf(`function ${name}(`)
  if (at < 0) return ''
  const open = src.indexOf('{', at)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return ''
}

describe('流程设计器新增连线必填校验（b229）', () => {
  const text = readFileSync(DESIGNER, 'utf-8')

  it('L1 新增边 el-form 绑了 ref/model/rules 三件套', () => {
    const form = text.match(/<el-form ref="addEdgeFormRef"[^>]*>/)?.[0] ?? ''
    expect(form, '新增边表单必须绑 ref').toContain('ref="addEdgeFormRef"')
    expect(form, '新增边表单必须有 :model').toContain(':model="newEdgeForm"')
    expect(form, '新增边表单必须有 :rules').toContain(':rules="addEdgeRules"')
  })

  it('L2 起点/终点 form-item 用 prop 而非裸 required 星号', () => {
    const edgeForm = text.slice(text.indexOf('addEdgeFormRef'), text.indexOf('addEdgeFormRef') + 900)
    expect(edgeForm, '起点必须用 prop="from"').toMatch(/<el-form-item[^>]*prop="from"/)
    expect(edgeForm, '终点必须用 prop="to"').toMatch(/<el-form-item[^>]*prop="to"/)
    expect(edgeForm, '不得再有裸 required 星号').not.toMatch(/<el-form-item[^>]*\brequired\b/)
  })

  it('L3 confirmAddEdge 走 validateForm，不再静默 return', () => {
    const body = fnBody(text, 'confirmAddEdge')
    expect(body, 'confirmAddEdge 必须存在（函数体切片为空 = 锚点消失）').not.toBe('')
    expect(body, '必须 await validateForm').toMatch(/await\s+validateForm\(addEdgeFormRef\.value\)/)
    expect(body, '不得退回静默 if 校验').not.toMatch(/if\s*\([^)]*!newEdgeForm\.(from|to)[^)]*\)\s*return/)
  })

  it('L4 rules 定义了 from/to 两条必填规则', () => {
    const rules = text.match(/const addEdgeRules: FormRules = \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rules, 'from 必填规则').toMatch(/\bfrom:\s*\[\s*\{\s*required:\s*true/)
    expect(rules, 'to 必填规则').toMatch(/\bto:\s*\[\s*\{\s*required:\s*true/)
  })
})
