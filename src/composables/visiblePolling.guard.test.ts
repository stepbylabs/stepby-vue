/**
 * 静态守卫：**周期性的远程取数轮询**只允许走 `useVisiblePolling`（b113）。
 *
 * ## 立案取证（改造前 HEAD 实测，三处同一缺陷、三种写法）
 *
 * 1. `views/monitor/server/index.vue` 是裸 `setInterval(loadServer, 2000)`——后台标签页每分钟
 *    仍发 30 次请求，而曲线只有 60 个点、全部采在没人看的时候；
 * 2. `composables/useAutoRefresh.ts` 有隐藏暂停，但"回到前台"只重启定时器，**不补一次**：
 *    用户切回来看到的是切走那一刻的数据，还得再等满一个间隔；
 * 3. `views/system/task/index.vue` 是"tick 到了就跳过请求"——timer 在后台空转、回来也要等满 5s。
 *
 * 三种写法在代码里长得完全不同，所以判据不能是"抓某个写法"，而是
 * **周期取数必须经由唯一实现**（隐藏即停 + 可见立即补一次 + 在途不叠加）。
 *
 * ## 判据
 *
 * 1. `src/**` 代码里的 `setInterval(` 只允许出现在 `ALLOWED` 登记的文件里；
 *    每条带自足理由，且**必须仍命中**（失效的豁免要报撤销，同 §㉘）；
 * 2. 四个周期取数站点必须以 `useVisiblePolling` 接线（只删旧 timer、不接新实现 = 轮询直接
 *    消失，屏幕上的数据永远停在首载——比原来更坏）；
 * 3. 唯一实现里三条纪律必须都在：隐藏检查、可见恢复回调、在途闸。
 *
 * ## b152 补的第二条腿：自排期 `setTimeout`
 *
 * 上面三条都拿 `setInterval(` 当锚点，于是**手写递归排期**这一形态在判据里结构性隐身——
 * `views/monitor/logtail/index.vue` 正是这样一份代码，它在本守卫上线三个月里一直全绿：
 *
 * ```ts
 * function scheduleRefresh() {
 *   if (!autoRefresh.value || document.hidden) return   // 只在"排期那一刻"看隐藏
 *   timer = setTimeout(() => { loadTail(); scheduleRefresh() }, 10_000)
 * }
 * ```
 *
 * 两个断面同时坏：① 隐藏**期间**已排出去的那一次照样跑（回到可见不会提前）；
 * ② 组件卸载后在途请求回来时又会排一次 ⇒ **定时器复活**，页面早没了还在每 10 秒拉日志尾部。
 * 这与 ⑬"锚点是方法名 ⇒ 自拼查询隐身"是同一族：**采集面的锚点必须覆盖同一缺陷的两种写法**，
 * 而不是"我加的判据只抓我想到的那种"。
 *
 * 判据取"具名函数体内 `setTimeout(` 的**第一个实参**里出现同名标识符"（同名自排期），
 * 它把"防抖/延时一次性动作"（回调调的是别的函数）与"周期轮询"分开——方向取窄，
 * 因为误报会把人支使去把防抖也塞进 `useVisiblePolling`（那是换判据，⑯(c)）。
 * 已知局限按实登记：两个函数互相递归排期（`schedule` → `tick` → `schedule`）不落在同名判据上，
 * 这一族由 `WIRED` 的承诺面兜住（新增周期取数站点必须登记）。
 *
 * 判据只看**代码**：`blankOutsideVueScripts`（模板不算）+ `muteNonCode`（注释/字符串/正则不算）。
 * 注释里提到 `setInterval(` 是文档，不是调用。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  blankOutsideVueScripts,
  collectByExt,
  lineNumberAt,
  muteNonCode,
  namedFunctionRanges,
  plantInVueScript,
  skipScanWs
} from './../utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

const INTERVAL_RE = /\bsetInterval\s*\(/g

interface AllowEntry {
  file: string
  why: string
}

/**
 * `setInterval` 的白名单。
 *
 * 方向：**只有"纯本地计时"或"暂停本身就是错"的地方才配留下**。任何"定时去后端取数"的
 * 写法都必须走 `useVisiblePolling`——那里统一处理隐藏暂停、可见补采与在途闸。
 */
