/**
 * 跨仓守卫：后端 `infer_module_title` 能产出的模块键，前端 `operlog.module.*`
 * 必须**逐键**有中英文案（b437）。
 *
 * ## 立的案
 *
 * 操作日志的"模块"列存的是 i18n key（`module.*`），展示由 `formatModuleTitle`
 * 查 `operlog.module.<短名>`。后端能产出而前端缺词条时，`formatModuleTitle` 会
 * **回退到短名**——界面上直接显示 `recycle` / `uploadConfig` 这种内部标识。
 * 而两侧各自单测都是绿的：后端只断言自己的 key，前端只断言自己的字典。
 *
 * 更早的问题是这个字典本身长期停更：后端 `MODULE_TITLES` 有 24 个键，
 * 前端只有 16 个（`auditChange` / `ai` / `task` / `rateLimit` / `cache` /
 * `server` / `auditDashboard` / `webHook` / `flow` / `oauthClient` / `ssoConsent`
 * 全部缺失）——从它们被加进来的那天起，界面上就一直是英文短名。
 *
 * ## 判据
 *
 * - L1 采集面：后端 `middleware/oper_log.rs` 的 `MODULE_PREFIXES` + `module.auth`
 *   + `module.other` 是**唯一事实源**，逐个取键（不手抄清单）；
 * - L2 前端字典：每个键在 zh-CN 与 en-US 的 `operlog.module.*` 里都存在且非空；
 * - L3 反向：前端字典里不得有后端永远不会产出的死键；
 * - L4 反脆弱：合成一个"后端多一个键"的样本必须被 L2 抓到（否则 L1 可能整体空转）；
 *   同时断言采集面的键数下限——正则失配时 `keys.length` 会掉到 1，判据必须红。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = resolve(VUE_ROOT, '..')
const OPER_LOG_RS = resolve(REPO_ROOT, 'stepby-axum/src/middleware/oper_log.rs')

/** 从后端源码抽出 `MODULE_PREFIXES` 里出现的模块键（保持源码顺序，去重）。 */
function backendModuleKeys(src: string): string[] {
  const start = src.indexOf('MODULE_PREFIXES')
  expect(start, '后端必须存在 MODULE_PREFIXES（否则本判据锚点失效）').toBeGreaterThan(-1)
  const end = src.indexOf('];', start)
  expect(end, 'MODULE_PREFIXES 数组必须有结束标记').toBeGreaterThan(start)
  const block = src.slice(start, end)
  const keys = [...block.matchAll(/"module\.([A-Za-z]+)"/g)].map((m) => m[1])
  // 兜底分支与认证分支不在前缀表里，单独补上（它们是代码里的字面量，不是配置）
  const tail = src.slice(end, end + 4000)
  for (const lit of ['module.auth', 'module.other']) {
    if (tail.includes(`"${lit}"`)) keys.push(lit.slice('module.'.length))
  }
  return [...new Set(keys)]
}

const SOURCE = readFileSync(OPER_LOG_RS, 'utf8')
const BACKEND_KEYS = backendModuleKeys(SOURCE)

function dictOf(locale: unknown): Record<string, string> {
  const operlog = (locale as { operlog?: { module?: Record<string, string> } }).operlog
  expect(operlog?.module, 'operlog.module 字典必须存在').toBeTruthy()
  return operlog!.module!
}

describe('操作日志模块字典（跨仓）', () => {
  it('L1 采集面自证：后端模块键不少于 30 个', () => {
    // 真实值 = 前缀表 32 项 + auth + other（去重后 ≈ 33）。下限只防"正则失配扫到 0"，
    // 不是业务断言——所以取一个明显低于真实值但远高于空集的门槛。
    expect(BACKEND_KEYS.length).toBeGreaterThanOrEqual(30)
    expect(BACKEND_KEYS).toContain('other')
    expect(BACKEND_KEYS).toContain('recycle')
  })

  it('L2 中文与英文都逐键有文案', () => {
    const zh = dictOf(zhCN)
    const en = dictOf(enUS)
    const missingZh = BACKEND_KEYS.filter((k) => !zh[k])
    const missingEn = BACKEND_KEYS.filter((k) => !en[k])
    expect(missingZh, `zh-CN 缺词条：${missingZh.join(', ')}`).toEqual([])
    expect(missingEn, `en-US 缺词条：${missingEn.join(', ')}`).toEqual([])
  })

  it('L3 前端不得有后端永远不会产出的死键', () => {
    const zh = dictOf(zhCN)
    const dead = Object.keys(zh).filter((k) => !BACKEND_KEYS.includes(k))
    expect(dead, `这些键后端永远不会产出：${dead.join(', ')}`).toEqual([])
  })

  it('L4 反脆弱：多一个后端键必须被判据抓到', () => {
    // 直接验判据本身（不修改真实文件）：模拟后端新增 module.newThing 而字典没跟
    const simulated = [...BACKEND_KEYS, 'newThing']
    const zh = dictOf(zhCN)
    const missing = simulated.filter((k) => !zh[k])
    expect(missing).toEqual(['newThing'])
  })
})
