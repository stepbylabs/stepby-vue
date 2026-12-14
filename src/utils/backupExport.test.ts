import { describe, expect, it } from 'vitest'
import { formatTruncatedTables } from './backupExport'

describe('formatTruncatedTables', () => {
  it('空列表不产生提示文本', () => {
    expect(formatTruncatedTables([])).toBe('')
  })

  it('不超过展示上限时逐项列出', () => {
    expect(formatTruncatedTables(['sys_user', 'sys_role'])).toBe('sys_user, sys_role')
    expect(formatTruncatedTables(['sys_user', 'sys_role', 'sys_post'])).toBe('sys_user, sys_role, sys_post')
  })

  it('超过上限时只展示前三项并用省略号收尾（总数由调用方另传）', () => {
    expect(formatTruncatedTables(['a', 'b', 'c', 'd'])).toBe('a, b, c…')
    expect(formatTruncatedTables(['a', 'b', 'c', 'd', 'e'], 2)).toBe('a, b…')
  })
})
