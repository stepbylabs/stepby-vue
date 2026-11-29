/**
 * e2e 套件静态守卫的**共用纯函数**（批八十三从 `e2eClickPolicy.guard.test.ts` 抽出）。
 *
 * 为什么单独成模块：`tests/e2e` 下现在有 80+ 个 `.mjs`，多条静态判据（禁 force 点击、
 * 浏览器回调不得引用 Node 侧绑定……）都必须先做同一件事——**把注释/字符串/正则字面量
 * 从采集面剔掉**。这份掩码器本身是有状态的小型解析器，两处各抄一份必然漂移
 * （本仓已为"两份实现必漂"立过多次案），所以刀口只留一份、由各守卫共用。
 *
 * 抽出来的代价也要说清：掩码器的**长度不变式**（掩码后与原文逐字节等长）是行号可信的
 * 前提，任何改动必须由 `e2eClickPolicy.guard.test.ts` 的"每个被扫文件末尾插入合成违规
 * 必须被抓到"那条自证来兜住——那两个守卫文件都 import 本模块，因此一条自证同时护两把刀。
 */
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/** 判据根目录：递归扫这一棵子树，新增/迁移文件不需要再改各守卫文件 */
export const E2E_DIR = 'tests/e2e'

/** `_tmp/` 已 gitignore（临时探针目录）；screenshots 是产物目录、node_modules 不是本仓码 */
export const EXCLUDED_DIRS = new Set(['_tmp', 'node_modules', 'screenshots'])

/**
 * 注释、字符串与正则字面量置空（保留换行与**总长度**），避免文档反例被当成代码。
 *
 * 三件必须一起处理才有意义的事：
 * - 正则字面量：`/` 只有在"前一个有效字符是运算符/开括号/行首"时才是正则，否则是除法；
 *   正则里的引号**不得**被当成字符串开头（这正是上一版把整段代码吞掉的根因）。
 * - 模板字符串：`${ … }` 里是**代码**，必须照常参与掩码判断，里面的引号也不能翻转状态。
 * - 长度不变式：逐字符输出，掩码后与原文等长 ⇒ 报出来的行号仍然可信。
 *
 * `opts` 是给**需要读字面量内容**的判据用的（如文案空格守卫要看 `:has-text("…")` 里的串）：
 * 那种判据只要"注释里的反例不算"，把字符串一并抹掉就等于把判据的输入一起抹没了。
 * 状态机只有一份——字符串/正则照旧**被跟踪边界**，只是不置空，所以字面量里出现的 `//`
 * 仍然不会被误当注释起点。默认值 = 老行为，另一把刀（force 点击守卫）不受影响。
 */
