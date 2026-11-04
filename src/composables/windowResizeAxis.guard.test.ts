/**
 * 静态守卫：**window resize 监听必须过"页面在屏"这一轴**（b155 项2）。
 *
 * ## 立案取证（改造前 HEAD 实测，取证脚本与逐阶段读数见台账 b155 §2）
 *
 * b151 接通 keep-alive 的组件身份之后，"离开这一页"不再卸载组件。这一批量的面是**事件源**：
 * `onMounted` 里注册的 `resize` 监听与容器上的 `ResizeObserver` 回调在页面不在屏上时照常执行。
 * 对图表页这不只是浪费——缓存子树被搬进一个**未挂进文档**的容器，容器尺寸随之变成 0
 * （实测 `cw:0 / inDoc:false`），处理器照这个 0 去 `resize()` 会把 ECharts 的画布缓冲
 * 刷成 `0×0`（实测 6 张里 5 张停在 `0×0`），用户回到这一页看到的是一屏空白图，
 * 而**没有任何报错**——只有再改一次视口才恢复。
 *
 * 同一轮量出第二条独立缺陷：逐容器的观察者通知**与 `resize()` 共用同一个防抖定时器**，
 * 而通知体只 resize 触发那一条的元素 ⇒ 同帧到达的六条通知互相取消、只有最后一条执行
 * （实测 `roByPhase.back = 6`、通知尺寸逐条正确，落定的画布却只剩一张）。
 * 防抖的正确粒度是"同一容器一段时间内不重复算"，不是"整页只算一个容器"。
 *
 * ## 判据（三条腿，各自挡一种退化）
 *
 * 1. **采集面由事实派生**：生产码里每一处 `addEventListener('resize', …)`
 *    （带 `window.` 前缀与裸写都算——只认前者的话，换个写法就绕过去，⑭ 的同一条）。
 *    合规 ⇔ 该文件是通道自身，或站点在 `EXEMPT` 表里逐条带理由且**仍命中**；
 * 2. **通道自身的形状**（`channelGaps`）：注册在 `onMounted`、解绑在 `onBeforeUnmount`、
 *    交给监听器的那只函数必须来自守卫生成器，且 **add 与 remove 的实参标识符同名**
 *    （`removeEventListener('resize', () => …)` 那种"新造一只闭包"结构性解不掉，
 *    与 b154 的"在途请求回来仍续排"同族：钩子写了 ≠ 生效）；
 * 3. **图表通道的形状**（`chartAxisGaps`）：逐容器防抖必须是**按元素的 Map**、观察者回调
 *    必须来自守卫生成器、`resize()` 必须委托给经过轴的 `resizeAll()`、`dispose(el)`
 *    必须取消该容器还没执行的那一发；`scheduleFit` 体内不得再出现共享定时器。
 *
 * `EXEMPT` 的取向只有一个：**结构上不会 deactivated 的宿主**（布局常驻件挂在
 * `<keep-alive>` 子树**之外**，AppMain.vue:13/19 实测）与**读视口而不读被搬走的容器**的
 * 处理器（那种值是每次实时读 `window`/`documentElement` 得到的，跑与不跑，回到屏上都是
 * 同一个数）。两条都不是"看起来无害"，逐条理由写在条目里。
 *
 * ## 已知局限（按实登记，不得读成"扫不到就是干净"）
 *
 * · 只判 `resize` 这一种事件源。`scroll` / `orientationchange` / 第三方 `useEventListener`
 *   不在这一面上——它们的"搬走后尺寸为 0"后果由 `useChart` 的公共入口那一条腿兜（判据 3）。
 * · 豁免条目按"处理器读的是视口"归类，而**这句话是读代码得出的静态事实，本守卫不验证它**：
 *   把 `window.innerHeight` 换成 `el.clientHeight` 不会让这条登记变红（那是行为缺陷，
 *   归 `useChart.test.ts` 与浏览器面 F163 管）。所以豁免表不得被当成"已验证安全"，
 *   新增条目时必须像本批一样逐条把函数体读一遍。
 * · `views/system/user/index.vue` 这类**手写页**的第二跳不在静态面上（它没有 resize 监听），
 *   由 F162 的浏览器判据与接线反查分别负责。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// 与 `activatedEvents.guard` 共用同一份扫描原语（㉘：括号配平写两遍就有两个严格度）
import {
  blankOutsideVueScripts,
  collectByExt,
  lineNumberAt,
  muteNonCode,
  namedFunctionRanges,
  plantInVueScript,
  topLevelArgs
} from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const CHANNEL_FILE = 'src/composables/useWindowResize.ts'
const CHART_FILE = 'src/composables/useChart.ts'

/** `window.addEventListener(` 与裸 `addEventListener(` 都要能看见（两种写法同一种坏） */
const LISTEN_RE = /\b(?:window\s*\.\s*)?addEventListener\s*\(/g

/** 面下限。刻意不取实测值（12）当下限——合规重构会改变它，而这一支只挡"一个都没扫到"。 */
const MIN_FACE = 8
/** 逐条自足理由的下限（与 e2e 侧 producer-kit 同一口径：四处最严值 12） */
const MIN_WHY = 12
/** 跨条目指代：条目集合一变，"同上"就指向另一条理由 */
const REFERENCE_RE = /同上|同上一条|见上|参见上|如前所述/

function escapeRe(s: string): string {
  return s.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')
}

/**
 * 两份视图（与 `e2eSuiteScanKit` 的分工一致）：
 * `keep` 保留字符串 ⇒ 读得出事件名与处理器标识；`code` 全掩码 ⇒ 用来**确认匹配点落在代码里**
 * （缺这一道时，`const doc = "window.addEventListener('resize', x)"` 会被当成一处注册，
 * 而 keepStrings 视图本身分不出"串里的字样"与"调用"）。两视图必须逐字节等长，否则行号尺坏。
 */
function views(rel: string, raw: string): { keep: string; code: string } {
  const base = rel.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw
  const keep = muteNonCode(base, { keepStrings: true })
  const code = muteNonCode(base)
  if (keep.length !== code.length) throw new Error(`${rel}: 两种视图长度不等 ⇒ 掩码器坏了，行号不可信`)
  return { keep, code }
}

/** 代码视图（判定与形状判据都读这一份：注释/模板置空，字符串保留） */
function codeView(rel: string, raw: string): string {
  return views(rel, raw).keep
}

interface Site {
  rel: string
  line: number
  event: string
  handlerText: string
  /** 括号没配平 = 输入没读全，必须响亮进面（⑥：读不全 ≠ 没有站点） */
  broken: boolean
  channel: boolean
  exempt: boolean
}

interface Exemption {
  file: string
  handler: string
  why: string
}

/**
 * 11 处裸站点的逐条定性（每条都读过函数体，理由写的就是它实际读的东西）。
 */
const EXEMPT: Exemption[] = [
  {
    file: 'src/components/iFrame/index.vue',
    handler: 'handleResize',
    why: '处理器只把 documentElement.clientHeight 写进 ref，值与容器在不在文档里无关 ⇒ 失活期跑一次得到的仍是同一个正确数'
  },
  {
    file: 'src/components/Tour/index.vue',
    handler: 'onResize',
    why: 'Tour 由 layout/index.vue 直接渲染（AppMain 的 <keep-alive> 在 router-view 内、Tour 在它之外）⇒ 结构上不会 deactivated，这一轴对它是空操作'
  },
  {
    file: 'src/layout/components/InnerLink/index.vue',
    handler: 'handleResize',
    why: 'InnerLink 挂在 AppMain.vue:19 的 <iframe-toggle /> 下、在 <keep-alive> 子树之外 ⇒ 不会失活；它读的也是 documentElement 而非自身容器'
  },
  {
    file: 'src/layout/components/TopNav/index.vue',
    handler: 'setVisibleNumber',
    why: '顶栏是布局常驻件（不在路由缓存分支内）⇒ 无失活可补；算的是 body 宽度决定的可见菜单数，与页面在不在屏上无关'
  },
  {
    file: 'src/layout/components/TopBar/index.vue',
    handler: 'setVisibleNumber',
    why: '顶部栏模式下的常驻导航，与 TopNav 同为布局壳层组件 ⇒ 结构上不会 deactivated；写成缓存感知反而给它加一个不存在的钩子'
  },
  {
    file: 'src/layout/components/TagsView/index.vue',
    handler: 'updateArrowState',
    why: '页签条挂在布局上、不在 <keep-alive> 子树里 ⇒ 不失活；它读的是页签滚动容器自己的状态，本来就必须随视口即时更新'
  },
  {
    file: 'src/views/lock.vue',
    handler: 'resizeHandler',
    why: '把 window.innerWidth/Height 写进 canvas 后备缓冲：写进去的是视口尺寸而非"被搬走的容器尺寸"，即便这一页被缓存也不会出现 0×0 那一型'
  },
  {
    file: 'src/views/dashboard/index.vue',
    handler: 'onResize',
    why: '只写 narrow = window.innerWidth < 992 这一布尔（栅格跨度由模板据此算），读的是视口 ⇒ 回到屏上重渲染得到同一个结论'
  },
  {
    file: 'src/views/monitor/cache/CacheStats.vue',
    handler: 'handleListResize',
    why: '表格高度取 window.innerHeight - 300 写进 ref：数值与容器是否挂进文档无关，失活期执行一次不构成"照 0 尺寸落定"那种坏'
  },
  {
    file: 'src/views/monitor/cache/CacheKeys.vue',
    handler: 'handleListResize',
    why: '与 CacheStats 同一形状的表高 ref（innerHeight - 260）⇒ 同一取向；它落在缓存页的两个 tab 里，但坏的那一型（读自身容器）在这里不存在'
  },
  {
    file: 'src/views/tool/gen/editTable.vue',
    handler: 'handleResize',
    why: 'calcTableHeight() 就是 window.innerHeight - 245 + "px"，只读视口 ⇒ 包一层"回来才补"只会让表高落后一次交互，不修任何缺陷'
  }
]

/** 必须已经迁到通道上的页面（接线承诺面 = must-hit 正控，防"整段删除后照常绿"） */
const WIRED = [
  'src/views/index.vue',
  'src/views/monitor/audit-dashboard/index.vue',
  'src/views/monitor/cache/CacheOverview.vue'
]

/** 单文件的逐站点采集——判定与面自证共用这一份遍历（㉘） */
export function scanResizeSites(rel: string, raw: string): Site[] {
  const { keep, code } = views(rel, raw)
  const sites: Site[] = []
  for (const m of keep.matchAll(LISTEN_RE)) {
    const at = m.index!
    // 匹配点在全掩码视图里是空白 ⇒ 这段文字在字符串里，不是调用（反证用例钉住这一维）
    if (/^\s$/.test(code[at])) continue
    const open = at + m[0].length - 1
    const args = topLevelArgs(keep, open)
    const line = lineNumberAt(keep, at)
    if (!args) {
      sites.push({
        rel,
        line,
        event: '',
        handlerText: '（括号未配平：输入没读全）',
        broken: true,
        channel: rel === CHANNEL_FILE,
        exempt: false
      })
      continue
    }
    const event = args[0].trim().replace(/^['"`]|['"`]$/g, '')
    // 别的注册（keydown / visibilitychange / message）不属于这一轴，不进面
    if (event !== 'resize') continue
    const handlerText = (args[1] ?? '').trim()
    sites.push({
      rel,
      line,
      event,
      handlerText,
      broken: false,
      channel: rel === CHANNEL_FILE,
      exempt: EXEMPT.some((e) => e.file === rel && e.handler === handlerText)
    })
  }
  return sites
}

/** 取 `hook(` 的第一实参文本（箭头体本身）；取不到返回 null（形状坏了必须能被发现） */
function hookArg(code: string, hook: string): string | null {
  const at = code.indexOf(`${hook}(`)
  if (at < 0) return null
  const args = topLevelArgs(code, at + hook.length)
  return args && args.length > 0 ? args[0] : null
}

/** 是否"由守卫生成器产出"（`events.guard(` / `useActivatedEvents().guard(` / 裸 `guard(` 都算） */
function fromGuard(text: string): boolean {
  // 必须容忍 `)` 之后直接 `.guard(`（通道自身就是 `useActivatedEvents().guard(...)` 这一形），
  // 也容忍解构后的裸 `guard(`（flow 页的真实写法）。按"前面必须是标识符"写会把合规读成缺陷。
  return /\.guard\s*\(/.test(text) || /^guard\s*\(/.test(text)
}

/**
 * 某只绑定在这个文件里**所有**赋值点的形状（正向 + 反向，两维都要）。
 *
 * 为什么不能只看"声明那一行"：真实字节是
 * `let fit = fitHandlers.get(el)` ＋ `if (!fit) { fit = events.guard(…) }` ——
 * 按声明行取右值拿到的是 Map 取值，于是合规的通道会被判成缺陷（第一版就是这么红的）。
 * 但也不能放宽成"文件里出现过 `fit = …guard(`"（㉔：正向 needle 的作用域比被测那一支大，
 * 等于没测那一支），所以取**逐赋值点**的两条判据：
 * · `fromGuard` 必须为真（至少一次由守卫生成器赋值，否则观察者拿到的是不过轴的回调）；
 * · `plain` 必须为假（任何一次赋值直接把箭头函数/函数体交给它 = 包装只是名义上的）。
 */
function assignmentShapes(code: string, ident: string): { fromGuard: boolean; plain: boolean } {
  const re = new RegExp(`\\b${escapeRe(ident)}\\s*=(?![=>])`, 'g')
  // 局部名不得叫 `fromGuard`：那会把同名函数遮住，`fromGuard(rhs)` 变成"调用一个布尔"
  // （第一版就是这么崩的：`TypeError: fromGuard is not a function`，五条用例同时红）。
  let guarded = false
  let plain = false
  for (const m of code.matchAll(re)) {
    const end = code.indexOf('\n', m.index)
    const rhs = code.slice(m.index + m[0].length, end < 0 ? code.length : end).trim()
    if (fromGuard(rhs)) guarded = true
    else if (/^(?:\((?:[^)]*)\)\s*=>|[\w$]+\s*=>|function\b)/.test(rhs)) plain = true
  }
  return { fromGuard: guarded, plain }
}

/**
 * 通道自身的形状缺口（纯函数 ⇒ 合成坏形状与真实字节变异都能喂进来，㉖）。
 *
 * 四条各挡一种退化：少解绑 = 卸载后仍在听；解绑换了另一只函数 = 结构性解不掉；
 * 没包守卫 = 通道名不副实；守卫生成器在钩子里才调 = Vue 直接警告并丢掉轴。
 */
export function channelGaps(code: string): string[] {
  const gaps: string[] = []
  const addAt = [...code.matchAll(/\bwindow\.addEventListener\s*\(/g)]
  const removeAt = [...code.matchAll(/\bwindow\.removeEventListener\s*\(/g)]
  if (addAt.length !== 1) gaps.push(`通道必须恰 1 处注册（实测 ${addAt.length} 处 ⇒ 面或实现坏了）`)
  if (removeAt.length !== 1) gaps.push(`通道必须恰 1 处解绑（实测 ${removeAt.length} 处 ⇒ 卸载后监听会留在 window 上）`)

  const mounted = hookArg(code, 'onMounted')
  if (mounted === null) gaps.push('必须在 onMounted 里注册（否则 setup 期就挂了监听，且拿不到"挂载成功"这个时机）')
  else if (!/addEventListener\s*\(/.test(mounted))
    gaps.push('onMounted 里必须就是那次 addEventListener（注册不得挪到别处）')

  const unmount = hookArg(code, 'onBeforeUnmount')
  if (unmount === null) gaps.push('必须在 onBeforeUnmount 里解绑（组件卸载后留着监听 = 把已经不存在的页接回事件源）')
  else if (!/removeEventListener\s*\(/.test(unmount)) gaps.push('onBeforeUnmount 里必须就是那次 removeEventListener')

  const addArgs = addAt.length ? topLevelArgs(code, addAt[0].index! + addAt[0][0].length - 1) : null
  const removeArgs = removeAt.length ? topLevelArgs(code, removeAt[0].index! + removeAt[0][0].length - 1) : null
  const addHandler = addArgs && addArgs[1] ? addArgs[1].trim() : ''
  const removeHandler = removeArgs && removeArgs[1] ? removeArgs[1].trim() : ''
  if (addHandler && removeHandler && addHandler !== removeHandler)
    gaps.push(
      `交给 add 与 remove 的处理器标识符必须同名（实测 ${addHandler} vs ${removeHandler}）：` +
        '新造一只闭包去解绑，浏览器按引用比较 ⇒ 解绑结构性失败，监听永久留在 window 上'
    )
  if (addHandler && !/^[A-Za-z_$][\w$]*$/.test(addHandler))
    gaps.push(`注册给监听器的必须是绑定名（内联箭头无法被解绑，实测 ${addHandler.slice(0, 24)}…）`)
  if (addHandler && !assignmentShapes(code, addHandler).fromGuard)
    gaps.push(`${addHandler} 必须来自 useActivatedEvents 的守卫生成器 ⇒ 否则通道只是换了个地方写 addEventListener`)

  const eventsAt = code.indexOf('useActivatedEvents(')
  const mountedAt = code.indexOf('onMounted(')
  if (eventsAt < 0) gaps.push('通道必须调用 useActivatedEvents()（失活轴只有一份实现，㉘）')
  else if (mountedAt >= 0 && eventsAt > mountedAt)
    gaps.push('useActivatedEvents() 必须在 setup 同步段调用（onActivated/onDeactivated 在钩子回调里注册不生效）')
  return gaps
}

/**
 * 图表通道的形状缺口（b155 项2 的两条根因各自都必须钉住）。
 *
 * 为什么这把不能只判"文件里提过 guard"：本批的真实退化形状是**共用一个防抖定时器**——
 * 那段代码里 `events.guard(` 一次都没少，坏的是定时器按元素存这一维
 * （㉔：正向 needle 的作用域比被测那一大，等于没测）。
 */
export function chartAxisGaps(code: string): string[] {
  const gaps: string[] = []
  const bodies = new Map(namedFunctionRanges(code).map((r) => [r.name, code.slice(r.start, r.end)]))

  if (!/const\s+fitTimers\s*=\s*new\s+Map\b/.test(code))
    gaps.push('逐容器防抖必须按元素存（const fitTimers = new Map）：共用一枚定时器时同帧多条通知会互相取消')

  const fitNow = bodies.get('fitNow')
  if (fitNow === undefined) gaps.push('必须存在具名的 fitNow(el)（按容器重算的唯一落点）')
  else {
    if (!/instances\.get\s*\(\s*el\s*\)/.test(fitNow))
      gaps.push('fitNow(el) 必须按这一枚容器取实例（不得 forEach 全表）')
    if (!/isDisposed\s*\(\s*\)/.test(fitNow))
      gaps.push('fitNow(el) 必须判 isDisposed()（对已释放实例 resize 会抛穿观察者回调）')
  }

  const schedule = bodies.get('scheduleFit')
  if (schedule === undefined) gaps.push('必须存在具名的 scheduleFit(el)（观察者通知的入口）')
  else {
    if (!/fitTimers\.get\s*\(\s*el\s*\)/.test(schedule)) gaps.push('scheduleFit(el) 必须先看该容器自己已排的那一发')
    if (!/fitTimers\.set\s*\(\s*el\s*,/.test(schedule)) gaps.push('scheduleFit(el) 必须把定时器按容器存回 Map')
    if (!/fitNow\s*\(\s*el\s*\)/.test(schedule)) gaps.push('scheduleFit(el) 到期必须算这一枚容器（fitNow(el)）')
    if (/resizeTimer/.test(schedule))
      gaps.push('scheduleFit(el) 不得引用共享的 resizeTimer ⇒ 这就是本批立案的"只执行最后一条通知"那一型')
  }

  const cancel = bodies.get('cancelFit')
  if (cancel === undefined) gaps.push('必须存在具名的 cancelFit(el)（释放/卸载时取消未执行的防抖）')
  else if (!/fitTimers\.delete\s*\(\s*el\s*\)/.test(cancel)) gaps.push('cancelFit(el) 必须把该容器的条目摘掉')

  const roAt = code.indexOf('new ResizeObserver(')
  if (roAt < 0) gaps.push('必须有容器观察者这一路（否则"侧边栏折叠不自适应"回归无人管）')
  else {
    const roArgs = topLevelArgs(code, roAt + 'new ResizeObserver'.length)
    const cb = roArgs && roArgs[0] ? roArgs[0].trim() : ''
    if (!cb) gaps.push('观察者回调读不出来 ⇒ 判据输入坏了，不得当成"没有回调"')
    else if (!/^[A-Za-z_$][\w$]*$/.test(cb))
      gaps.push(
        `观察者回调必须是经失活守卫包装的绑定名（实测内联形态 ${cb.slice(0, 24)}…）：` +
          '内联箭头不过轴 ⇒ 缓存页失活期间的 0 尺寸通知照样 resize，画布被刷成 0×0'
      )
    else {
      const shapes = assignmentShapes(code, cb)
      if (!shapes.fromGuard)
        gaps.push(`${cb} 没有任何一次赋值来自 .guard(…) ⇒ 观察者拿到的是不过轴的回调（本批立案的 0×0 那一型）`)
      if (shapes.plain) gaps.push(`${cb} 还被 plain 回调直接赋值过 ⇒ 包装只是名义上的，声明存在≠接上了`)
    }
  }

  const resize = bodies.get('resize')
  if (resize === undefined) gaps.push('必须存在具名的 resize()（页面侧的公共入口）')
  else if (!/resizeAll\s*\(\s*\)/.test(resize))
    gaps.push('resize() 必须委托给 resizeAll()：轴补在公共入口，才不要求每个页面都记得用自己的监听通道')
  const resizeAllShapes = assignmentShapes(code, 'resizeAll')
  if (!resizeAllShapes.fromGuard) gaps.push('resizeAll 必须来自守卫生成器（否则 resize() 的委托只是换个名字不过轴）')
  if (resizeAllShapes.plain) gaps.push('resizeAll 被 plain 回调直接赋值过 ⇒ 公共入口没过轴，缓存页失活期照样刷画布')

  const dispose = bodies.get('dispose')
  if (dispose === undefined) gaps.push('必须存在具名的 dispose(el)')
  else if (!/cancelFit\s*\(\s*el\s*\)/.test(dispose))
    gaps.push('dispose(el) 必须 cancelFit(el)：释放实例却留着防抖 = 到期时对着已释放的容器再算一次')

  const unmount = hookArg(code, 'onBeforeUnmount')
  if (unmount === null) gaps.push('必须注册 onBeforeUnmount（卸载把全部实例与观察者收干净）')
  else if (!/fitTimers/.test(unmount))
    gaps.push('onBeforeUnmount 必须清掉未执行的逐容器防抖（否则回调会在组件卸载后继续活着，与 b154 的轮询轴同族）')
  return gaps
}

/** 单文件判定：未登记的 resize 注册（豁免与通道自身都不算违规） */
export function auditResizeSites(rel: string, raw: string): { sites: Site[]; violations: string[] } {
  const sites = scanResizeSites(rel, raw)
  const violations: string[] = []
  for (const s of sites) {
    if (s.channel || s.exempt) continue
    violations.push(
      `${rel}: 第 ${s.line} 行把 ${s.handlerText.slice(0, 40)} 直接交给 resize 监听 ⇒ 这一页被 <KeepAlive> 缓存后，` +
        '离开屏上时通知照样执行（缓存子树尺寸是 0，图表类处理器会把画布刷成 0×0）。' +
        '改法：useWindowResize(原处理器)，解绑归通道；或读一遍函数体确认属于"只读视口"那一型，进 EXEMPT 并写自足理由'
    )
  }
  return { sites, violations }
}

/**
 * 采集面 = `src` 下全部生产码（`.ts` + `.vue`），路径**相对 `VUE_ROOT`**。
 *
 * 根必须取 `VUE_ROOT` 而不是 `SRC_DIR`：`collectByExt` 返回的是「相对第一个参数」的路径，
 * 传 `SRC_DIR` 会得到 `composables/…` 这种少一层前缀的键，而 `EXEMPT.file` / `WIRED` /
 * `read()` 用的都是 `src/…`——两边口径不一致时表现是「面 0 处 + 每条豁免都未命中」，
 * 而不是「扫不到」（⑥：坏掉的采集面必须响亮，不能长得像结论）。
 */
function srcFiles(): string[] {
  return ['.ts', '.vue']
    .flatMap((ext) => collectByExt(VUE_ROOT, 'src', ext))
    .filter((rel) => !rel.includes('.test.') && !rel.includes('.guard.'))
}

function read(rel: string): string {
  return readFileSync(resolve(VUE_ROOT, rel), 'utf8')
}

describe('resize 监听失活轴（b155 项2）', () => {
  const files = srcFiles()
  const allSites: Site[] = []
  const violations: string[] = []
  for (const rel of files) {
    const raw = read(rel)
    // 粗筛走原文：掩码后的站点一定也在原文里，反过来不成立 ⇒ 不会漏文件
    if (!raw.includes('addEventListener(')) continue
    const found = auditResizeSites(rel, raw)
    allSites.push(...found.sites)
    violations.push(...found.violations)
  }
  const resizeSites = allSites.filter((s) => !s.broken)

  it('真实树：未登记的 resize 注册必须 0 处', () => {
    expect(violations, `未登记的 resize 站点：\n${violations.join('\n')}`).toEqual([])
  })

  it('采集面必须真在扫（面自证 + 下限 + 通道恰一处 + 读不全必须进面）', () => {
    expect(files.length, '生产码采集面可疑').toBeGreaterThan(400)
    expect(allSites.length, '一处 resize 注册都没扫到 ⇒ 刀口空跑（⑥：扫不到与干净同形）').toBeGreaterThanOrEqual(
      MIN_FACE
    )
    expect(allSites.filter((s) => s.broken).map((s) => `${s.rel}:${s.line}`)).toEqual([])
    expect(resizeSites.filter((s) => s.event !== 'resize')).toEqual([])
    const channel = allSites.filter((s) => s.channel)
    expect(channel.length, `通道自身必须恰 1 处注册（实测 ${channel.length}）`).toBe(1)
    console.warn(
      `[windowResizeAxis] 扫 ${files.length} 个文件｜resize 站点 ${allSites.length} 处｜通道 ${channel.length} 处｜` +
        `豁免 ${allSites.filter((s) => s.exempt).length} 处｜未登记 ${violations.length} 处`
    )
  })

  it('接线反查：三页必须走通道且裸站点为 0（must-hit，防"整段删掉后照常绿"）', () => {
    for (const rel of WIRED) {
      const code = codeView(rel, read(rel))
      expect(/useWindowResize\s*\(/.test(code), `${rel} 必须调用 useWindowResize(…)（本批刚迁的接线点）`).toBe(true)
      const bare = scanResizeSites(rel, read(rel)).filter((s) => !s.channel)
      expect(
        bare.map((s) => `${rel}:${s.line}`),
        `${rel} 不得再留裸 resize 注册`
      ).toEqual([])
    }
  })

  it('豁免必须逐条自足，且每一条都仍命中（未命中 ⇒ 撤销）', () => {
    for (const e of EXEMPT) {
      expect(e.why.length, `${e.file}#${e.handler} 的理由过短`).toBeGreaterThanOrEqual(MIN_WHY)
      expect(REFERENCE_RE.test(e.why), `${e.file}#${e.handler} 的理由是跨条目指代`).toBe(false)
    }
    // 指代检查自己也要正控：REFERENCE_RE 写错时下面那条"不得有指代"会恒绿（⑥）
    expect(REFERENCE_RE.test('同上一条，只是端点不同')).toBe(true)

    const keys = new Set(allSites.map((s) => `${s.rel}#${s.handlerText}`))
    const dead = EXEMPT.filter((e) => !keys.has(`${e.file}#${e.handler}`))
    expect(
      dead.map((e) => `${e.file}#${e.handler}`),
      '这些豁免对应的注册已不在本轮站点里 ⇒ 撤销条目（留着会盖住下一个真缓存页）'
    ).toEqual([])
    // 方向相反的一条：表里每一条都必须真的命中（不是"键集合包含表"这种单向）
    expect(allSites.filter((s) => s.exempt).length).toBe(EXEMPT.length)
  })

  it('通道形状：注册/解绑/同名/经守卫四件事都必须在位', () => {
    expect(channelGaps(codeView(CHANNEL_FILE, read(CHANNEL_FILE))), `通道自身不合形状：\n`).toEqual([])
  })

  it('图表形状：逐容器防抖与观察者过轴（本批两条根因都钉住）', () => {
    expect(chartAxisGaps(codeView(CHART_FILE, read(CHART_FILE)))).toEqual([])
  })

  it('合成违规（页面腿）：裸注册必须被抓，换成通道调用立刻合规', () => {
    const bad = `<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue'
function onResize(): void { void 1 }
onMounted(() => window.addEventListener('resize', onResize))
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
</script>`
    const hits = auditResizeSites('synthetic/page.vue', bad)
    expect(hits.sites).toHaveLength(1)
    expect(hits.violations).toHaveLength(1)
    expect(hits.violations[0]).toContain('onResize')
    // 合规形状 = 注册与解绑都不在这一页上（这一条同时钉住"合规"不是"把 add 删掉但留着 add 的字样"）
    const ok = `<script setup lang="ts">
import { useWindowResize } from '@/composables/useWindowResize'
function onResize(): void { void 1 }
useWindowResize(onResize)
</script>`
    const okHits = auditResizeSites('synthetic/page-ok.vue', ok)
    expect(okHits.sites, '接上通道之后，这一页不得再贡献任何裸注册站点').toEqual([])
    expect(okHits.violations).toEqual([])
  })

  it('合成违规（裸写形状）：不带 window. 前缀的同一种坏也必须进面', () => {
    // 只认 `window.addEventListener` 的话，这一行就绕过去了，而坏一模一样
    const bare = `const el = document\nel.addEventListener('resize', onResize)\n`
    const sites = scanResizeSites('synthetic/bare.ts', bare)
    expect(sites).toHaveLength(1)
    expect(auditResizeSites('synthetic/bare.ts', bare).violations).toHaveLength(1)
  })

  it('合成违规（通道腿）：摘解绑 / 解绑换函数 / 不经守卫，三种各报各的', () => {
    const good = codeView(CHANNEL_FILE, read(CHANNEL_FILE))
    const noRemove = good.replace(/\bwindow\.removeEventListener\s*\([^)]*\)/, 'void 0')
    expect(
      channelGaps(noRemove).some((g) => g.includes('onBeforeUnmount')),
      '摘掉解绑必须报'
    ).toBe(true)

    const freshClosure = good.replace(
      /removeEventListener\('resize',\s*run\)/,
      "removeEventListener('resize', () => run())"
    )
    expect(
      channelGaps(freshClosure).some((g) => g.includes('同名')),
      '解绑换成新闭包必须报（引用比较 ⇒ 结构性解不掉）'
    ).toBe(true)

    const noGuard = good.replace(
      "const run = useActivatedEvents().guard('window-resize', handler)",
      'const run = handler'
    )
    expect(
      channelGaps(noGuard).some((g) => g.includes('守卫生成器')),
      '处理器不经守卫必须报（摘掉包装就是本批立案的坏形状）'
    ).toBe(true)
  })

  it('合成违规（通道腿·轴的建立时刻）：把 useActivatedEvents() 挪进 onMounted 必须报，挪回同步段必须不报', () => {
    // 这一支不拿"改真字节的一串 replace"造，因为那种变异只证了我改到的那个分支会被执行
    // （㉖：变异必须落在被真正判定的那条路径上）。这里直接喂两份合成通道体，
    // 两份只差"建轴动作在钩子里 / 在 setup 同步段"，把**方向相反的两条**同时钉住。
    const wrap = (setupBody: string, mountedBody: string): string => `import { onMounted, onBeforeUnmount } from 'vue'
import { useActivatedEvents } from './useActivatedEvents'

export function useWindowResize(handler: () => void): void {
${setupBody}
  onMounted(() => {
${mountedBody}
    window.addEventListener('resize', run)
  })
  onBeforeUnmount(() => window.removeEventListener('resize', run))
}
`
    const late = wrap(
      '  let run: (() => void) | null = null',
      "    run = useActivatedEvents().guard('window-resize', handler)"
    )
    expect(
      channelGaps(late).some((g) => g.includes('setup 同步段')),
      'onActivated/onDeactivated 在钩子回调里注册不生效 ⇒ 轴会退化成"永远在屏"，必须报'
    ).toBe(true)

    const hoisted = wrap("  const run = useActivatedEvents().guard('window-resize', handler)", '    void 0')
    expect(
      channelGaps(hoisted).filter((g) => g.includes('setup 同步段')),
      '同一份夹具把建轴挪回同步段 ⇒ 这一条必须不报（否则上面那条是恒报，不是抓得到）'
    ).toEqual([])
    // 夹具自证：两份文本必须**只差在建轴时刻**——用"`.guard(` 相对 `onMounted(` 的位置"给，
    // 不按字符串包含给（包含判据会把 `const run = …` 与 `run = …` 读成同一件事）。
    const axisOffset = (s: string): number => s.indexOf('.guard(') - s.indexOf('onMounted(')
    expect(axisOffset(late), '夹具坏了：late 那一支的建轴点必须晚于 onMounted(').toBeGreaterThan(0)
    expect(axisOffset(hoisted), '夹具坏了：hoisted 那一支的建轴点必须早于 onMounted(').toBeLessThan(0)
    expect(channelGaps(late).length, 'late 那一支只许多红"轴的建立时刻"这一条').toBe(1)
  })

  it('合成违规（图表腿）：退回共享定时器 / 观察者不过轴 / resize 不委托，各自只红自己那条', () => {
    const good = codeView(CHART_FILE, read(CHART_FILE))

    // ① 本批立案的原始缺陷形状：逐容器防抖退回共享的一枚定时器
    const shared = good
      .replace(
        'const fitTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()',
        'let fitTimer: ReturnType<typeof setTimeout> | null = null'
      )
      .replace(
        'const pending = fitTimers.get(el)\n    if (pending) clearTimeout(pending)\n    fitTimers.set(el, setTimeout(() => fitNow(el), 150))',
        'if (fitTimer) clearTimeout(fitTimer)\n    fitTimer = setTimeout(() => fitNow(el), 150)'
      )
    expect(
      chartAxisGaps(shared).some((g) => g.includes('按元素存')),
      '退回共享定时器必须报'
    ).toBe(true)

    // ② 观察者回调换成内联箭头（不过轴）——本批画布刷 0 的那一支
    const inlineObserver = good.replace('new ResizeObserver(fit)', 'new ResizeObserver(() => scheduleFit(el))')
    expect(
      chartAxisGaps(inlineObserver).some((g) => g.includes('绑定名')),
      '观察者用内联箭头必须报'
    ).toBe(true)

    // ③ resize() 绕过 resizeAll（页面侧入口丢轴）
    const bypass = good.replace(
      'function resize(): void {\n    resizeAll()',
      'function resize(): void {\n    instances.forEach'
    )
    expect(
      chartAxisGaps(bypass).some((g) => g.includes('resizeAll')),
      'resize() 不委托给 resizeAll 必须报'
    ).toBe(true)

    // ④ 释放实例却不取消防抖
    const leaky = good.replace('      cancelFit(el)\n', '')
    expect(
      chartAxisGaps(leaky).some((g) => g.includes('cancelFit')),
      'dispose 少 cancelFit 必须报'
    ).toBe(true)

    // 正控（方向相反）：还原后的那份字节必须 0 缺口，否则上面四条是"恒报"不是"抓得到"
    expect(chartAxisGaps(good)).toEqual([])
  })

  it('反证：注释、字符串与模板里的字样不得误报（放过文档，只抓调用）', () => {
    const commented = `<script setup lang="ts">
// 用法：window.addEventListener('resize', onResize)
/* window.addEventListener('resize', other) */
const doc = "window.addEventListener('resize', inString)"
</script>
<template><div :title="\`window.addEventListener('resize', inTpl)\`" /></template>`
    expect(scanResizeSites('synthetic/doc.vue', commented)).toEqual([])
    // 同一份夹具把注释改成真调用 ⇒ 必须立刻进面（证明上一条的"不报"来自掩码而不是没扫）
    const live = commented.replace(
      "// 用法：window.addEventListener('resize', onResize)",
      "window.addEventListener('resize', onResize)"
    )
    expect(scanResizeSites('synthetic/doc2.vue', live)).toHaveLength(1)
  })

  it('读不全必须响亮失败（括号未配平不得读成"没有站点"）', () => {
    const broken = `<script setup lang="ts">
window.addEventListener('resize', onResize
</script>`
    const sites = scanResizeSites('synthetic/broken.vue', broken)
    expect(sites).toHaveLength(1)
    expect(sites[0].broken).toBe(true)
    expect(sites[0].handlerText).toContain('输入没读全')
    expect(auditResizeSites('synthetic/broken.vue', broken).violations).toHaveLength(1)
  })

  it('差异法活性：往真实受约束文件插一条裸注册必须被抓（刀口在真字节上）', () => {
    const rel = 'src/views/dashboard/index.vue'
    const raw = read(rel)
    const base = auditResizeSites(rel, raw)
    expect(base.violations, '被插的那份文件当前必须合规').toEqual([])
    const planted = plantInVueScript(raw, `window.addEventListener('resize', __b155SyntheticResize)\n`)
    expect(planted, '插桩未生效（无脚本块的空跑必须被调用方判出来）').not.toBe(raw)
    const hits = auditResizeSites('synthetic/planted.vue', planted)
    expect(
      hits.violations.some((v) => v.includes('__b155SyntheticResize')),
      '插入的裸注册必须点名'
    ).toBe(true)
    // 同一枚站点若在豁免表里"看起来更省事"，也不能被顺带盖掉：键取的是 file#handler
    expect(
      EXEMPT.some((e) => e.handler === '__b155SyntheticResize'),
      '合成处理器不得出现在豁免表里'
    ).toBe(false)
  })

  it('豁免表的下限与形状：条目数必须撑得起面（否则"全被豁免"与"没扫到"同形）', () => {
    const exemptHits = allSites.filter((s) => s.exempt)
    expect(exemptHits.length).toBeGreaterThanOrEqual(EXEMPT.length)
    expect(
      EXEMPT.length,
      '豁免表为空 ⇒ 这一面只剩"必须迁通道"一条路，与 AppMain 实测的常驻壳层矛盾'
    ).toBeGreaterThanOrEqual(6)
    expect(new Set(EXEMPT.map((e) => `${e.file}#${e.handler}`)).size, '豁免条目键重复 ⇒ 有一条根本没生效').toBe(
      EXEMPT.length
    )
    for (const e of EXEMPT) {
      expect(e.file.startsWith('src/'), `豁免必须写仓内相对路径：${e.file}`).toBe(true)
      expect(read(e.file).includes(e.handler), `豁免指向的处理器标识符在该文件里已不存在：${e.file}#${e.handler}`).toBe(
        true
      )
    }
  })
})
