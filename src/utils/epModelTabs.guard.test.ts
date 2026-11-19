/**
 * 静态守卫：`el-tabs` 必须用 `v-model`，**不得**用 `:model-value` + 守卫写回（b176）。
 *
 * ## 立案（实测，不是推断）
 *
 * b176 把四页的 `<el-tabs v-model>` 改成 `:model-value` + `utils/epModel` 的守卫写回，
 * 理由写的是"受控模式让控件自己弹回原值"。用真实 EP 组件实测证伪：
 *
 *   点第二个页签、父层丢弃写回 ⇒ 模型仍是 'a'，而页签 B 高亮、pane B 可见。
 *
 * `el-tabs` 自持内部 `currentName`（点击先改自己再 emit），`modelValue` 没变化就没有
 * watcher 可跑 ⇒ **它不是完全受控组件**，与 `el-switch` / `el-radio-group` 相反
 * （那两个实测会回弹，所以守卫写回对它们成立）。
 *
 * 而这条脱节在 `/monitor/online` 上是**活缺陷**而不是理论风险：该页第三个页签
 * `name="empty"`（两个权限都没有时渲染）不在守卫值域里，点它 ⇒ 模型钉在 'user'。
 * 同页 `activeTab` 还驱动子面板的 `:active`（b154 的轮询轴），脱节会让隐藏面板继续轮询。
 *
 * ## 判据
 *
 * `.vue` 模板区间里的 `el-tabs` 开始标签，若挂了 `:model-value` / `v-bind:model-value`
 * ⇒ 违规。`v-model` / `v-model:model-value` 是合规写法。
 *
 * 刀口按**标签 + 属性**解析（共用 `forEachStartTag` / `splitTagAttrs`），不用正则扫全文：
 * 属性值里出现 `:model-value` 字样（如 `:title="':model-value'"`）不得算站点。
 * HTML 注释里的示例由 `vueTemplateRegion` 的掩码剔除。
 *
 * 事实面由 `epModel.test.ts` 的两条 el-tabs 用例钉住（一条断言"不回弹"这个事实、
 * 一条断言正确写法下模型与页签一致）。EP 哪天改成完全受控，那条会红，那时才重议本守卫。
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
  splitTagAttrs,
  vueTemplateRegion
} from './e2eSuiteScanKit'

const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 采集面下限：真实树里 el-tabs 站点数低于此值 ⇒ 判据读不到东西，不得报"干净" */
const MIN_TABS_SITES = 8

interface Violation {
  file: string
  line: number
  attr: string
}

interface ScanResult {
  violations: Violation[]
  /** 扫到的 el-tabs 站点总数（含合规），用于面自证 */
  sites: number
  /** 有模板区间的 .vue 文件数 */
  filesWithTemplate: number
}

const BAD_ATTRS = new Set([':model-value', 'v-bind:model-value', ':modelValue', 'v-bind:modelValue'])

/** 纯函数：在一份 .vue 源码上判违规。抽出来供真实树与合成夹具共用同一份实现。 */
export function scanTabsBinding(rel: string, src: string): ScanResult {
  const region = vueTemplateRegion(src)
  if (!region) return { violations: [], sites: 0, filesWithTemplate: 0 }
  const violations: Violation[] = []
  let sites = 0
  forEachStartTag(region.code, (name, attrs, index) => {
    if (name !== 'el-tabs') return
    sites++
    for (const a of splitTagAttrs(attrs)) {
      if (BAD_ATTRS.has(a.name)) {
        violations.push({ file: rel, line: lineNumberAt(region.code, index) + region.lineOffset, attr: a.name })
      }
    }
  })
  return { violations, sites, filesWithTemplate: 1 }
}

function realTree(): ScanResult {
  const files = collectByExt(SRC_DIR, '', '.vue', EXCLUDED_DIRS).filter((f) => !f.endsWith('.test.ts'))
  const total: ScanResult = { violations: [], sites: 0, filesWithTemplate: 0 }
  for (const rel of files) {
    const r = scanTabsBinding(rel, readFileSync(resolve(SRC_DIR, rel), 'utf8'))
    total.violations.push(...r.violations)
    total.sites += r.sites
    total.filesWithTemplate += r.filesWithTemplate
  }
  return total
}

