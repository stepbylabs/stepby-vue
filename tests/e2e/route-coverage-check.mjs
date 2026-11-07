// stepby-vue/tests/e2e/route-coverage-check.mjs
// 共享清单对账的出网装配（b161 收 N-159-A：此前只接 action-inventory 一处）。
//
// 纯逻辑（routeCoverageReport / coverageGateProblems / exemptReasonOf）在 route-list.mjs；
// 「API 登录 → getRouters → flatten」的出网件与「对账行 + 判定」的装配件 b159 只写进了
// action-inventory，而 a11y-full 与 collect-warnings 同样把 route-list.mjs 当"全站"——
// 三个消费者共用同一份清单却只有一处看得见"清单是否有洞"，N-159-A 说的就是这件事。
// 本模块收敛为单一实现；对账行的**文案逐字保持 b159 形态**（台账/文档引用的就是这一行）。
//
// 语义（与 b159 的 actgate 实现逐字一致）：
//   · 后端 getRouters 取不到 ⇒ fail-closed（本轮"页面覆盖"一词没有事实基础）；
//   · 基线外新增缺口/冗余 ⇒ 红；结清 ⇒ ℹ；豁免必须带理由（route-list.mjs 的尺）。
//   · 退出码由调用方决定：actgate 差异红 exit 1 / fail-closed exit 2；a11y 记一条
//     __setup__ 失败行走自己的汇总退出；collect-warnings 同 actgate。

import {
  ROUTES,
  ROUTE_COVERAGE_BASELINE,
  coverageGateProblems,
  flattenRouterPages,
  routeCoverageReport,
  exemptReasonOf
} from './route-list.mjs'

/**
 * API 登录 → `GET /getRouters` → `flattenRouterPages` 取真实页面路径。
 * 与 check-routers.mjs 同一条通道：e2e 环境验证码关闭，空 code 可过。
 * 429/抖动走 1.2s 退避重试（与 main.mjs 的 apiWithBackoff 同口径），3 次后上抛。
 * @returns {Promise<string[]>} 归一化后的后端页面路径
 */
export async function fetchRouterPages() {
  // 凭据语义镜像 action-inventory.mjs 52-54 行（env 注入优先，缺省 admin/admin123:8080）：
  // 电池里的 actgate 门禁**不注入 env**（靠这套缺省登录，b158-b160 三批实证），而
  // test-config.mjs 对缺失凭据 fail-fast——本模块若走它，电池门禁会被对账的 fail-closed
  // 误杀（b161 电池实测：actgate UNRUN）。--selftest（不进电池、无需后端）同样因此
  // 不需要凭据：出网只发生在 fetchRouterPages 被真正调用时。
  const USER = process.env.STEPBY_TEST_USER || 'admin'
  const PASS = process.env.STEPBY_TEST_PASS || 'admin123'
  const BASE = process.env.STEPBY_BASE_URL || 'http://localhost:8080'
  const login = async () => {
    const res = await fetch(`${BASE}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: USER, password: PASS, code: '', uuid: '' })
    })
    if (!res.ok) throw new Error(`登录失败 HTTP ${res.status}`)
    const json = await res.json().catch(() => null)
    const token = json && (json.token || (json.data && json.data.token))
    if (!token) throw new Error('登录响应里没有 token')
    return token
  }
  let token = null
  for (let i = 0; i < 3; i++) {
    try {
      token = await login()
      break
    } catch (e) {
      if (i === 2) throw e
      await new Promise((r) => setTimeout(r, 1200))
    }
  }
  const res = await fetch(`${BASE}/getRouters`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`getRouters 失败 HTTP ${res.status}`)
  const json = await res.json().catch(() => null)
  if (!json || !Array.isArray(json.data)) throw new Error('getRouters 响应缺少 data 数组')
  return flattenRouterPages(json.data)
}

/**
 * 对账一次，并打印与 b159 actgate 逐字同形的行（对账行 / 结清 ℹ / 差异明细）。
 * @param {object} [_opts] 预留（当前无开关；行文案与判定语义不应因调用方不同而漂移）
 * @returns {Promise<{pages: string[], report: object, verdict: object,
 *   hasProblem: boolean, failClosed: string|null}>}
 *   failClosed = getRouters 不可用的原因；hasProblem = 存在基线外差异（strict 与否由调用方定）。
 */
export async function runRouteCoverageGate(_opts = {}) {
  let pages
  try {
    pages = await fetchRouterPages()
  } catch (e) {
    const reason = String(e.message).slice(0, 300)
    console.error(`❌ 共享清单对账不可用：${reason}`)
    console.error('   （后端 getRouters 取不到 ⇒ 本轮的"页面覆盖"一词没有事实基础，按 fail-closed 拒绝）')
    return { pages: [], report: null, verdict: null, hasProblem: false, failClosed: reason }
  }
  const report = routeCoverageReport(pages, ROUTES)
  const verdict = coverageGateProblems(report, ROUTE_COVERAGE_BASELINE)
  const norm = (p) => p.replace(/^\/+|\/+$/g, '')
  const known = new Set(ROUTE_COVERAGE_BASELINE.knownMissing.map(norm))
  const exemptMiss = report.missing.filter((p) => exemptReasonOf(ROUTE_COVERAGE_BASELINE.exemptMissing, p)).length
  const knownHit = report.missing.filter((p) => known.has(norm(p))).length
  const exemptExtra = report.extra.filter((p) => exemptReasonOf(ROUTE_COVERAGE_BASELINE.exemptExtra, p)).length
  console.log(
    `共享清单对账：后端页面 ${pages.length} / 清单 ${ROUTES.length} 条 ⇒ 缺口 ${report.missing.length}` +
      `（豁免 ${exemptMiss} / 已登记缺口 ${knownHit}）/ 冗余 ${report.extra.length}（豁免 ${exemptExtra}）`
  )
  if (verdict.closedMissing.length > 0 || verdict.closedExtra.length > 0) {
    console.log(
      `ℹ 缺口结清（请从 route-list.mjs 的基线常量移除）：${[...verdict.closedMissing, ...verdict.closedExtra].join(', ')}`
    )
  }
  const hasProblem = verdict.newMissing.length > 0 || verdict.newExtra.length > 0
  if (hasProblem) {
    const detail = [
      ...verdict.newMissing.map((p) => `    · 缺口：${p}（不在清单 ⇒ 三套采集面都看不见它）`),
      ...verdict.newExtra.map((p) => `    · 冗余：${p}（清单里有、后端菜单没有 ⇒ 疑似 404 或已下线）`)
    ].join('\n')
    console.error(`❌ 共享清单对账出现基线外差异：\n${detail}`)
    console.error('   动作：把页面补进 route-list.mjs（并同步补该页判据），或带理由登记进豁免表。')
  }
  return { pages, report, verdict, hasProblem, failClosed: null }
}