export function muteNonCode(src: string, opts: { keepStrings?: boolean; keepRegex?: boolean } = {}): string {
  const keepStrings = opts.keepStrings === true
  const keepRegex = opts.keepRegex === true
  // 正则字面量可以出现在这些字符之后（保守取常见集；取不到就当除法，除法只会少掩码一段，
  // 不会像"把代码当字符串"那样吞掉整片采集面）
  const REGEX_OK_AFTER = new Set([
    '',
    '(',
    ',',
    '=',
    ':',
    '!',
    '&',
    '|',
    '?',
    '{',
    '[',
    ';',
    '+',
    '-',
    '*',
    '%',
    '^',
    '~',
    '<',
    '>',
    ''
  ])
  /**
   * 正则字面量也可以直接跟在关键字后面（`return /re/`、`case /re/:`）。只看"前一
   * 字符"判不出来——那里是 `n`，于是它被当成除法；而正则里的引号会开启一段永不
   * 闭合的字符串、把文件余下部分整片掩掉。实测 `utils/csv.ts` 的
   * `return /[",\r\n]/…` 就让追加在文件末尾的合成违规从未被看见（活性用例红在
   * "expected 500 to be 501"）。
   */
  const REGEX_OK_KEYWORDS = new Set([
    'return',
    'typeof',
    'instanceof',
    'case',
    'delete',
    'void',
    'throw',
    'yield',
    'await',
    'in',
    'of'
  ])
  const regexFollowsKeyword = (pos: number): boolean => {
    let j = pos - 1
    while (j >= 0 && /\s/.test(src[j])) j--
    const end = j + 1
    while (j >= 0 && /[A-Za-z0-9_$]/.test(src[j])) j--
    if (j === end - 1) return false // 紧邻的不是标识符
    if (j >= 0 && src[j] === '.') return false // 属性名（foo.return）不是关键字
    return REGEX_OK_KEYWORDS.has(src.slice(j + 1, end))
  }
  let out = ''
  let i = 0
  let prev = ''
  /** 栈：每层是 `tpl`（模板字符串内部）或 `interp`（模板里的 ${ … } 代码段，**深度记在帧上**） */
  const stack: Array<{ kind: 'tpl' | 'interp'; depth: number }> = []
  const emit = (ch: string) => {
    out += ch
    i++
  }
  const blank = (count: number) => {
    for (let k = 0; k < count; k++) {
      out += src[k + i] === '\n' ? '\n' : ' '
    }
    i += count
  }
  /** 等长搬运（keepStrings/keepRegex 模式下的"不抹平"分支；长度不变式对两种模式都要成立） */
  const copy = (count: number) => {
    out += src.slice(i, i + count)
    i += count
  }
  /** 字面量内部：按模式决定原样搬运还是抹平 */
  const lit = (count: number) => (keepStrings ? copy(count) : blank(count))
  const inTemplate = () => stack[stack.length - 1]?.kind === 'tpl'

  while (i < src.length) {
    if (inTemplate()) {
      const c = src[i]
      if (c === '\\') {
        lit(2)
        continue
      }
      if (c === '`') {
        stack.pop()
        lit(1)
        prev = '`'
        continue
      }
      if (c === '$' && src[i + 1] === '{') {
        // 深度必须记在**这一帧**上：用单一全局计数会被内层 `${}` 覆盖，
        // 于是外层的 `}` 数错、整个后续文件的掩码状态一路错位（实测 run-detached.mjs:153
        // 的 `${signal ? \` signal=${signal}\` : ''}` 就是这一形状，它让后面整段代码被吞掉）。
        stack.push({ kind: 'interp', depth: 1 })
        lit(2)
        continue
      }
      lit(1)
      continue
    }
    const c = src[i]
    const next = src[i + 1]
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') emit(' ')
      continue
    }
    if (c === '/' && next === '*') {
      blank(2)
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' '
        i++
      }
      blank(2)
      continue
    }
    // 正则字面量：整段置空；字符类 [ … ] 里的 `/` 不算结束；遇到未转义换行就放弃
    // （那说明它其实不是正则，退化为普通字符处理，宁可少掩码也不吞代码）
    if (c === '/' && (REGEX_OK_AFTER.has(prev) || regexFollowsKeyword(i))) {
      let j = i + 1
      let inClass = false
      let closed = false
      while (j < src.length) {
        const r = src[j]
        if (r === '\\') {
          j += 2
          continue
        }
        if (r === '\n') break
        if (inClass) {
          if (r === ']') inClass = false
        } else if (r === '[') inClass = true
        else if (r === '/') {
          closed = true
          break
        }
        j++
      }
      if (closed) {
        j++
        while (j < src.length && /[gimsuyd]/.test(src[j])) j++
        if (keepRegex) copy(j - i)
        else blank(j - i)
        prev = '/'
        continue
      }
      // 落不成正则：当普通字符（除法）处理
      emit(c)
      prev = c
      continue
    }
    if (c === '"' || c === "'") {
      const quote = c
      lit(1)
      while (i < src.length) {
        if (src[i] === '\\') {
          lit(2)
          continue
        }
        if (src[i] === quote) {
          lit(1)
          break
        }
        if (keepStrings) {
          out += src[i]
          i++
        } else {
          out += src[i] === '\n' ? '\n' : ' '
          i++
        }
      }
      prev = quote
      continue
    }
    if (c === '`') {
      stack.push({ kind: 'tpl', depth: 0 })
      lit(1)
      prev = '`'
      continue
    }
    if (stack[stack.length - 1]?.kind === 'interp') {
      const frame = stack[stack.length - 1]
      if (c === '{') frame.depth++
      else if (c === '}') {
        frame.depth--
        if (frame.depth === 0) {
          stack.pop()
          lit(1)
          prev = '}'
          continue
        }
      }
    }
    emit(c)
    if (!/\s/.test(c)) prev = c
  }
  return out
}

/** 在**掩码后**的文本上找匹配，返回 1-based 行号（掩码保持等长，所以行号可信） */
export function lineHits(masked: string, re: RegExp): number[] {
  const hits: number[] = []
  const scan = new RegExp(re.source, 'g')
  let m: RegExpExecArray | null
  while ((m = scan.exec(masked))) {
    hits.push(masked.slice(0, m.index).split('\n').length)
  }
  return hits
}

