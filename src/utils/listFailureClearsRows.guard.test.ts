/**
 * 静态守卫：手写列表页加载失败时必须清空行集（b314 AN-1）。
 *
 * ## 立的案
 *
 * ListEmpty 挂在 el-table 的 `#empty` 槽里——**只有表格无行时才渲染**。
 * 三个手写页（user / pat / aiHistory / job-log）的 catch 只置 `loadError=true`、
 * 不清空列表：用户翻到第 2 页后刷新失败，旧 rows 仍在 ⇒ #empty 槽不渲染 ⇒
 * "加载失败 + 重试"完全不可见，用户盯着陈旧数据以为是最新的。
 * 基准口径 useCrudTable 的 catch 是 `loadError=true; dataList=[]; total=0`。
 *
 * ## 哪些页面在承诺面内
 *
 * 只有"手写取数 + 用 ListEmpty 空态失败提示 + **没有**陈旧数据告警条/横幅"的页面
 * 必须在失败时清空——有告警条/横幅的页面（flow/server/logininfor）走另一种诚实设计
 * （保留旧数据 + 显式声明快照时刻），不在本守卫的承诺面内。
 *
 * ## 判据
 *
 * 逐 CASE 定位 catch 块中 `loadError = true` 之后 6 行，必须有
 * `<rows>.value = []` 与 `total.value = 0`；缺一即红（fail-closed）。
 * 合成双向：合规不误报、缺清空/缺归零/判票剥离逐条点名。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

interface ClearCase {
  rel: string
  rows: string
}

const CASES: ClearCase[] = [
  { rel: 'src/views/system/user/index.vue', rows: 'userList' },
  { rel: 'src/views/monitor/pat/index.vue', rows: 'tokenList' },
  { rel: 'src/views/monitor/aiHistory/index.vue', rows: 'rows' },
  { rel: 'src/views/monitor/job/log.vue', rows: 'jobLogList' }
]

/** 返回违规清单；空 = 通过。取不到 catch 块响亮失败。 */
export function auditFailureClearsRows(code: string, rows: string, rel = 'synthetic.vue'): string[] {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => /loadError\.value\s*=\s*true/.test(l))
  if (at < 0) return [`${rel}: 找不到 loadError=true（承诺站点消失，本轮不作数）`]
  // 从 loadError=true 起向后 8 行（覆盖多行 catch 块内的清空语句）
  const window = lines.slice(at, at + 9).join('\n')
  const out: string[] = []
  if (!new RegExp(`\\b${rows}\\.value\\s*=\\s*\\[\\]`).test(window)) {
    out.push(`${rel}: 失败时未清空 ${rows}（旧行让 #empty 槽不渲染，失败提示不可见）`)
  }
  if (!/\btotal\.value\s*=\s*0\b/.test(window)) {
    out.push(`${rel}: 失败时未把 total 归零（陈旧分页遮住失败态）`)
  }
  return out
}

describe('手写列表页失败时清空行集（b314 AN-1）', () => {
  it('四个承诺页的失败 catch 都清空行集并归零 total', () => {
    const report: string[] = []
    for (const c of CASES) {
      report.push(...auditFailureClearsRows(readFileSync(resolve(VUE_ROOT, c.rel), 'utf8'), c.rows, c.rel))
    }
    expect(report, `失败态不可见的页面：\n${report.join('\n')}`).toEqual([])
  })

  it('合成双向：合规不误报；缺清空/缺归零/站点消失逐条红', () => {
    const good = `catch(() => { loadError.value = true; userList.value = []; total.value = 0 })`
    expect(auditFailureClearsRows(good, 'userList')).toEqual([])
    expect(auditFailureClearsRows(`catch(() => { loadError.value = true; total.value = 0 })`, 'userList').length).toBe(
      1
    )
    expect(
      auditFailureClearsRows(`catch(() => { loadError.value = true; userList.value = [] })`, 'userList').length
    ).toBe(1)
    expect(auditFailureClearsRows(`const x = 1`, 'userList').length).toBe(1)
  })
})
