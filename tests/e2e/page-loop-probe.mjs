/**
 * 十轮逐页循环探针（b602 新增）。
 *
 * 把 72 条路由按固定 10 组切分，每组一轮，真实登录后逐页采集：
 *   - 页面可测动作清单（按钮/可排序列/表格/标签页/空态/表单控件）
 *   - 浏览器运行信号（console warning/error、pageerror、requestfailed、HTTP>=400、业务码!=200）
 *   - 交互信号（toast 弹层、服务端排序点击是否真实发出 orderByColumn 请求、遮罩残留）
 *   - 后端日志增量（WARN/ERROR）
 *   - 数据库增量（操作日志异常态、登录失败、前端错误上报、关键表行数）
 *
 * 用法：
 *   node page-loop-probe.mjs --selftest           # 纯合成，核对 10 组覆盖 72 条路由无重无漏
 *   node page-loop-probe.mjs --group=1            # 跑第 1 轮（7~9 页）
 *   node page-loop-probe.mjs --routes=/system/post,/system/dict --out=reports/page-loop/manual.json
 */
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { ROUTES } from './route-list.mjs'
import { DB_PATH } from './db-path.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const BASE = process.env.STEPBY_BASE_URL || 'http://localhost:8080'
const FRONTEND_URL = process.env.FRONTEND_URL || process.env.STEPBY_UI_URL || BASE
const USER = process.env.STEPBY_TEST_USER
const PASS = process.env.STEPBY_TEST_PASS
const BACKEND_LOG =
  process.env.STEPBY_BACKEND_LOG || path.join(HERE, '..', '..', '..', 'stepby-axum', 'logs', 'b602_backend.log')
const OUT_DIR = path.join(HERE, 'reports', 'page-loop')

/** 10 组固定切分：并集必须等于 route-list 的 72 条，禁止漏页/重页 */
export const GROUPS = [
  ['/index', '/dashboard', '/workbench/index', '/system/user', '/system/role', '/system/dept', '/system/menu'],
  [
    '/system/post',
    '/system/dict',
    '/system/dict-data/index/1',
    '/system/config',
    '/system/notice',
    '/system/notice-center',
    '/system/file'
  ],
  [
    '/system/log/operlog',
    '/system/msg/channel',
    '/system/msg/template',
    '/system/msg/log',
    '/system/oauth/provider',
    '/system/oauth/client',
    '/system/report/index'
  ],
  [
    '/system/report/sub',
    '/system/webHook/index',
    '/system/webHook/log',
    '/system/recycle',
    '/monitor/online',
    '/monitor/job',
    '/monitor/cache'
  ],
  [
    '/monitor/audit-dashboard',
    '/monitor/ip-location',
    '/monitor/health',
    '/monitor/logininfor',
    '/monitor/logtail',
    '/monitor/observability',
    '/monitor/rateLimit'
  ],
  [
    '/monitor/backup',
    '/monitor/task',
    '/monitor/frontendError',
    '/tool/pat',
    '/monitor/server',
    '/system/flow/todo',
    '/system/flowDefinition'
  ],
  [
    '/system/tenant',
    '/system/log/auditChange',
    '/system/aiConfig',
    '/system/uploadConfig',
    '/system/dataRule',
    '/system/oauth/scimGroup',
    '/system/reportDataset'
  ],
  [
    '/system/reportDashboard',
    '/monitor/aiHistory',
    '/monitor/alert',
    '/tenant-space/my-domain',
    '/tenant-space/my-nav',
    '/tool/build',
    '/tool/gen'
  ],
  [
    '/tool/swagger',
    '/tool/http-debugger',
    '/tool/shortcuts',
    '/tool/help',
    '/tool/changelog',
    '/tool/about',
    '/tool/reportBoard'
  ],
  [
    '/tool/recording',
    '/user/profile/index',
    '/user/profile/msgPref',
    '/user/profile/oauth',
    '/user/profile/pat',
    '/user/profile/resetPwd',
    '/user/profile/totp',
    '/user/profile/userAvatar',
    '/user/profile/userInfo'
  ]
]

