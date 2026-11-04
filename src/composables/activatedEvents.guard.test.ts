/**
 * 缓存页的 WS 订阅必须走 `useActivatedEvents` 的守卫生成器（b154）
 *
 * ## 立的案
 * b151 把 keep-alive 的组件身份接通之后，"离开这一页"不再卸载组件——`onMounted` 里注册的
 * WS 订阅会一直活着，帧到达时立刻重取，而取回来的东西没有观众。flow 页正是这一形状
 * （运行库 `sys_menu` 菜单 3601 `system/flow/index` 的 `is_cache='0'` ＝缓存）。
 *
 * ## 判据按"站点归属"而不是按名字
 * 面**由事实派生**：生产码里每一枚 `wsService.on(` 调用（注释由 `muteNonCode` 置空 ⇒
 * `utils/websocket.ts` 那句用法示例不进面，反证 ④ 钉住"掩码承重"）。合规 ⇔ 交给总线的那只函数
 * 来自 `useActivatedEvents()` 解构出来的守卫生成器。守卫生成器**按解构后的绑定名认**，
 * 别名也算（`const { guard: guardPush } = useActivatedEvents()` 是本仓 flow 页的真实写法，
 * 按 `guard(` 字面判会把合规页判成缺陷——与 `confirmActionGate` 那条同族教训）。
 *
 * ## 哪些站点允许不包
 * "这一页会不会被缓存"是 `sys_menu.is_cache` 的事实，静态扫不出来；所以允许不包的只有
 * **结构上不会 deactivated** 的宿主（布局本体、布局直接渲染的常驻浮层）与**根本没有组件生命
 * 周期**的 store。每一枚都逐条带自足理由，且**必须仍命中**——订阅搬走之后豁免不撤，
 * 下一次它盖住的就是一个真的缓存页（前言 ㉘：登记表里的理由与"登记还在不在"都是判据输入）。
 *
 * ## 已知局限（按实登记，不得当成"扫不到就是干净"）
 * 只认 `wsService.on(...)` 这一入口，不认其它事件总线（`emitter.on` 之类）。这一面的完整清单
 * 由本文件的**面自证**行给出（站点总数、其中经守卫数、被豁免数），条数一律由守卫自打。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankHtmlComments, lineNumberAt, muteNonCode } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

const SUB_RE = /\bwsService\.on\s*\(/g
const GUARD_DESTRUCTURE_RE = /const\s*\{([^}]*)\}\s*=\s*useActivatedEvents\b/g

/** 面下限：真实树自打 10 处站点。刻意不取实测值当下限——合规重构会改变它，
 *  而这一支要挡的只是"一个都没扫到"（扫少了与干净不得同形，前言 ⑥）。 */
const MIN_FACE = 6

/** 逐条自足的理由下限（与 e2e 侧 producer-kit 同一口径：四处最严值 12） */
const MIN_WHY = 12
/** 跨条目指代：条目集合一变，"同上"就指向另一条理由 */
const REFERENCE_RE = /同上|同上一条|见上|参见上|如前所述/

interface Exemption {
  file: string
  event: string
  why: string
}

const EXEMPTIONS: Exemption[] = [
  {
    file: 'src/layout/index.vue',
    event: 'forceLogout',
    why: '布局是缓存页的宿主、自身不在 <KeepAlive> 子树里 ⇒ 结构上不会 deactivated；强制下线必须当场生效，包一层"回来才补"等于把它关掉'
  },
  {
    file: 'src/layout/index.vue',
    event: 'sessionExpired',
    why: '布局本体不在 <KeepAlive> 子树内 ⇒ 永不 deactivated；会话到期的收场（提示 + 清会话 + 回登录页）迟到一次就是"停在看似登录、实际已失效"的页面，属不得推迟的动作'
  },
  {
    file: 'src/components/TaskProgress/index.vue',
    event: 'taskProgress',
    why: '该浮层由 layout/index.vue 直接渲染（模板里与 <app-main /> 同级、不在路由缓存分支内）⇒ 常驻不失活，而进度条正是"人不在这一页也要继续更新"的全局面板'
  },
  {
    file: 'src/store/modules/notification.ts',
    event: 'open',
    why: 'pinia store 没有组件生命周期，守卫生成器在这里无处安装；它写的是连接态这一全局事实，页面回来时由消费方读取即可'
  },
  {
    file: 'src/store/modules/notification.ts',
    event: 'close',
    why: '与 open 同一处 store：这里记的是总线自身的通断，不属于"某一页的取数"，包守卫反而会引入一个不存在的钩子'
  },
  {
    file: 'src/store/modules/notification.ts',
    event: 'notice',
    why: 'store 累积的是全站共享的未读集合（离开页面也必须继续记）；"回到这一页要重取"由各页消费 b116 的变更信号完成，不在这一层'
  },
  {
    file: 'src/store/modules/notification.ts',
    event: 'operLog',
    why: 'pinia store 里没有 onActivated 可用 ⇒ 包装层在这一处结构上是空操作；它写的是全局操作日志集合，不是某一页的取数'
  },
  {
    file: 'src/store/modules/notification.ts',
    event: 'system',
    why: '系统通知按 kind 过滤后写入全局 store（离开页面也必须继续记）；页面级的新鲜度由各页自己的守卫或取数负责，不在这一层'
  }
]

