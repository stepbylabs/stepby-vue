/**
 * 时间列必须按本地时区渲染（b339）。
 *
 * 立的案（真机取证见台账 b339 §前端）：
 * 后端把 `NaiveDateTime` 统一按 UTC 存储、序列化为 RFC3339 带 `Z`
 * （`common/datetime.rs::serialize`，`2026-11-26T05:45:12Z`）。表格列若直接
 * `prop="createTime"` 绑定，屏幕上就是**带 T/Z 的 UTC 串**：既难看，又比中国时区
 * 少 8 小时；同一页的两个 Tab 里同一字段一个走 `parseTime`、一个裸渲染，会得到
 * 两个相差 8 小时的时间。本轮实测 21 个列 + 9 处详情字段是裸渲染。
 *
 * 判据：`src/views/**` + `src/components/**` 里每个 `prop` 命中时间字段名的
 * `<el-table-column>`，必须有 `#default` 模板调用 `parseTime(...)`（或显式
 * `:formatter`）。`costTime` / `timeoutSecs` 不是时间点，不在采集面。
 *
 * 采集面由事实派生（扫全部 .vue 的列声明），不是按文件名枚举；合成夹具双向自证：
 * 裸渲染必须判红，`parseTime` 必须放行。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

/** 时间点字段名（`costTime`/`timeoutSecs` 是时长，不在此列） */
const TIME_PROPS = new Set([
  'createTime',
  'updateTime',
  'loginTime',
  'operTime',
  'sendTime',
  'lastRunTime',
  'actedAt',
  'startedAt',
  'readTime',
  'deletedAt',
  'finishedAt',
  'dueAt',
  'expireTime',
  'expiresAt',
  'lastUsedAt',
  'nextRunTime',
  'readAt',
  'createdAt',
  'updatedAt'
])

