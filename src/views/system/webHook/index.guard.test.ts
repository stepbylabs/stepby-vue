import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, 'index.vue'), 'utf8')

describe('WebHook 列表表头排序（b600）', () => {
  it('启用自定义排序并接入方向派生与重置', () => {
    expect(SRC).toMatch(/supportsSort:\s*true/)
    expect(SRC).toMatch(/@sort-change="handleSortChange"/)
    expect(SRC).toMatch(/:default-sort="sortArrow"/)
    expect(SRC).toMatch(/useSortArrow\(queryParams\)/)
    expect(SRC).toMatch(/orderByColumn:\s*undefined/)
    expect(SRC).toMatch(/isAsc:\s*undefined/)
  })

  it('排序 prop 与后端白名单一致', () => {
    for (const prop of [
      'id',
      'hookName',
      'eventTypes',
      'targetUrl',
      'contentType',
      'timeoutSecs',
      'status',
      'createTime'
    ]) {
      expect(SRC).toMatch(new RegExp(`prop="${prop}"[\\s\\S]{0,220}?sortable="custom"`))
    }
  })
})
