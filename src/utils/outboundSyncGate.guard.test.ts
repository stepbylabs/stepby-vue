/**
 * 静态守卫：真实出站动作的处理器必须有**同步在途闸**（b230）。
 *
 * `:loading="flag"` 只是渲染层反馈：处理器是普通函数 + `.then()` 链时，第一次点击把 flag
 * 置 true 要等到下一次渲染，第二次点击仍读到 false，于是 webhook 测试投递、渠道连通性
 * 邮件/短信、SSO 授权确认（一次性 challenge）各发两次。这与 `busyGateOrder.guard.test.ts`
 * 管的"先 await 后占闸"是同族但不同形状：这里连 awaited 路径都没有，纯 .then 链。
 *
 * 守卫按"处理器名 + 闸位名"取函数体，要求同步早退 `if (...gate...) return` 排在占闸
 * `gate.value = true`（或 `gate.value = id`）之前；真实树与合成夹具同一条判据。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { muteNonCode, namedFunctionRanges } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

interface GateCase {
  rel: string
  fn: string
  gate: string
}

const CASES: GateCase[] = [
  { rel: 'src/views/system/webHook/index.vue', fn: 'doTest', gate: 'testLoading' },
  { rel: 'src/views/system/webHook/index.vue', fn: 'handleTestSendByEvent', gate: 'testSendLoadingId' },
  { rel: 'src/views/system/message/channel/index.vue', fn: 'runTest', gate: 'testLoading' },
  { rel: 'src/views/sso/consent.vue', fn: 'submit', gate: 'submitting' },
  // b277 AE-A1：导出 PDF 同族漏网——`:loading` 只是渲染反馈，async 处理器同一 tick 的
  // 连点/程序化二次触发会并发跑两份报表。此前 CASES 硬编码只列 4 个出站处理器，
  // 这一处不在清单 ⇒ 守卫对它完全失明（硬编码清单采集面盲区，b246 同族）。
  { rel: 'src/views/monitor/audit-dashboard/useComplianceReport.ts', fn: 'handleExportPdf', gate: 'exporting' }
]

/**
 * 纯函数：返回空数组 = 同步闸成立；任何取不到函数/占闸点/早退的情况都判红（fail-closed）。
 */
export function auditSyncGate(raw: string, fn: string, gate: string, rel = 'synthetic.vue'): string[] {
  const masked = muteNonCode(raw)
  const candidates = namedFunctionRanges(masked).filter((r) => r.name === fn)
  if (candidates.length === 0) return [`${rel}: 找不到函数 ${fn}（采集面有洞，不得算通过）`]
  // 取最内层函数体：嵌套回调也会给出区间，最内层才是目标处理器自己。
  const range = candidates.sort((a, b) => a.end - a.start - (b.end - b.start))[0]
  const body = masked.slice(range.start, range.end)
  const claim = body.search(new RegExp(`\\b${gate}\\.value\\s*=\\s*true|\\b${gate}\\.value\\s*=\\s*[^=]`))
  if (claim < 0) return [`${rel}#${fn}: 找不到 ${gate} 的同步占闸点`]
  const before = body.slice(0, claim)
  const earlyReturn = new RegExp(
    `if\\s*\\([^)]*\\b${gate}\\b[^)]*\\)\\s*return|if\\s*\\([^)]*\\)\\s*return[^;]*${gate}`
  ).test(before)
  return earlyReturn ? [] : [`${rel}#${fn}: ${gate} 占闸之前没有同步早退，连点会重复出站`]
}

describe('真实出站动作的同步在途闸', () => {
  it('四个真实处理器都有同步早退', () => {
    const report: string[] = []
    for (const c of CASES) {
      const raw = readFileSync(resolve(VUE_ROOT, c.rel), 'utf8')
      report.push(...auditSyncGate(raw, c.fn, c.gate, c.rel))
    }
    expect(report, `缺同步闸的处理器：\n${report.join('\n')}`).toEqual([])
  })

  it('合成双向：有早退不误报，摘掉早退立刻报红', () => {
    const fn = (guard: string): string => `<script setup>
const testLoading = ref(false)
function doTest() {
  ${guard}
  testLoading.value = true
  api.test().then(() => {}).finally(() => { testLoading.value = false })
}
</script>`
    expect(auditSyncGate(fn('if (testLoading.value) return'), 'doTest', 'testLoading')).toEqual([])
    expect(auditSyncGate(fn('if (!hook) return'), 'doTest', 'testLoading')).toHaveLength(1)
  })

  it('刀口活性：真实文件中删掉同步早退必须被抓', () => {
    for (const c of CASES) {
      const raw = readFileSync(resolve(VUE_ROOT, c.rel), 'utf8')
      const broken = raw.replace(
        new RegExp(`if\\s*\\([^\\n]*\\b${c.gate}\\b[^\\n]*\\)\\s*return`),
        '/* gate removed */'
      )
      expect(broken, `${c.rel}#${c.fn}: 探针必须真的摘掉早退`).not.toBe(raw)
      expect(auditSyncGate(broken, c.fn, c.gate, c.rel), `${c.rel}#${c.fn}`).toHaveLength(1)
    }
  })
})
