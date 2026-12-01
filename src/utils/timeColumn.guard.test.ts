/**
 * 静态守卫：**模板里渲染的时间字段必须过 `parseTime`**（b428）。
 *
 * ## 立的案（真机取证）
 *
 * 后端时间列一律发 UTC 的 ISO 8601 串（`2026-12-01T04:10:53Z`，见
 * `GET /system/user/1` 的 `loginDate`/`createTime`/`updateTime` 三个字段）。
 * 浏览器 `new Date()` 会把它折成本地时刻，但**直接插值不会**——`{{ info.loginDate }}`
 * 原样吐出 `2026-12-01T04:10:53Z`：`T` 与 `Z` 都留在界面上，而且时刻显示成 UTC
 * 而不是用户所在时区（UTC+8 下差 8 小时）。这条纪律写进 `AGENTS.md` 很久了
 * （"时间列前端必须 `parseTime`"），但**一直没有判据**，于是每个新页面都可能重犯一次。
 *
 * 本轮实证：`views/system/user/view.vue` 同一个 `el-row` 里，`createTime` 与
 * `updateTime` 都走了 `parseTime`，唯独 `loginDate` 裸插值——**同一渲染分支内的
 * 三个同类字段只漏了一个**，这正是"改一处不是改一类"最容易漏的形状，也是人眼
 * 复核时最容易滑过去的地方（三行长得几乎一样）。
 *
 * ## 判据形状（两条腿，缺一不可）
 *
 * - **L1 插值腿**：模板 `{{ }}` 里，凡"数据对象的字段"且字段名以后缀 `Time`/`Date`/`At`
 *   结尾的，表达式必须出现 `parseTime(` 或 `formatTime(`。
 *   只认**属性访问**（`row.x` / `info.x` / `form.x` / `scope.row.x` …）——
 *   裸标识符 `currentDate` 是页面自己 `new Date()` 后 format 出来的字符串，不在面上；
 *   函数名 `parseTime` 本身、时长字段 `costTime`、`charAt` 这类同后缀标识符由**中文档名**
 *   之外的两道过滤挡掉（见 `NOT_A_TIMESTAMP`）。
 * - **L2 表格列腿**：`<el-table-column prop="xxxTime">` 若既没有 `formatter=` 属性、
 *   元素体内也没有 `parseTime`/`formatTime`，则该列整列渲染裸串。
 *
 * ## 反脆弱（六条）
 *
 * ① `t('xxx.time')` 这类**标签**里的字段名不参与判定（先剥 i18n 调用再匹配）——
 *    否则每个列表的表头都会被判红；② HTML 注释里的反例不参与（掩码后置空）；
 * ③ 时长/瞬时类同名后缀（`costTime`/`durationMs`/`charAt`/`currentDate`）进白名单；
 * ④ 采集面带**体量下限**（合规的 `{{ parseTime(...) }}` 少于 10 处 ⇒ 判据坏，不是真绿）；
 * ⑤ 两条腿各带合成反例自检，**变异即红**（删掉 `parseTime` 包装必须被同一条判据抓到）；
 * ⑥ `.test.ts` / `.d.ts` 不进面，避免自吞。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankHtmlComments, templateRegion } from '@/utils/listPageSurface'

const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 时间字段后缀（后端 `_time` / `_date` / `_at` 三类列名序列化后就是这三种结尾） */
const TIME_SUFFIX = /(?:Time|Date|At)$/

/** 同后缀但不是"时间戳"的标识符：函数名、时长、JS 方法、页面自格式化串 */
const NOT_A_TIMESTAMP = new Set([
  'parseTime',
  'formatTime',
  'costTime',
  'readableTime',
  'elapsedTime',
  'uptime',
  'charAt',
  'currentDate',
  'currentTime'
])

/** 数据对象的常见别名（属性访问的左值），只认这些前缀 ⇒ 裸标识符不进面 */
const DATA_OWNERS = new Set([
  'row',
  'info',
  'form',
  'record',
  'item',
  'data',
  'log',
  'session',
  'detail',
  'user',
  'current',
  'currentSession',
  'scope'
])

