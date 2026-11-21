/**
 * 静态守卫：v-desensitize 元素不得把原文写进 DOM 属性（b217 F3 / b230）。
 *
 * 立案事实：`views/system/user/index.vue` 曾在 `<span v-desensitize="'phone'">` 上挂
 * `:data-value="scope.row.phonenumber"`，完整手机号以属性形式落在 DOM 里，
 * 直接绕过指令"原始内容仅保留在内存、不上写 DOM"的契约——脱敏只挡住了 textContent，
 * 浏览器里的任意脚本/DOM 快照仍能读到原文。旧 deep-e2e 又依赖该属性取样，
 * 于是这条泄漏被测试反向固化。
 *
 * 更优方案：e2e 从拦截的 `/system/user/list` API 响应取原文，生产模板只保留掩码文本；
 * 本守卫同时钉住生产侧"无 data-value"与测试侧"不再从 DOM 取原文"，任一侧回退即红。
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
const RAW_ATTRS = new Set(['data-value', ':data-value', 'v-bind:data-value'])

export interface DesensitizeDomViolation {
  rel: string
  line: number
  tag: string
}

/** 纯函数：真实树与合成夹具走同一条判据路径（模板区间 + 开始标签 + 属性切分）。 */
export function scanDesensitizeDom(rel: string, src: string): DesensitizeDomViolation[] {
  const region = vueTemplateRegion(src)
  if (!region) return []
  const violations: DesensitizeDomViolation[] = []
  forEachStartTag(region.code, (name, attrsText, index) => {
    const attrs = splitTagAttrs(attrsText)
    const directive = attrs.some((a) => a.name === 'v-desensitize' || a.name.startsWith('v-desensitize:'))
    if (!directive) return
    if (!attrs.some((a) => RAW_ATTRS.has(a.name))) return
    violations.push({ rel, line: lineNumberAt(region.code, index) + region.lineOffset, tag: name })
  })
  return violations
}

describe('v-desensitize 静态守卫 · 原文不得落 DOM', () => {
  const entries = viewFiles.map((rel) => ({ rel, src: readFileSync(resolve(SCAN_DIR, rel), 'utf8') }))
  const sites = entries.reduce((acc, e) => acc + forEachTagCount(e.src), 0)

  it('采集面自证：扫到真实指令站点，且用户列表站点在面内', () => {
    expect(viewFiles.length, 'src 下 .vue 数量（体量下限）').toBeGreaterThanOrEqual(190)
    expect(viewFiles).toContain('views/system/user/index.vue')
    expect(sites, 'v-desensitize 指令站点数（腰斩即红）').toBeGreaterThanOrEqual(1)
    const userSrc = readFileSync(resolve(SCAN_DIR, 'views/system/user/index.vue'), 'utf8')
    expect(userSrc, 'e2e 依赖的稳定选择器必须仍在生产模板上').toContain('class="desensitized-phone"')
  })

  it('真实树：挂 v-desensitize 的元素不得有 data-value / :data-value', () => {
    const report = entries.flatMap((e) => scanDesensitizeDom(e.rel, e.src))
    expect(
      report.map((v) => `${v.rel}:${v.line} <${v.tag}> 原文落 DOM`),
      `原文泄漏站点：\n${report.map((v) => `${v.rel}:${v.line}`).join('\n')}`
    ).toEqual([])
  })

  it('合成双向：坏形状被抓且行号正确，好形状不误报', () => {
    const bad =
      '<template>\n  <span v-desensitize="\'phone\'" :data-value="row.phone">{{ row.phone }}</span>\n</template>\n'
    const found = scanDesensitizeDom('synthetic/bad.vue', bad)
    expect(found.length).toBe(1)
    expect(found[0].line).toBe(2)
    expect(found[0].tag).toBe('span')
    const good =
      '<template>\n  <span v-desensitize="\'phone\'" class="desensitized-phone">{{ row.phone }}</span>\n</template>\n'
    expect(scanDesensitizeDom('synthetic/good.vue', good)).toEqual([])
  })

  it('刀口活性：任一真实文件中的合成违规必须被抓', () => {
    const planted = '<span v-desensitize="\'phone\'" data-value="13800138000">x</span>'
    let caught = 0
    for (const e of entries) {
      const before = scanDesensitizeDom(e.rel, e.src).length
      const after = scanDesensitizeDom(e.rel, plantInVueTemplate(e.src, planted)).length
      if (after === before + 1) caught++
    }
    expect(caught, '每个被扫文件的模板开头植入违规都必须 +1').toBe(entries.length)
  })

  it('e2e 取样已从 DOM 原文迁到 API 响应（防止测试把泄漏重新钉回去）', () => {
    const deepE2e = readFileSync(resolve(VUE_ROOT, 'tests/e2e/deep-e2e.mjs'), 'utf8')
    expect(deepE2e).not.toContain('span[data-value]')
    expect(deepE2e).toContain("'/system/user/list'")
    expect(deepE2e).toContain('.desensitized-phone')
    expect(deepE2e).toContain('leakedRawAttrs')
  })
})

function forEachTagCount(src: string): number {
  const region = vueTemplateRegion(src)
  if (!region) return 0
  let count = 0
  forEachStartTag(region.code, (_name, attrsText) => {
    const attrs = splitTagAttrs(attrsText)
    if (attrs.some((a) => a.name === 'v-desensitize' || a.name.startsWith('v-desensitize:'))) count++
  })
  return count
}