function escapeRe(s: string): string {
  return s.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')
}

function muteScript(raw: string, isVue: boolean): string {
  const text = isVue ? blankHtmlComments(raw) : raw
  return muteNonCode(text, { keepStrings: true })
}

/** `useActivatedEvents()` 解构出来的守卫生成器名（`{ guard: alias }` 取 alias） */
function guardBindings(masked: string): string[] {
  const out: string[] = []
  for (const m of masked.matchAll(GUARD_DESTRUCTURE_RE)) {
    for (const part of m[1].split(',')) {
      const name = part.split(':').pop()!.trim()
      if (name) out.push(name)
    }
  }
  return [...new Set(out)]
}

/**
 * 取 `wsService.on(` 的**顶层**实参（跳过字符串与嵌套括号）。
 *
 * 返回 null = 括号没配平（掩码或夹具坏了）⇒ 调用方必须响亮报"输入没读全"，
 * 不得把读不全当成"这一处没有处理器"（前言 ⑥：零捕获 ≠ 干净）。
 */
function topLevelArgs(masked: string, openParen: number): string[] | null {
  const args: string[] = []
  let depth = 0
  let current = ''
  let quote = ''
  for (let i = openParen; i < masked.length; i++) {
    const ch = masked[i]
    if (quote) {
      current += ch
      if (ch === '\\') {
        current += masked[++i] ?? ''
        continue
      }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      current += ch
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++
      if (depth === 1) continue
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--
      if (depth === 0) {
        args.push(current)
        return args
      }
    } else if (ch === ',' && depth === 1) {
      args.push(current)
      current = ''
      continue
    }
    current += ch
  }
  return null
}

/** `const NAME = ...` / `let NAME = ...` 的**声明行**（等号右侧到行尾）；找不到返回 null */
function declarationLine(masked: string, name: string): string | null {
  const re = new RegExp(`\\b(?:const|let)\\s+${escapeRe(name)}\\s*=[^=>]`, 'g')
  for (const m of masked.matchAll(re)) {
    const lineEnd = masked.indexOf('\n', m.index)
    return masked.slice(m.index + m[0].length, lineEnd < 0 ? masked.length : lineEnd).trim()
  }
  return null
}

function startsWithGuard(text: string, guards: string[]): boolean {
  return guards.some((g) => new RegExp(`^${escapeRe(g)}\\s*\\(`).test(text))
}

interface Site {
  rel: string
  event: string
  line: number
  /** 交给总线的那只函数的字面形态（标识符或内联函数） */
  handlerText: string
  exempt: boolean
  guarded: boolean
}

/**
 * 单文件的逐站点采集——**判定与面自证共用这一份遍历**（同一件事写两遍必漂，㉘）。
 *
 * 事件名取不到（第二参不是字面串）时 `event` 记为空串：豁免按 `file#event` 命中，
 * 空串命中不了任何豁免 ⇒ 一律进判定（"证不了就报错"的取向，与 confirmActionGate 同）。
 */
