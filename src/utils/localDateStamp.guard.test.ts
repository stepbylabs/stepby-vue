/**
 * 静态守卫：文件名/展示用的日期戳必须用本地日期，不得用 UTC（b182）。
 *
 * ## 立的案
 *
 * `new Date().toISOString().slice(0, 10)` 取的是 **UTC** 日期。中后台用户绝大多数在东八区，
 * 本地 00:00–08:00 之间导出，文件名会写成"昨天"（utc 仍在前一日）——归档、检索、对账时
 * 与业务日期对不上，且这种偏差只在凌晨窗口出现，白天手工验证永远发现不了。
 * b182 前全库恰有两处（aiHistory 导出 xlsx、audit-dashboard 导出 PDF 报告），已改为复用
 * `parseTime(new Date(), '{y}-{m}-{d}')`（走本地 getFullYear/getMonth/getDate）。
 *
 * ## 判据
 *
 * 扫 `src/**` 生产码（.ts/.vue，排除 *.test.ts），用 `muteNonCode` 掩码掉注释与字符串后，
 * 不得出现 `toISOString()` 后紧接截取日期的形状（`slice(0,10)` / `substring(0,10)` /
 * `substr(0,10)`）。合成双向：合规的 parseTime 形状不误报、三种坏形状逐条点名；
 * 差异法活性：把真实文件改坏必须被抓。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, lineNumberAt, muteNonCode } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

/** UTC 日期截取形状：`toISOString()` 后（可跨空白/链）接 slice/substring/substr(0, 10) */
const UTC_DATE_RE = /toISOString\s*\(\s*\)\s*(?:\.\s*(?:slice|substring|substr)\s*\(\s*0\s*,\s*10\s*\))/g

/** 纯函数：单文件违规清单（真实树与合成夹具共用） */
export function auditUtcDateStamp(src: string): number[] {
  const code = muteNonCode(src)
  const out: number[] = []
  for (const m of code.matchAll(UTC_DATE_RE)) {
    out.push(lineNumberAt(code, m.index ?? 0))
  }
  return out
}

describe('文件名日期戳必须用本地日期（b182）', () => {
  const files = ['.ts', '.vue']
    .flatMap((ext) => collectByExt(SRC_DIR, '', ext))
    .filter((rel) => !rel.endsWith('.test.ts'))
    .map((rel) => rel.split('\\').join('/'))

  it('① 采集面下限 + 真实树：生产码里不得再有 UTC 日期截取', () => {
    expect(files.length, `src 采集面 ${files.length} 个生产文件`).toBeGreaterThanOrEqual(100)
    const bad: string[] = []
    for (const rel of files) {
      for (const line of auditUtcDateStamp(readFileSync(resolve(SRC_DIR, rel), 'utf8'))) {
        bad.push(`${rel}:${line}`)
      }
    }
    expect(bad, `UTC 日期截取回流（应改用 parseTime(d, '{y}-{m}-{d}')）：\n${bad.join('\n')}`).toEqual([])
  })

  it('② 合成双向：三种坏形状点名，合规形状与注释不误报', () => {
    expect(auditUtcDateStamp('const d = `x_${new Date().toISOString().slice(0, 10)}.xlsx`')).toHaveLength(1)
    expect(auditUtcDateStamp('toISOString().substring(0, 10)')).toHaveLength(1)
    expect(auditUtcDateStamp('toISOString() . substr( 0 , 10 )')).toHaveLength(1)
    // 合规：本地日期拼串（parseTime 或手写 getFullYear 均不命中）
    expect(auditUtcDateStamp("parseTime(new Date(), '{y}-{m}-{d}')")).toEqual([])
    expect(auditUtcDateStamp('`${now.getFullYear()}-${now.getMonth()+1}`')).toEqual([])
    // 注释里提到旧写法不算违规（muteNonCode 掩码）
    expect(auditUtcDateStamp('// 旧写法 toISOString().slice(0, 10) 取的是 UTC\nconst d = 1')).toEqual([])
  })

  it('③ 差异法活性：把真实文件改坏必须被抓（判据不得恒绿）', () => {
    const target = 'views/monitor/aiHistory/index.vue'
    expect(files, `${target} 必须在采集面里`).toContain(target)
    const raw = readFileSync(resolve(SRC_DIR, target), 'utf8')
    expect(auditUtcDateStamp(raw), '真实文件当前应无违规').toEqual([])
    const broken = raw.replace("parseTime(new Date(), '{y}-{m}-{d}')", 'new Date().toISOString().slice(0, 10)')
    expect(broken).not.toBe(raw)
    expect(auditUtcDateStamp(broken).length, '合成改坏后必须被点名').toBeGreaterThanOrEqual(1)
  })
})
