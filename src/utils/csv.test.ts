import { describe, expect, it } from 'vitest'
import { csvEscape } from '@/utils/csv'

describe('csvEscape', () => {
  it('普通文本与中文原样返回', () => {
    expect(csvEscape('admin')).toBe('admin')
    expect(csvEscape('张三')).toBe('张三')
    expect(csvEscape('')).toBe('')
  })

  it('null / undefined 落成空单元格', () => {
    expect(csvEscape(null)).toBe('')
    expect(csvEscape(undefined)).toBe('')
  })

  it.each(['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\tcmd', '\r=1', '\n=1+1'])(
    '危险起始字符 %j 被前缀单引号中和',
    (raw) => {
      // 需要引号的形态（\r / \n 开头）整体被双引号包住，撇号紧跟其后
      expect(csvEscape(raw)).toMatch(/^"?'/)
    }
  )

  it('b532：LF 开头的公式单元格与后端同口径，前缀在引号内', () => {
    expect(csvEscape('\n=1+1')).toBe('"\'\n=1+1"')
    expect(csvEscape('\ncmd')).toBe('"\'\ncmd"')
  })

  it('公式单元格同时需要引号时，前缀在引号内且引号翻倍', () => {
    expect(csvEscape('=HYPERLINK("http://evil","x")')).toBe('"\'=HYPERLINK(""http://evil"",""x"")"')
    expect(csvEscape('=SUM(A1,B1)')).toBe('"\'=SUM(A1,B1)"')
  })

  it('纯数字豁免：负数与科学计数法不得被加前缀', () => {
    expect(csvEscape(-42)).toBe('-42')
    expect(csvEscape('+3.5')).toBe('+3.5')
    expect(csvEscape('-1e3')).toBe('-1e3')
    expect(csvEscape('.5')).toBe('.5')
  })

  it('非十进制形态不得借"数值"豁免（inf / NaN 会被表格当公式名）', () => {
    expect(csvEscape('+inf')).toBe("'+inf")
    expect(csvEscape('-NaN')).toBe("'-NaN")
    expect(csvEscape('+1,000')).toBe('"\'+1,000"')
  })

  it('b303 双端口径对齐：超范围指数与后端 is_plain_number 同判（加前缀）', () => {
    // JS Number('-1e999') = -Infinity ⇒ Number.isFinite 为 false ⇒ 不得豁免；
    // 与后端 `f64::parse(..).is_ok_and(f64::is_finite)` 逐输入一致（b302 台账 G1）。
    expect(csvEscape('-1e999')).toBe("'-1e999")
    expect(csvEscape('+1e999')).toBe("'+1e999")
    // 范围内指数仍豁免（不误伤合法数值列）
    expect(csvEscape('-1e308')).toBe('-1e308')
    expect(csvEscape('1e-300')).toBe('1e-300')
  })

  it('逗号 / 引号 / 换行按 RFC 4180 加引号（含 \\r）', () => {
    expect(csvEscape('a,b')).toBe('"a,b"')
    expect(csvEscape('he"llo')).toBe('"he""llo"')
    expect(csvEscape('a\nb')).toBe('"a\nb"')
    expect(csvEscape('a\rb')).toBe('"a\rb"')
  })
})