describe('el-tabs 绑定守卫（b176）', () => {
  it('① 真实树：el-tabs 不得用 :model-value（0 违规）', () => {
    const r = realTree()
    expect(
      r.violations.map((v) => `${v.file}:${v.line} ${v.attr}`),
      'el-tabs 自持内部状态，守卫写回被丢弃时不回弹 ⇒ 必须 v-model（见 epModel.test.ts 实测）'
    ).toEqual([])
  })

  it('② 面自证：扫到的模板文件与 el-tabs 站点都够（扫不到 ≠ 干净）', () => {
    const r = realTree()
    // 数量由下面两条断言钉住，失败时错误信息里带出实际值
    expect(r.filesWithTemplate).toBeGreaterThanOrEqual(100)
    expect(r.sites).toBeGreaterThanOrEqual(MIN_TABS_SITES)
  })

  it('③ 合成违规必抓：四种绑定别名逐条点名', () => {
    for (const attr of [':model-value', 'v-bind:model-value', ':modelValue', 'v-bind:modelValue']) {
      const src = `<template>\n  <el-tabs ${attr}="tab" @update:model-value="w"><el-tab-pane name="a" /></el-tabs>\n</template>\n`
      const r = scanTabsBinding('synthetic.vue', src)
      expect(r.sites, `${attr} 必须被识别成站点`).toBe(1)
      expect(
        r.violations.map((v) => v.attr),
        `${attr} 必须判违规`
      ).toEqual([attr])
      expect(r.violations[0].line).toBe(2)
    }
  })

  it('④ 合规写法不得误报：v-model 与 v-model:model-value', () => {
    for (const attr of ['v-model', 'v-model:model-value']) {
      const src = `<template>\n  <el-tabs ${attr}="tab"><el-tab-pane name="a" /></el-tabs>\n</template>\n`
      const r = scanTabsBinding('ok.vue', src)
      expect(r.sites).toBe(1)
      expect(r.violations).toEqual([])
    }
  })

  it('⑤ 反证：属性值里的 :model-value 字样不算站点（数据不是代码）', () => {
    const src = `<template>\n  <el-tabs v-model="tab"><el-tab-pane name="a" :label="':model-value'" /></el-tabs>\n</template>\n`
    const r = scanTabsBinding('literal.vue', src)
    expect(r.sites).toBe(1)
    expect(r.violations).toEqual([])
  })

  it('⑥ 反证：HTML 注释里的坏写法不算违规', () => {
    const src = `<template>\n  <!-- <el-tabs :model-value="tab" /> -->\n  <el-tabs v-model="tab"><el-tab-pane name="a" /></el-tabs>\n</template>\n`
    const r = scanTabsBinding('commented.vue', src)
    expect(r.sites).toBe(1)
    expect(r.violations).toEqual([])
  })

  it('⑦ 反证：别的组件用 :model-value 不受本守卫约束（el-switch 允许守卫写回）', () => {
    const src = `<template>\n  <el-switch :model-value="on" @update:model-value="w" />\n</template>\n`
    const r = scanTabsBinding('switch.vue', src)
    expect(r.sites).toBe(0)
    expect(r.violations).toEqual([])
  })

  it('⑧ 差异法活性：往真实文件里植一条坏写法必须被抓（逐文件，不是抽样）', () => {
    const files = collectByExt(SRC_DIR, '', '.vue', EXCLUDED_DIRS).filter((f) => !f.endsWith('.test.ts'))
    let probed = 0
    const missed: string[] = []
    for (const rel of files) {
      const raw = readFileSync(resolve(SRC_DIR, rel), 'utf8')
      if (!vueTemplateRegion(raw)) continue
      probed++
      // 在模板开头插一个独立的坏标签：不改动既有站点，只验刀口在这个文件上确实活着。
      // b203：容忍行首 BOM——带 BOM 的 .vue（CommandPalette/ExcelImportDialog）此前植不进，
      // 本守卫对它们静默失活（"植入未被抓"），属同一采集面假绿根因的第三处。
      const planted = raw.replace(/^[\uFEFF]?<template[^>]*>/m, (m) => `${m}\n  <el-tabs :model-value="probe" />`)
      const r = scanTabsBinding(rel, planted)
      if (!r.violations.some((v) => v.attr === ':model-value')) missed.push(rel)
    }
    expect(probed).toBeGreaterThanOrEqual(100)
    expect(missed, `植入未被抓：${missed.join(', ')}`).toEqual([])
  })
})
