/**
 * b446 真机探针：两条独立主张，一个文件两个腿组。
 *
 * ## A 组：webHook 的 `status` 写入侧必须拒收非法值
 *
 * 派发链只取 `status = '0'`（`repository::sys_web_hook::find_all_enabled`，
 * `sys_web_hook.rs:52`）。修复前 `normalize` 只给默认值、不校验值域，
 * DTO 也只限长度 ⇒ 走 `POST /monitor/webHook` 能写入 `"7"` 这类值
 * ⇒ 该回调**永不投递且无任何报错**。
 *
 * 三条腿（缺一条都不算闭合）：
 * 1. **拒收**：`status="7"` 走新增必须 400（修复前是 200 + 落库）；
 * 2. **放行**：`status="1"` 走新增必须 200 且落库为 `1`（闸不能误伤正常路径）；
 * 3. **部分更新不被污染**：编辑时不传 status，原值必须保持。
 *
 * ## B 组：内置字典英文不得被按 `dict_code` 打串
 *
 * `ensure_builtin_dict_label_en` 原先按 `dict_code` 定位 UPDATE，而 `dict_code`
 * 是历史分配的主键 ⇒ 老库里 `sys_normal_disable / 0 / 正常`（`dict_code=1`）
 * 被写成了 `sys_user_sex / 0 / 男` 的英文 **`Male`**。前端 `resolveDictOptions`
 * 是 `labelEn || labelZh`（非空即采用）⇒ **en-US 界面把「正常」显示成「Male」**。
 *
 * 判据（直接读接口，等价于前端拿到的数据）：
 * - `sys_normal_disable` 每一行的 `dictLabelEn` 都必须是 `Enabled`/`Disabled`；
 * - `sys_user_sex` 的「男」必须仍是 `Male`（别把对照类型也改坏）。
 *
 * 用法：node tests/e2e/webhook-status-probe-b446.mjs
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const BACK = process.env.BACK_URL || 'http://localhost:8080'
const OUT = process.env.OUT || 'D:/tmp/b446_webhook_probe.json'
const USER = process.env.E2E_USER || 'admin'
const PASS = process.env.E2E_PASS || 'admin123'

const log = (...a) => console.log('[b446]', ...a)

async function readCaptcha(uuid) {
  const pass = process.env.REDIS_PASSWORD || 'stepby123'
  const auth = `-a ${pass} --no-auth-warning`
  await new Promise((r) => setTimeout(r, 300))
  const key = execSync(`docker exec stepby-redis redis-cli ${auth} --raw --scan --pattern "captcha:${uuid}:*"`, {
    encoding: 'utf-8',
    timeout: 10000
  })
    .trim()
    .split('\n')[0]
  if (!key) throw new Error('redis 里读不到验证码键')
  return execSync(`docker exec stepby-redis redis-cli ${auth} --raw get "${key}"`, {
    encoding: 'utf-8',
    timeout: 10000
  }).trim()
}

async function apiLogin() {
  const cap = await fetch(`${BACK}/captchaImage`, { signal: AbortSignal.timeout(10000) })
  const capData = await cap.json()
  let body = { username: USER, password: PASS }
  if (capData.captchaEnabled) {
    body = { ...body, code: await readCaptcha(capData.uuid), uuid: capData.uuid }
  }
  const resp = await fetch(`${BACK}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  if (data.code !== 200 || !data.token) throw new Error(`登录失败：${data.code} ${data.msg}`)
  return data.token
}

function authH(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}

/** 新增一个最小可用的 webhook（targetUrl 用 localhost，走不到 SSRF 拦截的白名单外）。 */
async function addHook(token, name, status) {
  const payload = {
    hookName: name,
    // 不能用 127.0.0.1/localhost：SSRF 闸明确拒收内网/保留地址（实测 400
    // 「禁止访问内网/保留地址 127.0.0.1」）。用公网域名，且本探针从不真的发送。
    targetUrl: 'https://example.com/webhook-probe',
    eventTypes: 'notice.published',
    subscribedEvents: 'notice.published',
    contentType: 'json',
    timeoutSecs: 5
  }
  if (status !== undefined) payload.status = status
  const resp = await fetch(`${BACK}/monitor/webHook`, {
    method: 'POST',
    headers: authH(token),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json().catch(() => ({ code: -1, msg: 'non-json' }))
  return { httpStatus: resp.status, code: data.code, msg: data.msg, data: data.data }
}

async function listHooks(token, hookName) {
  const resp = await fetch(
    `${BACK}/monitor/webHook/list?pageNum=1&pageSize=50&hookName=${encodeURIComponent(hookName)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) }
  )
  const data = await resp.json()
  return data?.rows || data?.data?.rows || []
}

async function editHook(token, hook) {
  const resp = await fetch(`${BACK}/monitor/webHook`, {
    method: 'PUT',
    headers: authH(token),
    body: JSON.stringify(hook),
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json().catch(() => ({ code: -1 }))
  return { httpStatus: resp.status, code: data.code, msg: data.msg }
}

async function delHook(token, id) {
  const resp = await fetch(`${BACK}/monitor/webHook/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json().catch(() => ({ code: -1 }))
  return data.code === 200
}

/** 读一个字典类型（与前端 `useDict` 走同一接口，等价于页面拿到的数据）。 */
async function getDict(token, dictType) {
  const resp = await fetch(`${BACK}/system/dict/data/type/${dictType}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  })
  const data = await resp.json()
  return (data.data || []).map((d) => ({
    code: d.dictCode,
    value: d.dictValue,
    zh: d.dictLabel,
    en: d.dictLabelEn
  }))
}

/**
 * B 组：内置字典英文不得按 `dict_code` 打串。
 *
 * 这里刻意断言**每一行**而不是"随便有一行对"：真机上 `sys_normal_disable/0`
 * 有重复行（`dict_code` 1 与 6），修复前 code=1 是 `Male`、code=6 是 `Enabled`——
 * 只要任一行错，前端 `resolveDictOptions` 的 `find` 取首个匹配就可能拿到错的那行。
 */
async function checkDictEnglish(token) {
  const expect = {
    sys_normal_disable: { 0: 'Enabled', 1: 'Disabled' },
    sys_user_sex: { 0: 'Male', 1: 'Female' }
  }
  const problems = []
  const snapshot = {}
  for (const [type, mapping] of Object.entries(expect)) {
    const rows = await getDict(token, type)
    snapshot[type] = rows
    for (const r of rows) {
      const want = mapping[r.value]
      if (want !== undefined && r.en !== want) {
        problems.push(`${type}/${r.value}（dictCode=${r.code}）en=${JSON.stringify(r.en)} 应为 ${JSON.stringify(want)}`)
      }
    }
  }
  return { ok: problems.length === 0, problems, snapshot }
}

const main = async () => {
  const result = { steps: [], verdict: null }
  const step = (name, data) => {
    log(name, JSON.stringify(data))
    result.steps.push({ name, ...data })
  }
  const created = []
  const stamp = Date.now()

  const token = await apiLogin()
  step('apiLogin', { ok: true })

  try {
    // ── 腿 1：非法 status 必须被拒（HTTP 400，不是 200 + 落库）
    const badName = `b446-bad-${stamp}`
    const bad = await addHook(token, badName, '7')
    step('addWithInvalidStatus', bad)
    const badRejected = bad.code === 400 || bad.httpStatus === 400
    if (!badRejected) {
      // 若真落库了，记下来（这正是缺陷证据），并立刻清掉避免留垃圾
      const rows = await listHooks(token, badName)
      step('invalidStatusLeaked', {
        count: rows.length,
        statuses: rows.map((r) => r.status)
      })
      for (const r of rows) await delHook(token, r.id)
    }

    // ── 腿 2：合法 status="1" 必须 200 且原样落库
    const okName = `b446-ok-${stamp}`
    const okAdd = await addHook(token, okName, '1')
    step('addWithValidStatus', okAdd)
    const okRows = await listHooks(token, okName)
    for (const r of okRows) created.push(r.id)
    const storedStatus = okRows[0]?.status
    step('validStatusStored', { found: okRows.length, status: storedStatus })

    // ── 腿 3：编辑时不传 status，原值必须保持（不得被默认值 '0' 覆盖）
    let preserved = null
    if (okRows[0]) {
      const row = okRows[0]
      const editRes = await editHook(token, {
        id: row.id,
        hookName: `${okName}-renamed`,
        targetUrl: row.targetUrl,
        hookName2: undefined
      })
      step('editWithoutStatus', editRes)
      const after = await listHooks(token, `${okName}-renamed`)
      preserved = after[0]?.status
      step('statusAfterEditWithoutIt', { status: preserved, expect: '1' })
    }

    const legs = {
      rejectsInvalid: badRejected,
      acceptsValid: okAdd.code === 200 && storedStatus === '1',
      preservesOnPartialEdit: preserved === '1'
    }
    step('legsA', legs)

    // ── B 组：字典英文不得串到别的类型
    const dictCheck = await checkDictEnglish(token)
    step('legsB_dictEnglish', { ok: dictCheck.ok, problems: dictCheck.problems, snapshot: dictCheck.snapshot })

    const allOk = Object.values(legs).every(Boolean) && dictCheck.ok
    result.verdict = allOk
      ? 'PASS：A 组（非法值 400 / 合法值落库为 1 / 部分编辑不改 status）+ B 组（内置字典英文无串行）'
      : `FAIL：A=${JSON.stringify(legs)} B=${JSON.stringify(dictCheck.problems)}`
  } finally {
    for (const id of created) await delHook(token, id).catch(() => false)
    step('cleanup', { deleted: created.length })
    writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf-8')
    log('RESULT_FILE', OUT)
  }

  log(result.verdict)
  if (!String(result.verdict).startsWith('PASS')) process.exitCode = 1
}

main().catch((e) => {
  console.error('[b446] 探针异常：', e)
  process.exitCode = 2
})
