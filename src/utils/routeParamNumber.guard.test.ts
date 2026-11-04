/**
 * 静态守卫：禁止把路由参数交给裸数值化（`Number()` / `parseInt()` / 一元 `+`）。
 *
 * 缺陷形态：`Number(route.params.userId)` / `Number(rawJobId)` / `+tableId`。
 * `Number()` 对超长数字串**不报错而是折成 IEEE754 浮点**，于是畸形深链会原样出网：
 * 真机取证 `GET /system/user/authRole/1.111111111111111e+99` → 后端
 * `400 Invalid URL: Cannot parse ... to a i64`（见 RUN-RECIPE §3.59、
 * `tests/e2e/screenshots/deep-e2e-net-1792217728192.json`）。
 * 用户看到的是"点了没反应 + 一次注定失败的请求"，而不是本地就能给出的"参数不合法"。
 *
 * 正确写法：`toPositiveInt(route.params.userId)`（`^\d{1,15}$` + `Number.isSafeInteger`
 * 双闸，非法返回 0，调用方以 0 判"不发请求"）。
 *
 * 判据是**取值域污点**而非"同一行正则"（b74 F2）：历史版本只匹配 `Number(` 紧跟 `route.`，
 * 于是 `const raw = route.params.jobId` + 下一行 `Number(raw)`（log.vue）、
 * `const tableId = route.params && route.params.tableId` + `Number(tableId)`（editTable.vue）
 * 这类**跨行别名/解构**形态完全看不见——同类缺陷第七处才被发现即为此证。
 * 现判据：先收集"由 `route.params` / `route.query` 取值赋来的标识符"（经 `toPositiveInt`
 * 包裹的不算污点），再看这些标识符是否被裸数值化消费。
 *
 * 双向对照组（缺一即虚锁）：
 * - 三段合成违规（直接式 / 别名式 / 解构式）必须**全部转红**；
 * - 注释行、字符串字面量、与 route 无关的同名变量、已接线的 `toPositiveInt` 站点必须**零误报**
 *   （"为安全把合法值也挡掉"同样是缺陷，见 agents.md《前端外部输入归一规范》第 1 条）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { toPositiveInt } from '@/utils/validate'

/**
 * 采集根由**本文件位置**反推，不依赖启动目录（⑯(b)）。b155 收口时 `recover` 门禁把
 * `readFileSync('src/composables/...')` 这种**裸简写**报成代码级悬挂：`src/` 在根仓口径下
 * 解析不到，只有子仓 cwd 才解析得到，而"跑批时恰好在某个目录"不是判据可以依赖的事实。
 */
const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 在册清单用正斜杠的相对身份（断言文案也要读得懂），读文件时才换成绝对路径 */
function readSrc(rel: string): string {
  return readFileSync(join(VUE_ROOT, rel), 'utf8')
}

function relOf(abs: string): string {
  return relative(VUE_ROOT, abs).split('\\').join('/')
}

/**
 * 已接线的深链入口（b73 五处 + b74 F2 两处）：改回裸数值化或删掉闸门都必须转红。
 *
 * b155 起 `gate` 不再一律是 `toPositiveInt(`：`useCrudTable` 把「URL query → 查询条件」
 * 收成 `readUrlQueryInto` 单一实现（同一句纪律写两遍就有两个严格度，㉘），本文件因此
 * **改为判"闸门在这条链上"**而不是"这个字面量在这个文件里"——委派支由下面那条
 * 「委派目标必须自己带闸门」接住，摘掉任一环都会点名到具体文件。
 */
