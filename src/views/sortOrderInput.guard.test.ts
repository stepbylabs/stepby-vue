/**
 * 排序号输入上限守卫（b373）。
 *
 * 立的案：同一个 `orderNum` / `roleSort` 字段在**两条写入口**上过了两套边界——
 * 单条编辑的后端 DTO 是 `garde(range(min = 0, max = 999))`，而批量排序入口
 * （`updateSort` 的逗号串）只校验非空与个数，解析后原样写库。前端更松：
 * 对话框 `:max="9999"`、表格内联输入**根本没有 max**。
 *
 * 用户可见后果（真机链路）：内联排序填 5000 → 保存成功；随后点该行「修改」，
 * 同一个 5000 在对话框里被后端 400 拒绝。同一条记录，一条入口说合法、另一条说非法。
 *
 * 判据：任何 `el-input-number` 绑定到登记的排序号字段，必须 `:min="0"` 且
 * `:max="999"`（= 后端 `ORDER_NUM_MAX`）。采集面由事实派生（扫全部 .vue），
 * 合成夹具双向自证；登记表每个字段都必须至少被命中一次，防止改名后守卫恒真。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

/** 排序号字段 → 允许上限（必须与后端 `common::order_num::ORDER_NUM_MAX` 一致） */
const SORT_FIELDS: Record<string, number> = {
  orderNum: 999,
  roleSort: 999,
  // b374 扩员：同一"排序号"语义的其它字段名——b373 只按 orderNum/roleSort 登记，
  // dictSort/postSort/displayOrder 因名字不同全部漏网（后端同批收口到 999）
  dictSort: 999,
  postSort: 999,
  displayOrder: 999
}

/** 绑定形态采集正则：v-model 与 :model-value 都算（b374——nav 页用
 * `:model-value` + `@update:model-value` 写法曾整页绕开本守卫，是采集面盲区）。
 * 前向断言用 (?<![\w-]) 而不是 \b：`\b` 在 `:` 之前不成立（冒号非词字符），
 * `:model-value` 分支会永远匹配不上（双向自证用例实测判出）。 */
const BINDING_RE = /(?<![\w-])(?:v-model|:model-value)="([\w$.]+)"/

function collectVue(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collectVue(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

/** 取 `<el-input-number` 开标签（正确处理属性引号内的 `>`） */
export function inputNumberTagAt(code: string, start: number): string {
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
 * 判一个 `el-input-number` 开标签是否合规。返回 null = 合规 / 非排序字段。
 * 导出供合成夹具复用（判据与全仓扫描同源）。
 */
export function auditSortInput(tag: string): string | null {
  const m = BINDING_RE.exec(tag)
  if (!m) return null
  const field = m[1].split('.').pop() ?? ''
  const limit = SORT_FIELDS[field]
  if (limit === undefined) return null
  const minOk = /:min="0"/.test(tag)
  const maxOk = new RegExp(`:max="${limit}"`).test(tag)
  if (!minOk || !maxOk) {
    return `排序号 ${field} 的输入上限必须为 :min="0" :max="${limit}"（与后端一致），实际标签：${tag.replace(/\s+/g, ' ')}`
  }
  return null
}

describe('排序号输入上限守卫（b373）', () => {
  it('全仓：绑定排序号的 el-input-number 必须 min=0 / max=999', () => {
    const files = collectVue(path.join(SRC, 'views')).concat(collectVue(path.join(SRC, 'components')))
    expect(files.length).toBeGreaterThan(150)
    const bad: string[] = []
    const hits: Record<string, number> = Object.fromEntries(Object.keys(SORT_FIELDS).map((k) => [k, 0]))
    for (const f of files) {
      const code = fs.readFileSync(f, 'utf8')
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      let i = 0
      for (;;) {
        const start = code.indexOf('<el-input-number', i)
        if (start < 0) break
        const line = code.slice(0, start).split('\n').length
        const tag = inputNumberTagAt(code, start)
        const m = BINDING_RE.exec(tag)
        const field = m ? (m[1].split('.').pop() ?? '') : ''
        if (field in hits) hits[field] += 1
        const problem = auditSortInput(tag)
        if (problem) bad.push(`${rel}:${line} ${problem}`)
        i = start + '<el-input-number'.length
      }
    }
    expect(bad, `以下排序号输入与后端边界不一致：\n${bad.join('\n')}`).toEqual([])
    // 登记表活性：每个排序字段至少要命中一处，否则字段改名后这把锁会恒绿
    for (const [field, count] of Object.entries(hits)) {
      expect(count, `排序号字段 ${field} 在前端一处都没命中（改名或移除？）`).toBeGreaterThan(0)
    }
  })

  it('判据双向自证：缺 max / max 过宽判红，=999 放行，非排序字段不误判', () => {
    expect(auditSortInput('<el-input-number v-model="form.orderNum" :min="0" />')).not.toBeNull()
    expect(auditSortInput('<el-input-number v-model="scope.row.orderNum" :min="0" :max="9999" />')).not.toBeNull()
    expect(auditSortInput('<el-input-number v-model="form.roleSort" :min="0" :max="999" />')).toBeNull()
    // b374 扩员字段的同判据（新登记的排序字段名同样要被管住）
    expect(auditSortInput('<el-input-number v-model="form.dictSort" :min="0" />')).not.toBeNull()
    expect(auditSortInput('<el-input-number v-model="form.postSort" :min="0" :max="9999" />')).not.toBeNull()
    expect(auditSortInput('<el-input-number v-model="form.displayOrder" :min="0" :max="999" />')).toBeNull()
    // 采集面：:model-value 形态也必须被扫到（nav 页曾以此绕开守卫）
    expect(auditSortInput('<el-input-number :model-value="form.orderNum" :min="0" :max="9999" />')).not.toBeNull()
    expect(auditSortInput('<el-input-number :model-value="form.orderNum" :min="0" :max="999" />')).toBeNull()
    // 非排序字段（账号数上限 999999 是另一个语义）不得误报
    expect(auditSortInput('<el-input-number v-model="form.accountCount" :min="0" :max="999999" />')).toBeNull()
    // 多行标签同样能取全（内联输入是跨行写法）
    const multiline = `<el-input-number
      v-model="scope.row.orderNum"
      controls-position="right"
      :min="0"
      :max="999"
    />`
    expect(auditSortInput(multiline)).toBeNull()
  })
})