/** i18n 标签调用：先剥掉再判时间字段，否则每个表头 `t('x.createTime')` 都会被判红 */
const I18N_CALL = /\$?\bt(?:c|e)?\(\s*(['"])(?:(?!\1).)*\1\s*\)/g

/**
 * 合规格式化包装。白名单是**穷举**而不是前缀通配（`\w*Time\s*\(`）——通配等于放弃判据：
 * 随便一个同名的自定义函数就能把裸串原样吐回界面。
 *
 * 准入条件：函数**消费的是数值/Date 而不是后端原串**，或内部自己补了时区。
 * - `parseTime` / `formatTime`：`src/utils/stepby.ts`，识别 `T` 后补 `Z` 再折本地。
 * - `formatRelativeTime`：`views/workbench/index.vue`，入参是 `useRecentViews` 里
 *   `Date.now()` 写的毫秒数，>7 天分支 `new Date(ts).toLocaleDateString()`。
 */
const FORMATTER = /(?:parseTime|formatTime|formatRelativeTime)\s*\(/

function stripI18n(expr: string): string {
  return expr.replace(I18N_CALL, '')
}

/**
 * 从一段模板表达式里抽出"未经 `parseTime` 包装的时间字段引用"。
 *
 * 返回 `string[]`（命中的字段名），空数组 = 合规。纯函数，自检与真实采集面共用。
 */
export function unformattedTimeFields(expr: string): string[] {
  const code = stripI18n(expr)
  if (FORMATTER.test(code)) return []
  const hits: string[] = []
  // 属性访问链：`scope.row.loginDate` / `info.createTime` / `row.pwdUpdateTime!`
  const re = /\b([A-Za-z_$][\w$]*)((?:\s*\.\s*[A-Za-z_$][\w$]*)+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    const head = m[1]
    const chain = m[2]
      .split('.')
      .map((p) => p.trim())
      .filter(Boolean)
    if (!chain.length) continue
    // 左值必须是数据对象（`scope.row` 的 head 是 `scope`，也算）；否则是 `Math.max` 之类
    if (!DATA_OWNERS.has(head)) continue
    const field = chain[chain.length - 1]
    if (!TIME_SUFFIX.test(field)) continue
    if (NOT_A_TIMESTAMP.has(field)) continue
    hits.push(field)
  }
  return hits
}

/**
 * 从 `<el-table-column ...>` 开标签 + 元素体里判"整列裸渲染时间"。
 *
 * `props` 为列绑定的 `prop` 名；返回 `null` = 合规（非时间列 / 有 formatter / 体内过 parseTime）。
 */
export function verdictOnTableColumn(prop: string | null, attrs: string, body: string): string | null {
  if (!prop) return null
  if (!TIME_SUFFIX.test(prop)) return null
  if (NOT_A_TIMESTAMP.has(prop)) return null
  if (/\bformatter\s*=/.test(attrs)) return null
  if (FORMATTER.test(body)) return null
  return prop
}

interface Offence {
  file: string
  line: number
  what: string
}

/** 采集面：所有 `.vue` 的模板区（HTML 注释已置空），返回违规清单与合规样本计数 */
export function scanTree(root: string): { offences: Offence[]; compliant: number; files: number } {
  const offences: Offence[] = []
  let compliant = 0
  let files = 0

  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const fp = join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '__snapshots__') continue
        walk(fp)
        continue
      }
      if (!e.name.endsWith('.vue')) continue
      files += 1
      const raw = readFileSync(fp, 'utf8')
      const masked = blankHtmlComments(raw)
      const tpl = templateRegion(masked)

      // L1：{{ }} 插值
      for (const m of tpl.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
        const expr = m[1]
        if (FORMATTER.test(stripI18n(expr))) compliant += 1
        for (const field of unformattedTimeFields(expr)) {
          const line = masked.slice(0, tpl.indexOf(m[0])).split('\n').length
          offences.push({ file: fp, line, what: `插值 {{ ${expr.trim().slice(0, 60)} }} 的 ${field}` })
        }
      }

      // L2：el-table-column 整列
      for (const m of tpl.matchAll(/<el-table-column\b([^>]*?)(\/?)>/g)) {
        const attrs = m[1]
        if (m[2] === '/') {
          const prop = /\bprop\s*=\s*"([^"]+)"/.exec(attrs)?.[1] ?? null
          const bad = verdictOnTableColumn(prop, attrs, '')
          if (bad) {
            const line = masked.slice(0, tpl.indexOf(m[0])).split('\n').length
            offences.push({ file: fp, line, what: `自闭合列 prop="${bad}"` })
          }
          continue
        }
        // 非自闭合：取到同名闭合标签，作为"元素体"
        const rest = tpl.slice(tpl.indexOf(m[0]) + m[0].length)
        const close = rest.indexOf('</el-table-column>')
        const body = close < 0 ? rest : rest.slice(0, close)
        const prop = /\bprop\s*=\s*"([^"]+)"/.exec(attrs)?.[1] ?? null
        if (FORMATTER.test(body)) compliant += 1
        const bad = verdictOnTableColumn(prop, attrs, body)
        if (bad) {
          const line = masked.slice(0, tpl.indexOf(m[0])).split('\n').length
          offences.push({ file: fp, line, what: `表格列 prop="${bad}"` })
        }
      }
    }
  }

  walk(root)
  return { offences, compliant, files }
}

