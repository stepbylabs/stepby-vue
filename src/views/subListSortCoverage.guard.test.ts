import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEWS = path.resolve(HERE)

/**
 * b604：后端已提供排序白名单、但前端子列表/弹窗未接线的 5 个列表。
 *
 * - `tool/gen/index.vue`：GenTableQueryDto::SORTABLE_COLUMNS 含 tableName/tableComment/createTime/updateTime；
 * - `tool/gen/importTable.vue`：DbTableQueryDto::DB_TABLE_SORTABLE_COLUMNS 仅含 tableName/tableComment
 *   （createTime/updateTime 虽展示但不在白名单，不得露出排序入口）；
 * - `system/notice/ReadUsers.vue`：NoticeReadUserQueryDto::READ_USER_SORTABLE_COLUMNS；
 * - `system/role/authUser.vue` 与 `selectUser.vue`：AuthUserQueryDto::AUTH_USER_SORTABLE_COLUMNS
 *   （email 不在白名单，不得露出排序入口）。
 *
 * 判据按 `<el-table-column>` 开标签解析可排序列集合（精确相等），而不是只查列名是否出现在文件里——
 * 后者无法防止"列被删/加了不该排的列"。
 */
const LISTS: Array<{
  file: string
  props: string[]
  unsupportedProps?: string[]
  crudManaged?: boolean
  resetFn?: 'resetQuery' | null
  openFn?: string
}> = [
  {
    file: 'tool/gen/index.vue',
    props: ['tableName', 'tableComment', 'createTime', 'updateTime'],
    unsupportedProps: ['className'],
    crudManaged: true,
    resetFn: null
  },
  {
    file: 'tool/gen/importTable.vue',
    props: ['tableName', 'tableComment'],
    unsupportedProps: ['createTime', 'updateTime'],
    resetFn: 'resetQuery',
    openFn: 'show'
  },
  {
    file: 'system/notice/ReadUsers.vue',
    props: ['userName', 'nickName', 'deptName', 'phonenumber', 'readTime'],
    resetFn: 'resetQuery',
    openFn: 'open'
  },
  {
    file: 'system/role/authUser.vue',
    props: ['userName', 'nickName', 'phonenumber', 'status', 'createTime'],
    unsupportedProps: ['email'],
    resetFn: 'resetQuery'
  },
  {
    file: 'system/role/selectUser.vue',
    props: ['userName', 'nickName', 'phonenumber', 'status', 'createTime'],
    unsupportedProps: ['email'],
    resetFn: 'resetQuery',
    openFn: 'show'
  }
]

function read(rel: string): string {
  return fs.readFileSync(path.join(VIEWS, rel), 'utf8').replace(/\r\n/g, '\n')
}

/** 提取开标签中的 prop → 是否带 sortable="custom" */
function columnSortMap(src: string): Map<string, boolean> {
  const map = new Map<string, boolean>()
  for (const match of src.matchAll(/<el-table-column\b[^>]*>/g)) {
    const tag = match[0]
    const prop = /\bprop="([^"]+)"/.exec(tag)?.[1]
    if (!prop) continue
    map.set(prop, /\bsortable="custom"/.test(tag))
  }
  return map
}