/**
 * 只剔注释（字符串与正则字面量**原样保留**）的掩码变体。
 *
 * 给"必须读字面量内容"的判据用（如文案空格守卫要读 `:has-text("…")` 里的标签）。
 * 刀口仍是同一台状态机——不得另写一份注释剥离逻辑，那正是本仓立过案的"两份实现必漂"。
 */
export function muteComments(src: string): string {
  return muteNonCode(src, { keepStrings: true, keepRegex: true })
}

/**
 * 按扩展名递归收文件（`collectMjs` 的泛化版，两者共用同一台遍历器）。
 *
 * 立意的原话是"两份实现必漂"：`.mjs` 与 `.vue` 各写一次递归，下一次加扩展名（`.ts` 视图守卫、
 * `.html` 模板）就会漂出第三份。`excludes` 默认沿用 `EXCLUDED_DIRS`。
 */
export function collectByExt(
  rootAbs: string,
  relDir: string,
  ext: string,
  excludes: Set<string> = EXCLUDED_DIRS
): string[] {
  const out: string[] = []
  const abs = relDir ? resolve(rootAbs, relDir) : rootAbs
  for (const ent of readdirSync(abs, { withFileTypes: true })) {
    const rel = relDir ? `${relDir}/${ent.name}` : ent.name
    if (ent.isDirectory()) {
      if (excludes.has(ent.name)) continue
      out.push(...collectByExt(rootAbs, rel, ext, excludes))
    } else if (ent.isFile() && ent.name.endsWith(ext)) {
      out.push(rel)
    }
  }
  return out.sort()
}

/** 递归收 `.mjs`（跳过产物与临时探针目录），返回相对 `rootAbs` 的路径并排序 */
export function collectMjs(rootAbs: string, relDir: string, excludes: Set<string> = EXCLUDED_DIRS): string[] {
  return collectByExt(rootAbs, relDir, '.mjs', excludes)
}

/**
 * HTML 注释 `<!-- … -->` 置空（**等长**、保留换行），未闭合时一直置空到文本末尾。
 *
 * 为什么必须单独一步：`muteNonCode` 那台状态机认的是 JS 的注释形状（`//`、`/* *\/`），
 * 而 `.vue` 模板里的注释是 `<!-- -->`——不含 `/`，机器看不见。HTML 注释里写一段
 * "旧写法长什么样"（`<!-- <div @click="go()"> -->`）是文档的常态，不剔掉就被当成真站点。
 */
export function blankHtmlComments(html: string): string {
  let out = ''
  let i = 0
  while (i < html.length) {
    const start = html.indexOf('<!--', i)
    if (start < 0) {
      out += html.slice(i)
      break
    }
    out += html.slice(i, start)
    const end = html.indexOf('-->', start + 4)
    const stop = end < 0 ? html.length : end + 3
    for (let k = start; k < stop; k++) out += html[k] === '\n' ? '\n' : ' '
    i = stop
  }
  return out
}

/** SFC 模板区间的切片结果；`lineOffset` = 区间起点之前已有多少行（换算绝对行号用） */
export interface VueTemplateSlice {
  /** 已剔 HTML 注释与 JS 注释、且**与原文等长**的模板文本 */
  code: string
  /** 绝对行号 = 区间内行号 + lineOffset */
  lineOffset: number
}

/**
 * 取 .vue 的 `<script setup …>…</script>` 区间**内容**（b391-1：引号感知开标签扫描）。
 *
 * 旧实现四处副本各写 `/<script[^>]*\bsetup\b[^>]*>([\s\S]*?)<\/script>/`——`[^>]*`
 * 不认识**属性值里的 `>`**：Vue 3.3+ 的 `generic` 属性（如 `generic="T extends Record<K, V>"`）
 * 值内合法含 `>` ⇒ 正则在属性值中间掐断开标签，捕获区多出属性值残余（以 `"` 开头），
 * 下游注释掩码把它当字符串起点 ⇒ 整个 script 的注释/字符串状态全错位、**尾部整段被抹白**
 * （首个泛型组件 StepTable 落地的当轮即被 i18n 三把守卫的刀口活性测试抓住）。
 * 这里用逐字符引号感知扫描找开标签真正的 `>`；判据是结构性的（generic 值里只要有 `>` 就踩，
 * 与约束写法无关），各守卫的刀口活性测试对真树泛型组件常驻背书。
 *
 * 返回 `null` = 无 script setup 块或结构不闭合（采集面坏了，调用方按自己的取向处理）。
 */
export function scriptSetupRegion(src: string): string | null {
  const open = src.search(/<script\b[^>]*\bsetup\b/)
  if (open < 0) return null
  return sliceUntilClose(src, open)
}

