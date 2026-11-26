/**
 * 静态守卫：手写列表页加载失败时必须清空行集（b314 AN-1）。
 *
 * ## 立的案
 *
 * ListEmpty 挂在 el-table 的 `#empty` 槽里——**只有表格无行时才渲染**。
 * 手写页若 catch 只置 `loadError=true`、不清空列表：用户翻到第 2 页后刷新失败，
 * 旧 rows 仍在 ⇒ #empty 槽不渲染 ⇒ "加载失败 + 重试"完全不可见，用户盯着陈旧数据
 * 以为是最新的。基准口径 useCrudTable 的 catch 是 `loadError=true; dataList=[]; total=0`。
 *
 * ## 判据面：磁盘派生，不硬编码页清单（b326 D1）
 *
 * 旧版 CASES 写死 4 页（user/pat/aiHistory/job log），新页进入承诺面后守卫仍绿。
 * 现在采集面 = `collectByExt` 扫全部 `.vue`，筛**模板含 ListEmpty（含 kebab 写法）
 * 且脚本含 `loadError.value = true`** 的文件——逐文件调用 `auditFailureClearsRows`。
 * 新页只要落进这个形状就自动进面；没有登记 rows 变量则 fail-closed 报"未登记"。
 *
 * ## 两种型别：有 total / 无 total
 *
 * `total.value = 0` 只对源码里真的声明了 `const total = ref(...)` 的页要求：
 * passkeys/oauth/ssoGrants/TenantDomainPanel 等无分页页根本没有 total，一律要求会假红。
 * 无 total 页只断言清空行集。
 *
 * ## EXCLUDE：有意保留旧数据的例外，逐条带活性指纹（防豁免成后门）
 *
 * 仿 `reserveSelection.guard.test.ts` 的 KNOWN_SELECTORS + isPayloadSelector：
 * 豁免页必须仍具活性指纹（陈旧快照横幅 / 已清空行集），语料迁走则红。
 * `notice/ReadUsers` 不豁免（它已清空 userList+total）；`notice/index` 无 loadError
 * 站点、不在派生面，也不需要豁免。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, EXCLUDED_DIRS, maskVueForScan, vueTemplateRegion } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = resolve(VUE_ROOT, 'src')

const LOAD_ERROR_RE = /loadError\.value\s*=\s*true/
const LIST_EMPTY_RE = /<\s*(?:ListEmpty|list-empty)\b/i

interface Exclusion {
  /** 相对 SCAN_DIR(src) 的路径 */
  rel: string
  reason: string
  /** 活性指纹：源码必须仍含这些字面量，否则豁免作废（红） */
  fingerprint: string[]
}

/**
 * 有意保留旧数据 / 失败态另有出口的页。每条都必须仍在派生面且指纹仍在——
 * 否则说明语料迁走，豁免成了不设防的后门。
 */
const EXCLUDE: Exclusion[] = [
  {
    rel: 'views/system/flow/index.vue',
    reason: '四个 tab 有意保留旧数据 + staleDataHintAt 横幅声明快照时刻（b314 §4）',
    fingerprint: ['common.staleDataHintAt', 'todoLastSuccessAt']
  },
  {
    rel: 'views/monitor/server/index.vue',
    reason: '刷新失败保留旧数据 + common.staleDataHintAt 快照横幅（b314 §4）',
    fingerprint: ['common.staleDataHintAt', 'lastUpdate']
  },
  {
    rel: 'views/monitor/logininfor/MyLoginPanel.vue',
    reason: 'v-if="loadError && loginList.length > 0" 陈旧告警条让失败可见（b314 §4）',
    fingerprint: ['v-if="loadError && loginList.length > 0"']
  },
  {
    rel: 'views/flow/designer/index.vue',
    reason: '列表 catch 已清空 rows（失败态可见）；total 仅分页展示、不遮 #empty，不属 AN-1 缺陷',
    fingerprint: ['rows.value = []', 'loadError.value = true']
  }
]

/**
 * 派生页要清空的**行集变量**（相对 src 的路径 → 变量名数组）。
 * oauth 一页两个列表同时失败即整面板失败，故两个变量都要清。
 * 这里只登记"变量是谁"，页集合本身仍完全由磁盘派生；新页未登记 ⇒ fail-closed。
 */