const WIRED_SITES: Array<{ file: string; gate: string; why: string }> = [
  { file: 'src/views/system/user/authRole.vue', gate: 'toPositiveInt(', why: '路径段在本文件过闸门' },
  { file: 'src/views/system/role/authUser.vue', gate: 'toPositiveInt(', why: '路径段在本文件过闸门' },
  { file: 'src/views/system/dict/data.vue', gate: 'toPositiveInt(', why: '路径段在本文件过闸门' },
  { file: 'src/views/tool/gen/index.vue', gate: 'toPositiveInt(', why: '路径段在本文件过闸门' },
  { file: 'src/views/tool/gen/editTable.vue', gate: 'toPositiveInt(', why: '路径段在本文件过闸门' },
  { file: 'src/views/monitor/job/log.vue', gate: 'toPositiveInt(', why: '跨行别名取值后仍过闸门' },
  {
    file: 'src/composables/useCrudTable.ts',
    gate: 'readUrlQueryInto(',
    why: '数值闸门收进唯一读侧实现，本文件经它下发'
  }
]

/** 委派支的下游：URL 读侧唯一实现必须自己就是带闸门的那一份 */
const URL_READ_GATE_FILE = 'src/utils/queryUrl.ts'
/** 权威重读通道：它只判"URL 与现状是否同一件事"，不得自带解析 */
const AUTHORITY_FILE = 'src/composables/queryUrlAuthority.ts'

/**
 * 纯函数：一条接线站点的闸门是否在册。
 * 真判据与合成反证**共用这一份**（两份实现必漂，㉘），返回 null 表示无缺口。
 */
function gateGap(site: { file: string; gate: string; why: string }, texts: Map<string, string>): string | null {
  const text = texts.get(site.file)
  if (text === undefined) return `${site.file}: 文件读不到 ⇒ 无法证明闸门在册`
  if (text.includes(site.gate)) return null
  return `${site.file}: 缺 ${site.gate}（${site.why}）`
}

function walkSrc(out: string[] = []): string[] {
  const dir = join(VUE_ROOT, 'src')
  const visit = (abs: string) => {
    for (const name of readdirSync(abs)) {
      const p = join(abs, name)
      if (statSync(p).isDirectory()) visit(p)
      else if (/\.(ts|vue)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p)
    }
  }
  visit(dir)
  return out
}

/**
 * 面下限。刻意不取实测值（本轮 557）当下限——合规重构会改变它，这一支只挡"一个都没扫到"
 * （与 `windowResizeAxis.guard` 的 `MIN_FACE` 同一取向：记关系，不记数字，72(a)）。
 */
const MIN_SRC_FILES = 200
/**
 * 采集面里"确实存在 route 参数取值点"的文件数下限（本轮实测 16）。缺这一条时，"违规 0 处"
 * 可以由"污点源根本不在面上"产出——两种状态在报告里逐字节同形（⑥）。
 */
const MIN_TAINT_CARRIERS = 5

const IDENT = '[A-Za-z_$][\\w$]*'
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * 生成"注释与字符串内容置空"的掩码（保留换行与列位置，便于报出真实行号）。
 * 目的：文档里的反例、示例文案不是代码，不得当成违规（误报即"把合法值挡掉"）。
 */
