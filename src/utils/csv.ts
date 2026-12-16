/**
 * CSV 单元格转义（OWASP 公式注入防护 + RFC 4180 引号）。
 *
 * Excel / WPS / LibreOffice 打开 CSV 时，以 `=` `+` `-` `@`、制表符或回车开头的
 * 单元格会被当公式求值（`=HYPERLINK(...)` 可把数据外带、旧版 DDE 形态可执行命令）。
 * 查询结果来自任意业务表，列值可能是别人写入的字符串——导出人与内容写入者不是
 * 同一个人，所以必须在落盘前中和，而不是指望数据源干净。
 */

/** 危险起始字符（与后端 `audit::handler::csv_escape` 的危险前缀一致，含 CR/LF） */
const DANGEROUS_PREFIX = /^[=+\-@\t\r\n]/

/** 形似纯十进制数值的字符集白名单（可选符号 / 数字 / 小数点 / 指数），与后端同源 */
const NUMERIC_SHAPE = /^[+-]?[0-9.eE]+$/

/**
 * 纯十进制数值判定，与后端 `audit::handler::is_plain_number` **逐输入同口径**：
 * ① 非空 ② 字符集白名单 ③ 可解析且有限（b303 对齐：后端 `f64::is_finite` 会拒绝
 * 超范围指数如 `-1e999`，前端旧正则按"形似数字"放行——两端判定不一致，虽然
 * Excel 对这类值同样按数字处理、无公式注入后果，但注释声称的"同口径"必须为真，
 * 否则未来任何一端的改动都没有对齐基准）。
 */
function isPlainNumber(s: string): boolean {
  if (!s || !NUMERIC_SHAPE.test(s)) return false
  return Number.isFinite(Number(s))
}

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value)
  // 纯数字豁免：负数本身不会被求值，加前缀反而把数值列变成带撇号的文本
  const neutralized = DANGEROUS_PREFIX.test(s) && !isPlainNumber(s) ? `'${s}` : s
  // 前景单引号必须在加引号之前——引号内的撇号会被部分表格软件当成普通字符
  return /[",\r\n]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized
}
