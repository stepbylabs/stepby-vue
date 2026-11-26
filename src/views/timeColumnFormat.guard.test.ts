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