function computeMutedMask(src: string): boolean[] {
  const chars = Array.from(src)
  const muted = new Array<boolean>(chars.length).fill(false)
  type Frame = { kind: 'code' | 'template' | 'block' | 'line'; depth: number; quote?: string }
  const stack: Frame[] = [{ kind: 'code', depth: 0 }]
  const mute = (idx: number) => {
    if (idx < chars.length && chars[idx] !== '\n') muted[idx] = true
  }
  let i = 0
  while (i < chars.length) {
    const top = stack[stack.length - 1]
    const c = chars[i]
    if (top.quote) {
      if (c === '\\') {
        mute(i)
        i++
        mute(i)
        i++
        continue
      }
      if (c === top.quote) {
        stack.pop()
        i++
        continue
      }
      mute(i)
      i++
      continue
    }
    if (top.kind === 'line') {
      if (c === '\n') stack.pop()
      else mute(i)
      i++
      continue
    }
    if (top.kind === 'block') {
      if (c === '*' && chars[i + 1] === '/') {
        mute(i)
        i++
        mute(i)
        i++
        stack.pop()
        continue
      }
      mute(i)
      i++
      continue
    }
    if (top.kind === 'template') {
      if (c === '\\') {
        mute(i)
        i++
        mute(i)
        i++
        continue
      }
      if (c === '`') {
        stack.pop()
        i++
        continue
      }
      if (c === '$' && chars[i + 1] === '{') {
        i += 2
        stack.push({ kind: 'code', depth: 1 })
        continue
      }
      mute(i)
      i++
      continue
    }
    // code 帧
    if (c === '/' && chars[i + 1] === '/') {
      stack.push({ kind: 'line', depth: 0 })
      i += 2
      continue
    }
    if (c === '/' && chars[i + 1] === '*') {
      stack.push({ kind: 'block', depth: 0 })
      i += 2
      continue
    }
    if (c === "'" || c === '"') {
      stack.push({ kind: 'code', depth: 0, quote: c })
      i++
      continue
    }
    if (c === '`') {
      stack.push({ kind: 'template', depth: 0 })
      i++
      continue
    }
    if (top.depth > 0) {
      if (c === '{') top.depth++
      else if (c === '}') {
        top.depth--
        if (top.depth === 0) stack.pop()
      }
    }
    i++
  }
  return muted
}

/** 按行返回"只剩代码"的文本（注释/字符串内容已置空格） */
function codeLines(src: string): string[] {
  const muted = computeMutedMask(src)
  return Array.from(src)
    .map((c, idx) => (muted[idx] ? ' ' : c))
    .join('')
    .split('\n')
}

/** 已接闸门的表达式不算污点：`toPositiveInt(route.params.id)` 的产出是安全值 */
function stripGated(expr: string): string {
  return expr.replace(/toPositiveInt\([^()]*\)/g, 'GATED')
}

export interface RouteTaintReport {
  /** 裸数值化消费了 route 来源值的行号（1 起） */
  lines: number[]
  /** 命中说明，便于失败时直接定位形态 */
  details: string[]
}

/**
 * 取值域污点分析：
 * ① `route` / `useRoute()` 的持有者视为 route 载体；
 * ② 被 `载体.params` / `载体.query`（含属性访问、方括号、`&&` 守卫等右值形态）赋值的标识符为污点；
 *    解构 `const { id } = 载体.params` 同样发污点；被非 route 右值重新声明/赋值即洗白；
 * ③ 污点标识符被 `Number(` / `parseInt(` / 一元 `+` 消费即违规。
 */