/**
 * 取 .vue 的**第一个** `<script …>…</script>` 区间内容（不限 setup；noDoubleToast 用）。
 * 与 [`scriptSetupRegion`] 同一引号感知内核——开标签属性值内的 `>` 不再掐断。
 */
export function scriptFirstRegion(src: string): string | null {
  const open = src.search(/<script\b/)
  if (open < 0) return null
  return sliceUntilClose(src, open)
}

/** 从 `open`（`<script` 起点）起，引号感知地找开标签 `>`，返回开标签后到 `</script>` 前的内容。 */
function sliceUntilClose(src: string, open: number): string | null {
  let i = open
  while (i < src.length) {
    const c = src[i]
    if (c === '"' || c === "'" || c === '`') {
      const q = c
      i++
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') i++
        i++
      }
      i++
      continue
    }
    if (c === '>') {
      const close = src.indexOf('</script>', i)
      return close < 0 ? null : src.slice(i + 1, close)
    }
    i++
  }
  return null
}

/**
 * 取 .vue 的模板区间并做两层掩码：HTML 注释 → JS 注释（字符串**保留**，
 * 因为判据要读 `@click="collapsed = !collapsed"` 这类属性值）。
 *
 * 区间端点由 `<template>` 的**嵌套深度**推出，不按 `lastIndexOf('</template>')` 猜：
 * 后者会被 `<script>` 里一句 `'</template>'` 字符串或文档注释里的示例片段骗过去，
 * 把脚本段当成模板扫（多扫=可能误报），而深度扫描在结构坏掉时是"少扫并返回 null"——
 * 采集面为 0 会被各守卫自己的体量下限拦下（少扫不会静默放行）。
 * 返回 `null` = 该文件没有可识别的模板块。
 */
export function vueTemplateRegion(src: string): VueTemplateSlice | null {
  // b203：容忍行首 UTF-8 BOM（\uFEFF）——某些 .vue 由 Windows 编辑器带 BOM 保存，
  // 旧正则 /^<template/m 要求 <template> 严格在行首，BOM 前缀会让整份文件被判
  // "无模板块"，于是所有基于本函数的守卫（a11yClickTarget / blankNoopener /
  // elementIcons / a11yAriaExpanded / …）对该文件**完全逃逸扫描**（真实假绿）。
  // [\uFEFF]? 只吞 BOM 这一个字符，start 仍指向 '<'，等长掩码与行号计算不变。
  const start = src.search(/^[\uFEFF]?<template[\s>]/m)
  if (start < 0) return null
  const re = /<(\/?)template\b/g
  re.lastIndex = start
  let depth = 0
  let end = -1
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    if (m[1] === '/') {
      depth--
      if (depth === 0) {
        end = m.index
        break
      }
    } else {
      depth++
    }
  }
  if (end < 0) return null
  const code = blankHtmlComments(src.slice(start, end))
  let lineOffset = 0
  for (let i = 0; i < start; i++) if (src[i] === '\n') lineOffset++
  return { code: muteComments(code), lineOffset }
}

/** 索引处的 1-based 行号（掩码等长 ⇒ 报出来的行号可信） */
export function lineNumberAt(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++
  return line
}

/**
 * 取某个 `(` 之后的**顶层实参**（跳过字符串与嵌套括号，按顶层 `,` 切）。
 *
 * 返回 `null` = 括号没配平 ⇒ 掩码或输入坏了，调用方必须响亮报"输入没读全"，
 * 不得把读不全当成"这一处没有实参"（⑥：零捕获 ≠ 干净）。
 * 在**掩码后的文本**上跑：`keepStrings` 视图里字符串仍在，所以要靠引号状态机
 * 跳过字面量里的括号，否则 `on('x', () => f("("))` 这种形状会把切点算歪。
 *
 * 由两把守卫共用（b154 的 WS 订阅守卫、b155 的 resize 轴守卫都要读"第二个实参是谁"）：
 * 同一件事写两遍就有两个严格度（㉘），而这两把对"读不全"的取向必须一致。
 */