function collectVue(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collectVue(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

/** 取 `<el-table-column` 开标签（正确处理引号内的 `>`） */
function openTagAt(code: string, start: number): string {
  let j = start
  let quote: string | null = null
  while (j < code.length) {
    const c = code[j]
    if (quote) {
      if (c === quote) quote = null
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '>') {
      break
    }
    j += 1
  }
  return code.slice(start, j + 1)
}

/**
 * 判一列是否合规。返回 null = 合规 / 非时间列；字符串 = 违规原因。
 * 导出供合成夹具使用（判据与真扫描同源）。
 */
export function auditColumn(code: string, start: number): string | null {
  const tag = openTagAt(code, start)
  const m = /\bprop="([A-Za-z0-9_]+)"/.exec(tag)
  if (!m) return null
  const prop = m[1]
  if (!TIME_PROPS.has(prop)) return null
  if (tag.includes(':formatter') || tag.includes('formatter=')) return null
  if (tag.trimEnd().endsWith('/>')) {
    return `prop="${prop}" 自闭合列直接渲染 UTC 裸串（需 #default + parseTime）`
  }
  const end = code.indexOf('</el-table-column>', start + tag.length)
  const body = end < 0 ? '' : code.slice(start + tag.length, end)
  if (/parseTime\s*\(/.test(body) || /formatDateTime\s*\(/.test(body)) return null
  return `prop="${prop}" 列体没有 parseTime（UTC 裸串会少 8 小时）`
}

function auditFile(rel: string, code: string): string[] {
  const out: string[] = []
  let i = 0
  for (;;) {
    const start = code.indexOf('<el-table-column', i)
    if (start < 0) break
    const line = code.slice(0, start).split('\n').length
    const bad = auditColumn(code, start)
    if (bad) out.push(`${rel}:${line} ${bad}`)
    i = start + '<el-table-column'.length
  }
  return out
}

describe('时间列按本地时区渲染守卫（b339）', () => {
  it('全仓表格的时间列必须走 parseTime', () => {
    const files = [...collectVue(path.join(SRC, 'views')), ...collectVue(path.join(SRC, 'components'))]
    expect(files.length).toBeGreaterThan(150)
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      bad.push(...auditFile(rel, fs.readFileSync(f, 'utf8')))
    }
    expect(bad, `以下时间列直接渲染 UTC 裸串：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证：裸渲染判红、parseTime 放行', () => {
    const raw = '<el-table-column prop="createTime" :label="t(\'x\')" width="170" />'
    const fixed = `<el-table-column prop="createTime" :label="t('x')" width="170">
  <template #default="scope"><span>{{ parseTime(scope.row.createTime) }}</span></template>
</el-table-column>`
    expect(auditColumn(raw, 0)).not.toBeNull()
    expect(auditColumn(fixed, 0)).toBeNull()
    // 非时间列与时长列不得误报
    expect(auditColumn('<el-table-column prop="costTime" />', 0)).toBeNull()
    expect(auditColumn('<el-table-column prop="name" />', 0)).toBeNull()
  })
})

// ---------------------------------------------------------------- b341：模板内联插值盲区
//
// b339 只扫 `<el-table-column prop="…">`，于是三处"表格之外的插值"漏网并被真机抓到：
//   - `system/flow/index.vue`  `{{ row.dueAt || '-' }}`（表格列体里的 span，但不是 prop 列）
//   - `monitor/job/detail.vue`  `{{ jobForm.updateTime || '-' }}`（详情栏）
//   - `workbench/index.vue`     `{{ notice.createTime?.substring(5, 10) }}`
//     （截断只去格式、不做时区转换：UTC 00:00–08:00 的记录会显示成前一天）
// 这三处说明采集面必须伸到"任何模板插值"，否则同一判据在两处各有一套严格度。

/** 取组件模板区（首个 `<template>` 到最后一个 `</template>`；script 里的模板串不在内）。 */
export function templateRegion(code: string): string {
  const start = code.search(/<template[^>]*>/)
  if (start < 0) return ''
  const end = code.lastIndexOf('</template>')
  return end > start ? code.slice(start, end) : ''
}

/**
 * 判一段 `{{ }}` 插值是否裸渲染时间字段。返回 null = 合规。
 *
 * 采集口径刻意收敛成"整体就是这个时间字段"的形状：
 * - `x.createTime` / `x?.dueAt` / `(row as T).dueAt` → 命中
 * - `x.createTime?.substring(5, 10)` 之类**只截断不转时区** → 命中（正是 b341 抓到的形状）
 * - `x.createTime || '-'` / `?? ''` → 命中（兜底不改裸渲染事实）
 * - `new Date(x.dueAt).getTime() < Date.now()`、`f(x.createTime)` → 不命中（非显示路径，
 *   是否格式化由调用方/比较逻辑负责）
 */
export function auditInterpolation(expr: string): string | null {
  const e = expr.trim()
  if (!e) return null
  if (/parseTime\s*\(|formatDateTime\s*\(/.test(e)) return null
  const head = e.split(/\|\||\?\?/)[0].trim()
  const m = /\.([A-Za-z0-9_]+)\s*(?:\?\.\s*(?:substring|slice|replace|split)\s*\([^)]*\))?$/.exec(head)
  if (!m) return null
  if (!TIME_PROPS.has(m[1])) return null
  return `{{ ${e} }} 直接渲染 UTC 裸串（应走 parseTime）`
}

function auditInterpolationsIn(rel: string, code: string): string[] {
  const tpl = templateRegion(code)
  if (!tpl) return []
  const base = code.indexOf(tpl)
  const out: string[] = []
  const re = /\{\{([\s\S]*?)\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tpl))) {
    const bad = auditInterpolation(m[1])
    if (bad) out.push(`${rel}:${code.slice(0, base + m.index).split('\n').length} ${bad}`)
  }
  return out
}

describe('模板内联插值的时间渲染守卫（b341）', () => {
  it('全仓模板插值不得裸渲染时间字段', () => {
    const files = [...collectVue(path.join(SRC, 'views')), ...collectVue(path.join(SRC, 'components'))]
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      bad.push(...auditInterpolationsIn(rel, fs.readFileSync(f, 'utf8')))
    }
    expect(bad, `以下插值直接渲染 UTC 裸串（或只截断不转时区）：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证：裸渲染/截断判红、parseTime 与比较路径放行', () => {
    expect(auditInterpolation("row.dueAt || '-'")).not.toBeNull()
    expect(auditInterpolation('jobForm.updateTime')).not.toBeNull()
    expect(auditInterpolation('notice.createTime?.substring(5, 10)')).not.toBeNull()
    expect(auditInterpolation("parseTime(row.dueAt) || '-'")).toBeNull()
    expect(auditInterpolation("parseTime(notice.createTime, '{m}-{d}')")).toBeNull()
    expect(auditInterpolation('new Date(row.dueAt).getTime() < Date.now()')).toBeNull()
    expect(auditInterpolation('row.status')).toBeNull()
    // 脚本区的模板串不该被当成插值采集面
    const code = `<template><div>{{ ok }}</div></template>\n<script setup lang="ts">\nconst s = '{{ row.createTime }}'\n</script>`
    expect(auditInterpolationsIn('x.vue', code)).toEqual([])
  })
})

// ------------------------------------------------- b458：绑定属性盲区（第三层）
//
// b339 扫 `<el-table-column prop>`、b341 扫 `{{ }}` 插值，但**两者都不覆盖
// 绑定属性**——而这些属性是把时间串交给第三方组件渲染的常见通道：
//
//   - `tool/recording/index.vue`  `<el-tooltip :content="scope.row.lastRunTime">`
//   - `system/flow/index.vue`     `<el-timeline-item :timestamp="log.actedAt">`
//
// 两处真机取证：后端 `common/datetime.rs::serialize_opt` 输出带 `Z` 的 ISO 串，
// 裸绑定 ⇒ 屏幕上/tooltip 里就是 `2026-12-03T06:42:06.289686Z`，比本地时区少 8 小时。
// 同页的 `createTime` 列早都走了 `parseTime`，只有这些绑定属性漏网——
// 这不是"某处忘了"，而是**判据的采集面按"标签名"枚举，而渲染通道有三种**。
//
// 采集口径（刻意只收"显示型"属性，避免误报）：
// - `:content` / `:timestamp` / `:title` / `:label` / `:description` / `:placeholder`
//   这些**最终原样显示给用户**的属性；
// - 排除 `:disabled` / `:class` / `:type` / `:key` / `v-if` 等判定与结构属性
//   （它们消费的是时间值本身，不是它的字符串形态——如 `isExpired(row.expireTime)`）。
const DISPLAY_ATTRS = new Set(['content', 'timestamp', 'title', 'label', 'description', 'placeholder'])

/**
 * 判一条绑定属性是否裸渲染时间字段。返回 null = 合规。
 *
 * 与 [`auditInterpolation`] 同一收敛口径：只抓"整体就是这个时间字段"的形状
 * （含 `|| ''` / `?? '-'` 兜底与"只截断不转时区"），不抓比较/传参路径。
 */
export function auditBindingAttr(attr: string, expr: string): string | null {
  if (!DISPLAY_ATTRS.has(attr)) return null
  const e = expr.trim()
  if (!e) return null
  if (/parseTime\s*\(|formatDateTime\s*\(/.test(e)) return null
  // 去掉三元/兜底后取"取值主体"
  const head = e.split(/\|\||\?\?|\?/)[0].trim()
  const m = /\.([A-Za-z0-9_]+)\s*(?:\?\.\s*(?:substring|slice|replace|split)\s*\([^)]*\))?$/.exec(head)
  if (!m) return null
  if (!TIME_PROPS.has(m[1])) return null
  return `:${attr}="${e}" 直接渲染 UTC 裸串（应走 parseTime）`
}

function auditBindingAttrsIn(rel: string, code: string): string[] {
  const tpl = templateRegion(code)
  if (!tpl) return []
  const base = code.indexOf(tpl)
  const out: string[] = []
  // `:attr="expr"`；expr 内不含双引号（Vue 模板的常规写法）
  const re = /:([a-zA-Z][a-zA-Z0-9-]*)="([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tpl))) {
    const bad = auditBindingAttr(m[1], m[2])
    if (bad) {
      const line = code.slice(0, base + m.index).split('\n').length
      out.push(`${rel}:${line} ${bad}`)
    }
  }
  return out
}

describe('绑定属性的时间渲染守卫（b458）', () => {
  it('全仓显示型绑定属性不得裸渲染时间字段', () => {
    const files = [...collectVue(path.join(SRC, 'views')), ...collectVue(path.join(SRC, 'components'))]
    expect(files.length).toBeGreaterThan(150)
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      bad.push(...auditBindingAttrsIn(rel, fs.readFileSync(f, 'utf8')))
    }
    expect(bad, `以下绑定属性直接渲染 UTC 裸串：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证：裸绑定判红、parseTime 与判定属性放行', () => {
    // b458 真机抓到的两处原形
    expect(auditBindingAttr('content', "scope.row.lastRunTime || ''")).not.toBeNull()
    expect(auditBindingAttr('timestamp', "log.actedAt || ''")).not.toBeNull()
    // 修复后的形状必须放行
    expect(auditBindingAttr('content', "scope.row.lastRunTime ? parseTime(scope.row.lastRunTime) : ''")).toBeNull()
    expect(auditBindingAttr('timestamp', "log.actedAt ? parseTime(log.actedAt) : ''")).toBeNull()
    // 只截断不转时区仍要判红
    expect(auditBindingAttr('content', 'row.createTime?.slice(0, 10)')).not.toBeNull()
    // 判定/结构属性消费的是值本身，不是显示串 ⇒ 不得误报
    expect(auditBindingAttr('disabled', '!row.expireTime')).toBeNull()
    expect(auditBindingAttr('class', "{ 'text-danger': isExpired(row.expireTime) }")).toBeNull()
    // 非时间字段不得误报
    expect(auditBindingAttr('content', 'row.status')).toBeNull()
  })

  it('采集面自检：真实树里确实有显示型时间绑定（否则判据恒绿）', () => {
    const files = collectVue(path.join(SRC, 'views'))
    let timeBindings = 0
    for (const f of files) {
      const tpl = templateRegion(fs.readFileSync(f, 'utf8'))
      const re = /:([a-zA-Z][a-zA-Z0-9-]*)="([^"]*)"/g
      let m: RegExpExecArray | null
      while ((m = re.exec(tpl))) {
        if (!DISPLAY_ATTRS.has(m[1])) continue
        if (TIME_PROPS.size && new RegExp([...TIME_PROPS].join('|')).test(m[2])) timeBindings += 1
      }
    }
    // 当前真机有 2 处（都已修成 parseTime）；采集面必须至少扫到它们
    expect(timeBindings, '显示型时间绑定只扫到 0 处 ⇒ 采集面坏了（不是「没有违规」）').toBeGreaterThanOrEqual(1)
  })
})
