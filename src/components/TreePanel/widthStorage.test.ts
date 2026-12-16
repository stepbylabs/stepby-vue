import { describe, it, expect } from 'vitest'
import { parseSavedTreeWidth } from './widthStorage'

describe('components/TreePanel · 宽度偏好解析', () => {
  it('接受区间内的纯十进制宽度（含 trim 与完整边界）', () => {
    expect(parseSavedTreeWidth('260', 180, 400)).toBe(260)
    expect(parseSavedTreeWidth(' 260 ', 180, 400)).toBe(260)
    expect(parseSavedTreeWidth('180', 180, 400)).toBe(180)
    expect(parseSavedTreeWidth('400', 180, 400)).toBe(400)
  })

  it('拒绝部分解析与非规范数字格式（b558）', () => {
    expect(parseSavedTreeWidth('280abc', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('1e2', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('0x100', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('+260', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('260.5', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('   ', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth(null, 180, 400)).toBeNull()
  })

  it('拒绝越界宽度与超安全整数串', () => {
    expect(parseSavedTreeWidth('179', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('401', 180, 400)).toBeNull()
    expect(parseSavedTreeWidth('999999999999999999999999', 180, 400)).toBeNull()
  })
})
