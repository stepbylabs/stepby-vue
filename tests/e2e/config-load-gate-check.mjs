/**
 * 配置加载失败闸运行态回归（b606 新增）。
 *
 * 用途：在真实嵌入式前端 + 真后端上拦截三处配置读取，验证“配置没读到”时页面确实
 * 关掉写/测入口，而不是拿回落默认值表单去保存/测试/触发更新：
 * 1. `/system/aiConfig` 读取失败 ⇒ 测试连接按钮禁用，且不会发出 `/aiConfig/test`；
 * 2. `/system/uploadConfig` 读取失败 ⇒ 测试连接按钮禁用，且不会发出 `/uploadConfig/test`；
 * 3. `/monitor/ip-location` 配置读取失败 ⇒ 「配置」「立即更新」按钮禁用，且无 update 请求。
 *
 * 处理器绕过 disabled 的早退由单测 `aiConfigPage.test.ts` / `uploadConfigPage.test.ts` /
 * `ipLocationPage.test.ts` 锁定；本脚本补真实构建产物与真实请求路由这一层。
 *
 * 用法（需运行中的嵌入式前端与中后台账号）：
 *   $env:STEPBY_TEST_USER='admin'; $env:STEPBY_TEST_PASS='admin123'
 *   node config-load-gate-check.mjs
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const BASE = process.env.STEPBY_BASE_URL || 'http://localhost:8080'
const USER = process.env.STEPBY_TEST_USER
const PASS = process.env.STEPBY_TEST_PASS

if (!USER || !PASS) {
  console.error('缺少 STEPBY_TEST_USER / STEPBY_TEST_PASS')
  process.exit(2)
}

const checks = []
function check(name, ok, detail = {}) {
  checks.push({ name, ok: Boolean(ok), ...detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail)}`)
}

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ locale: 'zh-CN' })
const page = await context.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 })
  const consent = page.locator('button:has-text("同意")').first()
  if (await consent.isVisible({ timeout: 500 }).catch(() => false)) await consent.click().catch(() => {})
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
  await page.waitForURL((u) => !u.toString().includes('/login'), { timeout: 20000 })
  if (page.url().includes('/login')) throw new Error(`登录失败，仍停留 ${page.url()}`)

  const failBody = JSON.stringify({ code: 500, msg: '模拟配置读取失败（b606 e2e）' })

  // 1. AI 配置读取失败
  let aiTestCalls = 0
  await page.route('**/system/aiConfig**', async (route) => {
    const req = route.request()
    // 页面路由 `/system/aiConfig` 与配置 API 同路径：只拦 XHR/fetch，放行 SPA 文档请求
    if (req.resourceType() === 'document') return route.continue()
    const path = new URL(req.url()).pathname
    if (req.method() === 'GET' && path.endsWith('/system/aiConfig')) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: failBody })
    }
    if (req.method() === 'POST' && path.endsWith('/system/aiConfig/test')) {
      aiTestCalls++
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"code":200,"msg":"ok"}' })
    }
    return route.continue()
  })
  await page.goto(`${BASE}/system/aiConfig`, { waitUntil: 'networkidle', timeout: 30000 })
  await page.waitForSelector('[data-test="ai-config-load-error"], .el-alert', { timeout: 10000 }).catch(() => {})
  const aiTestBtn = page.getByRole('button', { name: /测试连通|测试连接/ }).first()
  await aiTestBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  const aiDisabled = await aiTestBtn.isDisabled().catch(() => false)
  if (!aiDisabled) await aiTestBtn.evaluate((el) => el.click()).catch(() => {})
  await page.waitForTimeout(300)
  check('aiConfig.testButtonDisabledOnLoadFailure', aiDisabled)
  check('aiConfig.noTestRequestOnLoadFailure', aiTestCalls === 0, { aiTestCalls })
  await page.unroute('**/system/aiConfig**')

  // 2. 上传配置读取失败
  let uploadTestCalls = 0
  await page.route('**/system/uploadConfig**', async (route) => {
    const req = route.request()
    // 页面路由 `/system/uploadConfig` 与配置 API 同路径：只拦 XHR/fetch，放行 SPA 文档请求
    if (req.resourceType() === 'document') return route.continue()
    const path = new URL(req.url()).pathname
    if (req.method() === 'GET' && path.endsWith('/system/uploadConfig')) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: failBody })
    }
    if (req.method() === 'POST' && path.endsWith('/system/uploadConfig/test')) {
      uploadTestCalls++
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"code":200,"msg":"ok"}' })
    }
    return route.continue()
  })
  await page.goto(`${BASE}/system/uploadConfig`, { waitUntil: 'networkidle', timeout: 30000 })
  await page.waitForSelector('[data-test="upload-config-load-error"], .el-alert', { timeout: 10000 }).catch(() => {})
  const uploadTestBtn = page.getByRole('button', { name: /测试连通|测试连接/ }).first()
  await uploadTestBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  const uploadDisabled = await uploadTestBtn.isDisabled().catch(() => false)
  if (!uploadDisabled) await uploadTestBtn.evaluate((el) => el.click()).catch(() => {})
  await page.waitForTimeout(300)
  check('uploadConfig.testButtonDisabledOnLoadFailure', uploadDisabled)
  check('uploadConfig.noTestRequestOnLoadFailure', uploadTestCalls === 0, { uploadTestCalls })
  await page.unroute('**/system/uploadConfig**')

  // 3. IP 库配置读取失败
  let ipUpdateCalls = 0
  await page.route('**/system/ipLocation/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (req.method() === 'GET' && path.endsWith('/system/ipLocation/config')) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: failBody })
    }
    if (req.method() === 'POST' && path.endsWith('/system/ipLocation/update')) {
      ipUpdateCalls++
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"code":200}' })
    }
    return route.continue()
  })
  await page.goto(`${BASE}/monitor/ip-location`, { waitUntil: 'networkidle', timeout: 30000 })
  await page.waitForSelector('[data-test="ip-location-load-error"]', { timeout: 10000 }).catch(() => {})
  const ipConfigBtn = page.getByRole('button', { name: /^配置$/ }).first()
  const ipUpdateBtn = page.getByRole('button', { name: /立即更新/ }).first()
  await ipConfigBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  await ipUpdateBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  const ipConfigDisabled = await ipConfigBtn.isDisabled().catch(() => false)
  const ipUpdateDisabled = await ipUpdateBtn.isDisabled().catch(() => false)
  // 真实浏览器不会向 disabled button 派发 click；若 disabled 未生效则用 DOM click 触发并核验是否出网（不使用 force 选项）
  if (!ipConfigDisabled) await ipConfigBtn.evaluate((el) => el.click()).catch(() => {})
  if (!ipUpdateDisabled) await ipUpdateBtn.evaluate((el) => el.click()).catch(() => {})
  await page.waitForTimeout(300)
  const confirmVisible = await page
    .getByRole('button', { name: /确认更新|开始更新/ })
    .first()
    .isVisible()
    .catch(() => false)
  check('ipLocation.configButtonDisabledOnLoadFailure', ipConfigDisabled)
  check('ipLocation.updateButtonDisabledOnLoadFailure', ipUpdateDisabled)
  check('ipLocation.noUpdateRequestAndNoDialog', ipUpdateCalls === 0 && !confirmVisible, {
    ipUpdateCalls,
    confirmVisible
  })
  await page.unroute('**/system/ipLocation/**')

  check('noPageErrors', pageErrors.length === 0, { pageErrors })
  const failed = checks.filter((c) => !c.ok)
  console.log(`SUMMARY total=${checks.length} failed=${failed.length}`)
  process.exit(failed.length === 0 ? 0 : 1)
} finally {
  await page.close().catch(() => {})
  await browser.close().catch(() => {})
}