export function topLevelArgs(masked: string, openParen: number): string[] | null {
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

/**
 * "点击语义"的属性名判据（`@click` / `@dblclick` / `@mousedown` / `@mouseup` / `@change`，
 * 含 `v-on:` 写法与任意修饰符尾巴）。
 *
 * 两把 a11y 守卫共用：一把判"挂了点击但键盘到不了"，一把判"切换展开态却没声明 aria-expanded"。
 * 事件集合各写一份，下一次加 `@pointerdown` 就只有一把守卫会跟上（两份实现必漂）。
 */
const CLICK_SEMANTIC_RE = /^(@|v-on:)(click|dblclick|mousedown|mouseup|change)(\.|$)/
export function isClickSemanticAttr(name: string): boolean {
  return CLICK_SEMANTIC_RE.test(name)
}

/**
 * 把合成站点插进 SFC 模板的最前面（紧跟 `<template>` 那一行）。
 *
 * 为什么不是"文件末尾追加"（`.mjs` 那两把守卫的做法）：`.vue` 的模板区间止于根 `</template>`，
 * 追加到文件末尾会落进 `<script>`/`<style>`，也就是落在采集面之外 ⇒ 差异法活性自证恒不成立，
 * 或者更糟——判据被改成"整文件扫描"从而开始把脚本当模板。
 */
export function plantInVueTemplate(src: string, snippet: string): string {
  // b203：与 vueTemplateRegion 同口径容忍行首 BOM——否则带 BOM 的 .vue 无法作插入点，
  // 各守卫的"刀口活性"测试（植入合成违规必须被抓）对这两个文件失效（caught 202 vs 204）。
  return src.replace(/^(\uFEFF?<template[\s>][^\n]*\r?\n)/, `$1${snippet}\n`)
}

/**
 * 只保留 `.vue` 里 `<script …>` … `</script>` 区间的原文，其余部分**等长置空**。
 *
 * 为什么模板与样式必须剔出采集面（而不是"多扫一点总没错"）：模板区间的属性值在 JS 状态机里
 * 是字符串，`muteNonCode` 会把它们整段抹掉，于是"模板里真的写了 `localStorage.x`"这一形状
 * 结构上永远看不见。但 Vue 3 的实例代理（`PublicInstanceProxyHandlers`）**不回落全局对象**，
 * 模板表达式取到的是 `undefined` —— 模板里写存储调用不是漏检，是不可能发生。
 * ⚠️ 这一前提由 `webStorage.guard.test.ts` 的"globalProperties 不得再挂存储"那条锁钉住：
 * 若有人往 `app.config.globalProperties` 里塞回 `$cache`/`localStorage` 这一族（M-12 刚清掉），
 * 本函数的取向就必须翻成"模板也进面"。
 *
 * 置空而非删除 ⇒ 行号仍然对得上原文（与掩码器同一条长度不变式）。
 */
export function blankOutsideVueScripts(src: string): string {
  const spans: Array<[number, number]> = []
  const re = /<script\b[^>]*>[\s\S]*?<\/script>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) spans.push([m.index, m.index + m[0].length])
  if (spans.length === 0) {
    // 没有脚本块（纯展示 SFC）：整个文件都不在面上，等长置空后掩码器仍返回等长结果
    return src.replace(/[^\n]/g, ' ')
  }
  let out = ''
  let cursor = 0
  for (const [start, end] of spans) {
    out += src.slice(cursor, start).replace(/[^\n]/g, ' ')
    out += src.slice(start, end)
    cursor = end
  }
  out += src.slice(cursor).replace(/[^\n]/g, ' ')
  return out
}

/**
 * b275 VUE-1：对"可能是完整 `.vue`、也可能是纯代码片段"的输入做统一掩码。
 *
 * 为什么要这一层：`muteNonCode` 是 JS 状态机，直接喂完整 `.vue` 时，模板属性里的
 * JS 反引号（`:aria-label="`${x} ${t('k')}`"`）会被当成外层模板字符串起始，状态机
 * 从模板一路脱轨、把后面的 `<script>` 整段吞掉——于是"脚本里的真实违规"和"插进
 * 脚本的合成分规"同时不可见（oauth/provider/index.vue 实证：plain 掩码下
 * `__probe` 消失，先剥模板后可见）。正确顺序是先 `blankOutsideVueScripts` 只留
 * 脚本区、再 `muteNonCode`，模板根本不进状态机就不会脱轨。
 *
 * 仅当输入含 `<script` 时剥模板：纯代码片段（各守卫的③合成用例）与 `.ts` 文件
 * 没有模板区，原样交给 `muteNonCode`，否则 `blankOutsideVueScripts` 会把整段置空。
 * 两个底层函数都保等长 ⇒ 本函数也保等长，行号仍可信。
 */
