/**
 * 静态守卫：`<el-form-item required>` 必须配 `prop` + **语义为真**的 `required: true` 规则（b229 F1 / b230 / b326 D3）。
 *
 * Element Plus 的 `required` 属性只渲染红色星号，既不注册校验规则也不拦提交。
 * b229 修掉 flow 连线的零反馈假星号后，同族还有 11 处散在报表看板/数据集/大屏设计器/
 * 流程单据提交里——它们有笼统 toast，用户看不到"哪一格错"，星号本身仍是假的。
 * 本轮把这 11 处统一改成 prop + rules + validateForm 的字段级红字与聚焦。
 *
 * b326 D3：旧判据只认"prop 存在 + 整文件有 `:rules=`"，于是
 * `<el-form-item required prop="newField">` 而 rules 只覆盖别的字段时仍绿——假星号复活。
 * 现在解析 `<el-form :rules="X">` 的 X 对象键集合，逐 required prop 校验：
 *   ① 有静态 prop；② 该 prop 在规则对象里；③ 其规则含 `required: true`。
 * 任一不满足即违规；规则对象 / 动态 prop 取不到则 fail-closed（采集面漏洞不得读成合规）。
 * 整文件 `toContain(':rules=')` 降为辅助正控（采集面体量/接线），不再单独定罪。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  blankOutsideVueScripts,
  blockEndAfter,
  collectByExt,
  EXCLUDED_DIRS,
  forEachStartTag,
  lineNumberAt,
  muteComments,
  muteNonCode,
  plantInVueTemplate,
  splitTagAttrs,
  vueTemplateRegion
} from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = resolve(VUE_ROOT, 'src')
const viewFiles = collectByExt(SCAN_DIR, '', '.vue', EXCLUDED_DIRS)

export interface FakeRequiredViolation {
  rel: string
  line: number
  kind: 'noProp' | 'noFormRules' | 'noRule' | 'notRequired' | 'extractFailed'
  detail: string
}

interface RuleInfo {
  keys: Set<string>
  required: Set<string>
}

/** 把规则对象体按顶层逗号切开，收集键集合与含 required:true 的键集合。 */
function parseRuleObject(body: string): RuleInfo {
  const keys = new Set<string>()
  const required = new Set<string>()
  const entries: string[] = []
  let depth = 0
  let start = 1
  for (let i = 1; i < body.length - 1; i++) {
    const c = body[i]
    if (c === '{' || c === '[' || c === '(') depth++
    else if (c === '}' || c === ']' || c === ')') depth--
    else if (c === ',' && depth === 0) {
      entries.push(body.slice(start, i))
      start = i + 1
    }
  }
  entries.push(body.slice(start))
  for (const entry of entries) {
    const m = /^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*/.exec(entry)
    if (!m) continue
    const key = m[1] ?? m[2] ?? m[3]
    keys.add(key)
    if (/\brequired\s*:\s*true\b/.test(entry)) required.add(key)
  }
  return { keys, required }
}

/**
 * 从脚本区取 `const NAME = { … }` 形态的对象（含 computed/reactive/ref 包裹）。
 * 花括号配平在"抹掉字符串"的等长视图上做，再切回保留字符串的原文——
 * 规则键可能是 `'field-name'` 这种带引号形式，抹掉就取不到了。
 */
function collectRulesByName(src: string): Map<string, RuleInfo> {
  const script = muteComments(blankOutsideVueScripts(src))
  const masked = muteNonCode(script)
  const out = new Map<string, RuleInfo>()
  const declRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*/g
  let m: RegExpExecArray | null
  while ((m = declRe.exec(masked))) {
    const rhsAt = m.index + m[0].length
    const open = masked.indexOf('{', rhsAt)
    if (open < 0 || open - rhsAt > 120) continue
    const close = blockEndAfter(masked, open)
    if (close < 0) continue
    out.set(m[1], parseRuleObject(script.slice(open, close)))
  }
  return out
}