export function findUngatedRouteNumbers(src: string): RouteTaintReport {
  const lines = codeLines(src)
  const tainted = new Set<string>()
  const containers = new Set<string>()
  const owners = new Set<string>(['route'])
  const details: string[] = []

  const ownersAlt = () => [...owners].map(escapeRe).join('|')
  /** `X.params` / `X.query` 形态的取值（含 `?.`、方括号） */
  const sourceRe = () => new RegExp(`\\b(?:${ownersAlt()})\\.(?:params|query)\\b`)
  /** 右值整体就是 params/query 本体（后面不接属性访问）⇒ 同时登记为容器 */
  const wholeObjectRe = () => new RegExp(`^\\s*\\b(?:${ownersAlt()})\\.(?:params|query)\\b\\s*(?!\\??[.\\[(])`)
  const useRouteRe = /^\s*useRoute\s*\(/
  const destructRe = new RegExp(`^(?:const|let|var)\\s*\\{([^}]+)\\}\\s*=\\s*(.*)$`)
  const declRe = new RegExp(`^(?:const|let|var)\\s+(${IDENT})\\s*(?::[^=]+)?=\\s*(.*)$`)
  const reassignRe = new RegExp(`^(${IDENT})\\s*=(?!=)\\s*(.*)$`)
  const convRe = new RegExp(`\\b(?:Number|parseInt)\\s*\\(\\s*(${IDENT})\\s*(\\.)?`, 'g')

  lines.forEach((raw, idx) => {
    const line = raw.trim()
    if (!line) return

    const report = (why: string) => {
      details.push(`${idx + 1}: ${why} => ${line}`)
    }

    // ① 污点收集
    const destruct = destructRe.exec(line)
    const decl = destruct ? null : declRe.exec(line) || reassignRe.exec(line)
    if (destruct) {
      const rhs = stripGated(destruct[2])
      if (sourceRe().test(rhs)) {
        destruct[1].split(',').forEach((part) => {
          const name = /(?:^|:)\s*([A-Za-z_$][\w$]*)/.exec(part.trim())?.[1]
          if (name) tainted.add(name)
        })
      }
    } else if (decl) {
      const [, name, rhsRaw] = decl
      const rhs = stripGated(rhsRaw)
      if (useRouteRe.test(rhsRaw)) owners.add(name)
      else if (sourceRe().test(rhs)) {
        tainted.add(name)
        if (wholeObjectRe().test(rhsRaw)) containers.add(name)
      } else {
        // 非 route 来源的重新声明/赋值即洗白，避免同名变量误报
        tainted.delete(name)
        containers.delete(name)
      }
    }

    // ② 消费判定：Number()/parseInt() 的头部实参
    for (const m of line.matchAll(convRe)) {
      const [, name, dot] = m
      if (dot ? containers.has(name) || owners.has(name) : tainted.has(name)) {
        report(dot ? `${name}.<prop> 容器取自 route 未过闸门` : `${name} 源自 route 未过闸门`)
        return
      }
    }

    // ③ 消费判定：一元 +。前一非空字符若为标识符/数字/`)`/`]`/引号/`+`/`-`，则是二元加或自增
    for (const name of tainted) {
      const m = new RegExp(`\\+\\s*${escapeRe(name)}\\b`).exec(line)
      if (!m) continue
      const prev = line.slice(0, m.index).replace(/\s+$/, '').slice(-1)
      if (prev && /[\w$)\]'"`+-]/.test(prev)) continue
      report(`+${name} 一元数值化未过闸门`)
      return
    }
  })

  // ④ 跨行直取式（`Number(\n  route.params.x`）逐行判据看不见，展平后再扫一遍
  const flat: string[] = []
  const lineAt: number[] = []
  lines.forEach((l, idx) => {
    for (const ch of l) {
      flat.push(ch)
      lineAt.push(idx + 1)
    }
    flat.push(' ')
    lineAt.push(idx + 1)
  })
  const flatText = flat.join('')
  const ownersAltNow = ownersAlt()
  const crossLineRes = [
    new RegExp(`\\b(?:Number|parseInt)\\s*\\(\\s*(?:${ownersAltNow})\\.(?:params|query)\\b`, 'g'),
    new RegExp(`\\+\\s*(?:${ownersAltNow})\\.(?:params|query)\\b`, 'g')
  ]
  const seen = new Set<number>(details.map((d) => Number(d.slice(0, d.indexOf(':')))))
  for (const re of crossLineRes) {
    for (const m of flatText.matchAll(re)) {
      const line = lineAt[m.index]
      if (seen.has(line)) continue
      const prev = flatText.slice(0, m.index).replace(/\s+$/, '').slice(-1)
      if (re.source.startsWith('\\+') && prev && /[\w$)\]'"`+-]/.test(prev)) continue
      seen.add(line)
      details.push(`${line}: 跨行直取 route 参数未过闸门 => ${lines[line - 1].trim()}`)
    }
  }

  return { lines: [...new Set(details.map((d) => Number(d.slice(0, d.indexOf(':')))))].sort((a, b) => a - b), details }
}

describe('静态守卫：路由数字参数必须经 toPositiveInt', () => {
  it('全 src 不存在未经闸门的 route 参数数值化（污点判据，含跨行别名/解构）', () => {
    const files = walkSrc()
    // 两条面自证，方向都是"挡 vacuous 的 0 违规"（⑥/㉬(b)）：一条都没扫到 ⇒ 这个结论没有内容；
    // 扫到了但采集面里没有任何 route 参数取值点 ⇒ 污点判据结构上打不中，"0 处"同样是空集算术。
    expect(files.length, 'src 扫描面（不含 *.test.ts）').toBeGreaterThanOrEqual(MIN_SRC_FILES)
    const taintCarriers = files.filter((f) => /route\.(?:params|query)/.test(readFileSync(f, 'utf8')))
    expect(taintCarriers.length, '采集面内含 route.params/query 的文件数').toBeGreaterThanOrEqual(MIN_TAINT_CARRIERS)
    const offenders = taintCarriers
      .map((f) => {
        const report = findUngatedRouteNumbers(readFileSync(f, 'utf8'))
        return [relOf(f), report] as const
      })
      .filter(([, report]) => report.lines.length > 0)
    expect(offenders, offenders.map(([f, r]) => `${f}\n  ${r.details.join('\n  ')}`).join('\n')).toEqual([])
  })

  it('七处已接线站点确实带着闸门（防"改回旧写法且绕过守卫"）', () => {
    const texts = new Map(WIRED_SITES.map((s) => [s.file, readSrc(s.file)]))
    const gaps = WIRED_SITES.map((s) => gateGap(s, texts)).filter((g): g is string => g !== null)
    expect(gaps, gaps.join('\n')).toEqual([])
  })

  it('委派支：下游实现必须自己带闸门，且消费点集合逐条在册', () => {
    const delegated = WIRED_SITES.filter((s) => s.gate !== 'toPositiveInt(')
    // 委派是有意的架构决定，不是随手加的旁路：在册的委派站点必须逐条可数（本批恰一处）。
    expect(
      delegated.map((s) => s.file),
      '委派站点集合'
    ).toEqual(['src/composables/useCrudTable.ts'])
    const impl = readFileSync(URL_READ_GATE_FILE, 'utf8')
    expect(impl, `${URL_READ_GATE_FILE} 必须是带 toPositiveInt 闸门的读侧实现`).toContain('toPositiveInt(')
    /**
     * 消费点集合（含实现自己的定义行）：**新增**旁路解析必须先进这张表、逐条说明为什么不走
     * 唯一实现；**摘掉**某个消费点同样红（只判"≥1 处"的接线锁会在整段删除时保持绿，67(c)）。
     * 分隔符必须归一：`walkSrc()` 走 `node:path` 的 `join`，Windows 下产出反斜杠，
     * 拿它和正斜杠清单直接比会得到一次与代码无关的假红（夹具形状 ≠ 产出形状，㉓）。
     */
    const consumers = walkSrc()
      .filter((f) => readFileSync(f, 'utf8').includes('readUrlQueryInto('))
      .map(relOf)
      .sort()
    expect(consumers, 'URL 读侧唯一实现的消费点集合').toEqual(
      ['src/composables/useCrudTable.ts', 'src/utils/queryUrl.ts', 'src/views/system/user/index.vue'].sort()
    )
    // authority 通道只判"URL 与现状是否同一件事"，解析一律交回读侧实现（不得自己拼数值）
    expect(readSrc(AUTHORITY_FILE)).not.toContain('readUrlQueryInto(')
  })

  it('控制组 E：接线站点摘掉闸门必须点名到文件（gateGap 的承重腿）', () => {
    const withGate = new Map([['src/composables/useCrudTable.ts', 'const q = readUrlQueryInto(t, url)']])
    const withoutGate = new Map([['src/composables/useCrudTable.ts', 'Object.assign(t, urlQuery)']])
    const site = WIRED_SITES.find((s) => s.file === 'src/composables/useCrudTable.ts')!
    expect(gateGap(site, withGate), '合规写法必须放行').toBeNull()
    const gap = gateGap(site, withoutGate)
    expect(gap, '摘掉闸门必须报缺口').not.toBeNull()
    // 文案必须能行动：点名文件 + 缺的那个闸门派发点（⑯(a)：红在哪条必须说得出）
    expect(gap!).toContain('src/composables/useCrudTable.ts')
    expect(gap!).toContain('readUrlQueryInto(')
    // 文件读不到同样不得放行（"没扫到"与"扫了且干净"必须可区分，前言 ②）
    expect(gateGap(site, new Map()), '缺文件必须报缺口').not.toBeNull()
  })

  it('控制组 A：三段合成违规（直接式 / 别名式 / 解构式）必须全部转红', () => {
    const cases = [
      ['直接式', `const userId = Number(route.params.userId)\n`],
      ['别名式', `const rawJobId = route.params.jobId\nconst jobId = Number(rawJobId)\n`],
      ['解构式', `const { tableId } = route.params\nconst id = Number(tableId)\n`],
      ['守卫短路式', `const tableId = route.params && route.params.tableId\ngetGenTable(Number(tableId))\n`],
      ['容器式', `const query = route.query\nconst pageNum = Number(query.pageNum)\n`],
      ['一元加号式', `const raw = route.params.jobId\nconst id = +raw\n`],
      ['parseInt 式', `const raw = route.query.id\nconst id = parseInt(raw)\n`],
      ['跨行直取式', `const id = Number(\n  route.params.userId\n)\nvoid id\n`]
    ]
    for (const [kind, sample] of cases) {
      expect(findUngatedRouteNumbers(sample).lines.length, kind).toBeGreaterThan(0)
    }
  })

  it('控制组 B：注释 / 字符串 / 无关同名变量 / 已接线写法不得误报', () => {
    const clean = [
      ['注释行', `// const userId = Number(route.params.userId)\n`],
      ['块注释', `/* Number(route.params.userId) 是反例 */\nconst a = 1\n`],
      ['字符串字面量', `const doc = 'Number(route.params.userId)'\nconst tpl = "Number(route.query.x)"\n`],
      ['无关同名变量', `const userId = 5\nconst id = Number(userId)\n`],
      ['重新赋值洗白', `const raw = route.params.userId\nconst raw2 = props.userId\nconst id = Number(raw2)\n`],
      ['已接线：闸门包裹', `const userId = toPositiveInt(route.params.userId)\nconst n = userId\nvoid n\n`],
      ['闸门后再数值化', `const raw = route.params.userId\nconst id = Number(toPositiveInt(raw))\n`],
      ['合法字符串拼接', `const raw = route.params.userId\nconst path = '/x/' + raw\nvoid path\n`],
      ['跨行合法拼接', `const path = '/x/' +\n  route.params.userId\nvoid path\n`],
      ['自增不是取数', `let i = 0\nconst raw = route.params.userId\nvoid raw\ni++\nconst j = i + 1\nvoid j\n`],
      ['后端字段同名取值', `const row = { jobId: 3 }\nconst n = Number(row.jobId)\nvoid n\n`]
    ]
    for (const [kind, sample] of clean) {
      expect(findUngatedRouteNumbers(sample).lines, kind).toEqual([])
    }
  })

  it('控制组 C：畸形入参在本地即被判定为"不发请求"（0），不产生出网值', () => {
    expect(toPositiveInt('1'.repeat(100))).toBe(0)
    // 对照旧写法：同一入参会产出一个"看起来合法"的数字并被拼进 URL
    expect(Number('1'.repeat(100))).toBeGreaterThan(0)
  })

  it('控制组 D：扫描器自身不得对真实修复形态失明（log.vue 修复前/后对账）', () => {
    const before = `const rawJobId = route.params?.jobId\nconst jobId = rawJobId !== undefined ? Number(rawJobId) : NaN\nvoid jobId\n`
    const after = `const jobId = toPositiveInt(route.params?.jobId)\nif (jobId !== 0) getJob(jobId)\n`
    expect(findUngatedRouteNumbers(before).lines.length).toBeGreaterThan(0)
    expect(findUngatedRouteNumbers(after).lines).toEqual([])
  })
})
