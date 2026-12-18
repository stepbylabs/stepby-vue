/**
 * 子列表/弹窗服务端排序与重置排序回归（b604 新增）。
 *
 * 覆盖三层行为：
 * 1) 后端已有排序白名单但前端曾未接线的 5 个列表（代码生成主表、导入表弹窗、
 *    公告阅读用户弹窗、角色已分配用户页、角色选择用户弹窗）逐列点击表头时必须发出
 *    `orderByColumn=<列>&isAsc=<方向>` 且只发一次请求；
 * 2) 六个手写「重置恢复默认排序」页面（代码生成、调度日志、登录日志、操作日志、
 *    消息发送日志、WebHook 投递日志）点击重置后必须只发一次请求且带上显式默认排序，
 *    防止历史上「先 handleQuery 再 sort() 导致双请求」与「同列同向被取反」回归；
 * 3) 弹窗每次打开与重置都会清掉排序字段（请求不带 orderByColumn/isAsc）。
 *
 * 用法（需运行中的嵌入式前端与中后台账号）：
 *   $env:STEPBY_TEST_USER='admin'; $env:STEPBY_TEST_PASS='admin123'
 *   node sublist-sort-check.mjs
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
  checks.push({ name, ok: Boolean(ok), ...detail })
}

function normBtnRe(text) {
  return new RegExp(
    text
      .split('')
      .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s*')
  )
}

function buttonIn(scope, text) {
  return scope
    .locator('button')
    .filter({ hasText: normBtnRe(text) })
    .first()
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

/** 执行一次动作并统计期间对 api 的 GET 请求（用于同时验证参数与"只发一次"） */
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

async function checkResetDefault(page, api, expectedProp) {
  const resetBtn = page
    .locator('form.el-form button')
    .filter({ hasText: normBtnRe('重置') })
    .first()
  const res = await captureGet(page, api, () => resetBtn.click())
  return {
    ...res,
    ok: res.count === 1 && res.status === 200 && res.orderByColumn === expectedProp && res.isAsc === 'descending'
  }
}

