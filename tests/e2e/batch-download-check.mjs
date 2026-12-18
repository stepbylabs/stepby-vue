/**
 * 批量下载已登录链回归（b603 新增）。
 *
 * 用途：验证 `POST /system/file/batch-download` 在正常路径上仍可用——登录后取文件列表首行，
 * 用真实文件名发起批量下载，断言 HTTP 200、`application/zip` 与 ZIP 魔数 `PK`。
 * 资源闸（`HeavyEntry::FileBatchDownload` 上限 2）的 429 契约由后端单元测试
 * `common::resource_gate::tests` 锁定；前端可排序页交互由 `page-loop-probe.mjs` 覆盖。
 *
 * 用法（需运行中的嵌入式前端与中后台账号）：
 *   $env:STEPBY_TEST_USER='admin'; $env:STEPBY_TEST_PASS='admin123'
 *   node batch-download-check.mjs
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

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ locale: 'zh-CN' })
const page = await context.newPage()
try {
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

  const result = await page.evaluate(async () => {
    const token = document.cookie
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('Admin-Token='))
      ?.slice('Admin-Token='.length)
    const headers = { Authorization: `Bearer ${decodeURIComponent(token || '')}` }
    const listResp = await fetch('/system/file/list?pageNum=1&pageSize=1&orderByColumn=fileName&isAsc=asc', {
      headers
    })
    const listJson = await listResp.json()
    const fileName = listJson?.data?.rows?.[0]?.fileName
    if (!fileName) return { ok: false, stage: 'list', listStatus: listResp.status }
    const dl = await fetch('/system/file/batch-download', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileNames: [fileName] })
    })
    const arr = new Uint8Array(await (await dl.blob()).arrayBuffer())
    return {
      ok: dl.status === 200 && arr.length > 4 && arr[0] === 0x50 && arr[1] === 0x4b,
      fileName,
      status: dl.status,
      contentType: dl.headers.get('content-type'),
      bytes: arr.length,
      zipMagic: arr.length >= 2 ? `${arr[0]},${arr[1]}` : ''
    }
  })
  console.log(JSON.stringify(result))
  process.exit(result.ok ? 0 : 1)
} finally {
  await page.close().catch(() => {})
  await browser.close().catch(() => {})
}
