import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, 'index.vue'), 'utf8')

describe('公告管理创建时间筛选（b598）', () => {
  it('时间区间走 addDateRange 参数、重置清空并纳入 hasQueryFilter', () => {
    expect(SRC).toMatch(/v-model="dateRange"/)
    expect(SRC).toMatch(/notice\.search\.createTime/)
    expect(SRC).toMatch(/addDateRange\(params as Record<string, unknown>, dateRange\.value\)/)
    expect(SRC).toMatch(/onReset:\s*\(\)\s*=>\s*\{\s*dateRange\.value = \[\]\s*\}/)
    expect(SRC).toMatch(/dateRange\.value\.length > 0/)
  })
})

describe('公告写后刷新铃铛（b614）', () => {
  it('新增/修改/删除回调使用 trailing 刷新，避免在途旧响应覆盖 CRUD 结果', () => {
    expect(SRC.match(/noticeStore\.refreshTopNotices\(true\)/g)).toHaveLength(2)
    expect(SRC).not.toMatch(/noticeStore\.refreshTopNotices\(\)/)
  })
})