function collectSites(rel: string, raw: string): { sites: Site[]; masked: string } {
  const masked = muteScript(raw, rel.endsWith('.vue'))
  const guards = guardBindings(masked)
  const sites: Site[] = []
  for (const m of masked.matchAll(SUB_RE)) {
    const open = masked.indexOf('(', m.index!)
    const args = topLevelArgs(masked, open)
    const at = m.index!
    if (!args || args.length < 2) {
      sites.push({
        rel,
        event: '',
        line: lineNumberAt(masked, at),
        handlerText: args ? '（实参不足两个）' : '（括号未配平：输入没读全）',
        exempt: false,
        guarded: false
      })
      continue
    }
    const event = args[0].trim().replace(/^['"]|['"]$/g, '')
    const handlerText = args[1].trim()
    const exempt = EXEMPTIONS.some((e) => e.file === rel && e.event === event)
    // 标识符 ⇒ 顺它的声明行；内联调用 ⇒ 直接看首 token
    let guarded = startsWithGuard(handlerText, guards)
    if (!guarded && /^[\w$]+$/.test(handlerText)) {
      const decl = declarationLine(masked, handlerText)
      guarded = decl !== null && startsWithGuard(decl, guards)
    }
    sites.push({ rel, event, line: lineNumberAt(masked, at), handlerText, exempt, guarded })
  }
  return { sites, masked }
}

/**
 * 单文件判定：返回违规描述（空数组 = 合规或全部被豁免）。
 *
 * 行号取**订阅自己**那一行（⑨：提示必须能定位到要改的那一句），并且文案必须说出
 * "该往哪改"——只说"没走守卫"的话，下一个人会去改判据而不是改产品。
 */
export function auditActivatedEventSites(rel: string, raw: string): { sites: Site[]; violations: string[] } {
  const { sites } = collectSites(rel, raw)
  const violations: string[] = []
  for (const s of sites) {
    if (s.exempt || s.guarded) continue
    violations.push(
      `${rel}: 第 ${s.line} 行订阅 "${s.event}" 的处理器（${s.handlerText.slice(0, 40)}）不来自 ` +
        `useActivatedEvents 的守卫生成器 ⇒ 这一页被 <KeepAlive> 缓存时，离开后帧仍会驱动重取（没有观众的请求），` +
        `而 \`onActivated\` 也不会补那一轮。改法：const 处理器 = guard(事件名, 原逻辑)，把返回的函数交给 wsService.on`
    )
  }
  return { sites, violations }
}

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = resolve(dir, name)
    if (statSync(abs).isDirectory()) {
      if (name === 'types' || name === 'node_modules') continue
      collectFiles(abs, out)
    } else if (
      name.endsWith('.vue') ||
      (name.endsWith('.ts') && !name.includes('.test.') && !name.includes('.guard.'))
    ) {
      out.push(abs)
    }
  }
  return out
}

