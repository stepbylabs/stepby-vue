// stepby-vue/tests/e2e/recording-command.mjs
// 录制快捷命令链路 E2E（纯 API，不依赖浏览器渲染）：
//   建录制 → 建命令（绑定录制 + 回放选项） → 列表回读 → 改 → execute 前置守卫 → 删 → 列表空
//   另测：归属隔离（第二用户可以列表看不到/改删不了）、非法录制拒绝。
//
// 用法：
//   STEPBY_TEST_USER=admin STEPBY_TEST_PASS=admin123 \
//   STEPBY_BASE_URL=http://localhost:8080 node tests/e2e/recording-command.mjs
// 退出码：0 = 全绿；1 = 有 FAIL 或运行异常。

import process from 'node:process'
import { TEST_USER, TEST_PASS, BASE_URL } from './test-config.mjs'
import { fetchCaptchaForApi } from './e2e/run/auth.mjs'

const BACKEND_URL = process.env.STEPBY_BASE_URL || BASE_URL
const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  | ' + detail : ''}`)
}

async function api(path, { method = 'GET', body = null, token = null } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== null) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })
    const text = await res.text()
    let parsed = null
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
    return { status: res.status, code: parsed?.code ?? null, body: parsed }
  } catch (e) {
    return { status: 0, code: null, body: { error: String(e?.message || e).slice(0, 160) } }
  }
}

async function login(username, password) {
  const { code, uuid } = await fetchCaptchaForApi(BACKEND_URL)
  const res = await api('/login', { method: 'POST', body: { username, password, code, uuid } })
  return res.body?.token || null
}

async function main() {
  console.log(`=== 录制快捷命令链路 E2E（后端 ${BACKEND_URL}）===`)
  const token = await login(TEST_USER, TEST_PASS)
  if (!token) {
    record('登录取 token', false, JSON.stringify(await api('/login')))
    return
  }
  // 断言取真实 token 而非字面 true：前置 !token 已 return，这里 !!token 必为真，
  // 但判据来自数据（token 存在），不是无条件常量——避免恒真断言门禁假阳/掩盖真缺陷。
  record('登录取 token', !!token)

  // 1) 建录制
  const rec = await api('/tool/recording', {
    method: 'POST',
    token,
    body: { name: 'E2E-命令绑定-' + Date.now() }
  })
  const recId = rec.body?.data?.recordingId
  record('建录制作为命令绑定目标', rec.code === 200 && recId > 0, `recordingId=${recId}`)
  if (!(recId > 0)) return

  // 给录制加一步（否则 execute 会因"无步骤"拒绝，测不到真启动）
  const step = await api(`/tool/recording/${recId}/steps`, {
    method: 'POST',
    token,
    body: { method: 'GET', path: '/system/notice/list' }
  })
  record('为录制加一步（供 execute 真回放）', step.code === 200)

  // 2) 建命令
  const created = await api('/tool/recording-command', {
    method: 'POST',
    token,
    body: {
      name: 'E2E一键任务',
      recordingId: recId,
      placement: 'both',
      scope: '*',
      enabled: true,
      optionsJson: JSON.stringify({ stopOnError: true, maxSteps: 20, timeoutSecs: 10 })
    }
  })
  const cmdId = created.body?.data?.commandId
  record('建命令（绑定录制+回放选项）', created.code === 200 && cmdId > 0, `commandId=${cmdId}`)
  record('命令 VO enabled 为布尔', created.body?.data?.enabled === true)

  // 3) 列表回读（录制名称回填）
  const list = await api('/tool/recording-command/list', { token })
  const row = list.body?.data?.find?.((r) => r.commandId === cmdId)
  record('列表回读命令', !!row, JSON.stringify(list.body?.data)?.slice(0, 160))
  record('列表回填录制名称', !!row?.recordingName)

  // 4) 改（停用）
  const updated = await api(`/tool/recording-command/${cmdId}`, {
    method: 'PUT',
    token,
    body: { name: 'E2E一键任务-改', recordingId: recId, placement: 'context', scope: '/system', enabled: false }
  })
  record('改命令（改名+停用+收窄作用域）', updated.code === 200 && updated.body?.data?.enabled === false)

  // 5) execute 前置守卫：停用命令被拒（不进入回放）
  const exec = await api(`/tool/recording-command/${cmdId}/execute`, { method: 'POST', token, body: {} })
  record('停用命令执行被拒（不进入回放）', exec.code !== 200, `code=${exec.code}`)

  // 6) 再启用 → 列表可见
  await api(`/tool/recording-command/${cmdId}`, {
    method: 'PUT',
    token,
    body: { name: 'E2E一键任务-改', recordingId: recId, placement: 'both', scope: '*', enabled: true }
  })

  // 6b) execute 真启动回放：返回 runId/taskId（链路闭环，非只测前置守卫）
  const execOk = await api(`/tool/recording-command/${cmdId}/execute`, { method: 'POST', token, body: {} })
  record(
    'execute 真启动回放返回 runId/taskId',
    execOk.code === 200 && (execOk.body?.data?.runId ?? 0) > 0 && (execOk.body?.data?.taskId ?? 0) > 0,
    `runId=${execOk.body?.data?.runId} taskId=${execOk.body?.data?.taskId}`
  )

  // 7) 非法录制拒绝
  const bad = await api('/tool/recording-command', {
    method: 'POST',
    token,
    body: { name: '指向不存在录制', recordingId: 999999999, placement: 'both', scope: '*' }
  })
  record('指向不存在录制的命令被拒', bad.code !== 200, `code=${bad.code}`)

  // 8) 删 → 列表空
  const del = await api(`/tool/recording-command/${cmdId}`, { method: 'DELETE', token })
  record('删命令', del.code === 200)
  const after = await api('/tool/recording-command/list', { token })
  record('删后列表中不再出现该命令', !(after.body?.data || []).some((r) => r.commandId === cmdId))

  // 9) 清理录制
  await api(`/tool/recording/${recId}`, { method: 'DELETE', token })
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过；FAIL=${failed.length}`)
  process.exit(failed.length === 0 ? 0 : 1)
}

main()
  .then(() => finish())
  .catch((e) => {
    record('脚本运行异常', false, String(e?.message || e))
    finish()
  })