describe('模板时间字段必须过 parseTime（b428）', () => {
  it('真实源码：没有裸渲染的时间字段', () => {
    const { offences, compliant, files } = scanTree(SRC_DIR)

    // 体量下限：扫不全 ≠ 没缺口。合规样本低于 10 ⇒ 采集面走偏（模板结构变了？），本轮不作数。
    expect(files, '采集面异常：一个 .vue 都没扫到').toBeGreaterThan(50)
    expect(
      compliant,
      `采集面异常：合规的 parseTime 渲染只找到 ${compliant} 处（下限 10），判据可能整体失效`
    ).toBeGreaterThanOrEqual(10)

    const report = offences
      .map((o) => `${o.file.replace(SRC_DIR, '').replace(/\\/g, '/')}:${o.line}  ${o.what}`)
      .join('\n')
    expect(offences.length, `裸渲染时间字段：\n${report}`).toBe(0)
  })

  it('自检：插值腿能抓到缺包装、也不误伤合规写法', () => {
    // 正控——真机取证的形状：同组三个字段只有 loginDate 漏了
    expect(unformattedTimeFields('info.loginDate')).toEqual(['loginDate'])
    expect(unformattedTimeFields('scope.row.operTime')).toEqual(['operTime'])
    expect(unformattedTimeFields('row.pwdUpdateTime')).toEqual(['pwdUpdateTime'])
    expect(unformattedTimeFields('form.loginDate || "-"')).toEqual(['loginDate'])

    // 负控——合规/无关写法都不得命中
    expect(unformattedTimeFields('parseTime(info.loginDate)')).toEqual([])
    expect(unformattedTimeFields('parseTime(row.loginTime) || "-"')).toEqual([])
    expect(unformattedTimeFields("t('userView.label.createTime')")).toEqual([])
    expect(unformattedTimeFields("t('job.column.nextTime')")).toEqual([])
    expect(unformattedTimeFields('currentDate')).toEqual([])
    expect(unformattedTimeFields('form.costTime')).toEqual([])
    expect(unformattedTimeFields('str.charAt(0)')).toEqual([])
    expect(unformattedTimeFields('Math.max(a, b)')).toEqual([])
  })

  it('自检：表格列腿能抓到整列裸渲染', () => {
    expect(verdictOnTableColumn('createTime', 'prop="createTime"', '')).toBe('createTime')
    expect(verdictOnTableColumn('loginDate', 'prop="loginDate"', '<span>x</span>')).toBe('loginDate')
    // 有 formatter / 体内过 parseTime ⇒ 合规
    expect(verdictOnTableColumn('createTime', 'prop="createTime" formatter="fn"', '')).toBeNull()
    expect(verdictOnTableColumn('createTime', 'prop="createTime"', '{{ parseTime(scope.row.createTime) }}')).toBeNull()
    // 非时间列 / 无 prop ⇒ 不进面
    expect(verdictOnTableColumn('userName', 'prop="userName"', '')).toBeNull()
    expect(verdictOnTableColumn(null, '', '')).toBeNull()
  })

  it('自检：变异即红（把真机那处的包装删掉，同一判据必须抓到）', () => {
    // 真机修复前的字面（`views/system/user/view.vue` 原第 129 行）
    const before = 'info.loginDate'
    // 修复后的字面
    const after = 'parseTime(info.loginDate)'
    expect(unformattedTimeFields(after)).toEqual([])
    expect(unformattedTimeFields(before)).toEqual(['loginDate'])
  })
})
