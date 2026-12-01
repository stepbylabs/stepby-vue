/**
 * 静态守卫：**回收站分类 ↔ 前端文案**跨仓同源（b433）。
 *
 * ## 立的案
 *
 * 后端 `service/recycle_service.rs::RECYCLE_TABLES` 是"哪些表能恢复"的唯一事实源
 * （22 张）。前端页面不显示物理表名，靠 `recycle.table.<表名>` 词条翻译；缺词条时
 * 页面回退成 `sys_scim_group` 这样的裸表名——使用者看到的是内部实现细节。
 *
 * 这类"两侧各维护一份清单"的接缝，本仓已经吃过两次亏：
 * - `blobTimeout`：侧道响应头名两侧各写一份，前端改了后端没改 ⇒ 提示静默消失；
 * - `pageNumClamped`（b432）：跨仓读**后端源码**比对，才让改名的破坏被立刻发现。
 *
 * 因此这里同样**读后端源码**取清单，而不是在前端再抄一遍。
 *
 * ## 判据
 *
 * - L1 采集面自证：后端源码必须扫出 ≥20 张可回收表（扫不到 = 采集面坏了，不得判"全对"）；
 * - L2 正向：每张可回收表在 zh-CN / en-US 都有非空 `recycle.table.<表名>`；
 * - L3 反向：`recycle.table.*` 不得存在后端没有的词条（防止表被删后留下死文案）；
 * - L4 消费：页面确实按 `recycle.table.` 前缀取词条（否则 L2/L3 维护的是死键）；
 * - L5 中英对齐：两份语言包的词条集合完全相同（切语言不得落成裸键）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = resolve(VUE_ROOT, '..')
const BACKEND_SERVICE = resolve(REPO_ROOT, 'stepby-axum/src/service/recycle_service.rs')
const PAGE = resolve(VUE_ROOT, 'src/views/system/recycle/index.vue')

/** 从后端 `RECYCLE_TABLES` 常量块里取出表名（只认该块内的 `table: "…"`）。 */
function backendTables(src: string): string[] {
  const start = src.indexOf('pub const RECYCLE_TABLES')
  expect(start, '后端缺少 RECYCLE_TABLES 常量（守卫失去约束对象）').toBeGreaterThanOrEqual(0)
  const end = src.indexOf('\n];', start)
  expect(end, 'RECYCLE_TABLES 常量块未闭合').toBeGreaterThan(start)
  const block = src.slice(start, end)
  return [...block.matchAll(/table:\s*"([a-z_][a-z0-9_]*)"/g)].map((m) => m[1])
}

function tableKeys(messages: unknown): Record<string, string> {
  const recycle = (messages as Record<string, unknown>)?.recycle as Record<string, unknown> | undefined
  const table = recycle?.table as Record<string, string> | undefined
  return table ?? {}
}

describe('回收站分类与前端文案跨仓同源（b433）', () => {
  const backend = readFileSync(BACKEND_SERVICE, 'utf8')
  const tables = backendTables(backend)
  const zh = tableKeys(zhCN)
  const en = tableKeys(enUS)

  it('L1 采集面自证：后端可回收表扫得出且有下限', () => {
    expect(tables.length, `只扫到 ${tables.length} 张可回收表——采集面坏了`).toBeGreaterThanOrEqual(20)
    expect(new Set(tables).size, '后端登记表出现重复').toBe(tables.length)
  })

  it('L2 每张可回收表都有中英词条且非空', () => {
    const missingZh = tables.filter((t) => !zh[t]?.trim())
    const missingEn = tables.filter((t) => !en[t]?.trim())
    expect(missingZh, `zh-CN 缺 recycle.table.* 词条：${missingZh.join(', ')}`).toEqual([])
    expect(missingEn, `en-US 缺 recycle.table.* 词条：${missingEn.join(', ')}`).toEqual([])
  })

  it('L3 不得存在后端没有的死词条', () => {
    const orphansZh = Object.keys(zh).filter((k) => !tables.includes(k))
    const orphansEn = Object.keys(en).filter((k) => !tables.includes(k))
    expect(orphansZh, `zh-CN 有后端不存在的表词条：${orphansZh.join(', ')}`).toEqual([])
    expect(orphansEn, `en-US 有后端不存在的表词条：${orphansEn.join(', ')}`).toEqual([])
  })

  it('L4 页面确实按 recycle.table. 前缀取词条', () => {
    const page = readFileSync(PAGE, 'utf8')
    expect(
      page.includes('recycle.table.'),
      '页面必须按 `recycle.table.${table}` 取词条，否则上面维护的词条是死键'
    ).toBe(true)
  })

  it('L5 zh-CN 与 en-US 的表词条集合一致', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })
})
