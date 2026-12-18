/**
 * 剩余已支持排序列的前端接线回归（b605 新增）。
 *
 * 后端排序白名单已开放而前端表头漏写 `sortable="custom"` 的展示列补齐后，
 * 逐页点击真实表头，断言下发 `orderByColumn=<列>`、HTTP 200 且只发一次请求：
 * - 告警规则 id；登录日志 infoId/ipaddr/status；“我的登录” ipaddr；
 * - 操作日志 operId/title/businessType/operIp/status；变更留痕 action；
 * - 岗位管理 status；用户管理 loginDate。
 * 另验证“我的登录”重置时恢复 loginTime 降序、单次请求且表头箭头回到 loginTime。
 *
 * 用法（需运行中的嵌入式前端与中后台账号）：
 *   $env:STEPBY_TEST_USER='admin'; $env:STEPBY_TEST_PASS='admin123'
 *   node sortable-completion-check.mjs
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const BASE = process.env.STEPBY_BASE_URL || 'http://localhost:8080'
const USER = process.env.STEPBY_TEST_USER
const PASS = process.env.STEPBY_TEST_PASS
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!USER || !PASS) {
  console.error('缺少 STEPBY_TEST_USER / STEPBY_TEST_PASS')
  process.exit(2)
}

const checks = []
function check(name, ok, detail) {
  checks.push({ name, ...detail, ok: Boolean(ok) })
}

function normBtnRe(text) {
  return new RegExp(
    text
      .split('')
      .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s*')
  )
}

function sortableHeaders(scope) {
  return scope.locator('.el-table__header th:has(.caret-wrapper)')
}

async function gotoPage(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  await sleep(700)
}

async function mainTable(page) {
  const table = page.locator('.el-table:visible').first()
  await table.waitFor({ state: 'visible', timeout: 12000 })
  await sortableHeaders(table).first().waitFor({ state: 'visible', timeout: 8000 })
  return table
}

async function captureGet(page, api, action, settleMs = 450) {
  const urls = []
  const onReq = (req) => {
    if (req.method() === 'GET' && req.url().includes(api)) urls.push(req.url())
  }
  page.on('request', onReq)
  try {
    const respPromise = page
      .waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(api), { timeout: 12000 })
      .catch(() => null)
    await action()
    const resp = await respPromise
    await sleep(settleMs)
    const first = urls[0] ? new URL(urls[0]) : null
    return {
      count: urls.length,
      status: resp ? resp.status() : null,
      orderByColumn: first ? first.searchParams.get('orderByColumn') : null,
      isAsc: first ? first.searchParams.get('isAsc') : null,
      pageNum: first ? first.searchParams.get('pageNum') : null
    }
  } finally {
    page.off('request', onReq)
  }
}

async function checkHeaderSort(page, scope, api, index, expectedProp) {
  const headers = sortableHeaders(scope)
  const total = await headers.count()
  if (index >= total) {
    return { count: 0, status: null, orderByColumn: null, isAsc: null, total }
  }
  const res = await captureGet(page, api, () => headers.nth(index).click())
  const propOk = expectedProp === undefined ? Boolean(res.orderByColumn) : res.orderByColumn === expectedProp
  return { ...res, total, ok: res.count === 1 && res.status === 200 && propOk }
}

async function verifyPageColumns(page, cfg) {
  await gotoPage(page, cfg.path)
  for (const col of cfg.columns) {
    const table = await mainTable(page)
    const r = await checkHeaderSort(page, table, cfg.api, col.index, col.prop)
    check(col.name, r.ok && r.total === cfg.total, { ...r, expectedTotal: cfg.total })
  }
}

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1500, height: 950 } })
const page = await context.newPage()
try {
  // ---- 登录 ----
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 20000 }).catch(() => {})
  await sleep(1200)
  const cb = page.locator('button:has-text("同意")').first()
  if (await cb.isVisible({ timeout: 500 }).catch(() => false)) await cb.click({ timeout: 1500 }).catch(() => {})
  await page
    .locator('input[placeholder="账号"], input[placeholder="Username"], input[name="username"]')
    .first()
    .fill(USER)
  await page
    .locator('input[placeholder="密码"], input[placeholder="Password"], input[type="password"]')
    .first()
    .fill(PASS)
  await page
    .locator('button:has-text("登 录"), button:has-text("登录"), button:has-text("Login"), button[type="submit"]')
    .first()
    .click()
    .catch(() => {})
  await page.waitForURL((u) => !u.toString().includes('/login'), { timeout: 15000 }).catch(() => {})
  await sleep(1200)
  if (page.url().includes('/login')) throw new Error(`登录失败，仍停留 ${page.url()}`)

  // ---- 1. 各主列表的新接线列 ----
  const pages = [
    {
      path: '/monitor/alert',
      api: '/monitor/alert/list',
      total: 5,
      columns: [{ name: 'alert.id', index: 0, prop: 'id' }]
    },
    {
      path: '/monitor/logininfor',
      api: '/monitor/logininfor/list',
      total: 5,
      columns: [
        { name: 'logininfor.infoId', index: 0, prop: 'infoId' },
        { name: 'logininfor.ipaddr', index: 2, prop: 'ipaddr' },
        { name: 'logininfor.status', index: 3, prop: 'status' }
      ]
    },
    {
      path: '/system/log/operlog',
      api: '/monitor/operlog/list',
      total: 8,
      columns: [
        { name: 'operlog.operId', index: 0, prop: 'operId' },
        { name: 'operlog.title', index: 1, prop: 'title' },
        { name: 'operlog.businessType', index: 2, prop: 'businessType' },
        { name: 'operlog.operIp', index: 4, prop: 'operIp' },
        { name: 'operlog.status', index: 5, prop: 'status' }
      ]
    },
    {
      path: '/system/log/auditChange',
      api: '/system/audit-change/list',
      total: 4,
      columns: [{ name: 'auditChange.action', index: 1, prop: 'action' }]
    },
    {
      path: '/system/post',
      api: '/system/post/list',
      total: 6,
      columns: [{ name: 'post.status', index: 4, prop: 'status' }]
    },
    {
      path: '/system/user',
      api: '/system/user/list',
      total: 7,
      columns: [{ name: 'user.loginDate', index: 5, prop: 'loginDate' }]
    }
  ]
  for (const cfg of pages) await verifyPageColumns(page, cfg)

  // ---- 2. 我的登录面板：ipaddr 可排 + 重置恢复 loginTime desc / 单请求 / 箭头归位 ----
  const myInitPromise = page
    .waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/monitor/my-login/list'), {
      timeout: 12000
    })
    .catch(() => null)
  await gotoPage(page, '/monitor/logininfor')
  const myInit = await myInitPromise
  const myTab = page.locator('.el-tabs__item').filter({ hasText: '我的登录' }).first()
  await myTab.click()
  await sleep(500)
  let myTable = await mainTable(page)
  const myIp = await checkHeaderSort(page, myTable, '/monitor/my-login/list', 2, 'ipaddr')
  check('mylogin.ipaddr', myIp.ok && myIp.total === 3 && Boolean(myInit) && myInit.status() === 200, {
    ...myIp,
    initStatus: myInit ? myInit.status() : null
  })

  myTable = await mainTable(page)
  const statusSort = await checkHeaderSort(page, myTable, '/monitor/my-login/list', 1, 'status')
  check('mylogin.status', statusSort.ok && statusSort.total === 3, statusSort)

  const resetBtn = page
    .locator('form.el-form:visible button')
    .filter({ hasText: normBtnRe('重置') })
    .first()
  const myReset = await captureGet(page, '/monitor/my-login/list', () => resetBtn.click())
  const resetOk =
    myReset.count === 1 &&
    myReset.status === 200 &&
    myReset.orderByColumn === 'loginTime' &&
    (myReset.isAsc === 'desc' || myReset.isAsc === 'descending')
  check('mylogin.resetDefaultSortOnce', resetOk, myReset)
  myTable = await mainTable(page)
  const myHeaders = sortableHeaders(myTable)
  const firstAria = await myHeaders.nth(0).getAttribute('aria-sort')
  const statusAria = await myHeaders.nth(1).getAttribute('aria-sort')
  check(
    'mylogin.resetArrowBackToLoginTime',
    firstAria === 'descending' && statusAria !== 'descending' && statusAria !== 'ascending',
    { firstAria, statusAria }
  )

  const failed = checks.filter((c) => !c.ok)
  console.log(JSON.stringify({ ok: failed.length === 0, total: checks.length, failed: failed.length, checks }, null, 2))
  process.exit(failed.length === 0 ? 0 : 1)
} finally {
  await page.close().catch(() => {})
  await browser.close().catch(() => {})
}
