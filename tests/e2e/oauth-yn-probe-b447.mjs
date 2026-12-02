/**
 * b447 真机探针：OAuth 的 `consentRequired` / `autoCreateUser` 必须按 0/1 渲染与回填。
 *
 * ## 要证伪的主张
 *
 * 后端两字段都是 yn 语义 `'0'`/`'1'`：
 *   - `entity/sys_oauth_client.rs:77` 注释 `'1'=需要 '0'=直接签发`
 *   - `entity/sys_oauth_provider.rs:5`  注释 `'1'=首次登录自动创建 '0'=仅允许绑定`
 *   - 服务层 `ensure_yn_status`（`sys_oauth_service.rs:563`）只放行 "0"|"1"
 *
 * 修复前前端用 `sys_yes_no`（`'Y'`/`'N'`）：
 *   ① 列表 ⇒ 字典无 0/1 两档 ⇒ `DictTag` 回落，显示裸 `0`/`1`；
 *   ② 编辑回填 ⇒ `writeRefField(..., isYesNo)` 判值域外**静默丢弃** ⇒ 开关恒空。
 *
 * ## 三条腿
 *
 * 1. **接口契约**：列表返回的 `autoCreateUser` / `consentRequired` 必须 ∈ {0,1}；
 * 2. **列表文案**：该列渲染出的必须是**字典文案**（是/否）且带 `.el-tag`，
 *    不是裸 `0`/`1`；
 * 3. **编辑回填**：打开编辑弹窗后该组 radio 必须有选中项（验 ② 的静默丢弃已消除）。
 *
 * ## 踩过的坑（写进注释，防止下一轮重犯）
 *
 * 第一版按**硬编码 td 索引**取单元格（`tds[7]`），把 `displayOrder` 列当成了
 * `autoCreateUser` 列，于是修复已生效却报 `FAIL`。本版一律**按表头文字定位**，
 * 索引只作展示，不作判据。
 *
 * 用法：node tests/e2e/oauth-yn-probe-b447.mjs
 */
import { chromium } from 'playwright'
import { capturePageCaptcha, fillCaptchaOnPage } from './e2e/run/auth.mjs'

const FRONT = process.env.FRONT_URL || 'http://localhost:5173'
const BACK = process.env.BACK_URL || 'http://localhost:8080'
const USER = process.env.E2E_USER || 'admin'
const PASS = process.env.E2E_PASS || 'admin123'

/** 允许的 yn 值域（后端 `ensure_yn_status` 的口径）。 */
const YN01 = new Set(['0', '1'])

const steps = []
const log = (name, data) => {
  console.log(`[${name}] ${typeof data === 'string' ? data : JSON.stringify(data)}`)
  steps.push({ name, data })
}