const SORT_REQUIRED_ROUTES = new Set([
  '/system/post',
  '/system/config',
  '/system/dict',
  '/system/dict-data/index/1',
  '/system/msg/channel',
  '/system/msg/template',
  '/system/report/index',
  '/system/report/sub',
  '/monitor/job',
  '/monitor/backup',
  '/monitor/rateLimit',
  '/system/oauth/provider',
  '/system/webHook/index',
  '/tool/gen',
  '/tool/recording',
  '/monitor/alert',
  '/monitor/logininfor',
  '/system/log/operlog',
  '/system/log/auditChange',
  '/system/user'
])
const EXT_NOISE_RE =
  /chrome-extension:\/\/|moz-extension:\/\/|ms-browser-extension:\/\/|Loading the font '[^']*(chrome-extension|moz-extension)|Content Security Policy directive:[^\n]*(chrome-extension|moz-extension)/i
const DB_WATCH = [
  'sys_oper_log',
  'sys_logininfor',
  'sys_frontend_error',
  'sys_web_hook_log',
  'sys_audit_change',
  'sys_user',
  'sys_post',
  'sys_job',
  'sys_config',
  'sys_dict_type',
  'sys_notice',
  'sys_oauth_provider'
]

function validateGroups() {
  const all = GROUPS.flat()
  const set = new Set(all)
  const problems = []
  if (GROUPS.length !== 10) problems.push(`组数=${GROUPS.length}，期望 10`)
  if (set.size !== all.length) problems.push(`组内存在重复路由：${all.length - set.size} 条`)
  const listed = new Set(ROUTES)
  const missing = ROUTES.filter((r) => !set.has(r))
  const extra = all.filter((r) => !listed.has(r))
  if (missing.length) problems.push(`漏扫路由：${missing.join(',')}`)
  if (extra.length) problems.push(`清单外路由：${extra.join(',')}`)
  const badSort = [...SORT_REQUIRED_ROUTES].filter((r) => !listed.has(r))
  if (badSort.length) problems.push(`排序必达路由不在清单内：${badSort.join(',')}`)
  return {
    ok: problems.length === 0,
    problems,
    total: all.length,
    routes: ROUTES.length,
    sortRequired: SORT_REQUIRED_ROUTES.size
  }
}

function readBackendLog() {
  try {
    return fs.readFileSync(BACKEND_LOG, 'utf8').split(/\r?\n/)
  } catch {
    return []
  }
}