describe('activatedEvents：缓存页的 WS 订阅必须走失活记账守卫（b154）', () => {
  const files = collectFiles(SRC_DIR)
  const allSites: Site[] = []
  const violations: string[] = []
  for (const abs of files) {
    const raw = readFileSync(abs, 'utf8')
    // 粗筛走原文（掩码后的 `wsService.on` 一定也在原文里，反过来不成立 ⇒ 不会漏文件）
    if (!raw.includes('wsService.on(')) continue
    const rel = abs.slice(VUE_ROOT.length + 1).replace(/\\/g, '/')
    const found = auditActivatedEventSites(rel, raw)
    allSites.push(...found.sites)
    violations.push(...found.violations)
  }

  it('真实生产码 0 处「缓存页订阅未经守卫生成器」', () => {
    expect(violations).toEqual([])
  })

  it('采集面必须真在扫（面自证 + 下限 + 站点身份唯一）', () => {
    expect(allSites.length).toBeGreaterThanOrEqual(MIN_FACE)
    // 每一处都得读得出事件名：读不出说明掩码/参数解析坏了，而不是"代码没写"
    expect(allSites.filter((s) => s.event === '').map((s) => `${s.rel}:${s.line}`)).toEqual([])
    expect(new Set(allSites.map((s) => `${s.rel}#${s.event}`)).size).toBe(allSites.length)
    console.warn(
      `[activatedEvents] 扫 ${files.length} 个文件｜wsService.on 站点 ${allSites.length} 处｜` +
        `经守卫生成器 ${allSites.filter((s) => s.guarded).length} 处｜` +
        `豁免 ${allSites.filter((s) => s.exempt).length} 处`
    )
  })

  it('① 本轮修复的站点必须真受约束（must-hit，防"整段删除后照常绿"）', () => {
    const flow = allSites.filter((s) => s.rel === 'src/views/system/flow/index.vue')
    expect(flow.map((s) => s.event).sort()).toEqual(['flowFinished', 'flowTodo'])
    // 两处都必须判为"经守卫"——否则上面那条 0 违规只是"没扫到"
    expect(
      flow.every((s) => s.guarded),
      'flow 页两处订阅必须经 useActivatedEvents 的守卫生成器'
    ).toBe(true)
  })

  it('② 豁免必须逐条自足，且每一条都仍命中（未命中 ⇒ 撤销）', () => {
    for (const e of EXEMPTIONS) {
      expect(e.why.length, `${e.file}#${e.event} 的理由过短`).toBeGreaterThanOrEqual(MIN_WHY)
      expect(REFERENCE_RE.test(e.why), `${e.file}#${e.event} 的理由是跨条目指代`).toBe(false)
    }
    // 指代检查自己也要有正控：否则 REFERENCE_RE 写错也能全绿（⑥ 反脆弱必须配正控）
    expect(REFERENCE_RE.test('同上一条，只是端点不同')).toBe(true)

    const keys = new Set(allSites.map((s) => `${s.rel}#${s.event}`))
    const dead = EXEMPTIONS.filter((e) => !keys.has(`${e.file}#${e.event}`))
    expect(
      dead.map((e) => `${e.file}#${e.event}`),
      '这些豁免对应的订阅已不在本轮站点里 ⇒ 撤销条目'
    ).toEqual([])
  })

  it('③ 合成缺陷：内联箭头处理器未经守卫必须被抓', () => {
    const bad = `<script setup>
import { wsService } from '@/utils/websocket'
onMounted(() => { wsService.on('flowTodo', () => loadTodo()) })
</script>`
    const hits = auditActivatedEventSites('synthetic/plain.vue', bad)
    expect(hits.violations).toHaveLength(1)
    expect(hits.violations[0]).toContain('flowTodo')
    // 同一处补上守卫生成器 ⇒ 必须立刻合规（"不报"来自判定，不是来自没扫到）
    const ok = bad
      .replace(
        "import { wsService } from '@/utils/websocket'",
        "import { wsService } from '@/utils/websocket'\nimport { useActivatedEvents } from '@/composables/useActivatedEvents'"
      )
      .replace(
        "wsService.on('flowTodo', () => loadTodo())",
        "const { guard } = useActivatedEvents()\n  const onTodo = guard('flowTodo', () => loadTodo())\n  wsService.on('flowTodo', onTodo)"
      )
    expect(auditActivatedEventSites('synthetic/ok.vue', ok).violations).toEqual([])
  })

  it('④ 反证：注释里的用法示例不得进面（掩码承重）', () => {
    const commented = `<script setup>
// 用法：wsService.on('demo', fn)
/* wsService.on('demo2', fn) */
const fn = () => {}
</script>`
    expect(auditActivatedEventSites('synthetic/comment.vue', commented).sites).toEqual([])
    // 同一份夹具把注释改成真调用 ⇒ 必须立刻进面（证明上一条的"不报"来自掩码而不是没扫）
    const live = commented.replace("// 用法：wsService.on('demo', fn)", "wsService.on('demo', fn)")
    expect(auditActivatedEventSites('synthetic/comment2.vue', live).sites).toHaveLength(1)
  })

  it('⑤ 别名解构必须认（本仓真实写法是 guard: guardPush）', () => {
    const aliased = `<script setup>
import { useActivatedEvents } from '@/composables/useActivatedEvents'
import { wsService } from '@/utils/websocket'
const { guard: guardPush } = useActivatedEvents()
const onTodo = guardPush('flowTodo', () => loadTodo())
onMounted(() => { wsService.on('flowTodo', onTodo) })
</script>`
    expect(auditActivatedEventSites('synthetic/alias.vue', aliased).violations).toEqual([])
  })

  it('⑥ 声明存在但指向普通函数 ⇒ 报（"文件里提过 useActivatedEvents"不算接线）', () => {
    const fake = `<script setup>
import { useActivatedEvents } from '@/composables/useActivatedEvents'
import { wsService } from '@/utils/websocket'
const { guard } = useActivatedEvents()
const onTodo = () => loadTodo()
onMounted(() => { wsService.on('flowTodo', onTodo) })
</script>`
    const hits = auditActivatedEventSites('synthetic/fake.vue', fake)
    expect(hits.violations).toHaveLength(1)
    expect(hits.violations[0]).toContain('flowTodo')
  })

  it('⑦ 拿不准的形态一律判红：处理器标识符取不到声明', () => {
    const hoisted = `<script setup>
import { useActivatedEvents } from '@/composables/useActivatedEvents'
import { wsService } from '@/utils/websocket'
const { guard } = useActivatedEvents()
onMounted(() => { wsService.on('flowTodo', fromSomewhereElse) })
</script>`
    const hits = auditActivatedEventSites('synthetic/hoist.vue', hoisted)
    expect(hits.violations).toHaveLength(1)
    expect(hits.violations[0]).toContain('fromSomewhereElse')
  })

  it('⑧ 括号未配平必须响亮失败（读不全 ≠ 没有站点）', () => {
    const broken = `<script setup>
import { wsService } from '@/utils/websocket'
wsService.on('flowTodo', onTodo`
    const hits = auditActivatedEventSites('synthetic/broken.vue', broken)
    expect(hits.sites).toHaveLength(1)
    expect(hits.sites[0].handlerText).toContain('输入没读全')
    expect(hits.violations).toHaveLength(1)
  })

  it('⑨ 差异法活性：往真实受约束文件末尾插一条未守卫订阅必须被抓', () => {
    const abs = resolve(SRC_DIR, 'views/system/flow/index.vue')
    const raw = readFileSync(abs, 'utf8')
    const base = auditActivatedEventSites('src/views/system/flow/index.vue', raw)
    expect(base.violations).toEqual([])
    const planted = `${raw}\nwsService.on('b154Synthetic', () => {})\n`
    const hits = auditActivatedEventSites('synthetic/planted.vue', planted)
    expect(
      hits.violations.some((v) => v.includes('b154Synthetic')),
      '插入的未守卫站点必须点名'
    ).toBe(true)
  })
})
