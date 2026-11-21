/**
 * 静态守卫：`<el-form-item required>` 必须配 `prop` + 真实 `:rules`（b229 F1 / b230）。
 *
 * Element Plus 的 `required` 属性只渲染红色星号，既不注册校验规则也不拦提交。
 * b229 修掉 flow 连线的零反馈假星号后，同族还有 11 处散在报表看板/数据集/大屏设计器/
 * 流程单据提交里——它们有笼统 toast，用户看不到"哪一格错"，星号本身仍是假的。
 * 本轮把这 11 处统一改成 prop + rules + validateForm 的字段级红字与聚焦，
 * 并钉住全 src 不再出现裸 `required` 星号。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  collectByExt,
  EXCLUDED_DIRS,
  forEachStartTag,
  lineNumberAt,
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
}

/** 纯函数：真实树与合成夹具共用判据（模板区间 + 开始标签 + 属性切分）。 */
export function scanFakeRequired(rel: string, src: string): FakeRequiredViolation[] {
  const region = vueTemplateRegion(src)
  if (!region) return []
  const violations: FakeRequiredViolation[] = []
  forEachStartTag(region.code, (name, attrsText, index) => {
    if (name.toLowerCase() !== 'el-form-item') return
    const attrs = splitTagAttrs(attrsText)
    // 只认裸 required 属性；`activeData.required` 这种绑定表达式不是星号开关。
    if (!attrs.some((a) => a.name === 'required')) return
    if (attrs.some((a) => a.name === 'prop' || a.name === ':prop' || a.name === 'v-bind:prop')) return
    violations.push({ rel, line: lineNumberAt(region.code, index) + region.lineOffset })
  })
  return violations
}

describe('假必填星号静态守卫 · required 必须配 prop + rules', () => {
  const entries = viewFiles.map((rel) => ({ rel, src: readFileSync(resolve(SCAN_DIR, rel), 'utf8') }))
  const requiredSites = entries.reduce((acc, e) => acc + countRequired(e.src), 0)

  it('采集面自证：11 处真实必填项在面内，且所在文件都挂了 :rules', () => {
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

  it('真实树：裸 required（无 prop）必须 0 处', () => {
    const report = entries.flatMap((e) => scanFakeRequired(e.rel, e.src))
    expect(
      report.map((v) => `${v.rel}:${v.line}`),
      `假星号站点：\n${report.map((v) => `${v.rel}:${v.line}`).join('\n')}`
    ).toEqual([])
  })

  it('合成双向：无 prop 被抓且行号正确，带 prop 不误报', () => {
    const bad =
      '<template>\n  <el-form :model="form" :rules="rules">\n    <el-form-item label="X" required><el-input v-model="form.x" /></el-form-item>\n  </el-form>\n</template>\n'
    const found = scanFakeRequired('synthetic/bad.vue', bad)
    expect(found.length).toBe(1)
    expect(found[0].line).toBe(3)
    const good =
      '<template>\n  <el-form :model="form" :rules="rules">\n    <el-form-item label="X" prop="x" required><el-input v-model="form.x" /></el-form-item>\n  </el-form>\n</template>\n'
    expect(scanFakeRequired('synthetic/good.vue', good)).toEqual([])
    // v-if 里的对象属性名不得被当成 required 属性
    const binding = '<template>\n  <el-form-item v-if="cfg.required" label="X">x</el-form-item>\n</template>\n'
    expect(scanFakeRequired('synthetic/binding.vue', binding)).toEqual([])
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