function functionBody(src: string, name: string): string {
  // 只取函数定义起点之后的有限窗口：足够覆盖本文件的短处理器，又避免误吞下一个同名片段
  const start = src.indexOf(`function ${name}(`)
  expect(start, `未找到 function ${name}(`).toBeGreaterThanOrEqual(0)
  // 跳过参数表（handleSortChange 的入参是对象解构，首字符就是 `{`，不能当函数体）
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

const RESET_DEFAULT_SORT_PAGES = [
  'tool/gen/index.vue',
  'monitor/job/log.vue',
  'monitor/logininfor/index.vue',
  'monitor/operlog/index.vue',
  'system/message/log/index.vue',
  'system/webHook/log/index.vue'
]

describe('子列表服务端排序覆盖守卫（b604）', () => {
  it('每个子列表都接上排序事件、派生箭头，且可排序列与后端白名单逐列一致', () => {
    for (const page of LISTS) {
      const src = read(page.file)
      expect(src, `${page.file} 缺少 @sort-change`).toMatch(/@sort-change="handleSortChange"/)
      expect(src, `${page.file} 缺少 :default-sort`).toMatch(/:default-sort="sortArrow"/)
      expect(src, `${page.file} 缺少 useSortArrow(queryParams)`).toMatch(
        /const sortArrow = useSortArrow\(queryParams[,)]/
      )
      expect(src, `${page.file} 排序处理器未调用 applySortChange`).toMatch(
        /applySortChange\(queryParams(?:\.value)?, column\)/
      )

      const columns = columnSortMap(src)
      const sortable = [...columns.entries()].filter(([, ok]) => ok).map(([prop]) => prop)
      expect(sortable.sort(), `${page.file} 可排序列与后端白名单不一致`).toEqual([...page.props].sort())
      for (const prop of page.unsupportedProps ?? []) {
        expect(columns.get(prop), `${page.file} 的 ${prop} 列应展示但不得可排`).toBe(false)
      }
    }
  })

  it('手写列表重置时清空排序字段与表头箭头', () => {
    for (const page of LISTS) {
      if (!page.resetFn) continue
      const body = functionBody(read(page.file), page.resetFn)
      expect(body, `${page.file} resetQuery 未清 orderByColumn`).toContain('queryParams.orderByColumn = undefined')
      expect(body, `${page.file} resetQuery 未清 isAsc`).toContain('queryParams.isAsc = undefined')
      expect(body, `${page.file} resetQuery 未调用 clearSort()`).toMatch(/\.clearSort\(\)/)
    }
  })

  it('弹窗每次打开时清空排序字段与表头箭头', () => {
    for (const page of LISTS) {
      if (!page.openFn) continue
      const body = functionBody(read(page.file), page.openFn)
      expect(body, `${page.file} ${page.openFn} 未清 orderByColumn`).toContain('queryParams.orderByColumn = undefined')
      expect(body, `${page.file} ${page.openFn} 未清 isAsc`).toContain('queryParams.isAsc = undefined')
      expect(body, `${page.file} ${page.openFn} 未调用 clearSort()`).toMatch(/\.clearSort\(\)/)
    }
  })

  it('重置恢复默认排序时屏蔽程序化 sort() 事件，避免同列同向取反与双请求（b604 横向）', () => {
    for (const file of RESET_DEFAULT_SORT_PAGES) {
      const src = read(file)
      expect(src, `${file} 缺少 suppressSortChange 闸`).toContain('let suppressSortChange = false')

      const reset = functionBody(src, 'resetQuery')
      expect(reset, `${file} 重置未把默认排序显式写回查询参数`).toMatch(
        /queryParams\.value\.orderByColumn = defaultSort\.value\.prop[\s\S]*?queryParams\.value\.isAsc = defaultSort\.value\.order/
      )
      expect(reset, `${file} 重置未在同步表头期间屏蔽 sort-change`).toMatch(
        /suppressSortChange = true[\s\S]*?\.sort\(defaultSort\.value\.prop, defaultSort\.value\.order\)[\s\S]*?suppressSortChange = false/
      )
      expect(reset, `${file} 重置仍调用 handleQuery 会与 sort 事件形成双请求`).not.toContain('handleQuery()')
      expect(reset, `${file} 重置末尾未统一取数一次`).toMatch(/suppressSortChange = false\s+getList\(\)/)
      expect(src, `${file} 仍残留会取反/双请求的 sortWasDefault 分支`).not.toContain('sortWasDefault')

      const sort = functionBody(src, 'handleSortChange')
      expect(sort, `${file} handleSortChange 未忽略程序化 sort 事件`).toMatch(
        /^\{[\s\S]*?if \(suppressSortChange\) return/
      )
    }
  })
})
