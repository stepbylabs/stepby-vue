import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, 'index.vue'), 'utf8')

describe('岗位管理页列表筛选排序（b592）', () => {
  it('创建时间区间接入查询与导出，重置清空', () => {
    expect(SRC).toMatch(/v-model="dateRange"/)
    expect(SRC).toMatch(/addDateRange\(params as Record<string, unknown>, dateRange\.value\)/)
    expect(SRC).toMatch(/exportParams:\s*\(\)\s*=>\s*addDateRange/)
    expect(SRC).toMatch(/onReset:\s*\(\)\s*=>\s*\{\s*dateRange\.value = \[\]\s*\}/)
    expect(SRC).toMatch(/post\.search\.createTime/)
  })

  it('表头列启用自定义排序并与后端白名单字段一致', () => {
    expect(SRC).toMatch(/supportsSort:\s*true/)
    expect(SRC).toMatch(/@sort-change="handleSortChange"/)
    expect(SRC).toMatch(/:default-sort="sortArrow"/)
    expect(SRC).toMatch(/useSortArrow\(queryParams\)/)
    for (const prop of ['postId', 'postCode', 'postName', 'postSort', 'createTime']) {
      expect(SRC).toMatch(new RegExp(`prop="${prop}"[\\s\\S]{0,160}?sortable="custom"`))
    }
  })
})