const ROWS_BY_REL: Record<string, string[]> = {
  'views/monitor/aiHistory/index.vue': ['rows'],
  'views/monitor/job/log.vue': ['jobLogList'],
  'views/monitor/online/MySessionPanel.vue': ['sessionList'],
  'views/monitor/pat/index.vue': ['tokenList'],
  'views/system/dict/data.vue': ['dataList'],
  'views/system/notice/ReadUsers.vue': ['userList'],
  'views/system/role/authUser.vue': ['userList'],
  'views/system/role/selectUser.vue': ['userList'],
  'views/system/scimGroup/index.vue': ['groupList'],
  'views/system/tenant/TenantDomainPanel.vue': ['rows'],
  'views/system/tenant/index.vue': ['tenantList'],
  'views/system/user/authRole.vue': ['roles'],
  'views/system/user/index.vue': ['userList'],
  'views/system/user/profile/oauth.vue': ['bindingList', 'allProviders'],
  'views/system/user/profile/passkeys.vue': ['credentials'],
  'views/system/user/profile/patToken.vue': ['tokenList'],
  'views/system/user/profile/ssoGrants.vue': ['grants'],
  'views/tool/gen/importTable.vue': ['dbTableList']
}

/** 是否落入承诺面：模板有 ListEmpty 且脚本有 loadError=true（两层都先剔注释） */
function isDerived(src: string): boolean {
  const region = vueTemplateRegion(src)
  if (!region || !LIST_EMPTY_RE.test(region.code)) return false
  return LOAD_ERROR_RE.test(maskVueForScan(src, true))
}

