import { createRequire } from 'node:module'
// 回归锁（b602）：敏感限流按 HTTP 方法生效——读接口不消耗严格写档（GET 不应 429），
// 写接口仍受独立档位保护（POST 第 6 次命中 429）。需要 STEPBY_TEST_USER / STEPBY_TEST_PASS。
const require = createRequire('D:/Projects/stepby/stepby-vue/tests/e2e/package.json')
const { chromium } = require('playwright')

const base = process.env.STEPBY_BASE_URL || 'http://localhost:8080'
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ locale: 'zh-CN' })
const page = await context.newPage()
try {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 20000 })
  const u = page.locator('input[placeholder="账号"], input[placeholder="Username"], input[name="username"]').first()
  await u.waitFor({ state: 'visible', timeout: 10000 })
  await u.fill(process.env.STEPBY_TEST_USER || 'admin')
  await page
    .locator('input[placeholder="密码"], input[placeholder="Password"], input[type="password"]')
    .first()
    .fill(process.env.STEPBY_TEST_PASS || 'admin123')
  await page
    .locator('button:has-text("登 录"), button:has-text("登录"), button:has-text("Login"), button[type="submit"]')
    .first()
    .click()
    .catch(() => {})
  await page.waitForURL((x) => !x.toString().includes('/login'), { timeout: 15000 })
  await page.waitForTimeout(1200)
  const token = (await context.cookies()).find((c) => c.name === 'Admin-Token')?.value
  if (!token) throw new Error('Admin-Token cookie missing')
  const hit = (method, body) =>
    page.evaluate(
      async ({ method, body, token }) => {
        const r = await fetch('/prod-api/system/user/profile/tokens', {
          method,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body)
        })
        return r.status
      },
      { method, body, token }
    )
  const getStatuses = []
  for (let i = 0; i < 12; i++) getStatuses.push(await hit('GET'))
  const postStatuses = []
  for (let i = 0; i < 7; i++) postStatuses.push(await hit('POST', {}))
  console.log(JSON.stringify({ getStatuses, postStatuses }))
  const getOk = getStatuses.every((s) => s === 200)
  const writeFirstOk = postStatuses.slice(0, 5).every((s) => s !== 429)
  const writeSixthLimited = postStatuses[5] === 429
  console.log(`RESULT getAll200=${getOk} postFirst5Not429=${writeFirstOk} postSixth429=${writeSixthLimited}`)
  process.exitCode = getOk && writeFirstOk && writeSixthLimited ? 0 : 1
} finally {
  await browser.close()
}
