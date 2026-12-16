/**
 * slugFilename 单源测试（b304）：与后端 `op_recording::sanitize_filename`
 * （折叠 → trim → 空兜底 "recording" → `truncate_bytes` 60 UTF-8 字节 → 截断后去尾部 `-`）逐输入一致。
 * 漂移坐实用例：中文 21 字（UTF-8 63 字节 > 60 ⇒ 后端截 20 字）、emoji 代理对、纯符号。
 */
import { describe, expect, it } from 'vitest'
import { SLUG_FALLBACK, SLUG_MAX_BYTES, slugifyFilename } from './slugFilename'

describe('utils/slugFilename slugifyFilename', () => {
  it('常规名：字母数字与 CJK 保留，其余折叠为单个 -，首尾 - 去掉', () => {
    expect(slugifyFilename('recording-7-清理测试数据.sh')).toBe('recording-7-清理测试数据-sh')
    expect(slugifyFilename('  清理 测试  ')).toBe('清理-测试')
    expect(slugifyFilename('--a--b--')).toBe('a-b')
  })

  it('纯符号名 → 兜底 recording（后端 sanitize_filename 空结果同款）', () => {
    expect(slugifyFilename('***')).toBe(SLUG_FALLBACK)
    expect(slugifyFilename('')).toBe(SLUG_FALLBACK)
    expect(slugifyFilename('!!!')).toBe(SLUG_FALLBACK)
  })

  it('60 ASCII 字符边界：恰好 60 保留，61 截到 60', () => {
    const s60 = 'a'.repeat(SLUG_MAX_BYTES)
    expect(slugifyFilename(s60)).toBe(s60)
    expect(slugifyFilename(s60 + 'bcd')).toBe(s60)
  })

  it('中文 21 字（UTF-8 63 字节）截到 20 字——对齐后端字节截断（旧前端 code unit 口径不截）', () => {
    const zh21 = '清'.repeat(21)
    expect(slugifyFilename(zh21)).toBe('清'.repeat(20))
    const zh20 = '清'.repeat(20)
    expect(slugifyFilename(zh20)).toBe(zh20)
  })

  it('混合字节宽度：按 UTF-8 字节整装截断，不切半个字符', () => {
    // 10 个中文（30 字节）+ 30 个 ASCII = 60 字节，恰好贴线全保留
    const mixed = '清'.repeat(10) + 'a'.repeat(30)
    expect(slugifyFilename(mixed)).toBe(mixed)
    // 再多 1 字节 → 末尾 ASCII 字符被截掉，中文完整保留
    expect(slugifyFilename(mixed + 'b')).toBe(mixed)
    // 中文中间不再塞得下任何字符
    expect(slugifyFilename('清'.repeat(20) + '清')).toBe('清'.repeat(20))
  })

  it('4 字节码点（CJK 扩展 B）整装保留或整装截断，不切半个字符', () => {
    // '𠀀' 是字母类（L*）且 UTF-8 占 4 字节：15 个 = 60 字节恰好贴线全保留，16 个截到 15 个
    expect(slugifyFilename('𠀀'.repeat(15))).toBe('𠀀'.repeat(15))
    expect(slugifyFilename('𠀀'.repeat(16))).toBe('𠀀'.repeat(15))
  })

  it('emoji 属 So（非字母/数字）⇒ 与后端一致折叠成 -，纯 emoji 名回落 recording', () => {
    expect(slugifyFilename('😀'.repeat(15))).toBe(SLUG_FALLBACK)
    expect(slugifyFilename('a😀b')).toBe('a-b')
  })

  it('截断落在分隔符上时去掉尾部 -（与后端 sanitize_filename 同语义）', () => {
    // 59 个 a + " b" 折叠为 61 字节，截到 60 字节时末尾恰为 '-'，必须二次 trim
    expect(slugifyFilename('a'.repeat(59) + ' b')).toBe('a'.repeat(59))
    // 58 个 a + " b" 恰好 60 字节，末尾是 b，不受影响
    expect(slugifyFilename('a'.repeat(58) + ' b')).toBe('a'.repeat(58) + '-b')
    // 中文：19 字（57 字节）+ 分隔符 + 3 字节汉字 = 61 字节，截断后尾 '-' 去掉
    expect(slugifyFilename('清'.repeat(19) + ' 测')).toBe('清'.repeat(19))
  })

  it('Other_Alphabetic 组合记号按 \\p{Alphabetic} 保留，普通组合附标仍折叠（b520）', () => {
    // 梵文元音符 U+093F / 泰文元音符 U+0E31 属 Other_Alphabetic：Rust char::is_alphanumeric 保留
    expect(slugifyFilename('कि')).toBe('कि')
    expect(slugifyFilename('ก\u0e31')).toBe('ก\u0e31')
    // U+0301 不是 Alphabetic 字符，两端都折叠成 -
    expect(slugifyFilename('a\u0301b')).toBe('a-b')
  })
})