/** 纯函数：真实树与合成夹具共用判据（模板区间 + 开始标签 + 属性切分 + 规则语义）。 */
export function scanFakeRequired(rel: string, src: string): FakeRequiredViolation[] {
  const region = vueTemplateRegion(src)
  if (!region) return []
  const rulesByName = collectRulesByName(src)
  const violations: FakeRequiredViolation[] = []
  const push = (index: number, kind: FakeRequiredViolation['kind'], detail: string) =>
    violations.push({ rel, line: lineNumberAt(region.code, index) + region.lineOffset, kind, detail })

  // 先收集每个 el-form 的 :rules 绑定与其区间（无嵌套表单，取标签后第一个闭合即可）。
  const forms: Array<{ start: number; end: number; rulesName: string }> = []
  forEachStartTag(region.code, (name, attrsText, index) => {
    if (name.toLowerCase() !== 'el-form') return
    const bind = splitTagAttrs(attrsText).find(
      (a) => a.name === ':rules' || a.name === 'v-bind:rules' || a.name === 'rules'
    )
    if (!bind || !bind.value.trim()) return
    const close = region.code.indexOf('</el-form>', index)
    forms.push({ start: index, end: close < 0 ? region.code.length : close, rulesName: bind.value.trim() })
  })

  forEachStartTag(region.code, (name, attrsText, index) => {
    if (name.toLowerCase() !== 'el-form-item') return
    const attrs = splitTagAttrs(attrsText)
    // 只认裸 required 属性；`activeData.required` 这种绑定表达式不是星号开关。
    if (!attrs.some((a) => a.name === 'required')) return

    const propAttr = attrs.find((a) => a.name === 'prop' || a.name === ':prop' || a.name === 'v-bind:prop')
    if (!propAttr) {
      push(index, 'noProp', '裸 required 无 prop：星号无字段归属，不触发校验')
      return
    }
    // 动态 :prop 无法静态对上规则键 ⇒ fail-closed，不得读成"有 prop 即合规"
    if (propAttr.name !== 'prop') {
      push(index, 'extractFailed', `required 项用动态 ${propAttr.name}，无法静态校验规则`)
      return
    }
    const prop = propAttr.value
    const form = forms.find((f) => f.start <= index && index < f.end)
    if (!form) {
      push(index, 'noFormRules', `required 项 prop="${prop}" 不在带 :rules 的 el-form 内`)
      return
    }
    const info = rulesByName.get(form.rulesName)
    if (!info) {
      push(index, 'extractFailed', `找不到 :rules="${form.rulesName}" 的规则对象（采集面漏洞）`)
      return
    }
    if (!info.keys.has(prop)) {
      push(index, 'noRule', `prop="${prop}" 在 :rules="${form.rulesName}" 中没有对应规则键`)
      return
    }
    if (!info.required.has(prop)) {
      push(index, 'notRequired', `prop="${prop}" 的规则没有 required: true（假星号）`)
    }
  })
  return violations
}

/** 合成夹具：模板 + 脚本一体，使 :rules 绑定能解析到真实规则对象。 */
function vueWithRules(rulesObj: string, items: string, rulesName = 'rules'): string {
  return (
    `<template>\n  <el-form :model="form" :rules="${rulesName}">\n    ${items}\n  </el-form>\n</template>\n` +
    `<script setup lang="ts">\nimport type { FormRules } from 'element-plus'\n` +
    `const form = {}\nconst ${rulesName}: FormRules = ${rulesObj}\n</script>\n`
  )
}

