import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, 'index.vue'), 'utf8')

describe('字典类型列表表头排序（b594）', () => {
  it('启用自定义排序并统一交由 useCrudTable 重置', () => {
    expect(SRC).toMatch(/supportsSort:\s*true/)
    expect(SRC).toMatch(/@sort-change="handleSortChange"/)
    expect(SRC).toMatch(/:default-sort="sortArrow"/)
    expect(SRC).toMatch(/useSortArrow\(queryParams\)/)
    expect(SRC).toMatch(/onReset:\s*\(\)\s*=>\s*\{\s*dateRange\.value = \[\]\s*\}/)
    expect(SRC).not.toMatch(/function resetQuery\(\)/)
  })

  it('排序 prop 与后端白名单一致（dictId/dictName/dictType/status/createTime）', () => {
    const table = SRC.slice(SRC.indexOf('<el-table'))
    for (const prop of ['dictId', 'dictName', 'dictType', 'status', 'createTime']) {
      expect(table).toMatch(new RegExp(`prop="${prop}"[\\s\\S]{0,240}?sortable="custom"`))
    }
  })
})
