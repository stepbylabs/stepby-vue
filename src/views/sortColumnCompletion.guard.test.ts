import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEWS = path.resolve(HERE)

/**
 * b605：后端排序白名单已开放、前端展示列却仍未接线的一批漏网列。
 *
 * b603 覆盖 8 个主列表、b604 覆盖 5 个子列表/弹窗，但其余手写/通配页面里仍有
 * 后端白名单支持而前端 `el-table-column` 漏写 `sortable="custom"` 的展示列。
 * 本守卫按页面**首张表**的 `<el-table-column>` 开标签解析，断言可排集合精确相等，
 * 并显式钉住不在白名单里的展示列保持不可排（避免制造假排序入口）。
 */
const PAGES: Array<{
  file: string
  required: string[]
  unsupported: string[]
}> = [
  {
    file: 'monitor/alert/index.vue',
    required: ['id', 'name', 'metric', 'enabled', 'lastFiredAt'],
    unsupported: ['silentMinutes']
  },
  {
    file: 'monitor/logininfor/index.vue',
    required: ['infoId', 'userName', 'ipaddr', 'status', 'loginTime'],
    unsupported: ['loginLocation', 'browser', 'os', 'msg']
  },
  {
    file: 'monitor/logininfor/MyLoginPanel.vue',
    required: ['loginTime', 'status', 'ipaddr'],
    unsupported: ['loginLocation', 'browser', 'os', 'msg']
  },
  {
    file: 'monitor/operlog/index.vue',
    required: ['operId', 'title', 'businessType', 'operName', 'operIp', 'status', 'operTime', 'costTime'],
    unsupported: []
  },
  {
    file: 'system/auditChange/index.vue',
    required: ['tableName', 'action', 'operatorName', 'operatedAt'],
    unsupported: ['id', 'rowPk']
  },
  {
    file: 'system/post/index.vue',
    required: ['postId', 'postCode', 'postName', 'postSort', 'status', 'createTime'],
    unsupported: []
  },
  {
    file: 'system/user/index.vue',
    required: ['userId', 'userName', 'nickName', 'phonenumber', 'status', 'loginDate', 'createTime'],
    unsupported: ['dept.deptName', 'loginIp']
  }
]

function read(rel: string): string {
  return fs.readFileSync(path.join(VIEWS, rel), 'utf8').replace(/\r\n/g, '\n')
}

/** 仅取文件里第一张 el-table 的模板片段，避免命中合规/归档弹窗中的同名副表列 */
function firstTable(src: string): string {
  const startMatch = /<el-table(?=[\s>])/.exec(src)
  expect(startMatch, '未找到首张 el-table').not.toBeNull()
  const start = startMatch!.index
  const end = src.indexOf('</el-table>', start)
  expect(end, '首张 el-table 未闭合').toBeGreaterThan(start)
  return src.slice(start, end)
}

function columnSortMap(src: string): Map<string, { sortable: boolean; sortOrders: boolean }> {
  const map = new Map<string, { sortable: boolean; sortOrders: boolean }>()
  for (const match of src.matchAll(/<el-table-column\b[^>]*>/g)) {
    const tag = match[0]
    const prop = /\bprop="([^"]+)"/.exec(tag)?.[1]
    if (!prop) continue
    map.set(prop, {
      sortable: /\bsortable="custom"/.test(tag),
      sortOrders: /:sort-orders="\['descending', 'ascending'\]"/.test(tag)
    })
  }
  return map
}

function functionBody(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`)
  expect(start, `未找到 function ${name}(`).toBeGreaterThanOrEqual(0)
  const paren = src.indexOf('(', start)
  const brace = src.indexOf('{', src.indexOf(')', paren))
  let depth = 0
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth += 1
    else if (src[i] === '}') {
      depth -= 1
      if (depth === 0) return src.slice(brace, i + 1)
    }
  }
  throw new Error(`function ${name} 的大括号未闭合`)
}

describe('已支持排序列前端接线补齐守卫（b605）', () => {
  it('7 个页面的可排集合与后端白名单逐列一致，且白名单外的展示列不得可排', () => {
    for (const page of PAGES) {
      const map = columnSortMap(firstTable(read(page.file)))
      const sortableProps = [...map.entries()].filter(([, v]) => v.sortable).map(([k]) => k)
      expect([...sortableProps].sort(), `${page.file} 可排集合不符`).toEqual([...page.required].sort())
      for (const prop of page.required) {
        const col = map.get(prop)
        expect(col?.sortable, `${page.file} 的 ${prop} 缺少 sortable="custom"`).toBe(true)
        expect(col?.sortOrders, `${page.file} 的 ${prop} 缺少两态 sort-orders`).toBe(true)
      }
      for (const prop of page.unsupported) {
        expect(map.has(prop), `${page.file} 缺少预期展示列 ${prop}`).toBe(true)
        expect(map.get(prop)?.sortable, `${page.file} 的 ${prop} 不在后端白名单却露出排序`).toBe(false)
      }
    }
  })

  it('我的登录面板重置时显式恢复 loginTime 降序并抑制 sort() 带来的重复请求', () => {
    const src = read('monitor/logininfor/MyLoginPanel.vue')
    expect(src).toContain('ref="myLoginTableRef"')
    expect(src).toContain("const myLoginTableRef = useTemplateRef('myLoginTableRef')")
    expect(src).toContain('let suppressSortChange = false')
    const reset = functionBody(src, 'resetQuery')
    const sortCall = "myLoginTableRef.value?.sort('loginTime', 'descending')"
    const sortIndex = reset.indexOf(sortCall)
    expect(sortIndex, 'resetQuery 未显式调用 table.sort 恢复默认箭头').toBeGreaterThanOrEqual(0)
    const beforeSort = reset.slice(0, sortIndex)
    const afterSort = reset.slice(sortIndex)
    expect(beforeSort).toContain('suppressSortChange = true')
    expect(afterSort).toContain('suppressSortChange = false')
    expect(afterSort).toMatch(/handleQuery\(\)/)
    expect(reset).not.toMatch(/\bgetList\(/)
    expect(reset.indexOf('handleQuery()')).toBeGreaterThan(reset.indexOf('suppressSortChange = false'))
    const handleSort = functionBody(src, 'handleSortChange').replace(/\s+/g, ' ')
    expect(handleSort).toMatch(/^\{ if \(suppressSortChange\) return/)
  })
})