export function maskVueForScan(
  src: string,
  isVue: boolean,
  opts: { keepStrings?: boolean; keepRegex?: boolean } = {}
): string {
  // 是否剥模板必须由**调用方按扩展名**给出，不能靠正则在文本里猜：.ts 文件的文档注释里
  // 也会有成对的 `<script>…</script>` 示例（listPageSurface.ts 实证），靠文本匹配会把
  // 整份 .ts 误当 SFC、把脚本外内容（含合成探针）剥掉。文件类型调用方是已知的。
  return muteNonCode(isVue ? blankOutsideVueScripts(src) : src, opts)
}

/**
 * 函数体区间（**TS 感知**：返回类型注解、泛型形参、默认参数里的对象字面量都会把
 * "声明后第一个花括号"带偏）。
 *
 * 单一实现给两把守卫共用（`busyGateOrder` 判"占闸晚于 await"、`visiblePolling` 判
 * "自排期定时器"），因为花括号配平这件事写两份必然漂——本仓已为同一句话立过多次案。
 *
 * 输入必须是**掩码后**的文本：注释/字符串/正则里的花括号不参与配对，
 * 而掩码器的等长契约让下标可以直接切回原文。
 *
 * 取"块体"而不是"整个函数"：调用方要的是"这段代码属于哪个函数体"，
 * 声明头（含形参默认值）里的花括号是对象字面量，不是函数体。
 */
/** 跳过空白，返回下一个非空白下标（越界返回 -1） */
export function skipScanWs(text: string, i: number): number {
  while (i >= 0 && i < text.length && /\s/.test(text[i])) i += 1
  return i
}

/**
 * 跳过**形参表**（可选的前导 `<T>` 泛型参数 + `(...)`），返回 `)` 之后的下标；形状不对返回 -1。
 *
 * 泛型参数这一维不能省：`function pick<T>(x: T): void {}` 在 `text[j] !== '('` 处
 * 直接放弃，会让**整个函数体不进面**——而"不进面"是静默的漏检，比报错更坏。
 */
function skipParams(text: string, from: number): number {
  let j = skipScanWs(text, from)
  if (text[j] === '<') {
    let depth = 0
    while (j < text.length) {
      if (text[j] === '<') depth += 1
      else if (text[j] === '>') {
        depth -= 1
        if (depth === 0) {
          j += 1
          break
        }
      } else if (text[j] === '(' || text[j] === '{' || text[j] === ';') return -1
      j += 1
    }
    if (depth !== 0) return -1
    j = skipScanWs(text, j)
  }
  if (text[j] !== '(') return -1
  let depth = 0
  while (j < text.length) {
    if (text[j] === '(') depth += 1
    else if (text[j] === ')') {
      depth -= 1
      if (depth === 0) return j + 1
    }
    j += 1
  }
  return -1
}

/**
 * 从 TS **返回类型注解**的 `:` 起，找到"所有括号深度为 0"的第一个 `{` = 函数体起点。
 *
 * 不能直接取下一个 `{`：`): Promise<{ a: string }> {` 的第一个花括号在尖括号**里面**，
 * 那是类型字面量不是函数体。`=>` 里的 `>` 只在尖括号深度 >0 时才当作闭合
 * （注解里的箭头函数一律写在 `()` 或 `<>` 内，深度不配平只会让本函数不进面，
 * 而"不进面"另有各守卫自己的差异法活性兜住）。
 */
function bodyBraceAfterAnnotation(text: string, colon: number): number {
  let angle = 0
  let paren = 0
  let bracket = 0
  for (let i = colon + 1; i < text.length; i += 1) {
    const c = text[i]
    if (c === '<') angle += 1
    else if (c === '>') angle = Math.max(0, angle - 1)
    else if (c === '(') paren += 1
    else if (c === ')') paren = Math.max(0, paren - 1)
    else if (c === '[') bracket += 1
    else if (c === ']') bracket = Math.max(0, bracket - 1)
    else if (c === '{' && angle === 0 && paren === 0 && bracket === 0) return i
    else if (c === ';' && angle === 0 && paren === 0 && bracket === 0) return -1
  }
  return -1
}

/** 从 `{` 起做花括号配平，返回闭括号之后的下标；不是 `{` 或不配平返回 -1 */
export function blockEndAfter(text: string, open: number): number {
  if (text[open] !== '{') return -1
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }
  return -1
}

/**
 * 从声明的**右值起点**向前推进到函数体 `{`：`(参数) [: 注解] => { … }` 或 `x => { … }`。
 *
 * 为什么不用"从 `=>` 往回找配对的 `(`"：返回值注解写在 `=>` **之前**
 * （`const run = (): Promise<void> => { … }` 是本仓真实形状），回扫第一眼落在
 * `Promise<void>` 的 `>` 上而不是形参表的 `)` ⇒ 这个名字取不到。方向一律取"从名字往前推"，
 * 与 `function` 那一支共用同一套推进规则（两种写法一条尺，㉘）。
 *
 * 取不到一律返回 -1：表达式体（`=> foo({a:1})`）不产区间——把对象字面量的 `{` 当函数体
 * 会凭空造出一片"函数体内"，那才是真的把数据当代码。
 */