const ALLOWED: AllowEntry[] = [
  {
    file: 'composables/useRetryAfterLock.ts',
    why: '429 退避倒计时是纯本地秒表：剩余秒数必须按墙钟走，暂停会让倒计时停摆、解禁后显示过期秒数'
  },
  {
    file: 'composables/useSessionTimeout.ts',
    why: '空闲超时必须在后台照常计时（离开电脑不操作就该退出），暂停等于把安全窗口合法延长'
  },
  {
    file: 'utils/websocket.ts',
    why: 'WebSocket 心跳必须持续发送，否则空闲代理会掐断长连接；它是保活不是取数轮询'
  },
  {
    file: 'views/workbench/index.vue',
    why: '首页时钟每分钟更新一次本地时间显示，不发起任何请求'
  },
  {
    file: 'views/error/404.vue',
    why: '404 页的自动跳转倒计时是纯本地秒表，暂停会让用户永远停在错误页'
  },
  {
    file: 'views/lock.vue',
    why: '锁屏页时钟每秒走字，纯本地显示；锁屏状态下本来就没有后台取数'
  },
  {
    file: 'views/monitor/health/index.vue',
    why: '运行时长每秒本地自增（刷新间隔内的近似值，数据源为 /metrics）；该页取数走 useAutoRefresh'
  }
]

/**
 * 自排期 `setTimeout` 的白名单（与 `ALLOWED` 同一取向：**纯本地计时**才配留下）。
 *
 * 当前为空 —— 这是事实，不是"还没来得及登记"。新增一条必须带自足理由，且**必须仍命中**
 * （上面那条判据会报撤销），否则这张表会变成第二条"写了没接线"的通道。
 */
const SELF_TIMERS: AllowEntry[] = []

/** 必须经由 useVisiblePolling 的周期取数站点（接线反查的承诺面）。 */
const WIRED = [
  'composables/useAutoRefresh.ts',
  'views/monitor/server/index.vue',
  'views/report/view/index.vue',
  'views/system/task/index.vue',
  // b117：SW 新版本检查同样是"定时去问后端"（registration.update 会取 sw.js），
  // 隐藏标签页不该继续问，回到前台应立即补一次。
  'components/SwUpdateNotice/index.vue',
  // b152：日志尾部页此前是**页内自排期** `setTimeout`（形态不被 setInterval 锚点看见），
  // 隐藏期间已排出去的那一次照样取数，且卸载后在途请求回来会把定时器复活。
  'views/monitor/logtail/index.vue'
]

interface Violation {
  file: string
  line: number
}

/** 纯函数：给定文件路径与原文，返回代码里的 `setInterval(` 位置（白名单由调用侧比对）。 */
export function scanSetInterval(file: string, raw: string): Violation[] {
  // 同 fullPageReload.guard：`blankOutsideVueScripts` 对没有 `<script>` 的输入会把整份文本置空，
  // 只对 .vue 使用，否则在 .ts 上等于把采集面清空。
  const src = file.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw
  const code = muteNonCode(src)
  const out: Violation[] = []
  INTERVAL_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = INTERVAL_RE.exec(code))) out.push({ file, line: lineNumberAt(code, m.index) })
  return out
}

/** 标识符形状正则的转义（`$` 是本仓合法的标识符字符，不转义会把正则写坏） */
function identRe(name: string): string {
  return name.replace(/\$/g, '\\$')
}

/**
 * 取 `(` 之后**第一个实参**的文本区间：按括号深度推进，遇顶层 `,` 或闭括号收尾。
 * 取不到（形状已坏 / 空参）返回 null——判据不得把"读不出来"读成"没有自排期"（⑥）。
 */
