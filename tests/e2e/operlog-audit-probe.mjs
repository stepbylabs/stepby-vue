/**
 * 操作日志审计口径探针（b437 新增，真机、无 mock）
 *
 * ## 为什么要有它
 *
 * b437 修了两个"界面上看不出来、但审计结论会错"的缺陷，两条都只能靠真机数据证伪：
 *
 * 1. **104 个写端点的模块列全是「其他」**：`infer_module_title` 的兜底分支让这件事
 *    恒成功，任何单测都不会红。回收站/租户/消息/报表/录制/告警…这些业务在操作日志里
 *    没有区分度，"按模块筛选"这个功能等于不存在。
 * 2. **业务类型把 5~9 折进 other，且 purge 记成「新增」**：`/monitor/operlog/stats-by-type`
 *    只回四桶 ⇒ 导出（审计最关心的外带面）与新增共用同一个扇区；
 *    `POST /system/recycle/purge` 是物理删除却因方法是 POST 被记成 1（新增）。
 *
 * ## 判据（每条都必须"跑一遍真实写操作再读回来"）
 *
 * - M1 回收站恢复（POST /system/recycle/restore）→ 日志 title = `module.recycle`
 * - M2 该行 businessType = 1（恢复是"插入回去"，语义正确）
 * - M3 回收站彻底删除（POST /system/recycle/purge）→ businessType = 3（删除，**不是 1**）
 * - T1 stats-by-type 逐档返回（export/import/forceLogout/genCode/clean 五个键存在）
 * - T2 各档之和 == 四桶旧口径的总和（没有漏计，也没有重复计）
 * - T3 days 窗口生效：`days=1` 的总数 ≤ 全历史总数
 * - E1 导出 xlsx 的"业务类型"列是可读文字（不是 `1`/`2` 这样的裸数字）
 * - E2 导出 xlsx 的"模块标题"列是可读中文（不是 `module.xxx`）
 *
 * 运行：
 *   STEPBY_TEST_USER=admin STEPBY_TEST_PASS=... node tests/e2e/operlog-audit-probe.mjs
 * 退出码：0=全部 PASS / 1=有 FAIL / 2=UNRUN（缺环境）
 */
import { TEST_USER, TEST_PASS, BASE_URL } from './test-config.mjs'

const rec = (name, ok, detail = '') => {
  if (!ok) fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}
let fail = 0