function dbSnapshot() {
  const snap = { tables: {}, counts: {} }
  let db
  try {
    db = new DatabaseSync(DB_PATH)
    for (const t of DB_WATCH) {
      const row = db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS m, COUNT(*) AS c FROM ${t}`).get()
      snap.tables[t] = Number(row.m)
      snap.counts[t] = Number(row.c)
    }
  } catch (e) {
    snap.error = String(e.message || e)
  } finally {
    db?.close?.()
  }
  return snap
}

function dbDelta(before, after) {
  const delta = { counts: {}, newRows: {}, errors: [] }
  let db
  try {
    db = new DatabaseSync(DB_PATH)
    for (const t of DB_WATCH) {
      const prev = before.tables?.[t]
      const cur = after.tables?.[t]
      const added = typeof prev === 'number' && typeof cur === 'number' ? cur - prev : null
      delta.counts[t] = { before: before.counts?.[t], after: after.counts?.[t], added }
      if (t === 'sys_oper_log' && added > 0) {
        const rows = db
          .prepare(
            'SELECT rowid, oper_id, title, oper_name, status, error_msg, oper_url FROM sys_oper_log WHERE rowid > ? ORDER BY rowid'
          )
          .all(prev)
        delta.newRows[t] = rows.map((r) => ({ id: r.oper_id, title: r.title, status: r.status, url: r.oper_url }))
        for (const r of rows)
          if (String(r.status) !== '0')
            delta.errors.push(
              `oper_log error: ${r.title || r.oper_url} status=${r.status} ${String(r.error_msg || '').slice(0, 120)}`
            )
      } else if (t === 'sys_logininfor' && added > 0) {
        const rows = db
          .prepare(
            'SELECT rowid, info_id, user_name, status, msg, login_location FROM sys_logininfor WHERE rowid > ? ORDER BY rowid'
          )
          .all(prev)
        delta.newRows[t] = rows.map((r) => ({ id: r.info_id, user: r.user_name, status: r.status, msg: r.msg }))
        for (const r of rows)
          if (String(r.status) === '1') delta.errors.push(`logininfor failure: ${r.user_name} ${r.msg}`)
      } else if (t === 'sys_frontend_error' && added > 0) {
        const rows = db
          .prepare(
            'SELECT rowid, id, level, source, name, message, page_url, create_time FROM sys_frontend_error WHERE rowid > ? ORDER BY rowid'
          )
          .all(prev)
        const realErrors = rows.filter((r) => {
          if (
            String(r.source || '').toLowerCase() === 'vital' ||
            String(r.name || '').toUpperCase() === 'TTFB' ||
            ['FCP', 'LCP', 'CLS', 'INP', 'FID'].includes(String(r.name || '').toUpperCase())
          )
            return false
          return (
            ['error', 'fatal', 'warn', 'warning'].includes(String(r.level || '').toLowerCase()) ||
            String(r.source || '').toLowerCase() !== 'vital'
          )
        })
        delta.telemetry = { ...(delta.telemetry || {}), frontendVital: rows.length - realErrors.length }
        delta.newRows[t] = realErrors.slice(0, 10).map((r) => ({
          id: r.id,
          level: r.level,
          source: r.source,
          name: r.name,
          message: String(r.message || '').slice(0, 160),
          page: r.page_url || ''
        }))
        if (realErrors.length)
          delta.errors.push(
            `frontend_error real rows=${realErrors.length}: ${realErrors
              .slice(0, 3)
              .map((r) => `${r.name}:${String(r.message || '').slice(0, 60)}`)
              .join(' | ')}`
          )
      } else if (t === 'sys_web_hook_log' && added > 0) {
        const rows = db
          .prepare(
            'SELECT rowid, id, status, status_code FROM sys_web_hook_log WHERE rowid > ? ORDER BY rowid LIMIT 20'
          )
          .all(prev)
        delta.newRows[t] = rows.map((r) => ({ id: r.id, status: r.status, code: r.status_code }))
        for (const r of rows)
          if (String(r.status) !== '0' && String(r.status) !== '1')
            delta.errors.push(`webhook_log unexpected status=${r.status}`)
      }
    }
  } catch (e) {
    delta.errors.push(`dbDelta error: ${String(e.message || e)}`)
  } finally {
    db?.close?.()
  }
  return delta
}

async function login(page) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle', timeout: 20000 }).catch(() => {})
  await sleep(1200)
  const cb = page.locator('button:has-text("同意")').first()
  if (await cb.isVisible({ timeout: 500 }).catch(() => false)) await cb.click({ timeout: 1500 }).catch(() => {})
  const u = page.locator('input[placeholder="账号"], input[placeholder="Username"], input[name="username"]').first()
  await u.waitFor({ state: 'visible', timeout: 10000 })
  await u.fill(USER)
  const p = page.locator('input[placeholder="密码"], input[placeholder="Password"], input[type="password"]').first()
  await p.fill(PASS)
  await page
    .locator('button:has-text("登 录"), button:has-text("登录"), button:has-text("Login"), button[type="submit"]')
    .first()
    .click()
    .catch(() => {})
  await page.waitForURL((u2) => !u2.toString().includes('/login'), { timeout: 15000 }).catch(() => {})
  await sleep(1500)
  if (page.url().includes('/login')) throw new Error(`登录失败，仍停留 ${page.url()}`)
}

async function collectPageInfo(page) {
  return page.evaluate(() => {
    const norm = (t) =>
      String(t || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 48)
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      return (
        r.width > 0 &&
        r.height > 0 &&
        s.display !== 'none' &&
        s.visibility !== 'hidden' &&
        r.bottom > 0 &&
        r.top < innerHeight + 200
      )
    }
    const buttons = []
    const seenBtn = new Set()
    for (const el of document.querySelectorAll('button, [role="button"], a.el-button, .el-button')) {
      if (!visible(el)) continue
      const label = norm(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent)
      const key = `${label}|${el.disabled || el.getAttribute('aria-disabled') === 'true'}`
      if (seenBtn.has(key) || (!label && !el.querySelector('svg'))) continue
      seenBtn.add(key)
      buttons.push({
        label: label || '<icon-only>',
        disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true')
      })
    }
    const headers = []
    for (const th of document.querySelectorAll('th')) {
      if (!visible(th)) continue
      const label = norm(th.innerText)
      const sortable = th.classList.contains('is-sortable') || !!th.querySelector('.caret-wrapper')
      if (label) headers.push({ label, sortable, cls: th.className })
    }
    const tables = [...document.querySelectorAll('.el-table')].filter(visible).map((t) => ({
      rows: t.querySelectorAll('tbody tr.el-table__row').length,
      sortableHeaders: [...t.querySelectorAll('th.is-sortable')].filter(visible).length
    }))
    const tabs = [...document.querySelectorAll('.el-tabs__item')]
      .filter(visible)
      .map((e) => norm(e.innerText))
      .filter(Boolean)
    const dialogs = [...document.querySelectorAll('.el-dialog, .el-drawer')]
      .filter(visible)
      .map((e) =>
        norm(
          e.querySelector('.el-dialog__title, .el-drawer__title, header')?.textContent ||
            e.getAttribute('aria-label') ||
            ''
        )
      )
    const emptyStates = [...document.querySelectorAll('.el-empty, .el-table__empty-text')].filter(visible).length
    const forms = document.querySelectorAll('form').length
    const inputs = [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')].filter(visible).length
    const datePickers = [...document.querySelectorAll('.el-date-editor')].filter(visible).length
    const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    const inHorizontalScroller = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p)
        if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true
      }
      return false
    }
    const clippedControls = [...document.querySelectorAll('button, .el-button')].filter(visible).filter((el) => {
      if (el.closest('.el-table') || inHorizontalScroller(el)) return false
      const r = el.getBoundingClientRect()
      return r.right > innerWidth + 1 || r.left < -1
    })
    const clippedSamples = clippedControls.slice(0, 5).map((el) => {
      const r = el.getBoundingClientRect()
      return `${norm(el.getAttribute('aria-label') || el.textContent)}@[${Math.round(r.left)},${Math.round(r.right)}/${innerWidth}]`
    })
    return {
      title: norm(document.title),
      href: location.pathname,
      bodyLen: (document.body.innerText || '').length,
      buttons,
      headers,
      tables,
      tabs,
      dialogs,
      emptyStates,
      forms,
      inputs,
      datePickers,
      overflowX,
      clippedControls: clippedControls.length,
      clippedSamples,
      toasts: (window.__probeToasts || []).slice(0, 10)
    }
  })
}

async function probeRoute(page, route) {
  const consoleMsgs = []
  const pageErrors = []
  const reqFail = []
  const badResp = []
  const bizErr = []
  const sortRequests = []
  const onConsole = (m) => {
    if (m.type() !== 'warning' && m.type() !== 'error') return
    const t = m.text()
    if (!EXT_NOISE_RE.test(t)) consoleMsgs.push(`[${m.type()}] ${t.slice(0, 240)}`)
  }
  const onPageError = (e) => {
    const s = String(e?.message || e)
    if (!EXT_NOISE_RE.test(s)) pageErrors.push(s.slice(0, 240))
  }
  const onReqFail = (r) => {
    const u = r.url()
    if (EXT_NOISE_RE.test(u)) return
    reqFail.push(`${r.failure()?.errorText || 'failed'} ${u.replace(FRONTEND_URL, '')}`.slice(0, 240))
  }
  const onResponse = async (r) => {
    const u = r.url()
    if (EXT_NOISE_RE.test(u)) return
    if (r.status() >= 400) {
      badResp.push(`${r.status()} ${r.request().method()} ${u.replace(FRONTEND_URL, '')}`)
      return
    }
    const ct = (r.headers()['content-type'] || '').toLowerCase()
    if (ct.includes('application/json')) {
      try {
        const body = await r.json()
        if (
          body &&
          typeof body === 'object' &&
          'code' in body &&
          Number(body.code) !== 200 &&
          Number(body.code) !== 0
        ) {
          bizErr.push(`code=${body.code} msg=${String(body.msg || '').slice(0, 100)} ${u.replace(FRONTEND_URL, '')}`)
        }
      } catch {}
    }
  }
  const onRequest = (req) => {
    const u = req.url()
    if (/orderByColumn=|isAsc=/.test(u) || /\/list(\?|$)/.test(u)) {
      try {
        const q = new URL(u, FRONTEND_URL).searchParams
        if (q.has('orderByColumn') || q.has('isAsc'))
          sortRequests.push(`${req.method()} ${u.replace(FRONTEND_URL, '')}`)
      } catch {}
    }
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)
  page.on('requestfailed', onReqFail)
  page.on('response', onResponse)
  page.on('request', onRequest)
  const rec = { route, signals: [], info: null, sortProbe: null, overlayLeftover: 0 }
  try {
    await page.goto(`${FRONTEND_URL}${route}`, { waitUntil: 'networkidle', timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(600)
    await page.evaluate(() => document.querySelectorAll('.stepby-tour-mask').forEach((e) => e.remove()))
    rec.info = await collectPageInfo(page)
    // 安全交互：点击第一个可排序列，验证是否真的发出服务端排序请求（不改数据）
    const firstSort = page.locator('th.is-sortable').first()
    if (await firstSort.isVisible({ timeout: 600 }).catch(() => false)) {
      const before = page.url()
      await firstSort.click({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(700)
      rec.sortProbe = {
        clicked: true,
        requests: [...sortRequests],
        urlChanged: page.url() !== before,
        required: SORT_REQUIRED_ROUTES.has(route)
      }
      const headerLabel = (await firstSort.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 30)
      rec.sortProbe.header = headerLabel
      if (rec.sortProbe.required && sortRequests.length === 0) rec.signals.push('sortWireMissing')
      await page.evaluate(() => document.querySelectorAll('.stepby-tour-mask').forEach((e) => e.remove()))
    }
    rec.overlayLeftover = await page.evaluate(
      () =>
        [...document.querySelectorAll('.el-overlay')].filter(
          (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'
        ).length
    )
    rec.info2 = await collectPageInfo(page)
  } catch (e) {
    rec.signals.push(`probeError: ${String(e.message || e).slice(0, 160)}`)
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
    page.off('requestfailed', onReqFail)
    page.off('response', onResponse)
    page.off('request', onRequest)
  }
  rec.console = [...new Set(consoleMsgs)]
  rec.pageErrors = [...new Set(pageErrors)]
  rec.reqFail = [...new Set(reqFail)]
  rec.badResp = [...new Set(badResp)]
  rec.bizErr = [...new Set(bizErr)]
  rec.toasts = [...new Set([...(rec.info?.toasts || []), ...(rec.info2?.toasts || [])])]
  if (rec.console.length) rec.signals.push(`console:${rec.console.length}`)
  if (rec.pageErrors.length) rec.signals.push(`pageError:${rec.pageErrors.length}`)
  if (rec.reqFail.length) rec.signals.push(`reqFail:${rec.reqFail.length}`)
  if (rec.badResp.length) rec.signals.push(`http4xx5xx:${rec.badResp.length}`)
  if (rec.bizErr.length) rec.signals.push(`bizErr:${rec.bizErr.length}`)
  if (rec.overlayLeftover > 0) rec.signals.push(`overlayLeftover:${rec.overlayLeftover}`)
  if (rec.info?.overflowX) rec.signals.push('overflowX')
  if (rec.info?.clippedControls > 0) rec.signals.push(`clippedControls:${rec.info.clippedControls}`)
  return rec
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--selftest')) {
    const v = validateGroups()
    console.log(JSON.stringify(v))
    process.exit(v.ok ? 0 : 1)
  }
  if (!USER || !PASS) {
    console.error('缺少 STEPBY_TEST_USER / STEPBY_TEST_PASS')
    process.exit(2)
  }
  const groupArg = args.find((a) => a.startsWith('--group='))?.split('=')[1]
  const routesArg = args.find((a) => a.startsWith('--routes='))?.split('=')[1]
  const outArg = args.find((a) => a.startsWith('--out='))?.split('=')[1]
  const group = groupArg ? Number(groupArg) : routesArg ? null : 1
  const routes = routesArg
    ? routesArg
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : GROUPS[group - 1]
  if (!routes) {
    console.error(`无效 --group=${groupArg}`)
    process.exit(2)
  }
  const roundTag = group ? `round-${String(group).padStart(2, '0')}` : 'manual'
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const outFile = outArg ? path.resolve(HERE, outArg) : path.join(OUT_DIR, `${roundTag}.json`)

  const logBefore = readBackendLog().length
  const dbBefore = dbSnapshot()
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => {
    window.__probeToasts = []
    const collect = (root) => {
      const nodes = root.querySelectorAll ? root.querySelectorAll('.el-message, .el-notification') : []
      for (const n of nodes) {
        const t = String(n.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160)
        if (t && !window.__probeToasts.includes(t)) window.__probeToasts.push(t)
      }
    }
    const start = () => {
      collect(document)
      new MutationObserver((ms) =>
        ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && collect(n)))
      ).observe(document.body, { childList: true, subtree: true })
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
    else start()
  })
  const page = await context.newPage()
  const report = {
    generatedAt: new Date().toISOString(),
    group,
    routes,
    loginOk: false,
    pages: [],
    backendLogDelta: [],
    dbDelta: null,
    summary: {}
  }
  try {
    await login(page)
    report.loginOk = true
    let idx = 0
    for (const route of routes) {
      idx++
      const started = Date.now()
      const rec = await probeRoute(page, route)
      report.pages.push(rec)
      const i = rec.info || {}
      const btnCount = i.buttons?.length || 0
      const tableRows = (i.tables || []).reduce((a, t) => a + t.rows, 0)
      const sortReq = rec.sortProbe?.requests?.length || 0
      console.log(
        `[${roundTag} ${idx}/${routes.length}] ${route} btn=${btnCount} tables=${(i.tables || []).length} rows=${tableRows} sortReq=${sortReq} toast=${rec.toasts.length} sig=${rec.signals.length ? rec.signals.join(',') : '0'} (${Date.now() - started}ms)`
      )
    }
  } finally {
    await page.close().catch(() => {})
    await browser.close().catch(() => {})
  }
  const logLines = readBackendLog().slice(logBefore)
  report.backendLogDelta = logLines.filter((l) => /\b(WARN|ERROR)\b/.test(l)).map((l) => l.slice(0, 260))
  const dbAfter = dbSnapshot()
  report.dbDelta = dbDelta(dbBefore, dbAfter)
  const signalPages = report.pages.filter((p) => p.signals.length > 0).length
  const allSignals = report.pages.flatMap((p) => p.signals.map((s) => `${p.route}:${s}`))
  report.summary = {
    pages: report.pages.length,
    signalPages,
    allSignals,
    backendWarnError: report.backendLogDelta.length,
    dbErrors: report.dbDelta?.errors || [],
    loginOk: report.loginOk
  }
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8')
  console.log(
    `ROUND=${roundTag} pages=${report.summary.pages} signalPages=${signalPages} backendWarnError=${report.summary.backendWarnError} dbErrors=${report.summary.dbErrors.length} out=${outFile}`
  )
  if (report.summary.allSignals.length || report.summary.dbErrors.length || !report.loginOk)
    console.log(`SIGNALS=${JSON.stringify(report.summary.allSignals.slice(0, 20))}`)
  process.exit(report.loginOk && report.summary.allSignals.length === 0 && report.summary.dbErrors.length === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