function firstArgRange(code: string, open: number): { start: number; end: number } | null {
  if (code[open] !== '(') return null
  let depth = 0
  let start = -1
  for (let i = open; i < code.length; i += 1) {
    const c = code[i]
    if (c === '(' || c === '[' || c === '{') {
      depth += 1
      if (depth === 1) {
        start = skipScanWs(code, i + 1)
        if (start >= code.length) return null
        i = start - 1
      }
      continue
    }
    if (c === ')' || c === ']' || c === '}') {
      depth -= 1
      if (depth === 0) return start < 0 ? null : { start, end: i }
      continue
    }
    if (c === ',' && depth === 1) return start < 0 ? null : { start, end: i }
  }
  return null
}

/**
 * 纯函数：**同名自排期**的 `setTimeout` 位置。
 *
 * 判据 = 具名函数 F 的体内有一处 `setTimeout(ARGS, …)`，且 ARGS 里出现 F 的名字
 * （直接引用或调用，成员访问不算）。这把尺同时覆盖
 * `setTimeout(tick, ms)` 与 `setTimeout(() => tick(), ms)` 两种写法——只认后者的话
 * 换个写法就绕过去，而"行为坏"照样能写成合规代码（⑭ 的同一条：判落地不判写法）。
 *
 * 两侧都要排掉的形状（各自都挡一次真实误报）：
 * · 前面是 `.` —— `useChart.ts` 的 `resize()` 防抖里回调调的是 **echarts 实例**的
 *   `c.resize()`，与同名的页内函数无关。本批第一次量面时它就是唯一的命中，
 *   照"成员访问也算"落判据，等于让人把防抖塞进 `useVisiblePolling`（⑯(c)）。
 *   ⚠ 由此带来的已知局限按实登记：类方法里的 `setTimeout(() => this.tick(), ms)` 是
 *   真自排期却不落在这一维上（本仓生产码无 class 组件形态，实测 `src/**` 无 `class` 轮询）。
 * · 后面是 `.` / `?` / `:` —— `resize` 作对象键（`{ resize: 1 }`）或 `resize?.()` 的可选链。
 */