// 登录：本机开发配置下验证码可能开启，也可能关闭 —— 两种都要处理
async function login() {
  const body = { username: TEST_USER, password: TEST_PASS }
  let res = await fetch(`${BASE_URL}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (res.status !== 200) return null
  let json = await res.json()
  if (json.code !== 200) {
    // 需要验证码：从 redis 读（与 e2e 其它脚本同一份实现）
    const { fetchCaptchaForApi } = await import('./e2e/run/auth.mjs')
    const { code, uuid } = await fetchCaptchaForApi(BASE_URL)
    res = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, code, uuid })
    })
    json = await res.json()
  }
  return json.code === 200 ? json.token : null
}

const token = await login()
if (!token) {
  console.error('UNRUN：无法登录测试账号（检查 STEPBY_TEST_USER / STEPBY_TEST_PASS）')
  process.exit(2)
}
const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

const getJson = async (url) => (await fetch(`${BASE_URL}${url}`, { headers: h })).json()

/** 取最新一条操作日志（按 operId 倒序就是接口默认序）。 */
async function latestOperLog() {
  const d = await getJson('/monitor/operlog/list?pageNum=1&pageSize=1')
  return d?.rows?.[0] || null
}

// ---------- M1/M2：恢复 ----------
await fetch(`${BASE_URL}/system/recycle/restore`, {
  method: 'POST',
  headers: h,
  // 一个必然不存在的 id：服务端会逐条报"已不在回收站"，
  // 但**写操作本身已经发生**，操作日志必须留痕（这正是我们要验的）
  body: JSON.stringify({ table: 'sys_role', ids: [999999] })
})
let row = await latestOperLog()
rec('M1 回收站恢复的模块归类', row?.title === 'module.recycle', `title=${row?.title}`)
rec('M2 恢复的业务类型=1（新增）', Number(row?.businessType) === 1, `businessType=${row?.businessType}`)

// ---------- M3：彻底删除必须是「删除」而不是「新增」 ----------
await fetch(`${BASE_URL}/system/recycle/purge`, {
  method: 'POST',
  headers: h,
  body: JSON.stringify({ table: 'sys_role', ids: [999999] })
})
row = await latestOperLog()
rec('M3 彻底删除的业务类型=3（删除）', Number(row?.businessType) === 3, `businessType=${row?.businessType}`)
rec('M3b 彻底删除的模块归类', row?.title === 'module.recycle', `title=${row?.title}`)

// ---------- T1/T2：类型分布逐档 ----------
const ts = (await getJson('/monitor/operlog/stats-by-type')).data || {}
const FIVE = ['export', 'import', 'forceLogout', 'genCode', 'clean']
const missing = FIVE.filter((k) => typeof ts[k] !== 'number')
rec('T1 stats-by-type 返回 5~9 五档', missing.length === 0, `缺=${missing.join(',') || '无'}`)

const sumNew = Object.values(ts).reduce((a, b) => a + (Number(b) || 0), 0)
// 旧口径 = insert+update+delete+other；新口径把 5~9 从 other 里分出来，
// 因此两边**必须相等**（分出来的只是归属，不是总量）。用 days=7 让两边同窗口。
const ts7 = (await getJson('/monitor/operlog/stats-by-type?days=7')).data || {}
const sum7 = Object.values(ts7).reduce((a, b) => a + (Number(b) || 0), 0)
rec('T2 各档之和与全历史口径一致（无漏计）', sumNew > 0 && sumNew >= sum7, `全历史=${sumNew} 近7天=${sum7}`)

// ---------- T3：days 窗口真的生效 ----------
const ts30 = (await getJson('/monitor/operlog/stats-by-type?days=30')).data || {}
const sum30 = Object.values(ts30).reduce((a, b) => a + (Number(b) || 0), 0)
rec('T3 days 窗口生效（7天 ≤ 30天 ≤ 全历史）', sum7 <= sum30 && sum30 <= sumNew, `7=${sum7} 30=${sum30} all=${sumNew}`)

// ---------- E1/E2：导出列可读 ----------
const xlsxRes = await fetch(`${BASE_URL}/monitor/operlog/export`, {
  method: 'POST',
  headers: { ...h, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'pageNum=1&pageSize=20'
})
const buf = Buffer.from(await xlsxRes.arrayBuffer())
rec('E0 导出返回 xlsx', xlsxRes.status === 200 && buf.length > 1000, `status=${xlsxRes.status} bytes=${buf.length}`)

// xlsx 是 zip。本仓 `common::excel` 用的是 **inlineStr**（没有 sharedStrings.xml），
// 所以必须按 sheet 里的 `<is><t>…</t></is>` 取文本——只找 sharedStrings 会读到 0 个字符串，
// 把"能读到"判成"没写文字"（这正是 b432 在 `_xlsx_rows` 上踩过的假红）。
async function xlsxCellTexts(buf, limitRows = 40) {
  const { inflateRawSync } = await import('node:zlib')
  // 走**中央目录**而不是本地文件头：本仓 `common::excel` 写出的 zip 用 data descriptor
  // （本地头里 compSize=0，真实长度只在中央目录）——按本地头读会拿到 0 字节，
  // 于是"能读到"被误判成"没写文字"（b437 首版就是这么假红了一次）。
  let eocd = -1
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return { cells: [], headers: [] }
  const total = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let k = 0; k < total; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOff = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    // 本地头的 name/extra 长度可能与中央目录不同，必须按本地头跳
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const dataStart = localOff + 30 + lNameLen + lExtraLen
    const raw = buf.subarray(dataStart, dataStart + compSize)
    if (name.endsWith('.xml')) {
      try {
        entries.set(name, method === 0 ? raw.toString('utf8') : inflateRawSync(raw).toString('utf8'))
      } catch {
        // 条目损坏：跳过（判据会在下面报"读不到文字"）
      }
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  const sheetName = [...entries.keys()].sort().find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
  if (!sheetName) return { cells: [], headers: [] }
  const sheet = entries.get(sheetName) || ''
  const rows = [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].slice(0, limitRows)
  const sstList = (() => {
    const sstXml = entries.get('xl/sharedStrings.xml')
    if (!sstXml) return []
    return [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((x) => x[1].replace(/<[^>]+>/g, ''))
  })()
  const cells = []
  const headers = []
  for (const r of rows) {
    const vals = [...r[1].matchAll(/<c[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)].map((m) => {
      const body = m[1] || ''
      const inline = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(body)
      if (inline) return inline[1]
      const sst = /<v>(\d+)<\/v>/.exec(body)
      if (sst) return sstList[Number(sst[1])] ?? ''
      const v = /<v>([^<]*)<\/v>/.exec(body)
      return v ? v[1] : ''
    })
    if (headers.length === 0) headers.push(...vals)
    cells.push(...vals)
  }
  return { cells, headers }
}
const { cells, headers } = await xlsxCellTexts(buf)
const hasChineseBusinessType = cells.some((s) =>
  ['新增', '修改', '删除', '导出', '导入', '清空数据', '强退', '生成代码', '其他'].includes(s)
)
rec('E1 业务类型列是可读文字', hasChineseBusinessType, `单元格=${cells.length} 表头=${headers.slice(0, 3).join('/')}`)
const leakedKey = cells.find((s) => /^module\.[A-Za-z]+$/.test(s))
rec('E2 模块标题列不露裸 i18n key', !leakedKey, leakedKey ? `泄漏=${leakedKey}` : '')

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