async function checkDialogReset(dialog, api) {
  const resetBtn = dialog
    .locator('form.el-form button')
    .filter({ hasText: normBtnRe('重置') })
    .first()
  const res = await captureGet(page, api, () => resetBtn.click())
  return {
    ...res,
    ok: res.count === 1 && res.status === 200 && res.orderByColumn === null && res.isAsc === null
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

  // ---- 1. 代码生成主表：表名/表描述 + 重置恢复 createTime desc ----
  await gotoPage(page, '/tool/gen')
  let table = await mainTable(page)
  let r = await checkHeaderSort(page, table, '/tool/gen/list', 0, 'tableName')
  check('gen-main.tableName', r.ok && r.total === 4, r)
  table = await mainTable(page)
  r = await checkHeaderSort(page, table, '/tool/gen/list', 1, 'tableComment')
  check('gen-main.tableComment', r.ok, r)
  r = await checkResetDefault(page, '/tool/gen/list', 'createTime')
  check('gen-main.resetDefaultSortOnce', r.ok, r)

  // ---- 2. 代码生成导入表弹窗：两列可排 + 重置清排序 ----
  await gotoPage(page, '/tool/gen')
  await mainTable(page)
  const initialDb = page.waitForResponse((x) => x.url().includes('/tool/gen/db/list'), { timeout: 12000 })
  await buttonIn(page, '导入').click()
  await initialDb.catch(() => null)
  await sleep(500)
  let dialog = page.locator('.el-dialog:visible').last()
  await dialog.waitFor({ state: 'visible', timeout: 8000 })
  r = await checkHeaderSort(page, dialog, '/tool/gen/db/list', 0, 'tableName')
  check('gen-import.tableName', r.ok && r.total === 2, r)
  r = await checkHeaderSort(page, dialog, '/tool/gen/db/list', 1, 'tableComment')
  check('gen-import.tableComment', r.ok, r)
  r = await checkDialogReset(dialog, '/tool/gen/db/list')
  check('gen-import.resetClearsSortOnce', r.ok, r)
  await dialog
    .locator('.el-dialog__headerbtn')
    .click()
    .catch(() => {})
  await sleep(350)

  // ---- 3. 公告阅读用户弹窗：5 列可排 + 重置清排序 ----
  await gotoPage(page, '/system/notice')
  const tableReady = page.locator('.el-table:visible').first()
  await tableReady.waitFor({ state: 'visible', timeout: 12000 })
  const firstRow = page.locator('.el-table:visible .el-table__body-wrapper tbody tr').first()
  const readUsersBtn = firstRow
    .locator('button')
    .filter({ hasText: normBtnRe('阅读用户') })
    .first()
  const readUsersInit = await captureGet(page, '/system/notice/readUsers/list', () => readUsersBtn.click(), 500)
  dialog = page.locator('.el-dialog:visible').last()
  await dialog.waitFor({ state: 'visible', timeout: 8000 })
  r = await checkHeaderSort(page, dialog, '/system/notice/readUsers/list', 0, 'userName')
  check('notice-readUsers.userName', readUsersInit.status === 200 && r.ok && r.total === 5, {
    initStatus: readUsersInit.status,
    ...r
  })
  r = await checkHeaderSort(page, dialog, '/system/notice/readUsers/list', 4, 'readTime')
  check('notice-readUsers.readTime', r.ok, r)
  r = await checkDialogReset(dialog, '/system/notice/readUsers/list')
  check('notice-readUsers.resetClearsSortOnce', r.ok, r)
  await dialog
    .locator('.el-dialog__headerbtn')
    .click()
    .catch(() => {})
  await sleep(350)

  // ---- 4. 角色分配用户页 + 选择用户弹窗 ----
  await gotoPage(page, '/system/role-auth/user/2')
  table = await mainTable(page)
  r = await checkHeaderSort(page, table, '/system/role/authUser/allocatedList', 0, 'userName')
  check('role-authUser.userName', r.ok && r.total === 5, r)
  const authReset = await captureGet(page, '/system/role/authUser/allocatedList', async () => {
    await page
      .locator('form.el-form button')
      .filter({ hasText: normBtnRe('重置') })
      .first()
      .click()
  })
  check(
    'role-authUser.resetClearsSortOnce',
    authReset.count === 1 && authReset.status === 200 && authReset.orderByColumn === null && authReset.isAsc === null,
    authReset
  )

  const unallocInit = page.waitForResponse((x) => x.url().includes('/system/role/authUser/unallocatedList'), {
    timeout: 12000
  })
  await buttonIn(page, '新增').click()
  const unallocResp = await unallocInit.catch(() => null)
  await sleep(500)
  dialog = page.locator('.el-dialog:visible').last()
  await dialog.waitFor({ state: 'visible', timeout: 8000 })
  r = await checkHeaderSort(page, dialog, '/system/role/authUser/unallocatedList', 0, 'userName')
  check('role-selectUser.userName', Boolean(unallocResp) && r.ok && r.total === 5, r)
  r = await checkHeaderSort(page, dialog, '/system/role/authUser/unallocatedList', 4, 'createTime')
  check('role-selectUser.createTime', r.ok, r)
  r = await checkDialogReset(dialog, '/system/role/authUser/unallocatedList')
  check('role-selectUser.resetClearsSortOnce', r.ok, r)
  await dialog
    .locator('.el-dialog__headerbtn')
    .click()
    .catch(() => {})
  await sleep(350)

  // ---- 5. 六个手写重置页：重置显式落默认排序且只发一次请求（gen 已在上面覆盖） ----
  const resetPages = [
    { name: 'job-log', path: '/monitor/job-log/index/1', api: '/monitor/jobLog/list', defaultProp: 'createTime' },
    { name: 'logininfor', path: '/monitor/logininfor', api: '/monitor/logininfor/list', defaultProp: 'loginTime' },
    { name: 'operlog', path: '/system/log/operlog', api: '/monitor/operlog/list', defaultProp: 'operTime' },
    { name: 'msg-log', path: '/system/msg/log', api: '/system/msg/log/list', defaultProp: 'sendTime' },
    { name: 'webhook-log', path: '/system/webHook/log', api: '/monitor/webHook/log/list', defaultProp: 'createTime' }
  ]
  for (const item of resetPages) {
    await gotoPage(page, item.path)
    const scope = await mainTable(page)
    const sorted = await checkHeaderSort(page, scope, item.api, 0, undefined)
    const sortSent = sorted.count === 1 && sorted.status === 200 && Boolean(sorted.orderByColumn)
    check(`${item.name}.headerSortOnce`, sortSent, sorted)
    const reset = await checkResetDefault(page, item.api, item.defaultProp)
    check(`${item.name}.resetDefaultSortOnce`, reset.ok, reset)
  }

  const failed = checks.filter((c) => !c.ok)
  console.log(JSON.stringify({ ok: failed.length === 0, total: checks.length, failed: failed.length, checks }, null, 2))
  process.exit(failed.length === 0 ? 0 : 1)
} finally {
  await page.close().catch(() => {})
  await browser.close().catch(() => {})
}
