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
 * 2. 六个周期取数站点必须以 `useVisiblePolling` 接线（只删旧 timer、不接新实现 = 轮询直接
 *    消失，屏幕上的数据永远停在首载——比原来更坏）；
 * 3. 唯一实现里四条纪律必须都在：隐藏检查、可见恢复回调、在途闸、**KeepAlive 失活即停**（b154）。
 *
 * ## b154 补的第四条轴：`document.hidden` 管不了"人离开了这一页"
 *
 * b151 把 keep-alive 的组件身份接通之后，本通道的消费点里有半数落在会被缓存的页面上。
 * 真机取证（`tests/e2e/_tmp/b154_bg_poll_probe.mjs`）：进 `/monitor/server` 再切到
 * `/system/user` 停 12 秒 ⇒ **来自 `/monitor/server` 的请求 3 条**（窗口内一共也就这 3 条），
 * `/tool/reportBoard` 的服务部件同样 3 条 —— 三条纪律全都在位、代码一字没错，
 * 但"缓存的页面"不在"隐藏"这一条轴的语义里，所以谁都没管它。
 * 判据形状因此不能只判"实现里有没有 `document.hidden`"（b113 那三条当时全绿），
 * 而要判**四条轴是否由同一个谓词裁决**、以及 `onActivated`/`onDeactivated` 两支是否成对：
 * 少 `inTree` 那一轴，实现看起来仍然"有隐藏检查"，坏的是另一件事。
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
 *
 * ## b154 补的第五条：节律值的跨文件镜像对账
 *
 * 功能 161 的"离开窗口 = 1.6 个周期"把页面里的 `AUTO_REFRESH_INTERVAL_MS` 抄成了 e2e 侧的
 * `INTERVAL_MS`——同一句事实的第二份（㉘）。它不会报错，只会变绿：页面把 10s 改成 60s 的那天，
 * 16 秒的窗口量不到一次触发点，"停得干净"与"还没到点"在读数上逐字节同形。所以这里加一笔
 * **逐值对账**（取不到值判红，不判"相等"），而不是把 1.6 改成"等满 90 秒"——后者是把尺换成噪声。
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
/** 主套件的 e2e 判据文件：功能 161 的周期镜像值住在这里，与页面常量对账（不是"读读文档"，是判据输入） */
const E2E_MAIN = resolve(VUE_ROOT, 'tests/e2e/main.mjs')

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
  }
]

/**
 * 自排期 `setTimeout` 的白名单（与 `ALLOWED` 同一取向：**纯本地计时**才配留下）。
 *
 * 只收不发起请求、暂停会破坏语义的本地生命周期计时（缓存过期清理、进度条保险兜底）；
 * 新增一条必须带自足理由，且**必须仍命中**（真实树用例会报撤销），否则这张表会变成
 * 第二条"写了没接线"的通道。
 */
const SELF_TIMERS: AllowEntry[] = [
  {
    file: 'utils/apiCache.ts',
    why: '缓存项 TTL 过期清理与超长 TTL 超过单次 setTimeout 上限后的分片续排是纯本地内存计时，不在后台取数；暂停会让缓存无法按期释放，且必须到点重排，不能改用 useVisiblePolling'
  },
  {
    file: 'utils/progress.ts',
    why: '顶部进度条安全保险为每条在途请求登记本地到期时刻（35s 大于 axios 30s 超时），超时后逐条清理漏调 done 的残留；隐藏暂停会让回到前台的进度条仍卡住，不适用周期轮询器'
  }
]

/**
 * 必须经由 useVisiblePolling 的**周期性站点**（接线反查的承诺面）。
 *
 * 这一面不只收"定时去后端取数"，也收"定时推进一个显示量"——判据问的是"这件事会不会在
 * 页面看不见 / 已失活时继续跑"，而不是它有没有出网。`composables/useUptimeClock.ts`
 * 就是后一种：它每秒推一次墙钟差，隐藏标签页被节流会让读数停在半路，所以它和取数站点
 * 受同一条约束（b156）。
 */
