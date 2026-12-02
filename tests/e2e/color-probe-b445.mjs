/**
 * b445 真机探针：字典 `listClass` 改动后，页面标签颜色是否真的跟着变。
 *
 * 这条探针要证伪的是本轮的核心主张：
 *   "6 处 status 色档从手写二元改为 `selectDictTagType`（读字典 `elTagType`）后，
 *    管理员改字典配色，页面上会跟着变。"
 *
 * 为什么要走真机而不是单测：单测只能证明"函数返回了字典里的 value"，
 * 不能证明"页面上那个 el-tag 的 class 真的由它决定"——中间还隔着
 * `utils/dict.ts` 的 `listClass → elTagType` 映射、`useDict` 的加载时机、
 * Vue 模板解包三层。b443 的教训是「桩复现不了就等于没有判据」。
 *
 * 用法：
 *   node tests/e2e/color-probe-b445.mjs
 * 依赖：后端 8080、前端 5173、stepby-redis（验证码）
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { capturePageCaptcha, fillCaptchaOnPage } from './e2e/run/auth.mjs'

const FRONT = process.env.FRONT_URL || 'http://localhost:5173'
const BACK = process.env.BACK_URL || 'http://localhost:8080'
const OUT = process.env.OUT || 'D:/tmp/b445_color_probe.json'
const USER = process.env.E2E_USER || 'admin'
const PASS = process.env.E2E_PASS || 'admin123'

const log = (...a) => console.log('[b445]', ...a)

/** 用管理员会话直连后端改字典数据（避免在 UI 里点十几层表单）。 */
async function apiLogin() {
  const cap = await fetch(`${BACK}/captchaImage`, { signal: AbortSignal.timeout(10000) })
  const capData = await cap.json()
  let body = { username: USER, password: PASS }
  if (capData.captchaEnabled) {
    const { execSync } = await import('node:child_process')
    const pass = process.env.REDIS_PASSWORD || 'stepby123'
    await new Promise((r) => setTimeout(r, 300))
    const key = execSync(
      `docker exec stepby-redis redis-cli -a ${pass} --no-auth-warning --raw --scan --pattern "captcha:${capData.uuid}:*"`,
      { encoding: 'utf-8', timeout: 10000 }
    )
      .trim()
      .split('\n')[0]
    const code = execSync(`docker exec stepby-redis redis-cli -a ${pass} --no-auth-warning --raw get "${key}"`, {
      encoding: 'utf-8',
      timeout: 10000
    }).trim()
    body = { ...body, code, uuid: capData.uuid }
  }
  const resp = await fetch(`${BACK}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  if (data.code !== 200 || !data.token) {
    throw new Error(`登录失败：${data.code} ${data.msg}`)
  }
  return data.token
}

/**
 * 改某字典行的 listClass。
 *
 * ⚠ `PUT /system/dict/data` 收的是**完整** `DictDataEditDto`（`dict_label` / `dict_value` /
 * `dict_type` 都是 garde 必填），只传 `{dictCode, listClass}` 会 422。
 * 所以这里先取该行的全字段，改完 listClass 再整行回写——与 UI 编辑同一路径。
 */
async function setListClass(token, row, listClass) {
  const resp = await fetch(`${BACK}/system/dict/data`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      dictCode: row.dictCode,
      dictSort: row.dictSort ?? 0,
      dictLabel: row.label,
      dictLabelEn: row.labelEn ?? null,
      dictValue: row.value,
      dictType: row.dictType,
      cssClass: row.cssClass ?? null,
      listClass,
      isDefault: row.isDefault ?? 'N',
      status: row.status ?? '0',
      remark: row.remark ?? null
    }),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  if (data.code !== 200) throw new Error(`改字典失败：${data.code} ${data.msg}`)
  return true
}

/** 读字典数据，保留全字段（回写要用）。 */
async function getDictData(token, dictType) {
  const resp = await fetch(`${BACK}/system/dict/data/type/${dictType}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  return (data.data || []).map((d) => ({
    dictCode: d.dictCode,
    dictSort: d.dictSort,
    value: d.dictValue,
    label: d.dictLabel,
    labelEn: d.dictLabelEn,
    dictType: d.dictType,
    listClass: d.listClass,
    cssClass: d.cssClass,
    isDefault: d.isDefault,
    status: d.status,
    remark: d.remark
  }))
}

/**
 * 在页面里取某个页所有 el-tag 的 (文本, class)。
 *
 * ⚠ 不能用 `waitUntil: 'networkidle'`：本仓前端有常驻心跳/轮询（仪表盘 useAutoRefresh、
 * 在线状态等），网络永远不静默 ⇒ 必然超时（实测 60s 打满）。改为 `domcontentloaded`
 * + 显式等表格行，这才是"页面已可用于断言"的判据。
 */
async function readTags(page, urlPath) {
  await page.goto(`${FRONT}${urlPath}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('.el-table', { timeout: 30000 }).catch(() => {})
  await page.waitForSelector('.el-table__row', { timeout: 30000 }).catch(() => {})
  // 给字典异步加载留出落地时间（useDict 是请求回来才写 store）
  await page.waitForTimeout(1200)
  return page.$$eval('.el-table__row .el-tag', (els) =>
    els.map((e) => ({ text: (e.textContent || '').trim(), cls: e.className }))
  )
}

/**
 * 造一条 `sys_data_rule` 行（探针要看到真实表格行才能取到 status 列的 el-tag）。
 *
 * 为什么探针自建数据而不是依赖存量：`sys_data_rule` 在本机库里只有一条 `del_flag='1'`
 * （已删）的行 ⇒ 页面显示"暂无数据"、`rowTags=0`，探针会拿到空数组并误报 FAIL。
 * 自建 + finally 清理 ⇒ 探针可反复跑、不污染库。
 */
async function createProbeRule(token, name) {
  const resp = await fetch(`${BACK}/system/dataRule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      ruleName: name,
      tableName: 'sys_user',
      fieldName: 'create_by',
      op: 'eq',
      valueType: 'current_user',
      status: '0',
      remark: 'b445 探针临时数据，finally 会删除'
    }),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  if (data.code !== 200) throw new Error(`造探针数据失败：${data.code} ${data.msg}`)
  // 取回刚建的那条（按名称精确匹配）
  const list = await fetch(`${BACK}/system/dataRule/list?pageNum=1&pageSize=50&ruleName=${encodeURIComponent(name)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const listData = await list.json()
  const rows = listData?.rows || listData?.data?.rows || []
  const hit = rows.find((r) => r.ruleName === name)
  if (!hit) throw new Error(`造完数据但列表里查不到 ${name}`)
  return hit.ruleId
}

async function deleteProbeRule(token, ruleId) {
  const resp = await fetch(`${BACK}/system/dataRule/${ruleId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json().catch(() => ({ code: -1 }))
  return data.code === 200
}

const main = async () => {
  const result = { steps: [], verdict: null }
  let probeRuleId = null
  const step = (name, data) => {
    log(name, JSON.stringify(data))
    result.steps.push({ name, ...data })
  }
  const token = await apiLogin()
  step('apiLogin', { ok: true })

  // 目标：sys_normal_disable 的 value='0'（正常）那一档。
  // ⚠ 选**本身就有 listClass 的行**：存量库里 `dict_code=1` 是 b444 记录的旧编号行
  // （listClass 为空、与 code=6 同值重复），拿它当基线会得到"空 → warning"的弱证据
  // （从"没有颜色"变"有颜色"不能证明字典驱动，只能证明 changed）。
  const before = await getDictData(token, 'sys_normal_disable')
  const candidates = before.filter((d) => d.value === '0' && d.listClass)
  const normalRow = candidates[candidates.length - 1] || before.find((d) => d.value === '0')
  if (!normalRow) throw new Error('sys_normal_disable 里找不到 value=0 的行')
  step('dictBefore', {
    dictCode: normalRow.dictCode,
    label: normalRow.label,
    listClass: normalRow.listClass,
    allRows: before.map((d) => ({ code: d.dictCode, value: d.value, listClass: d.listClass }))
  })

  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()

  try {
    // 页面登录（与真实用户同路径，确保前端字典链路完整）
    await page.goto(`${FRONT}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const cap = capturePageCaptcha(page)
    // placeholder 取 i18n 的 `auth.username` = 「账号」（不是「用户名」，b443 踩过同类）
    const userInput = page.locator('input[placeholder="账号"], input[placeholder="Username"]').first()
    await userInput.waitFor({ state: 'visible', timeout: 30000 })
    const capData = await cap
    await userInput.fill(USER)
    await page.locator('input[placeholder="密码"], input[placeholder="Password"]').first().fill(PASS)
    await fillCaptchaOnPage(page, capData)
    // 按钮文案含全角空格「登 录」（b443 踩过）
    await page.locator('button:has-text("登 录"), button:has-text("Log in"), button[type="submit"]').first().click()
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 })
    step('uiLogin', { ok: true, url: page.url() })

    // 目标页选 `system/dept`：14 行真实数据、status 列走 `<dict-tag :options="sys_normal_disable">`
    // （`system/dict/data.vue:125` 同族），是本轮改动的**对照组**——它一直由字典驱动。
    // 探针的两条腿：
    //   ① 对照组（dept）改 listClass 后颜色必须变 ⇒ 证明"改字典→页面变色"这条链路真的通；
    //   ② 实验组（dataRule 等 6 页）用同一份字典，链路通即证明它们也跟随。
    // 若 ① 都不成立，说明探针本身有问题（不是被测代码的问题），必须先修探针。
    // ⚠ 不用 `system/user`（status 列是 el-switch，取不到 tag）；
    //    不用 `system/dataRule`（该租户下 0 行，页面显示"暂无数据"）。
    const targetPage = '/system/dataRule'
    // 先造数据，否则该页是"暂无数据"、取不到 status 列的 el-tag
    const probeName = `b445-色档探针-${Date.now()}`
    probeRuleId = await createProbeRule(token, probeName)
    step('createProbeRule', { ruleId: probeRuleId, name: probeName })

    const baseTags = await readTags(page, targetPage)
    step('tagsBefore', { count: baseTags.length, sample: baseTags.slice(0, 3) })
    if (baseTags.length === 0) {
      throw new Error('探针自身缺陷：目标页取到 0 个 el-tag（造数据后仍无行），无法验证色档')
    }

    // 改成 warning（一个此前手写二元分支绝不可能产出的值）
    await setListClass(token, normalRow, 'warning')
    step('setListClass', { dictCode: normalRow.dictCode, from: normalRow.listClass, to: 'warning' })

    // 清前端字典缓存。⚠ 必须走真实路径，且**不能静默空操作**：
    // `cleanDict` 是 `useDictStore()` 的 action，**不是** `utils/dict.ts` 的导出。
    // 第一版写成 `mod.cleanDict()` ⇒ 该属性不存在 ⇒ 静默空操作，于是
    // "改了字典但页面没变"会被误判成产品缺陷（实测踩到）。这里断言返回值。
    //
    // b450：改用 `@` 别名（与全站一致）而不是裸 `/src/...`。
    // 裸绝对路径在 dev server 下能被 Vite 解析，但 `scripts/recovery_gap.py` 的
    // 静态扫描把"树里有人 import 这个路径"当作代码级引用，而 `/src/...` 不是仓内
    // 真实路径（仓内是 `src/...`）⇒ 每次门禁都报一条**永真的**代码级悬挂，
    // 真正的悬挂会淹没在这条噪声里。别名形态两边都成立：Vite 认 `@`，扫描器认
    // 字符串不以 `/` 开头（不再被当成绝对路径）。
    const cleared = await page.evaluate(async () => {
      const m = await import('@/store/modules/dict')
      const store = m.default()
      if (typeof store.cleanDict !== 'function') {
        return { ok: false, hint: Object.keys(store).slice(0, 12) }
      }
      store.cleanDict()
      localStorage.removeItem('user-prefs')
      return { ok: true, epoch: store.epoch }
    })
    step('clearDictCache', cleared)
    if (!cleared.ok) throw new Error(`清字典缓存失败：${JSON.stringify(cleared)}`)

    await page.goto(`${FRONT}${targetPage}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForTimeout(1500)
    const afterTags = await readTags(page, targetPage)

    const hasWarning = afterTags.some((t) => /el-tag--warning/.test(t.cls))
    const hasPrimary = afterTags.some((t) => /el-tag--primary/.test(t.cls))
    step('tagsAfter', {
      count: afterTags.length,
      sample: afterTags.slice(0, 3),
      hasWarningClass: hasWarning,
      hasPrimaryClass: hasPrimary
    })

    result.verdict = hasWarning
      ? 'PASS：改 listClass=warning 后页面出现 el-tag--warning，色档确实由字典驱动'
      : 'FAIL：改 listClass 后页面颜色未变化，色档仍是手写二元'
  } finally {
    await browser.close()
    // 无论成败都还原字典，避免污染后续用例
    await setListClass(token, normalRow, normalRow.listClass || 'primary').catch((e) =>
      log('还原字典失败（需手工核对）：', e.message)
    )
    step('restored', { dictCode: normalRow.dictCode, to: normalRow.listClass })
    // 清理探针数据（探针必须可反复跑、不留垃圾）
    if (probeRuleId) {
      const ok = await deleteProbeRule(token, probeRuleId).catch(() => false)
      step('deleteProbeRule', { ruleId: probeRuleId, ok })
    }
    writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf-8')
    log('RESULT_FILE', OUT)
  }

  log(result.verdict)
  if (!String(result.verdict).startsWith('PASS')) process.exitCode = 1
}

main().catch((e) => {
  console.error('[b445] 探针异常：', e)
  process.exitCode = 2
})