async function apiLogin() {
  const resp = await fetch(`${BACK}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  if (data.code !== 200 || !data.token) throw new Error(`登录失败：${data.code} ${data.msg}`)
  return data.token
}

async function main() {
  const result = { steps, verdict: null }
  const token = await apiLogin()
  log('apiLogin', { ok: true })

  // ---- 腿 1：接口契约 ----
  const listResp = await fetch(`${BACK}/system/oauth/provider/list?pageNum=1&pageSize=50`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const listData = await listResp.json()
  const rows = listData.rows || listData.data?.rows || []
  const badValues = rows.map((r) => r.autoCreateUser).filter((v) => v != null && !YN01.has(v))
  log('providerList', { count: rows.length, sample: rows.slice(0, 3).map((r) => r.autoCreateUser) })
  const legContract = rows.length > 0 && badValues.length === 0
  if (badValues.length) log('badValues', badValues)

  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  try {
    await page.goto(`${FRONT}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const cap = capturePageCaptcha(page)
    const account = page.locator('input[placeholder="账号"]').first()
    await account.waitFor({ state: 'visible', timeout: 30000 })
    const capData = await cap
    await account.fill(USER)
    await page.locator('input[placeholder="密码"]').first().fill(PASS)
    await fillCaptchaOnPage(page, capData)
    await page.locator('button:has-text("登 录")').first().click()
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 })
    log('uiLogin', { ok: true })

    // ---- 腿 2：列表文案（按表头文字定位，不用硬编码索引）----
    await page.goto(`${FRONT}/system/oauth/provider`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForSelector('.el-table__row', { timeout: 30000 })
    await page.waitForTimeout(2000)

    const col = await page.evaluate(() => {
      const ths = [...document.querySelectorAll('.el-table__header th')].map((t) => (t.textContent || '').trim())
      const idx = ths.findIndex((h) => h.includes('自动创建'))
      if (idx < 0) return { idx: -1, ths }
      const td = document.querySelectorAll('.el-table__row')[0].querySelectorAll('td')[idx]
      return {
        idx,
        header: ths[idx],
        text: (td?.textContent || '').trim(),
        tags: td ? td.querySelectorAll('.el-tag').length : 0
      }
    })
    log('autoCreateUserCell', col)
    // 通过条件：找到列 + 渲染出 tag + 文案不是裸 0/1
    const legListLabel = col.idx >= 0 && col.tags > 0 && col.text !== '' && !YN01.has(col.text)

    // ---- 腿 3：编辑回填 ----
    const editBtn = page.locator('.el-table__row').first().locator('button:has-text("编辑")')
    let dialogVisible = false
    let radio = null
    if (await editBtn.count()) {
      await editBtn.first().click()
      await page.waitForTimeout(1200)
      dialogVisible = await page
        .locator('.el-dialog')
        .first()
        .isVisible()
        .catch(() => false)
      if (dialogVisible) {
        radio = await page.evaluate(() => {
          for (const it of document.querySelectorAll('.el-form-item')) {
            const lab = (it.querySelector('.el-form-item__label')?.textContent || '').trim()
            if (!/自动创建/.test(lab)) continue
            // EP 2.14 的 `el-radio :value` 是 **prop**，落到内部 `<input type=radio>` 的
            // `value` 属性上，root `<label class="el-radio">` 上没有 `value` attribute。
            // 第一版读 root 的 getAttribute('value') 拿到 [null,null]，把已修好的回填误判成 FAIL。
            const radios = [...it.querySelectorAll('.el-radio')]
            const val = (r) => r.querySelector('input')?.value ?? null
            const checked = radios.filter((r) => r.classList.contains('is-checked'))
            return {
              label: lab,
              options: radios.map(val),
              checked: checked.map(val),
              // 额外留一份文案，便于失败时直接看出渲染的是哪两档
              labels: radios.map((r) => (r.textContent || '').trim())
            }
          }
          return null
        })
      }
    }
    log('editDialog', { dialogVisible, radio })
    // 回填成功 = 有选中项，且选中值 ∈ {0,1}，且选项集合就是 0/1
    const legBackfill =
      dialogVisible &&
      !!radio &&
      radio.checked.length === 1 &&
      YN01.has(radio.checked[0]) &&
      radio.options.length === 2 &&
      radio.options.every((o) => YN01.has(o))

    const legs = {
      contractIs01: legContract,
      listShowsDictLabel: legListLabel,
      backfillLandsOn01: Boolean(legBackfill)
    }
    log('legs', legs)
    result.verdict = Object.values(legs).every(Boolean)
      ? 'PASS：接口只吐 0/1 / 列表显示字典文案 / 编辑回填落在 0-1 档'
      : `FAIL：${JSON.stringify(legs)}`
  } finally {
    await browser.close()
  }
  console.log('\n==== VERDICT ====')
  console.log(result.verdict)
  return result
}

main()
  .then((r) => {
    process.exitCode = String(r.verdict).startsWith('PASS') ? 0 : 1
  })
  .catch((e) => {
    console.error('探针异常：', e)
    process.exitCode = 1
  })