const WIRED = [
  'composables/useAutoRefresh.ts',
  'composables/useUptimeClock.ts',
  'views/monitor/server/index.vue',
  'views/report/view/index.vue',
  'views/system/task/index.vue',
  // b117：SW 新版本检查同样是"定时去问后端"（registration.update 会取 sw.js），
  // 隐藏标签页不该继续问，回到前台应立即补一次。
  'components/SwUpdateNotice/index.vue',
  // b152：日志尾部页此前是**页内自排期** `setTimeout`（形态不被 setInterval 锚点看见），
  // 隐藏期间已排出去的那一次照样取数，且卸载后在途请求回来会把定时器复活。
  'views/monitor/logtail/index.vue',
  // b171：录制徽标的 mm:ss 计时——与 useUptimeClock 同族（每秒推一个显示量，
  // 页面看不见时由唯一实现自己停，回来立刻补一拍；读数按墙钟差现算，节流不损正确性）。
  'components/OpRecordingIndicator/index.vue'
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

/**
 * 页内节律常量 ↔ e2e 判据镜像值的对账（㉘：同一句事实写两遍就有两个严格度）。
 *
 * 立这笔的理由是 f161 的观察窗本身：离开窗口取 **1.6 个周期**，因为短于一整个周期时
 * "定时器停得干净"与"还没到下一次触发点"在读数上逐字节同形（⑳ 的近零尺同族）。
 * 这个 1.6 只有在"e2e 里的数字 == 页面里的数字"时才成立——页面把 10_000 改成 60_000 的那天，
 * 判据会拿 16 秒去量一个 60 秒的周期，于是**恒绿**，且没有任何一处会报错。
 *
 * 两侧都取不到值 ⇒ 判红并说明"对账没有输入"，不得读成"相等"（⑥/⑧ 同族：零捕获 ≠ PASS）。
 * 纯函数 ⇒ 合成坏形状与真实字节变异都能喂进来（㉖：变异必须落在被真正执行的那份文本上）。
 */
export function intervalMirrorGaps(pageSource: string, e2eSource: string): string[] {
  const gaps: string[] = []
  const pageValue = pageSource.match(/\bconst\s+AUTO_REFRESH_INTERVAL_MS\s*=\s*(\d[\d_]*)/)?.[1]
  const e2eValue = e2eSource.match(/\bconst\s+INTERVAL_MS\s*=\s*(\d[\d_]*)/)?.[1]
  if (pageValue === undefined) gaps.push('页面侧取不到 `const AUTO_REFRESH_INTERVAL_MS = <数字>` ⇒ 镜像对账没有输入')
  if (e2eValue === undefined) gaps.push('e2e 侧取不到 `const INTERVAL_MS = <数字>` ⇒ 镜像对账没有输入')
  if (pageValue !== undefined && e2eValue !== undefined) {
    const pageMs = Number(pageValue.replace(/_/g, ''))
    const e2eMs = Number(e2eValue.replace(/_/g, ''))
    if (pageMs !== e2eMs)
      gaps.push(
        `页内节律 ${pageMs}ms ≠ e2e 判据镜像 ${e2eMs}ms ⇒ 观察窗会短于/长于一整个周期，"停得干净"与"还没到点"不可区分`
      )
  }
  const mirrors = (e2eSource.match(/\bconst\s+INTERVAL_MS\s*=\s*\d/g) ?? []).length
  if (mirrors > 1) gaps.push(`e2e 侧有 ${mirrors} 份 INTERVAL_MS 镜像值 ⇒ 第二份起必然漂（㉘）`)
  return gaps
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

/**
 * 取 `hook(` 调用的实参文本（括号配对，掩码后的代码上跑 ⇒ 注释/字符串里的同名文本不参与）。
 * 顺序无关：本实现里钩子的排列次序换一下也不会让判据跟着坏，而 `indexOf` 到"下一个钩子名"
 * 那种切法会（㉘：同一件事写两遍就有两个严格度，切法也是）。
 */
function hookBody(code: string, hook: string): string {
  const at = code.indexOf(`${hook}(`)
  if (at < 0) return ''
  const open = at + hook.length
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    const c = code[i]
    if (c === '(' || c === '[' || c === '{') depth += 1
    else if (c === ')' || c === ']' || c === '}') {
      depth -= 1
      if (depth === 0) return code.slice(open + 1, i)
    }
  }
  return ''
}

/**
 * 唯一实现的四条纪律（b113 三条 + b154「失活即停」），纯函数 ⇒ 可喂合成坏形状。
 *
 * 为什么这一把必须判**结构**而不只是判"文件里提过 onDeactivated"：b152 的教训是
 * `onBeforeUnmount(stop)` 存在而**在途请求回来仍续排**照样是坏的（㉔），
 * 所以每条纪律都落到"哪个函数体、哪一句"上；而 b154 新增的这一轴最容易被写成
 * "只在 onDeactivated 里清定时器、shouldPoll 不看 inTree" —— 那时隐藏恢复照样会把
 * 缓存页叫醒，屏幕上没有的东西又开始取数。
 */
export function implementationGaps(code: string): string[] {
  const gaps: string[] = []
  const bodies = new Map(namedFunctionRanges(code).map((r) => [r.name, code.slice(r.start, r.end)]))

  const shouldPoll = bodies.get('shouldPoll')
  if (shouldPoll === undefined) {
    gaps.push('必须存在具名的 shouldPoll()（四条轴的唯一裁决点）')
  } else {
    for (const [axis, re] of [
      ['调用方开关 active', /\bactive\b/],
      ['在树里（未被 KeepAlive 缓存）inTree', /\binTree\b/],
      ['标签页可见 document.hidden', /document\s*\.\s*hidden/],
      ['间隔 intervalMs', /\bintervalMs\s*\(\s*\)/]
    ] as [string, RegExp][]) {
      if (!re.test(shouldPoll)) gaps.push(`shouldPoll() 必须判「${axis}」这一轴`)
    }
  }

  const schedule = bodies.get('schedule')
  if (schedule === undefined) {
    gaps.push('必须存在具名的 schedule()（唯一的排期入口）')
  } else {
    if (!/if\s*\(\s*!\s*shouldPoll\s*\(\s*\)\s*\)\s*return/.test(schedule))
      gaps.push('schedule() 必须由 shouldPoll() 裁决，不得自己再判一遍条件（两处尺必漂）')
    if (!/clearTimer\s*\(\s*\)/.test(schedule)) gaps.push('schedule() 必须先撤掉已排的那一发（改间隔为 0 要立刻停）')
  }

  const runBody = bodies.get('run')
  if (runBody === undefined) {
    gaps.push('必须存在具名的 run()（回调的唯一执行通道）')
  } else {
    if (!/if\s*\(\s*running\s*\)\s*return/.test(runBody)) gaps.push('run() 必须有在途闸（慢请求不得堆成并发）')
    if (!/\bschedule\s*\(\s*\)/.test(runBody)) gaps.push('run() 结束后必须续排（否则"轮询"只跑一次）')
    if (/if\s*\([^)]*\)\s*\bschedule\s*\(\s*\)/.test(runBody))
      gaps.push('run() 里的续排不得自带第二把尺（条件只能住在 shouldPoll/schedule 里）')
  }

  const stopBody = bodies.get('stop')
  if (stopBody === undefined) {
    gaps.push('必须存在具名的 stop()（卸载与关闭都走它）')
  } else {
    if (!/active\s*=\s*false/.test(stopBody)) gaps.push('stop() 必须把 active 置 false（否则在途请求回来照样续排）')
    if (!/clearTimer\s*\(\s*\)/.test(stopBody)) gaps.push('stop() 必须清掉当前那一发定时器')
  }

  const resume = hookBody(code, 'onPauseResume')
  if (resume === '') gaps.push('必须注册可见性回调（onPauseResume）')
  else {
    if (!/clearTimer\s*\(\s*\)/.test(resume)) gaps.push('隐藏时必须清定时器')
    if (!/\brun\s*\(\s*\)/.test(resume)) gaps.push('可见恢复必须立即补采一次')
    if (/\bschedule\s*\(\s*\)/.test(resume)) gaps.push('可见恢复不得退化成"仅重新排期"（用户还得等满一个周期）')
  }

  const deactivated = hookBody(code, 'onDeactivated')
  if (deactivated === '') gaps.push('必须注册 onDeactivated（缓存页离开是与"标签页隐藏"同权的一类事件）')
  else {
    if (!/inTree\s*=\s*false/.test(deactivated))
      gaps.push('onDeactivated 必须把在树状态置 false（否则恢复回调会把缓存页叫醒）')
    if (!/clearTimer\s*\(\s*\)/.test(deactivated)) gaps.push('onDeactivated 必须清定时器（已排出去的那一发也不能跑）')
  }

  const activated = hookBody(code, 'onActivated')
  if (activated === '') gaps.push('必须注册 onActivated（回到缓存页要补采）')
  else {
    if (!/inTree\s*=\s*true/.test(activated)) gaps.push('onActivated 必须把在树状态复位')
    if (!/\brun\s*\(\s*\)/.test(activated)) gaps.push('onActivated 必须立即补采一次')
    if (!/everDeactivated/.test(activated))
      gaps.push(
        'onActivated 的补采必须以"真的失活过"为前提（首次挂载各页已自取一遍，无条件补采会让每条路由的出站密度凭空 +1）'
      )
  }

  // 必须取钩子体本身：`onMounted([\s\S]*?schedule())` 这种写法会一路吃到 run() 里的续排，
  // 于是"删掉 onMounted 里的 schedule"照常 0 缺口——正向 needle 的作用域比被测那一大，等于没测（㉔）。
  const mounted = hookBody(code, 'onMounted')
  if (mounted === '') gaps.push('必须注册 onMounted（start 之前的排期入口）')
  else if (!/\bschedule\s*\(\s*\)/.test(mounted)) gaps.push('onMounted 必须排期（否则 start 之前永远不跑）')

  if (!/onBeforeUnmount\s*\([\s\S]{0,80}?\bstop\s*\(\s*\)/.test(code)) gaps.push('onBeforeUnmount 必须调 stop()')
  return gaps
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

  it('接线反查：全部周期性站点必须走统一实现（只删旧 timer = 轮询消失）', () => {
    for (const rel of WIRED) {
      const code = codeOf(rel)
      expect(code, `${rel} 必须经由 useVisiblePolling 轮询`).toMatch(/useVisiblePolling\s*\(/)
      expect(scanSetInterval(rel, read(rel)), `${rel} 不得再自行 setInterval`).toEqual([])
      expect(scanSelfReschedule(rel, read(rel)), `${rel} 不得再自排期 setTimeout`).toEqual([])
    }
  })

  it('唯一实现自带四条纪律：隐藏检查、可见补采、在途闸、失活即停（b154 加第四条）', () => {
    const gaps = implementationGaps(codeOf('composables/useVisiblePolling.ts'))
    expect(gaps, `轮询实现缺口：\n${gaps.join('\n')}`).toEqual([])
  })

  it('四条纪律的坏形状必须逐条点名（反脆弱：删一条就报那一条，不得互相顶）', () => {
    const base = codeOf('composables/useVisiblePolling.ts')
    // 每条腿一个"改回缺陷形状"的局部变异：期望它**报出自己那一条**。
    // 全部由真实现派生而不是手写假文件 —— 手写的假代码可能根本没经过判据真正读的形态（㉓）。
    const mutations: { name: string; from: string; to: string; expect: RegExp }[] = [
      {
        name: 'shouldPoll 不看 inTree（隐藏恢复会把缓存页叫醒）',
        from: 'return active && inTree && !document.hidden && ms > 0 && Number.isFinite(ms)',
        to: 'return active && !document.hidden && ms > 0 && Number.isFinite(ms)',
        expect: /inTree/
      },
      {
        name: 'schedule 自己再判一遍条件（两处尺）',
        from: 'if (!shouldPoll()) return',
        to: 'if (!active || !inTree || intervalMs() <= 0 || document.hidden) return',
        expect: /schedule\(\) 必须由 shouldPoll/
      },
      {
        name: 'run() 里的续排另开一把尺',
        from: '      schedule()',
        to: '      if (active) schedule()',
        expect: /run\(\) 里的续排不得自带第二把尺/
      },
      {
        name: 'onDeactivated 只置标志不清定时器（已排出去的那一发照跑）',
        from: '    everDeactivated = true\n    clearTimer()',
        to: '    everDeactivated = true',
        expect: /onDeactivated 必须清定时器/
      },
      {
        name: 'onActivated 无条件补采（首次挂载多打一枪，密度键凭空 +1）',
        from: 'if (everDeactivated && shouldPoll()) void run()',
        to: 'if (shouldPoll()) void run()',
        expect: /真的失活过/
      },
      {
        name: '可见恢复退化成仅重新排期',
        from: '      if (shouldPoll()) void run()\n    }\n  )',
        to: '      schedule()\n    }\n  )',
        expect: /可见恢复必须立即补采一次/
      }
    ]
    let caught = 0
    for (const m of mutations) {
      expect(base.includes(m.from), `变异「${m.name}」的锚点在当前实现里不存在 ⇒ 这条反脆弱腿从未受力`).toBe(true)
      const mutated = base.replace(m.from, m.to)
      expect(mutated, `变异「${m.name}」没有改动任何字节`).not.toBe(base)
      const gaps = implementationGaps(mutated)
      if (gaps.some((g) => m.expect.test(g))) caught += 1
      else throw new Error(`变异「${m.name}」未被点名，实际缺口：${JSON.stringify(gaps)}`)
    }
    expect(caught, `六条坏形状只抓住 ${caught} 条`).toBe(6)
  })

  it('节律镜像对账：页内 AUTO_REFRESH_INTERVAL_MS 必须等于 e2e 判据的 INTERVAL_MS（b154）', () => {
    const pageSource = read('views/monitor/logtail/index.vue')
    const e2eSource = readFileSync(E2E_MAIN, 'utf8')
    const gaps = intervalMirrorGaps(pageSource, e2eSource)
    const pageMs = pageSource.match(/\bconst\s+AUTO_REFRESH_INTERVAL_MS\s*=\s*(\d[\d_]*)/)?.[1]
    const e2eMs = e2eSource.match(/\bconst\s+INTERVAL_MS\s*=\s*(\d[\d_]*)/)?.[1]
    // 读数自打：文档不抄数（72(a)：记下来的数漂的时候不报错）
    console.warn(`[visiblePollingGuard] 节律镜像：页内 ${pageMs} ↔ e2e ${e2eMs}（缺口 ${gaps.length} 个）`)
    expect(gaps, `节律镜像对账：\n${gaps.join('\n')}`).toEqual([])

    // 真实字节改一个数字必须红（㉖：变异落在被执行的那份文本上，同时证"输入非空"，⑬）
    const mutated = e2eSource.replace(/\bconst INTERVAL_MS = \d[\d_]*/, 'const INTERVAL_MS = 9_999')
    expect(mutated, '真实 e2e 文本里没找到 INTERVAL_MS ⇒ 这条变异从未受力').not.toBe(e2eSource)
    expect(intervalMirrorGaps(pageSource, mutated), '改小镜像值后仍判一致 ⇒ 对账是虚锁').toEqual([
      expect.stringContaining('≠')
    ])

    // 书写形式（下划线）不得被当成值差异，否则每次格式化都可能被判漂
    expect(intervalMirrorGaps('const AUTO_REFRESH_INTERVAL_MS = 10_000', 'const INTERVAL_MS = 10000')).toEqual([])
    // 任一侧取不到 ⇒ 必须点名"没有输入"，不得静默放行（⑥）
    expect(intervalMirrorGaps('const x = 1', 'const INTERVAL_MS = 10000')).toEqual([expect.stringContaining('页面侧')])
    expect(intervalMirrorGaps('const AUTO_REFRESH_INTERVAL_MS = 10000', 'const x = 1')).toEqual([
      expect.stringContaining('e2e 侧')
    ])
    // 两份镜像值 ⇒ 点名份数（第三份实现必然漂）
    expect(
      intervalMirrorGaps(
        'const AUTO_REFRESH_INTERVAL_MS = 10000',
        'const INTERVAL_MS = 10000\nconst INTERVAL_MS = 10000'
      )
    ).toEqual([expect.stringContaining('2 份')])
  })
})
