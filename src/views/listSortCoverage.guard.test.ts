import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEWS = path.resolve(HERE)

/**
 * b603：8 个后端已提供排序白名单但前端未接线的列表页。
 * 判据按"页面 -> 后端可排序列"逐条钉住，防止只删某一列的 sortable 或关掉 supportsSort 后无人发现。
 */
const PAGES: Array<{ file: string; props: string[]; viaCrud: boolean }> = [
  {
    file: 'system/backup/index.vue',
    props: ['backupId', 'fileName', 'fileSize', 'backupType', 'status', 'createTime'],
    viaCrud: true
  },
  {
    file: 'system/rateLimit/index.vue',
    props: ['id', 'routePattern', 'capacity', 'refillPerSecond', 'enabled', 'createTime'],
    viaCrud: true
  },
  {
    file: 'system/message/channel/index.vue',
    props: ['channelName', 'channelCode', 'channelType', 'status', 'createTime'],
    viaCrud: true
  },
  {
    file: 'system/message/template/index.vue',
    props: ['templateName', 'templateCode', 'channelCode', 'status', 'createTime'],
    viaCrud: true
  },
  {
    file: 'system/dict/data.vue',
    props: ['dictCode', 'dictLabel', 'dictValue', 'dictSort', 'status', 'createTime'],
    viaCrud: false
  },
  {
    file: 'system/report/index.vue',
    props: ['reportCode', 'reportName', 'reportType', 'status', 'createTime'],
    viaCrud: true
  },
  {
    file: 'system/report/sub/index.vue',
    props: ['subName', 'reportId', 'cron', 'status', 'lastRunTime'],
    viaCrud: true
  },
  {
    file: 'tool/recording/index.vue',
    props: ['name', 'stepCount', 'source', 'status', 'lastRunTime', 'createTime'],
    viaCrud: true
  }
]

function read(rel: string): string {
  return fs.readFileSync(path.join(VIEWS, rel), 'utf8').replace(/\r\n/g, '\n')
}

describe('列表页服务端排序覆盖守卫（b603）', () => {
  it('每页都接上排序事件、派生箭头与后端支持的可排序列', () => {
    for (const page of PAGES) {
      const src = read(page.file)
      expect(src, `${page.file} 缺少 @sort-change`).toMatch(/@sort-change="handleSortChange"/)
      expect(src, `${page.file} 缺少 :default-sort`).toMatch(/:default-sort="sortArrow"/)
      expect(src, `${page.file} 缺少 useSortArrow(queryParams)`).toMatch(
        /const sortArrow = useSortArrow\(queryParams\)/
      )
      if (page.viaCrud) {
        expect(src, `${page.file} 未开启 supportsSort`).toMatch(/supportsSort:\s*true/)
        expect(src, `${page.file} 未从 useCrudTable 取 handleSortChange`).toMatch(/handleSortChange,/)
      } else {
        expect(src, `${page.file} 手写处理器未调用 applySortChange`).toMatch(
          /applySortChange\(queryParams\.value, column\)/
        )
        expect(src, `${page.file} 重置时未清排序参数`).toMatch(
          /queryParams\.value\.orderByColumn = undefined[\s\S]{0,120}queryParams\.value\.isAsc = undefined/
        )
      }
      for (const prop of page.props) {
        expect(src, `${page.file} 的 ${prop} 列缺少 prop 或 sortable="custom"`).toMatch(
          new RegExp(`prop="${prop}"[\\s\\S]{0,240}?sortable="custom"`)
        )
      }
    }
  })

  it('备份与限流查询类型补齐排序字段', () => {
    const backup = read('../types/api/system/backup.ts')
    const rateLimit = read('../types/api/system/rateLimit.ts')
    for (const [name, src] of [
      ['BackupLogQueryParams', backup],
      ['RateLimitQueryParams', rateLimit]
    ] as const) {
      expect(src, `${name} 缺少 orderByColumn`).toMatch(/orderByColumn\?: string/)
      expect(src, `${name} 缺少 isAsc`).toMatch(/isAsc\?: string/)
    }
  })
})