export function scanSelfReschedule(file: string, raw: string): Violation[] {
  const src = file.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw
  const code = muteNonCode(src)
  const found: number[] = []
  for (const fn of namedFunctionRanges(code)) {
    const nameRe = new RegExp(`\\b${identRe(fn.name)}\\b(?!\\s*[.?:])`, 'g')
    for (const m of code.matchAll(/\bsetTimeout\s*\(/g)) {
      const at = m.index ?? -1
      if (at < fn.start || at >= fn.end) continue
      const open = at + m[0].length - 1
      const arg = firstArgRange(code, open)
      if (!arg) continue
      const seg = code.slice(arg.start, arg.end)
      nameRe.lastIndex = 0
      let hit: RegExpExecArray | null
      let refsThisFunction = false
      while ((hit = nameRe.exec(seg))) {
        const before = seg.slice(0, hit.index).replace(/\s+$/, '')
        if (before.endsWith('.')) continue
        refsThisFunction = true
        break
      }
      if (refsThisFunction) found.push(at)
    }
  }
  // 嵌套具名函数会让同一次调用落进两个区间：按行去重，一次自排期只算一条
  const lines = [...new Set(found.map((at) => lineNumberAt(code, at)))]
  return lines.sort((a, b) => a - b).map((line) => ({ file, line }))
}

function read(rel: string): string {
  return readFileSync(resolve(SRC_DIR, rel), 'utf8')
}

function codeOf(rel: string): string {
  const raw = read(rel)
  return muteNonCode(rel.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw)
}

function srcFiles(): string[] {
  return ['.ts', '.vue']
    .flatMap((ext) => collectByExt(SRC_DIR, '', ext))
    .filter((rel) => !rel.endsWith('.test.ts'))
    .map((rel) => rel.replace(/\\/g, '/'))
}

describe('周期轮询单一实现（b113）', () => {
  it('真实树：未登记的 setInterval 必须 0 处，白名单条目必须全部仍命中', () => {
    const files = srcFiles()
    expect(files.length).toBeGreaterThan(400)
    const hits = files.flatMap((rel) => scanSetInterval(rel, read(rel)))
    const allowed = new Set(ALLOWED.map((a) => a.file))
    const bad = hits.filter((h) => !allowed.has(h.file))
    expect(bad, `未登记的周期定时器：${JSON.stringify(bad)}`).toEqual([])
    const hitFiles = new Set(hits.map((h) => h.file))
    const stale = ALLOWED.filter((a) => !hitFiles.has(a.file)).map((a) => a.file)
    expect(stale, `失效的白名单（条目仍在册但代码里已无调用）：${stale.join(', ')}`).toEqual([])
    for (const entry of ALLOWED) {
      expect(entry.why.length, `白名单理由必须自足：${entry.file}`).toBeGreaterThanOrEqual(12)
      expect(entry.why).not.toMatch(/同上|见上|参见上/)
    }
  })

  it('合成违规必须被抓：裸调用 / window 前缀 / .vue 脚本块内都在面上', () => {
    expect(scanSetInterval('x.ts', 'const t = setInterval(() => f(), 1000)')).toHaveLength(1)
    expect(scanSetInterval('x.ts', 'window.setInterval(f, 1000)')).toHaveLength(1)
    expect(scanSetInterval('x.vue', '<script setup lang="ts">\nsetInterval(f, 1000)\n</script>')).toHaveLength(1)
  })

  it('注释、字符串与模板里的字样不得误报（放过文档，只抓调用）', () => {
    expect(scanSetInterval('x.ts', '// 此前是裸 setInterval(f, 2000)\nconst a = 1')).toEqual([])
    expect(scanSetInterval('x.ts', "const s = 'setInterval(f, 1000)'")).toEqual([])
    expect(scanSetInterval('x.vue', '<template><div title="setInterval(f, 1000)">x</div></template>')).toEqual([])
    expect(scanSetInterval('x.ts', 'const re = /setInterval\\(/g')).toEqual([])
  })

  it('真实树：未登记的自排期 setTimeout 必须 0 处（b152 第二腿：setInterval 锚点看不见这一形态）', () => {
    const hits = srcFiles().flatMap((rel) => scanSelfReschedule(rel, read(rel)))
    const allowed = new Set(SELF_TIMERS.map((a) => a.file))
    const bad = hits.filter((h) => !allowed.has(h.file))
    expect(bad, `未登记的自排期定时器：${JSON.stringify(bad)}`).toEqual([])
    const hitFiles = new Set(hits.map((h) => h.file))
    const stale = SELF_TIMERS.filter((a) => !hitFiles.has(a.file)).map((a) => a.file)
    expect(stale, `失效的自排期豁免（条目仍在册但代码里已无同名排期）：${stale.join(', ')}`).toEqual([])
    for (const entry of SELF_TIMERS) {
      expect(entry.why.length, `自排期豁免理由必须自足：${entry.file}`).toBeGreaterThanOrEqual(12)
      expect(entry.why).not.toMatch(/同上|见上|参见上/)
    }
    console.warn(
      `[visiblePollingGuard] 自排期腿：生产码 setTimeout 命中 ${srcFiles().filter((rel) => /setTimeout\s*\(/.test(codeOf(rel))).length} 个文件 / 同名自排期 ${hits.length} 处 / 豁免 ${SELF_TIMERS.length} 条`
    )
  })

  it('自排期合成违规必须被抓：块体回调 / 直接传函数名 / const 箭头 / .vue 脚本块内', () => {
    expect(scanSelfReschedule('x.ts', 'function tick() {\n  setTimeout(() => { tick() }, 1000)\n}')).toHaveLength(1)
    // 只认 `() => tick()` 的话，换成把函数名直接交给定时器就绕过去了 —— 同一种坏，两种写法
    expect(scanSelfReschedule('x.ts', 'function tick() {\n  setTimeout(tick, 1000)\n}')).toHaveLength(1)
    expect(scanSelfReschedule('x.ts', 'const tick = () => {\n  setTimeout(() => void tick(), 1000)\n}')).toHaveLength(1)
    expect(
      scanSelfReschedule(
        'x.vue',
        '<script setup lang="ts">\nfunction tick() { setTimeout(() => tick(), 1000) }\n</script>'
      )
    ).toHaveLength(1)
    // 一次自排期只算一条：嵌套具名函数会让同一个调用落进两个区间
    expect(
      scanSelfReschedule(
        'x.ts',
        'function outer() {\n  function inner() {\n    setTimeout(inner, 1000)\n  }\n  inner()\n}'
      )
    ).toHaveLength(1)
  })

  it('自排期反例不得误报：防抖调别的函数 / 成员访问同名 / 对象键 / 注释与字符串与模板', () => {
    // 真载体形状（useChart.ts 的 resize 防抖）：回调调的是 echarts 实例的 c.resize()，不是同名函数
    expect(
      scanSelfReschedule(
        'x.ts',
        'function resize() {\n  setTimeout(() => { instances.forEach((c) => c.resize()) }, 150)\n}'
      )
    ).toEqual([])
    expect(scanSelfReschedule('x.ts', 'function poll() {\n  setTimeout(() => { fetchData() }, 1000)\n}')).toEqual([])
    expect(scanSelfReschedule('x.ts', 'function tick() {\n  setTimeout(tickHandler, 1000)\n}')).toEqual([])
    expect(
      scanSelfReschedule('x.ts', 'function tick() {\n  setTimeout(() => { const o = { tick: 1 }; void o }, 1000)\n}')
    ).toEqual([])
    expect(scanSelfReschedule('x.ts', '// function tick() { setTimeout(() => tick(), 1000) }\nconst a = 1')).toEqual([])
    expect(
      scanSelfReschedule('x.ts', "const s = 'setTimeout(() => tick(), 1000)'\nfunction tick() { void s }")
    ).toEqual([])
    expect(
      scanSelfReschedule('x.vue', '<template><div title="function tick(){setTimeout(()=>tick(),1)}">x</div></template>')
    ).toEqual([])
  })

  it('差异法活性：每个含 setTimeout 且有具名函数体的生产文件，插入自排期站点必须新增命中', () => {
    // ⑥ 的同一条纪律：判据"真实树 0 处"必须有"插上去一定抓得到"兜住，
    // 否则"解析器坏了"与"确实干净"在报告里逐字节同形。
    const probe = 'function __probeSelfReschedule() {\n  setTimeout(() => { void __probeSelfReschedule() }, 1000)\n}\n'
    const timed = srcFiles().filter((rel) => /setTimeout\s*\(/.test(codeOf(rel)))
    const missed: string[] = []
    let live = 0
    for (const rel of timed) {
      const raw = read(rel)
      const code = muteNonCode(rel.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw)
      if (namedFunctionRanges(code).length === 0) continue
      live += 1
      const planted = rel.endsWith('.vue') ? plantInVueScript(raw, probe) : `${raw}\n${probe}`
      if (planted === raw) {
        missed.push(`${rel}（插桩未生效：无脚本块的空跑必须被调用方判出来）`)
        continue
      }
      if (scanSelfReschedule(rel, planted).length <= scanSelfReschedule(rel, raw).length) missed.push(rel)
    }
    console.warn(`[visiblePollingGuard] 自排期活性面 ${live}/${timed.length} 个文件，插入后仍不报 = ${missed.length}`)
    expect(timed.length, `含 setTimeout 的生产文件仅 ${timed.length} 个 ⇒ 采集面可疑`).toBeGreaterThanOrEqual(10)
    expect(live, `具名函数体解析为 0 的文件覆盖 ⇒ 解析器坏了`).toBeGreaterThanOrEqual(10)
    expect(missed, `插入自排期站点后仍未被抓住的文件：\n${missed.join('\n')}`).toEqual([])
  })

  it('接线反查：全部周期取数站点必须走统一实现（只删旧 timer = 轮询消失）', () => {
    for (const rel of WIRED) {
      const code = codeOf(rel)
      expect(code, `${rel} 必须经由 useVisiblePolling 轮询`).toMatch(/useVisiblePolling\s*\(/)
      expect(scanSetInterval(rel, read(rel)), `${rel} 不得再自行 setInterval`).toEqual([])
      expect(scanSelfReschedule(rel, read(rel)), `${rel} 不得再自排期 setTimeout`).toEqual([])
    }
  })

  it('唯一实现必须自带三条纪律：隐藏检查、可见补采、在途闸', () => {
    const code = codeOf('composables/useVisiblePolling.ts')
    expect(code, '排期前必须看 document.hidden').toMatch(/document\s*\.\s*hidden/)
    expect(code, '在途闸：重入时必须直接返回').toMatch(/if\s*\(\s*running\s*\)\s*return/)
    expect(code, '卸载必须停表').toMatch(/onBeforeUnmount\s*\(/)

    // b152 补：光有 `onBeforeUnmount(stop)` 不够——**已在途**的那一次回来后仍会续排，
    // 于是页面早卸载了定时器又活过来（logtail 改造前的第二种坏法正是这一支）。
    // 判据必须落在**那两个函数体**上：`active = false` 在文件里本来就有合法的另一处
    // （`let active = false` 的初始化），拿全文匹配等于这条断言恒真——盘上变异
    // 「把 stop() 里的 active = false 删掉」首跑实测**照常绿**，是变异抓出来的，不是想出来的（㉔）。
    const bodies = new Map(namedFunctionRanges(code).map((r) => [r.name, code.slice(r.start, r.end)]))
    const stopBody = bodies.get('stop')
    expect(stopBody, '必须存在具名的 stop()（卸载与关闭都走它）').not.toBeUndefined()
    expect(stopBody, 'stop() 必须把 active 置 false（否则在途请求回来照样续排）').toMatch(/active\s*=\s*false/)
    expect(stopBody, 'stop() 必须清掉当前那一发定时器').toMatch(/clearTimer\s*\(\s*\)/)
    const runBody = bodies.get('run')
    expect(runBody, '必须存在具名的 run()（回调的唯一执行通道）').not.toBeUndefined()
    expect(runBody, '回调结束后只有 active 为真才允许续排').toMatch(/if\s*\(\s*active\b[\s\S]{0,80}?schedule\s*\(\s*\)/)
    expect(runBody, 'run() 里不得出现无条件续排（卸载后定时器复活）').not.toMatch(
      /(?<!if\s*\(\s*active[^)]*\)\s*)schedule\s*\(\s*\)/
    )
    // `stop()` 的调用点：卸载钩子必须真的调它（只定义不调用 = 没接线，⑮）
    expect(code, 'onBeforeUnmount 必须调 stop()').toMatch(/onBeforeUnmount\s*\([\s\S]{0,80}?\bstop\s*\(\s*\)/)

    // 可见恢复那一支必须**立即取一次**，而不是只重启定时器（b113 立的就是这一条）。
    // 刀口收窄到 onPauseResume 这一段：整份文件里的 `run()` 还出现在 runNow 与 schedule 的
    // setTimeout 里，拿全文匹配等于这条断言恒真（㊴：锚点不得由别处的字面量供给）。
    const start = code.indexOf('onPauseResume')
    const end = start >= 0 ? code.indexOf('onMounted', start) : -1
    const resumeSeg = start >= 0 && end > start ? code.slice(start, end) : ''
    expect(resumeSeg, '必须注册可见性回调（onPauseResume）').not.toBe('')
    expect(resumeSeg, '排期前必须看 document.hidden 或调用 clearTimer 停表').toMatch(/clearTimer\s*\(\s*\)/)
    expect(resumeSeg, '可见恢复必须立即补采一次').toMatch(/\brun\s*\(\s*\)/)
    expect(resumeSeg, '可见恢复不得退化成"仅重新排期"（用户还得等满一个周期）').not.toMatch(/schedule\s*\(\s*\)/)
  })
})