/** 源码是否声明了 total ref（有 total 型才要求归零） */
function hasTotalRef(src: string): boolean {
  const script = maskVueForScan(src, true)
  return /\bconst\s+total\s*(?::[^=]+)?=\s*ref\s*(?:<[^>]*>)?\s*\(/.test(script)
}

/** 返回违规清单；空 = 通过。取不到 catch 块响亮失败（fail-closed）。 */
export function auditFailureClearsRows(
  code: string,
  rows: string | string[],
  rel = 'synthetic.vue',
  hasTotal = true
): string[] {
  const names = Array.isArray(rows) ? rows : [rows]
  // 纯片段（合成夹具）没有 <script> 标签，原样掩码；.vue 先剥模板再抹注释，
  // 否则模板属性里的 JS 反引号会让状态机脱轨、吞掉脚本段（b275 VUE-1）。
  const masked = maskVueForScan(code, /<script\b/.test(code))
  const lines = masked.split('\n')
  const sites = lines.flatMap((l, i) => (LOAD_ERROR_RE.test(l) ? [i] : []))
  if (sites.length === 0) return [`${rel}: 找不到 loadError=true（承诺站点消失，本轮不作数）`]
  const out: string[] = []
  for (const at of sites) {
    // 从 loadError=true 起向后 10 行（覆盖多行 catch 块内的清空语句）
    const window = lines.slice(at, at + 10).join('\n')
    for (const name of names) {
      if (!new RegExp(`\\b${name}\\.value\\s*=\\s*\\[\\]`).test(window)) {
        out.push(`${rel}:${at + 1}: 失败时未清空 ${name}（旧行让 #empty 槽不渲染，失败提示不可见）`)
      }
    }
    if (hasTotal && !/\btotal\.value\s*=\s*0\b/.test(window)) {
      out.push(`${rel}:${at + 1}: 失败时未把 total 归零（陈旧分页遮住失败态）`)
    }
  }
  return out
}

describe('手写列表页失败时清空行集（b314 AN-1 / b326 D1 磁盘派生）', () => {
  const allVue = collectByExt(SCAN_DIR, '', '.vue', EXCLUDED_DIRS)
  const entries = new Map(allVue.map((rel) => [rel, readFileSync(resolve(SCAN_DIR, rel), 'utf8')]))
  const derivedAll = allVue.filter((rel) => isDerived(entries.get(rel)!))
  const derived = derivedAll.filter((rel) => !EXCLUDE.some((e) => e.rel === rel))

  it('采集面自证：派生页数有下限，无遗漏未登记的页（fail-closed）', () => {
    expect(derivedAll.length, 'ListEmpty + loadError=true 的派生页总数').toBeGreaterThanOrEqual(20)
    expect(derived.length, 'EXCLUDE 之外的受约束页').toBeGreaterThanOrEqual(18)
    const unregistered = derived.filter((rel) => !ROWS_BY_REL[rel])
    expect(unregistered, '新派生页必须登记要清空的行集变量名').toEqual([])
  })

  it('真实树：每个受约束页失败时清空全部行集；有 total 型还要归零 total', () => {
    const report: string[] = []
    for (const rel of derived) {
      const src = entries.get(rel)!
      report.push(...auditFailureClearsRows(src, ROWS_BY_REL[rel], rel, hasTotalRef(src)))
    }
    expect(report, `失败态不可见的页面：\n${report.join('\n')}`).toEqual([])
  })

  it('EXCLUDE 活性：每个例外仍在派生面且指纹仍在（语料迁走即红，防豁免成后门）', () => {
    for (const ex of EXCLUDE) {
      const src = entries.get(ex.rel)
      expect(src, `${ex.rel} 不在扫描面内`).toBeDefined()
      expect(isDerived(src!), `${ex.rel} 不再是派生页，复核后从 EXCLUDE 移除`).toBe(true)
      for (const fp of ex.fingerprint) {
        expect(src, `${ex.rel} 活性指纹丢失（豁免作废）: ${fp}`).toContain(fp)
      }
    }
  })

  it('合成双向：合规不误报；缺清空/缺归零/站点消失逐条红；无 total 型只认 rows', () => {
    const good = `catch(() => { loadError.value = true; userList.value = []; total.value = 0 })`
    expect(auditFailureClearsRows(good, 'userList')).toEqual([])
    // 无 total 页：没有 total.value = 0 也必须放行
    expect(auditFailureClearsRows(good, 'userList', 'synthetic.vue', false)).toEqual([])
    expect(auditFailureClearsRows(`catch(() => { loadError.value = true; total.value = 0 })`, 'userList').length).toBe(
      1
    )
    expect(
      auditFailureClearsRows(`catch(() => { loadError.value = true; userList.value = [] })`, 'userList').length
    ).toBe(1)
    expect(auditFailureClearsRows(`const x = 1`, 'userList').length).toBe(1)
    // 两个行集变量缺一即红（oauth 型）
    expect(
      auditFailureClearsRows(
        `catch(() => { loadError.value = true; bindingList.value = []; total.value = 0 })`,
        ['bindingList', 'allProviders'],
        'synthetic.vue',
        false
      ).length
    ).toBe(1)
  })

  it('刀口活性：每个派生页原地删掉清空行后报告必须 +1（有/无 total 两型都覆盖）', () => {
    let mutated = 0
    let withTotal = 0
    let withoutTotal = 0
    for (const rel of derived) {
      const rows = ROWS_BY_REL[rel]
      const src = entries.get(rel)!
      const needTotal = hasTotalRef(src)
      const lines = src.split('\n')
      const at = lines.findIndex((l) => LOAD_ERROR_RE.test(l))
      if (at < 0) continue
      const window = lines.slice(at, at + 10).join('\n')
      // ① 先补成合规版（当前违规页也能参与变异，不把活体排除在自证之外）
      const inserts: string[] = []
      for (const r of rows) {
        if (!new RegExp(`\\b${r}\\.value\\s*=\\s*\\[\\]`).test(window)) inserts.push(`    ${r}.value = []`)
      }
      if (needTotal && !/\btotal\.value\s*=\s*0\b/.test(window)) inserts.push('    total.value = 0')
      const compliant = [...lines.slice(0, at + 1), ...inserts, ...lines.slice(at + 1)].join('\n')
      expect(auditFailureClearsRows(compliant, rows, rel, needTotal), `${rel} 补齐后必须归零报告`).toEqual([])

      // ② 原地删掉这批清空行（合规页没有 inserts，就删窗口内已有的清空行）
      const cl = compliant.split('\n')
      let mutatedSrc: string
      if (inserts.length > 0) {
        mutatedSrc = [...cl.slice(0, at + 1), ...cl.slice(at + 1 + inserts.length)].join('\n')
      } else {
        const end = Math.min(cl.length, at + 10)
        const removed = new Set<number>()
        for (let i = at; i < end; i++) {
          if (
            rows.some((r) => new RegExp(`\\b${r}\\.value\\s*=\\s*\\[\\]`).test(cl[i])) ||
            (needTotal && /\btotal\.value\s*=\s*0\b/.test(cl[i]))
          ) {
            removed.add(i)
          }
        }
        expect(removed.size, `${rel} 必须有可删的清空行`).toBeGreaterThan(0)
        mutatedSrc = cl.filter((_, i) => !removed.has(i)).join('\n')
      }
      expect(mutatedSrc, `${rel} 变异必须真的改动源码`).not.toBe(compliant)
      const after = auditFailureClearsRows(mutatedSrc, rows, rel, needTotal)
      expect(after.length, `${rel} 删掉清空行后必须 +1 条报告（${after.join('; ')}）`).toBeGreaterThan(0)
      mutated++
      if (needTotal) withTotal++
      else withoutTotal++
    }
    expect(mutated, '每个派生页都必须被实际变异到').toBe(derived.length)
    expect(withTotal, '有 total 型必须被变异到').toBeGreaterThanOrEqual(10)
    expect(withoutTotal, '无 total 型必须被变异到').toBeGreaterThanOrEqual(3)
  })
})