function arrowBodyFrom(text: string, from: number): number {
  let j = from
  if (text[j] === '(') {
    j = skipParams(text, j)
    if (j < 0) return -1
  } else if (/[\w$]/.test(text[j] ?? '')) {
    while (j < text.length && /[\w$]/.test(text[j])) j += 1
  } else {
    return -1
  }
  let angle = 0
  let paren = 0
  let bracket = 0
  while (j < text.length) {
    const c = text[j]
    if (c === '<') angle += 1
    else if (c === '>') angle = Math.max(0, angle - 1)
    else if (c === '(') paren += 1
    else if (c === ')') paren = Math.max(0, paren - 1)
    else if (c === '[') bracket += 1
    else if (c === ']') bracket = Math.max(0, bracket - 1)
    else if (c === '=' && text[j + 1] === '>' && angle === 0 && paren === 0 && bracket === 0) {
      const body = skipScanWs(text, j + 2)
      return text[body] === '{' ? body : -1
    } else if (angle === 0 && paren === 0 && bracket === 0 && (c === ';' || c === '{' || c === '}')) {
      return -1
    }
    j += 1
  }
  return -1
}

/**
 * `const/let/var NAME = (async) (箭头|function 表达式) { … }` 的 **函数体起点 ⇒ 名字** 表。
 *
 * 成员赋值（`obj.h = () => …`）不进表：那里的名字是**属性名**，把它当函数名会让
 * 同名判定认错人（`poll.stop()` 与 `function poll()` 混为一谈）。
 */
function declaredBodyNames(text: string): Map<number, string> {
  const map = new Map<number, string>()
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?/g)) {
    const from = skipScanWs(text, (m.index ?? 0) + m[0].length)
    if (from < 0) continue
    let body = -1
    if (/^function\b/.test(text.slice(from, from + 8))) {
      let j = skipParams(text, from + 8)
      if (j >= 0) {
        j = skipScanWs(text, j)
        if (text[j] === ':') j = bodyBraceAfterAnnotation(text, j)
        if (j >= 0 && text[j] === '{') body = j
      }
    } else {
      body = arrowBodyFrom(text, from)
    }
    if (body >= 0) map.set(body, m[1])
  }
  return map
}

/** 一个函数体区间；`name` 为 null 表示匿名（箭头表达式体、无名 function 表达式、回调） */
export interface ScanFnRange {
  name: string | null
  /** 函数体开括号 `{` 的下标 */
  start: number
  /** 函数体闭括号 `}` 之后的下标（不含） */
  end: number
}

/**
 * 扫出掩码文本里的全部函数体区间（具名声明带上名字）。
 *
 * 已知局限（按实登记，不得当成"扫不到就是干净"）：
 * · 对象/类里的**方法简写** `poll() { … }` 与调用表达式无法靠纯文本区分，不进面；
 *   本仓生产码用 `<script setup>` 里的 `function` 声明与 `const NAME = () => {}`，
 *   两形都在面上（活性由各守卫的差异法自证兜住）。
 * · 箭头表达式体（`x => foo(x)`）没有块体，因此不产生区间——它也不可能自排期，
 *   少一条腿不是漏检。
 */
export function scanFunctionRanges(text: string): ScanFnRange[] {
  const out: ScanFnRange[] = []
  const declared = declaredBodyNames(text)
  // 具名 / 匿名 function 声明（含 function 表达式）
  for (const m of text.matchAll(/\b(?:async\s+)?function\s*([\w$]*)\s*/g)) {
    let j = skipParams(text, (m.index ?? 0) + m[0].length)
    if (j < 0) continue
    j = skipScanWs(text, j)
    if (text[j] === ':') {
      const brace = bodyBraceAfterAnnotation(text, j)
      if (brace < 0) continue
      j = brace
    }
    const end = blockEndAfter(text, j)
    if (end >= 0) out.push({ name: m[1] || declared.get(j) || null, start: j, end })
  }
  // 箭头：`=>` 之后紧跟 `{` 才算块体（返回注解写在 `=>` **之前**，名字由 declared 表供给）
  for (const m of text.matchAll(/=>/g)) {
    const body = skipScanWs(text, (m.index ?? 0) + 2)
    const end = blockEndAfter(text, body)
    if (end < 0) continue
    out.push({ name: declared.get(body) ?? null, start: body, end })
  }
  return out.sort((a, b) => a.start - b.start)
}

