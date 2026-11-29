/**
 * b331 形状守卫：通知中心的四个异步动作都走 request 层（errorHub 统一弹窗），
 * 页面 catch 里再弹 `msgError(t('common.failed'))` 就是同一次失败两条提示
 * （与 b324/b325 建立的全站双 toast 纪律冲突）。
 *
 * 判据取「catch 块内不得出现通用失败文案」，不是「本页所有 msgError 都禁」——
 * 成功提示与确认框不在此列。掩码只切 script 段，避免模板里的文案误命中。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scriptFirstRegion } from '@/utils/e2eSuiteScanKit'

const HERE = resolve(dirname(fileURLToPath(import.meta.url)))
const src = readFileSync(resolve(HERE, 'index.vue'), 'utf-8')

/** b391-1：改走引号感知提取（开标签属性值里的 `>` 会掐断 naive `[^>]*` 正则）。 */
function scriptRegion(text: string): string {
  return scriptFirstRegion(text) ?? ''
}

/** 取每个 catch 块体（花括号配对，不按下一个 catch 猜边界）。 */
function catchBodies(script: string): string[] {
  const out: string[] = []
  let from = 0
  for (;;) {
    const at = script.indexOf('catch', from)
    if (at < 0) break
    const open = script.indexOf('{', at)
    if (open < 0) break
    let depth = 0
    let end = open
    for (; end < script.length; end++) {
      const ch = script[end]
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) break
      }
    }
    out.push(script.slice(open, end + 1))
    from = end + 1
  }
  return out
}

describe('notice-center 不重复弹通用失败 toast（b331）', () => {
  const script = scriptRegion(src)
  const bodies = catchBodies(script)

  it('采集面：四个动作的 catch 全在（不得扫不到就判绿）', () => {
    expect(bodies.length).toBeGreaterThanOrEqual(4)
  })

  it('任何 catch 块都不得再弹通用操作失败', () => {
    const bad = bodies.filter(
      (b) => b.includes("msgError(t('common.failed'))") || b.includes('msgError(t("common.failed"))')
    )
    expect(bad).toEqual([])
  })

  it('可证伪：合成一个重复弹窗的 catch 必须被判据抓到', () => {
    const synth = "catch { modal.msgError(t('common.failed')) }"
    const bad = catchBodies(synth).filter((b) => b.includes("msgError(t('common.failed'))"))
    expect(bad.length).toBe(1)
  })

  it('b345：标记已读失败时详情对话框不得关闭', () => {
    const start = script.indexOf('async function handleDialogMarkRead')
    expect(start, '对话框处理器必须存在').toBeGreaterThan(-1)
    const body = script.slice(start, script.indexOf('\n}', start) + 2)
    expect(body, '必须按 handleMarkRead 的返回值决定是否关窗').toContain('if (ok) detailVisible.value = false')
    expect(body, '失败也必须 await 完再判断，不能无条件关窗').not.toMatch(
      /await handleMarkRead\(row\)\s*\n\s*detailVisible\.value = false/
    )
    // 上游必须真的把失败折成 false（否则本判据可被恒 true 洗绿）
    const markStart = script.indexOf('async function handleMarkRead')
    const markBody = script.slice(markStart, start)
    expect(markBody).toContain('return false')
    expect(markBody).toContain('return true')
  })
})