describe('假必填星号静态守卫 · required 必须配 prop + 真规则（b326 D3）', () => {
  const entries = viewFiles.map((rel) => ({ rel, src: readFileSync(resolve(SCAN_DIR, rel), 'utf8') }))
  const requiredSites = entries.reduce((acc, e) => acc + countRequired(e.src), 0)

  it('采集面自证：11 处真实必填项在面内，且所在文件都挂了 :rules（辅助正控）', () => {
    expect(viewFiles.length, 'src 下 .vue 数量（体量下限）').toBeGreaterThanOrEqual(190)
    expect(requiredSites, 'required 星号总数（腰斩即红）').toBeGreaterThanOrEqual(11)
    const must = [
      'views/tool/reportBoard/index.vue',
      'views/report/designer/index.vue',
      'views/report/dataset/index.vue',
      'views/flow/designer/index.vue'
    ]
    for (const rel of must) {
      expect(viewFiles, `扫描面必须包含 ${rel}`).toContain(rel)
      const src = readFileSync(resolve(SCAN_DIR, rel), 'utf8')
      expect(src, `${rel} 必须有真实规则`).toContain(':rules=')
      expect(src, `${rel} 必须走统一校验入口`).toContain('validateForm')
    }
  })

  it('真实树：裸 required（无 prop）/ 无规则 / 规则非必填 全部 0 处', () => {
    const report = entries.flatMap((e) => scanFakeRequired(e.rel, e.src))
    expect(
      report.map((v) => `${v.rel}:${v.line} ${v.kind} ${v.detail}`),
      `假星号站点：\n${report.map((v) => `${v.rel}:${v.line} ${v.kind} ${v.detail}`).join('\n')}`
    ).toEqual([])
  })

  it('合成双向：无 prop 被抓且行号正确，带 prop + 真规则不误报', () => {
    const good = vueWithRules(
      '{ x: [{ required: true }] }',
      '<el-form-item label="X" prop="x" required><el-input /></el-form-item>'
    )
    expect(scanFakeRequired('synthetic/good.vue', good)).toEqual([])
    const bad = good.replace('prop="x" ', '')
    const found = scanFakeRequired('synthetic/bad.vue', bad)
    expect(found.length).toBe(1)
    expect(found[0].kind).toBe('noProp')
    expect(found[0].line).toBe(3)
    // v-if 里的对象属性名不得被当成 required 属性
    const binding = '<template>\n  <el-form-item v-if="cfg.required" label="X">x</el-form-item>\n</template>\n'
    expect(scanFakeRequired('synthetic/binding.vue', binding)).toEqual([])
  })

  it('刀口活性：三种假星号违规各 +1（无 prop / 有 prop 无规则 / 规则 required:false）', () => {
    const item = '<el-form-item label="X" prop="x" required><el-input /></el-form-item>'
    const baseline = vueWithRules('{ x: [{ required: true }] }', item)
    expect(scanFakeRequired('synthetic/baseline.vue', baseline)).toEqual([])

    const noProp = vueWithRules('{ x: [{ required: true }] }', item.replace('prop="x" ', ''))
    const r1 = scanFakeRequired('synthetic/noProp.vue', noProp)
    expect(r1.length, '无 prop 必须 +1').toBe(1)
    expect(r1[0].kind).toBe('noProp')

    const noRule = vueWithRules('{ y: [{ required: true }] }', item)
    const r2 = scanFakeRequired('synthetic/noRule.vue', noRule)
    expect(r2.length, '有 prop 无规则键必须 +1').toBe(1)
    expect(r2[0].kind).toBe('noRule')

    const notRequired = vueWithRules('{ x: [{ required: false }] }', item)
    const r3 = scanFakeRequired('synthetic/notRequired.vue', notRequired)
    expect(r3.length, '规则键在但 required:false 必须 +1').toBe(1)
    expect(r3[0].kind).toBe('notRequired')
  })

  it('提取失败 fail-closed：规则对象取不到 / 动态 prop 不得读成合规', () => {
    // 模板绑 missingRules，脚本只声明 rules ⇒ 规则对象取不到，必须 fail-closed
    const missing =
      '<template>\n  <el-form :model="form" :rules="missingRules">\n    <el-form-item prop="x" required />\n  </el-form>\n</template>\n' +
      '<script setup lang="ts">\nconst form = {}\nconst rules = { x: [{ required: true }] }\n</script>\n'
    const r1 = scanFakeRequired('synthetic/missing.vue', missing)
    expect(r1.length).toBe(1)
    expect(r1[0].kind).toBe('extractFailed')

    const dynamic = vueWithRules('{ x: [{ required: true }] }', '<el-form-item :prop="field" required />')
    const r2 = scanFakeRequired('synthetic/dynamic.vue', dynamic)
    expect(r2.length).toBe(1)
    expect(r2[0].kind).toBe('extractFailed')
  })

  it('刀口活性：每个被扫文件植入的裸 required 都必须被抓', () => {
    const planted = '<el-form-item label="probe" required><el-input /></el-form-item>'
    let caught = 0
    for (const e of entries) {
      const before = scanFakeRequired(e.rel, e.src).length
      const after = scanFakeRequired(e.rel, plantInVueTemplate(e.src, planted)).length
      if (after === before + 1) caught++
    }
    expect(caught, '每个被扫文件的模板开头植入违规都必须 +1').toBe(entries.length)
  })
})

function countRequired(src: string): number {
  const region = vueTemplateRegion(src)
  if (!region) return 0
  let count = 0
  forEachStartTag(region.code, (name, attrsText) => {
    if (name.toLowerCase() !== 'el-form-item') return
    if (splitTagAttrs(attrsText).some((a) => a.name === 'required')) count++
  })
  return count
}