/** 只取具名声明的区间（同名自排期判定用） */
export function namedFunctionRanges(text: string): Array<{ name: string; start: number; end: number }> {
  return scanFunctionRanges(text)
    .filter((r): r is ScanFnRange & { name: string } => r.name !== null)
    .map((r) => ({ name: r.name, start: r.start, end: r.end }))
}

/**
 * 把合成站点插进 `.vue` 的**最后一个** `<script>` 块开头（紧跟开始标签那一行）。
 *
 * 与 `plantInVueTemplate` 同理但方向相反：插错区间（比如插进模板）会让活性自证恒不成立，
 * 而"恒不成立"的差异法活性正是最容易写错的形状。文件没有 script 块时原样返回 ⇒
 * 调用方必须自己断"确实插进去了"（`webStorage.guard.test.ts` 逐文件那条就是这么写的）。
 */
export function plantInVueScript(src: string, snippet: string): string {
  const re = /<script\b[^>]*>[^\n]*\r?\n/g
  let last: { index: number; lineEnd: number } | null = null
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) last = { index: m.index, lineEnd: m.index + m[0].length }
  if (!last) return src
  return `${src.slice(0, last.lineEnd)}${snippet}\n${src.slice(last.lineEnd)}`
}

/** 一个 HTML 属性：`name` 含前导 `:`/`v-bind:`/`@`/`v-on:` 原样，`value` 为去掉外层引号的值 */
export interface TagAttr {
  name: string
  value: string
}

/**
 * 解析开始标签的属性串（引号感知）。
 *
 * 为什么不给判据直接拿正则扫整段属性文本：`v-html="'<div @click=x()>'"` 这类
 * **属性值里含标签形状文本**会被 `/@click=/` 读成一个站点（把数据当代码，同 ⑬ 的教训）。
 * 按属性名逐个切出来后，判据只看"这个标签自己挂了哪个属性"，值里的 markup 不参与。
 */
export function splitTagAttrs(attrs: string): TagAttr[] {
  const out: TagAttr[] = []
  let i = 0
  while (i < attrs.length) {
    while (i < attrs.length && /[\s/]/.test(attrs[i])) i++
    if (i >= attrs.length) break
    const nameStart = i
    while (i < attrs.length && attrs[i] !== '=' && !/\s/.test(attrs[i])) i++
    const name = attrs.slice(nameStart, i)
    if (!name) break
    let value = ''
    if (attrs[i] === '=') {
      i++
      const q = attrs[i]
      if (q === '"' || q === "'") {
        i++
        const vStart = i
        while (i < attrs.length && attrs[i] !== q) i++
        value = attrs.slice(vStart, i)
        i++
      } else {
        const vStart = i
        while (i < attrs.length && !/\s/.test(attrs[i])) i++
        value = attrs.slice(vStart, i)
      }
    }
    out.push({ name, value })
  }
  return out
}

/**
 * 遍历掩码后文本里的**开始标签**（`</div>`、`<!doctype`、`a < b` 都不算），
 * 回调给 `(标签名, 属性原文, 标签起始下标)`。
 *
 * 单一实现给两把 a11y 守卫共用：属性区用"未加引号的 `>` 收尾"，引号内的 `<`/`>` 当数据跳过，
 * 因此 `<p>他说"<div @click=x()>";</p>` 这种文本节点不会冒出一个假站点（文本区整段跳过）。
 * 遇到未加引号的 `<`（结构已坏）就地停在该标签并继续往后扫，宁可少扫一段也不吞掉后续。
 */
export function forEachStartTag(text: string, visit: (name: string, attrs: string, index: number) => void): void {
  let i = 0
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) return
    const next = text[lt + 1] ?? ''
    if (!/[A-Za-z]/.test(next)) {
      i = lt + 1
      continue
    }
    let j = lt + 1
    while (j < text.length && /[\w.-]/.test(text[j])) j++
    const name = text.slice(lt + 1, j)
    const attrsStart = j
    while (j < text.length) {
      const c = text[j]
      if (c === '"' || c === "'") {
        const q = c
        j++
        while (j < text.length && text[j] !== q) j++
        j++
        continue
      }
      if (c === '>' || c === '<') break
      j++
    }
    visit(name, text.slice(attrsStart, j), lt)
    i = Math.max(j + 1, lt + 1)
  }
}
