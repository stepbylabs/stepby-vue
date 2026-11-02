/**
 * 静态守卫：持久化写入的结局必须有消费点，且"当作已保存"必须由写入决定（b126 ⑤）。
 *
 * ## 立的案（本轮逐条读码取证，不是推断）
 *
 * `cache.local/session.set|setJSON` 走 `@/utils/webStorage`，**从不抛错**：隐私模式、站点数据
 * 被禁、配额满时返回 `false`。因此本仓两类写法都是"看起来成功、下次全丢"：
 *
 * 1. `try { 写 } catch { DEV console.warn }` —— catch 分支结构上不可达（没有东西会抛），
 *    生产环境一个失败出口都没有（`RightToolbar`、`useSearchPersistence`、`AnnouncementBanner` 都是这一形状）；
 * 2. 写完不判返回值，紧接着推进内存镜像 / 说"已保存 / 重置成功"
 *    （`useSearchPersistence` 的 `savedQuery.value = data`、`Tour` 的 `visible.value = false`、
 *    `dashboard/index.vue` 的 `resetSuccess`）。
 *
 * ## 判据（R1 为硬闸，R2/R3 为接线锁，采集面全部由事实派生，不按目录或文件名枚举）
 *
 * - **R1**：一处 `set / setJSON`（`cache.*.` 形式或 `webStorage` 直出的 `setItem/setJSON`）的返回值
 *   在**语句位置**被丢弃（前面是 `;`、`{`、`}` 或文件头 ⇒ 它是一条独立表达式语句），
 *   而它所在**函数体**里存在「推进内存镜像」（`X.value = …`）或「成功话术」
 *   （`msgSuccess / ElMessage.success / notifySuccess / alertSuccess`）⇒ 违规。
 *   为什么判据要带后半句：`webStorage` 的文档口径是"忽略返回值也不会崩，但**不得**在返回 false
 *   时继续当作已保存"——只有后者才是用户可见的缺陷（写不进去却照说成功话/照改镜像）。
 *   纯"没人管的镜像写"（如防重复提交用的 `sessionObj`：写不进去的后果只是退回"没有这道保护"，
 *   不是"用户以为存住了"）不在本闸的语义里，把它一并判红只会换来有人放宽这条闸（⑯(c)）。
 * - **R2**：本批修过的站点必须**真的接在** `@/utils/persistResult` 这条唯一出口上（逐条锚点）。
 *   锚点是生产码原文，摘掉任一消费点这条用例就红——防止"修完又被重构掉"。
 * - **R3**：`persistResult` 登记的承诺键必须能在源码里找到写入点，且其文案键在两个语言包都存在；
 *   登记了却没人写 = 死条目，写了却没文案 = 死键。
 *   **视图口径（b150 F4）**：判"有没有写入点"取"剔注释、留字符串、**排除登记表自己**"的视图。
 *   整份原文会让一条只剩历史注释的键被判成活的（注释不是代码，前言 ⑬）；而包含登记表自己
 *   等于把被审对象算进参考集合（㉔ 实测过的同一形状）——两种坏法各配一条合成正控。
 * - **R4**：同一个**字面量**存储键在全部生产码里只能有**一个属主文件**。立的案是 b150 实测的
 *   `pwdChrtype`：`store/modules/user.ts` 在调用 `setPwdChrType`（它会消费写入结局）之外，
 *   又裸写了一次 `cache.session.set('pwdChrtype', …)`——两条来路、只有一条接得住结局，
 *   而 `user.test.ts` 把这条第二来路签成了期望（b145 ③"键字面量必须恰一条来路"的同族）。
 *   键由**事实派生**（不建豁免表）：写入点从"字符串已抹"的视图取（注释与文档串里的形状不算代码），
 *   键名从"字符串保留"的视图取（两视图等长 ⇒ 同一偏移）；同一文件里多个分支写同一个键
 *   （`sessionObj` 就是这样）**必须不报**——那是一条来路的两个分支，不是两份实现。
 *
 * 活性自证按**差异法**：往面内每个文件插入一条 R1 形状的合成违规，命中数必须恰好 +1；
 * 同时打印采集面规模并设下限（"扫少了"与"扫干净了"在报告里必须可分，AGENTS 前言 ⑥/⑬）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  blankOutsideVueScripts,
  collectByExt,
  lineNumberAt,
  muteComments,
  muteNonCode,
  plantInVueScript
} from './e2eSuiteScanKit'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import { __persistTargetPatternsForGuard } from './persistResult'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

/** 写入调用点的形状：`cache.<kind>.set|setJSON(` 或 `webStorage` 直出的 `setItem|setJSON(` */
const WRITE_RE = /cache\s*\.\s*(?:local|session)\s*\.\s*(?:set|setJSON)\s*\(|(?:^|[^.\w$])(?:setItem|setJSON)\s*\(/g

/** 「推进内存镜像」的形状：ref 赋值（不含 `==`/`===` 比较） */
const MEMORY_MARK = /\.value\s*=(?!=)/
/** 「成功话术」的形状：四种成功出口 */
const SUCCESS_MARK = /(?:msgSuccess|ElMessage\.success|notifySuccess|alertSuccess)\s*\(/
/** 语句起始位置的分隔符：出现在这些字符之后 ⇒ 这条调用是独立的表达式语句（返回值没人接） */
const STATEMENT_STARTERS = new Set([';', '{', '}'])
/** 明确"有人接住返回值"的前置符号 */
const CONSUMERS = new Set(['(', ',', '=', '!', '&', '|', '?', ':', '[', '+'])

function walkFace(): string[] {
  return [...collectByExt(SRC_DIR, '', '.ts'), ...collectByExt(SRC_DIR, '', '.vue')]
    .filter((rel) => !rel.endsWith('.test.ts') && !rel.endsWith('.d.ts'))
    .sort()
}

const FACE: string[] = walkFace()

/** 判据视图：`.vue` 只取 `<script>` 区间，再剔注释/字符串；两者都等长 ⇒ 行号可信 */
function maskedView(rel: string, src: string): string {
  return muteNonCode(rel.endsWith('.vue') ? blankOutsideVueScripts(src) : src)
}

/**
 * 承诺键的**活键面**视图（b150 F4）：剔注释但保留字符串，且排除登记表自己。
 *
 * 为什么两件事都不能省：
 * - 剔注释：判据问的是"这个键真被写过吗"，而一句"以前这里用过 `search-persist:`"的
 *   历史注释会让一条**死条目**看起来是活的（AGENTS 前言 ⑬：刀口只能落在代码上，
 *   写在注释里的"我已经接了"不算接）。删掉写入点的代码是缺陷，留着注释不是证据。
 * - 排除 `utils/persistResult.ts`：登记表里的每一条模式串都以正则字面量原样写在这个文件里，
 *   拿整面当参考集等于**把被审对象算进参考集合**（㉔ 实测过的同一形状：`git stash`
 *   备份挂上 `refs/stash` 后 `git log --all` 永远查不出它没落地）。登记了却没人写 = 死条目，
 *   而这句话必须由"除登记表之外还有没有代码写着这个键"来判。
 */
export function targetKeyCorpus(face: Array<{ rel: string; src: string }>): string {
  return face
    .filter((f) => f.rel !== 'utils/persistResult.ts')
    .map((f) => muteComments(f.rel.endsWith('.vue') ? blankOutsideVueScripts(f.src) : f.src))
    .join('\n')
}

/** 死条目判定（纯函数：真实树与合成夹具共用同一份实现，两份必漂 ㉘） */
export function deadTargetEntries(entries: ReadonlyArray<{ source: string }>, corpus: string): string[] {
  return entries.filter((e) => !corpus.includes(e.source)).map((e) => e.source)
}

/**
 * 「已收成导出常量的存储键」登记表（b150 R5）。
 *
 * 立的案是 b150 阶段 4 的一次盘上变异：把设置抽屉的一处 `cache.local.remove(TAGS_VIEW_PERSIST_KEY)`
 * 改回 `remove('tags-view-visited')`，**既有判据一条都没红**——R4 只判 `set|setJSON` 的写入来路
 * （删键按语义不算写，`layoutSnapshot.guard` 也刻意把 `remove` 排除在写入点之外），
 * 而"同一键的另一半用常量"这件事在 R4 的视图里根本不成形。
 * 也就是说"把键收成单一事实源"这个动作**本身没有判据保护**：任何人把某一处写回字面量，
 * 将来改名时那一侧静默失效（常量跟着改、字面量不动 ⇒ "恢复默认"变成空操作，而界面照样提示成功）。
 *
 * 范围刻意不含 `layout-setting`：那个键由 `layoutSnapshot.guard` 判"通道外字面量 0 处"，
 * 口径更严（还连带判字段表与写入点），同一件事在这里再写一遍必然漂（㉘）。
 * 本表只登记**没有专属通道守卫**的键。
 */
const CONSTANT_OWNED_KEYS: ReadonlyArray<{ rel: string; constName: string; literal: string }> = [
  { rel: 'utils/userPrefs.ts', constName: 'USER_PREFS_KEY', literal: 'user-prefs' },
  { rel: 'store/modules/tagsView.ts', constName: 'TAGS_VIEW_PERSIST_KEY', literal: 'tags-view-visited' }
]

/** 三种引号形态都算（换一种引号不得绕过闸）；字面量按原样匹配，不做子串 */
function quotedLiteralScan(literal: string): RegExp {
  const body = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(['"\`])${body}\\1`, 'g')
}

/**
 * 字面量流窜判定（纯函数：真实树与合成夹具共用同一份实现）。
 *
 * - 视图取"剔注释、留字符串、`.vue` 只算 `<script>` 区间"：注释里写过的旧键名是历史说明，
 *   不是代码（前言 ⑬：刀口只能落在代码上）。
 * - **定义行判定必须同时看原文与掩码视图**（b150 实测）：`utils/userPrefs.ts` 的文档注释里为了
 *   讲清"为什么要单独建模块"重述了一遍 `export const USER_PREFS_KEY = 'user-prefs'`。只比掩码行
 *   ⇒ 那句话被掩码成"空格开头 + 定义形状"，那一行的字面量被算成流窜，真实树当场红在**注释**上；
 *   只比原文 ⇒ 反过来失掉"注释不算代码"这半边（`// export const X = 'x'` 会被认成第二处定义）。
 *   两视图**同时**成立才算定义：原文给形状（注释前缀 `*` 挡在行首 ⇒ 不是定义），掩码给身份
 *   （行注释里的定义整行被抹平 ⇒ 也不是定义）。⑬ 在这一条上是双向的。
 * - 合法位置只有**属主文件里那一行常量定义**；别的文件写同名的 `const` 是第二份定义，照样报。
 * - 返回两个计数是有意的：只看 `strays` 的话，"常量被整行删掉"会读成"没有流窜"（⑤ 的反证腿）。
 */
export function scanKeyLiterals(
  face: Array<{ rel: string; src: string }>,
  owned: ReadonlyArray<{ rel: string; constName: string; literal: string }>
): { definitions: number; strays: string[] } {
  let definitions = 0
  const strays: string[] = []
  for (const item of owned) {
    const definitionLine = new RegExp(`^\\s*(?:export\\s+)?const ${item.constName}\\s*=`)
    for (const file of face) {
      const scoped = file.rel.endsWith('.vue') ? blankOutsideVueScripts(file.src) : file.src
      const view = muteComments(scoped)
      const rawLines = scoped.split('\n')
      const codeLines = view.split('\n')
      // 扫描器每个文件重建一次：全局 RegExp 的 lastIndex 会把上一个文件的进度带过来
      const scan = quotedLiteralScan(item.literal)
      let m: RegExpExecArray | null
      while ((m = scan.exec(view))) {
        const line = lineNumberAt(view, m.index)
        const isDefinition =
          file.rel === item.rel &&
          definitionLine.test(rawLines[line - 1] ?? '') &&
          definitionLine.test(codeLines[line - 1] ?? '')
        if (isDefinition) {
          definitions += 1
          continue
        }
        strays.push(`${item.constName} → ${file.rel}:${line}`)
      }
    }
  }
  return { definitions, strays }
}

/** 从 `index` 往前找最近一个未配对的 `{`；找不到返回 -1（已在文件顶层） */
function findBlockStart(text: string, index: number): number {
  let depth = 0
  for (let i = index - 1; i >= 0; i -= 1) {
    const c = text[i]
    if (c === '}') depth += 1
    else if (c === '{') {
      if (depth === 0) return i
      depth -= 1
    }
  }
  return -1
}

/** 从 `{` 往后配平取 `}` 的位置；配不上返回 -1（输入坏了） */
function matchBrace(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    const c = text[i]
    if (c === '{') depth += 1
    else if (c === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** 块的开括号前是什么：控制语句 ⇒ 继续往外层找；其余（函数名 / 参数表 / `=>`）⇒ 函数体 */
const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'do', 'else', 'try'])

/**
 * 块的开括号是不是**函数体**：先跳过返回类型注解（`): void {`、`): Record<string, X> {`
 * 这类形状在本仓很常见），再按落点判断——`)` 往前是控制关键字（if/for/catch…）就不是函数体，
 * `=>` 与其余函数头都是函数体；落到别处（`= {`、`, {` 这类对象/数组字面量）就往外层继续爬。
 */
function blockIsFunctionBody(text: string, open: number): boolean | null {
  const ANNOTATION = /[\s\w$:|&,.?[\]]/
  let i = open - 1
  for (;;) {
    while (i >= 0 && ANNOTATION.test(text[i])) i -= 1
    if (i >= 0 && text[i] === '>' && text[i - 1] !== '=') {
      // 泛型形参表 `<A, B>`：成对吃到 `<` 再继续；配不上就不是泛型（停手交给下面的分类）
      let depth = 0
      let probe = i
      while (probe >= 0) {
        const c = text[probe]
        if (c === '>') depth += 1
        else if (c === '<') depth -= 1
        probe -= 1
        if (depth === 0) break
      }
      if (depth !== 0) break
      i = probe
      continue
    }
    break
  }
  if (i < 0) return null
  // `=>` 必须在泛型扫描**之前**判掉：它没有配对的 `<`，否则状态机会一路走到文件头
  if (text[i] === '>' && text[i - 1] === '=') return true
  if (text[i] === '>') return false
  // 只有"参数表右括号"才可能是函数体；其余形状（`class X {`、`return {`、对象字面量）往外层爬
  if (text[i] !== ')') return false
  let depth = 1
  let j = i - 1
  while (j >= 0 && depth > 0) {
    const c = text[j]
    if (c === ')') depth += 1
    else if (c === '(') depth -= 1
    j -= 1
  }
  if (depth !== 0) return null
  let k = j
  while (k >= 0 && /\s/.test(text[k])) k -= 1
  const end = k
  while (k >= 0 && /[\w$]/.test(text[k])) k -= 1
  const word = text.slice(k + 1, end + 1)
  if (CONTROL_WORDS.has(word)) return false
  // `function f(...) {` / `async f(...) {` / 方法简写 / 带返回类型注解的函数体都落在这里
  return true
}

/**
 * 取写入点所在的**函数体**（往外层爬，跳过 if/for 之类的控制块）。
 * 返回 `null` = 取不到 ⇒ 调用方必须响亮报错，不得读成"没有违规"（AGENTS 前言 ⑥）。
 */
export function enclosingFunctionBody(masked: string, index: number): string | null {
  let pos = index
  for (let guard = 0; guard < 64; guard += 1) {
    const open = findBlockStart(masked, pos)
    if (open < 0) return null
    const close = matchBrace(masked, open)
    if (close < 0) return null
    const kind = blockIsFunctionBody(masked, open)
    if (kind === null) return null
    if (kind) return masked.slice(open + 1, close)
    pos = open
  }
  return null
}

/** 从 `open`（指向 `(`）往后配平取 `)`；配不上返回 -1 */
function matchParen(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    const c = text[i]
    if (c === '(') depth += 1
    else if (c === ')') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** 这条调用是否处在"语句位置"（返回值没人接） */
function isStatementPosition(masked: string, callStart: number): boolean {
  let i = callStart - 1
  while (i >= 0 && /\s/.test(masked[i])) i -= 1
  if (i < 0) return true // 文件开头就是一条写入语句
  if (masked[i] === '>' && masked[i - 1] === '=') return false // 箭头函数表达式体 ⇒ 值被返回
  if (STATEMENT_STARTERS.has(masked[i])) return true
  if (CONSUMERS.has(masked[i])) return false
  if (/[\w$]/.test(masked[i])) {
    // 标识符紧跟 `(`：只有 `return` / `await` 这类关键字可能出现在这个位置
    let k = i
    while (k >= 0 && /[\w$]/.test(masked[k])) k -= 1
    const word = masked.slice(k + 1, i + 1)
    return word !== 'return'
  }
  return true
}

interface Violation {
  rel: string
  line: number
  why: string
}

/**
 * 这条匹配是**声明**而不是调用？
 *
 * 通道文件自己就写着 `export function setItem(...): boolean {` 与接口成员
 * `setJSON(key: string, jsonValue: unknown): boolean`——形状与调用点一模一样。
 * 声明的特征很稳定：右括号后面紧跟 `:`（返回类型）或 `{`（函数体），
 * 而真实调用的右括号后面是 `;`、`,`、`)` 或换行后的语句。
 */
function isDeclaration(masked: string, callStart: number): boolean {
  const open = masked.indexOf('(', callStart)
  if (open < 0) return false
  const close = matchParen(masked, open)
  if (close < 0) return false
  let i = close + 1
  while (i < masked.length && /\s/.test(masked[i])) i += 1
  return masked[i] === ':' || masked[i] === '{'
}

/** 纯判据：给一份源码返回 R1 违规（真实树与合成夹具走同一条路径） */
export function auditUnconsumedPersist(rel: string, src: string): Violation[] {
  const masked = maskedView(rel, src)
  const out: Violation[] = []
  const re = new RegExp(WRITE_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(masked)) !== null) {
    const callStart = m.index + (m[0].startsWith('cache') ? 0 : m[0].indexOf('set'))
    // 偏移算错会让行号与"语句位置"判定一起失效（本判据自己就踩过一次），所以让它响亮失败
    if (!Number.isInteger(callStart) || callStart < m.index) {
      throw new Error(`判据输入坏了：${rel} 的写入点偏移取到 ${callStart}（匹配文本 ${JSON.stringify(m[0])}）`)
    }
    if (isDeclaration(masked, callStart)) continue
    if (!isStatementPosition(masked, callStart)) continue
    const body = enclosingFunctionBody(masked, callStart)
    const line = lineNumberAt(masked, callStart)
    if (body === null) {
      out.push({ rel, line, why: '写入点所在函数体取不到 ⇒ 判据输入坏了，不得读成"没有违规"' })
      continue
    }
    const claims = MEMORY_MARK.test(body)
    const tells = SUCCESS_MARK.test(body)
    if (!claims && !tells) continue
    const marks = [claims && '推进内存镜像（X.value =）', tells && '成功话术（…Success(）'].filter(Boolean).join(' + ')
    out.push({ rel, line, why: `写入结局被丢弃，同一函数体里却照样${marks}（隐私模式/配额满下就是"假装已保存"）` })
  }
  return out
}

/**
 * R4 的实现：写入点取"代码视图"，键名取"字符串视图"，两者等长 ⇒ 按同一偏移对齐。
 *
 * 只做 `cache.local|session.set|setJSON('字面量'` 这一形状：变量/常量键（`props.storageKey`、
 * `LAYOUT_SETTING_KEY`）的属主由各自的通道守卫判（`layoutSnapshot.guard` 直接判"通道外 0 处"），
 * 这一条判的是**字面量**键——也是 b150 那次重复写入点真实出现的形状。
 */
const LITERAL_WRITE_SOURCE = String.raw`cache\s*\.\s*(?:local|session)\s*\.\s*(?:set|setJSON)\s*\(`

/** 从写入调用起点读第一实参；只有字符串字面量才算，变量/跨行模板一律返回 null（不在本条语义内） */
function literalFirstArg(text: string, callStart: number): string | null {
  const open = text.indexOf('(', callStart)
  if (open < 0) return null
  let i = open + 1
  while (i < text.length && /\s/.test(text[i])) i += 1
  const quote = text[i]
  if (quote !== '"' && quote !== "'" && quote !== '`') return null
  let out = ''
  let j = i + 1
  while (j < text.length) {
    const c = text[j]
    if (c === '\\') {
      out += c + (text[j + 1] ?? '')
      j += 2
      continue
    }
    if (c === quote) return out
    // 模板串里的 `${}` 说明键名由运行期决定 ⇒ 这一条判不了它，交给通道守卫（不得半读成字面量）
    if (c === '\n' || (c === '$' && text[j + 1] === '{')) return null
    out += c
    j += 1
  }
  return null
}

/** 这份文件里每一处"字面量键写入点"返回那个键名（同文件多分支各算一处，规模要看得见） */
export function literalWriteSites(rel: string, src: string): string[] {
  const codeView = maskedView(rel, src) // 字符串内容被抹 ⇒ 注释/文档串里的形状不是代码
  const text = rel.endsWith('.vue') ? blankOutsideVueScripts(src) : src
  const stringView = muteComments(text) // 保留字符串 ⇒ 能读出键名
  const keys: string[] = []
  const re = new RegExp(LITERAL_WRITE_SOURCE, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(codeView)) !== null) {
    const key = literalFirstArg(stringView, m.index)
    // 空串 = 键名读不出来（变量、跨行模板）⇒ 不在本条语义内，交回通道守卫判
    if (key) keys.push(key)
  }
  return keys
}

/** 键 ⇒ 属主文件集合（跨文件才算重复来路；同文件多分支是一条来路的两个出口） */
export function literalKeyOwners(face: Array<{ rel: string; src: string }>): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>()
  for (const { rel, src } of face) {
    for (const key of literalWriteSites(rel, src)) {
      const set = owners.get(key) ?? new Set<string>()
      set.add(rel)
      owners.set(key, set)
    }
  }
  return owners
}

/** 真实树判据：任一字面量键不得有两个属主文件 */
export function auditDuplicateKeyOwners(face: Array<{ rel: string; src: string }>): string[] {
  return [...literalKeyOwners(face).entries()]
    .filter(([, files]) => files.size > 1)
    .map(([key, files]) => `存储键「${key}」有 ${files.size} 条写入来路：${[...files].sort().join(' / ')}`)
    .sort()
}

/** R2 接线锁：本批修过的站点必须仍经 `persistResult` 消费写入结局（锚点取生产码原文） */
const WIRING: ReadonlyArray<{
  rel: string
  /** 该站点是否必须 `import` 通道本身（默认 true；页面类只消费布尔结局，可以 false） */
  channelImport?: boolean
  anchors: Array<{ re: RegExp; why: string }>
}> = [
  {
    rel: 'utils/persistResult.ts',
    anchors: [
      { re: /export function reportPersistWrite/, why: '写入结局的唯一消费点' },
      { re: /export function commitIfPersisted/, why: '先写后改内存的唯一骨架' },
      { re: /export function persistFailureMessage/, why: '失败文案的唯一出口（纯函数）' },
      { re: /export function notifyOnce/, why: '会话内同键去重的唯一实现' },
      { re: /errorHub\.report\(/, why: '提示必须走 errorHub 单通道（b125 ⑤）' }
    ]
  },
  {
    rel: 'utils/layoutSnapshot.ts',
    anchors: [
      // 布局快照的写入结局必须由出口消费：这一条是 b150 把"通道自己弹一句"并轨之后钉住的，
      // 摘掉它 = 同一次失败又回到两种措辞、两套去重（㉘ / b125 ⑤）
      {
        re: /reportPersistWrite\(LAYOUT_SETTING_KEY,\s*writeLayoutSnapshot/,
        why: '布局设置写不进 ⇒ 只能经唯一出口说一句'
      },
      { re: /cache\.local\.setJSON\(LAYOUT_SETTING_KEY/, why: '快照的写入点仍在通道内（别处不得再有第二份）' }
    ]
  },
  {
    rel: 'composables/useSearchPersistence.ts',
    anchors: [
      { re: /commitIfPersisted\(\s*storageKey,\s*cache\.local\.setJSON/, why: '筛选条件：写成功才推进 savedQuery' }
    ]
  },
  {
    rel: 'components/RightToolbar/index.vue',
    anchors: [
      { re: /reportPersistWrite\(props\.storageKey, cache\.local\.setJSON/, why: '列显隐：写入结局必须有消费点' },
      { re: /reportPersistUnavailable\(props\.storageKey\)/, why: '列显隐读侧：存储不可用要能和"没存过"分开' }
    ]
  },
  {
    rel: 'components/AnnouncementBanner/index.vue',
    anchors: [{ re: /commitIfPersisted\(\s*DISMISS_KEY/, why: '公告关闭：先写后改内存' }]
  },
  {
    rel: 'store/modules/tagsView.ts',
    anchors: [
      { re: /reportPersistWrite\(TAGS_VIEW_PERSIST_KEY, cache\.local\.setJSON/, why: '标签页持久化结局必须被消费' }
    ]
  },
  {
    rel: 'components/Tour/index.vue',
    anchors: [
      { re: /reportPersistWrite\(props\.storageKey, cache\.local\.set/, why: '引导完成/跳过标记的结局必须可见' }
    ]
  },
  {
    rel: 'views/dashboard/useDashboardLayout.ts',
    anchors: [{ re: /reportPersistWrite\(STORAGE_KEY, cache\.local\.setJSON/, why: '卡片布局落库结局必须被消费' }]
  },
  {
    rel: 'views/dashboard/index.vue',
    // 页面不直接引通道：它只消费 `reset()` 的布尔结局决定是否说"重置成功"（b90②）
    channelImport: false,
    anchors: [{ re: /if \(reset\(\)\) ElMessage\.success/, why: '"重置成功"只能由写入结局决定（b90②）' }]
  },
  {
    rel: 'layout/components/HeaderNotice/index.vue',
    anchors: [
      { re: /notifyOnce\(DESKTOP_NOTIFY_SIGNAL/, why: '桌面通知权限结局必须说出口' },
      { re: /data-test="notice-stale-dot"/, why: '刷新失败时角标不得被当成现状（㊷①）' }
    ]
  },
  {
    rel: 'utils/passwordRule.ts',
    anchors: [
      { re: /reportPersistWrite\('pwdChrtype', cache\.session\.set/, why: '密码字符规则的会话落库结局必须被消费' }
    ]
  },
  {
    // b150：偏好写入有 9 个消费点（对话框 / 主题编辑器 / 列偏好 / 任务页 / 用户页 / 设置抽屉 /
    // toggleTheme…），逐个记得判返回值正是本批立过的失效形状，所以结局必须在 store 这一层出口消费掉。
    rel: 'store/modules/settings.ts',
    anchors: [
      {
        re: /reportPersistWrite\(USER_PREFS_KEY, cache\.local\.setJSON/,
        why: '用户偏好写不进必须在 store 层说一句（不等 9 个调用点各自记得判）'
      },
      { re: /reportPersistUnavailable\(USER_PREFS_KEY\)/, why: '偏好读侧：存储不可用要能和"从没设置过"分开' },
      {
        re: /reportPersistUnavailable\(LAYOUT_SETTING_KEY\)/,
        why: '布局读侧：建 store 时读不出来不得静默按出厂值显示'
      },
      { re: /setJSON\(USER_PREFS_KEY/, why: '偏好键只有常量这一条来路（字面量散写 = 改名后静默失去存量设置）' }
    ]
  }
]

/** 供 R1 差异法活性使用的合成违规（形状与立案缺陷一致：返回值被丢 + 同体推进镜像） */
export const PLANT =
  'function __persistGuardProbe() { cache.local.setJSON("__persist_guard_probe__", 1); guardProbe.value = 1 }'

function readSrc(rel: string): string {
  return readFileSync(resolve(SRC_DIR, rel), 'utf8')
}

/** 点分路径取语言包叶子（不存在返回 undefined） */
function localeLeaf(obj: unknown, dotted: string): unknown {
  return dotted.split('.').reduce<unknown>((acc, key) => {
    if (acc !== null && typeof acc === 'object' && key in (acc as object)) return (acc as Record<string, unknown>)[key]
    return undefined
  }, obj)
}

describe('持久化写入结局守卫（b126 ⑤）', () => {
  it('采集面自证：面由事实派生、体量够大、测试文件不进面', () => {
    expect(FACE.length, 'src 下参与判据的文件数（腰斩即说明目录规则落后于事实）').toBeGreaterThanOrEqual(400)
    expect(
      FACE.filter((r) => r.endsWith('.vue')).length,
      '面内必须有 .vue（否则脚本区间切分那半边从未被执行过）'
    ).toBeGreaterThanOrEqual(50)
    expect(FACE.some((r) => r.endsWith('.test.ts'))).toBe(false)
    // 已知写入点必须进面：这些文件本批改过，摘掉任何一条都说明面缩了
    for (const must of [
      'plugins/cache.ts',
      'composables/useSearchPersistence.ts',
      'components/RightToolbar/index.vue',
      'components/AnnouncementBanner/index.vue',
      'store/modules/tagsView.ts',
      'components/Tour/index.vue',
      'views/dashboard/useDashboardLayout.ts',
      'utils/layoutSnapshot.ts',
      'utils/passwordRule.ts',
      'utils/webStorage.ts'
    ]) {
      expect(FACE, `扫描面必须包含 ${must}`).toContain(must)
    }
    const totalChars = FACE.reduce((acc, rel) => acc + readSrc(rel).length, 0)
    expect(totalChars, '采集面字符量（防"扫到空集合"那种恒绿）').toBeGreaterThan(100_000)
    console.warn(`[persistResult] 扫描面 ${FACE.length} 个文件（.ts + .vue）/ 真实树 R1 违规 0 处`)
  })

  it('R1 真实树：写入结局被丢却照样推进内存/说成功话，必须 0 处', () => {
    const violations = FACE.flatMap((rel) => auditUnconsumedPersist(rel, readSrc(rel)))
    expect(violations.map((v) => `${v.rel}:${v.line} ${v.why}`).join('\n'), '存在"假装已保存"的写入点').toBe('')
  })

  it('R1 合成违规必被抓（≥3 形状）', () => {
    const bad = [
      // ① 写完直接推进内存镜像（useSearchPersistence 的原始形状）
      'function saveQuery(d) { cache.local.setJSON(k, d); savedQuery.value = d }',
      // ② try/catch 包写入：catch 永不触发，生产没有失败出口（RightToolbar 的原始形状）
      'function saveStorage() { try { cache.local.setJSON(props.storageKey, state) } catch (e) { visible.value = true } }',
      // ③ 先改内存再写（AnnouncementBanner 的原始形状）
      'function dismiss() { visible.value = false; cache.local.setJSON(DISMISS_KEY, payload) }',
      // ④ 会话存储同样在闸内（passwordRule 的原始形状）
      'function setPwdChrType(v) { pwdChrType.value = v; cache.session.set("pwdChrtype", v) }',
      // ⑤ 成功话术紧跟在一次没人接的写入之后（dashboard 的原始形状）
      'function onReset() { cache.local.setJSON(KEY, layout.value); ElMessage.success(t("x.resetSuccess")) }',
      // ⑥ webStorage 直出的 setJSON 也在闸内
      'function persist() { setJSON("k", layout.value); dirty.value = false }',
      // ⑦ 返回值被丢进 .then 之外（store 里的原始形状）
      'saveVisitedViews(views) { cache.local.setJSON(PERSIST_KEY, toSave); this.count.value = 1 }'
    ]
    for (const src of bad) {
      const hits = auditUnconsumedPersist('synthetic/probe.ts', src)
      expect(hits, `未抓到：${src}`).toHaveLength(1)
      expect(hits[0].why).toContain('假装已保存')
    }
  })

  it('R1 合规形状不误报（≥2 反例）', () => {
    const good = [
      // ① 判了返回值才决定后续
      'function a() { if (!cache.local.set(k, "v")) return; savedQuery.value = data }',
      // ② 接住返回值，后面才读它
      'function a() { const ok = cache.local.setJSON(k, v); savedQuery.value = data; return ok }',
      // ③ 直接返回结局（plugins/cache.ts 与本仓多处 store 的写法）
      'function a() { return cache.local.setJSON(k, v) }',
      // ④ 交给我们立的唯一通道：写入被包成箭头表达式体，结局由通道消费
      'function a() { return reportPersistWrite(k, cache.local.setJSON(k, v)) }',
      'function a() { commitIfPersisted(k, cache.local.setJSON(k, v), () => { hideBanner() }) }',
      // ⑤ 镜像赋值之后写入、且结局被消费（修好后的 passwordRule 形状）
      'function a() { pwdChrType.value = v; reportPersistWrite("pwdChrtype", cache.session.set("pwdChrtype", v)) }',
      // ⑥ 纯"没人管的镜像写"：函数体里没有内存推进也没有成功话术 ⇒ 不属于本闸。
      //    真实幸存者就是防重复提交的 `sessionObj`（写不进去只是退回"没有这道保护"，
      //    不是"用户以为存住了"）——把它一并判红只会换来有人放宽这条闸（⑯(c)）。
      'function a() { cache.session.setJSON("sessionObj", requestObj) }',
      // ⑦ 注释与字符串里的坏形状不算代码
      '// function a() { cache.local.setJSON(k, v); savedQuery.value = d }',
      'const doc = "cache.local.set(k, v); savedQuery.value = d"',
      'const doc = `cache.local.set(k, v); visible.value = false`'
    ]
    for (const src of good) {
      expect(auditUnconsumedPersist('synthetic/counter.ts', src), `误报：${src}`).toEqual([])
    }
    // 反证：同一形状去掉注释外壳必须立刻被抓到（证"不参与"是掩码生效，不是判据没跑）
    expect(
      auditUnconsumedPersist('synthetic/x.ts', 'function a() { cache.local.setJSON(k, v); visible.value = false }')
    ).toHaveLength(1)
  })

  it('R1 行号可信：违规必须报在写入那一行（掩码等长不变式）', () => {
    const src = 'const a = 1\nconst b = 2\nfunction a2() {\n  cache.local.setJSON(k, v)\n  visible.value = false\n}\n'
    const hits = auditUnconsumedPersist('synthetic/line.ts', src)
    expect(hits).toHaveLength(1)
    expect(hits[0].line).toBe(4)
  })

  it('R1 差异法活性：面内每个文件插入一条合成违规，命中数必须恰好 +1', () => {
    let caught = 0
    const missed: string[] = []
    const noScriptRegion: string[] = []
    for (const rel of FACE) {
      const src = readSrc(rel)
      const base = auditUnconsumedPersist(rel, src).length
      const mutated = rel.endsWith('.vue') ? plantInVueScript(src, PLANT) : `${src}\n${PLANT}\n`
      if (rel.endsWith('.vue') && mutated === src) {
        noScriptRegion.push(rel)
        continue
      }
      expect(maskedView(rel, mutated).length, `掩码改变了 ${rel} 的长度 ⇒ 行号不再可信`).toBe(mutated.length)
      if (auditUnconsumedPersist(rel, mutated).length === base + 1) caught += 1
      else missed.push(rel)
    }
    // 没有 `<script>` 的 SFC 结构上承载不了这条判据，但必须逐条核对成因，
    // 不得把"探针没插进去"洗成"这个文件不需要覆盖"（AGENTS ⑥）
    for (const rel of noScriptRegion) {
      expect(/<script\b/i.test(readSrc(rel)), `${rel} 有 <script> 却没插进探针 ⇒ 活性自证的刀口坏了`).toBe(false)
    }
    expect(caught, `每条合成违规都必须让命中数 +1；未被抓住的文件：${missed.join(', ') || '(无)'}`).toBe(
      FACE.length - noScriptRegion.length
    )
    console.warn(
      `[persistResult] 活性自证覆盖 ${caught}/${FACE.length} 个文件（另 ${noScriptRegion.length} 个无 <script> 区间，逐条核对过成因）`
    )
  })

  it('R2 接线锁：本批修过的每个站点都仍接在 persistResult 唯一出口上', () => {
    for (const site of WIRING) {
      expect(FACE, `接线锁的站点必须进采集面：${site.rel}`).toContain(site.rel)
      // 锚点读**整份文件**（模板里的 `data-test` 也是接线证据），但注释一律抹掉：
      // 刀口只能落在代码上，写在注释里的"我已经接了"不算接（AGENTS 前言 ⑬）
      const view = muteComments(readSrc(site.rel))
      for (const anchor of site.anchors) {
        expect(anchor.re.test(view), `${site.rel} 丢了锚点「${anchor.why}」——写入结局又没人消费了`).toBe(true)
      }
      if (site.rel !== 'utils/persistResult.ts' && site.channelImport !== false) {
        expect(readSrc(site.rel), `${site.rel} 必须从唯一出口引入`).toContain("from '@/utils/persistResult'")
      }
    }
    // 站点清单不得是死的：每条都必须真在面上（少一条 = 覆盖面缩了却没人报警）
    expect(WIRING.length).toBeGreaterThanOrEqual(9)
  })

  it('R3 承诺键登记表：每条模式串都有活的写入点，每条文案键在两个语言包都存在', () => {
    const entries = __persistTargetPatternsForGuard()
    expect(entries.length, '登记表不得为空——空表等于"没有任何东西被承诺"').toBeGreaterThanOrEqual(5)
    // b150 F4：视图取"剔注释、留字符串、排除登记表自己"的活键面（判据与理由见 targetKeyCorpus）
    const corpus = targetKeyCorpus(FACE.map((rel) => ({ rel, src: readSrc(rel) })))
    const dead = deadTargetEntries(entries, corpus)
    expect(dead.join(', '), '登记的承诺键在 src 里没有任何写入点（死条目）').toBe('')
    for (const e of entries) {
      expect(localeLeaf(zhCN, e.labelKey), `zh-CN 缺少 ${e.labelKey}`).toBeTypeOf('string')
      expect(localeLeaf(enUS, e.labelKey), `en-US 缺少 ${e.labelKey}`).toBeTypeOf('string')
    }
    for (const key of ['persist.writeFailed', 'persist.readFailed', 'persist.targets.generic']) {
      expect(localeLeaf(zhCN, key), `zh-CN 缺少 ${key}`).toBeTypeOf('string')
      expect(localeLeaf(enUS, key), `en-US 缺少 ${key}`).toBeTypeOf('string')
    }

    /**
     * 正控（⑥：反脆弱必须配一条真能转红的用例）——上面那条真实树判据的两种坏法都必须被抓：
     * ① 键只活在注释里（删掉写入点、留下历史说明）；② 键只活在登记表自己里。
     * 缺了这两条，"死条目"这一维与"登记表被整段掏空"在报告里同形。
     */
    const commentOnly = [{ rel: 'a.ts', src: '// 以前写过 search-persist:xxx\nexport const k = 1\n' }]
    expect(
      deadTargetEntries([{ source: 'search-persist:' }], targetKeyCorpus(commentOnly)),
      '只在注释里出现的键必须判死条目'
    ).toEqual(['search-persist:'])
    // 反证：同一形状去掉注释外壳必须立刻算活 ⇒ 证"不参与"是掩码生效，不是判据没跑
    expect(
      deadTargetEntries(
        [{ source: 'search-persist:' }],
        targetKeyCorpus([{ rel: 'a.ts', src: 'export const k = "search-persist:xxx"\n' }])
      )
    ).toEqual([])
    // 登记表自己不得替自己作证（㉔：参考集合不得包含被审对象）
    const onlyRegistry = [{ rel: 'utils/persistResult.ts', src: 'const T = [{ pattern: /ghost-key/, labelKey: "x" }]' }]
    expect(targetKeyCorpus(onlyRegistry), '排除登记表自己后，面必须是空的').toBe('')
  })

  it('R3 唯一出口：提示与去重不得在别处第二份实现（b125 ⑤）', () => {
    // 会话内去重只允许在 persistResult 一处；各组件自写 `已提示过的键` 等于两套措辞
    const selfWritten = FACE.filter((rel) => {
      if (rel === 'utils/persistResult.ts' || rel === 'utils/webStorage.ts') return false
      const masked = maskedView(rel, readSrc(rel))
      return /notifyOnce\(/.test(masked) && !readSrc(rel).includes("from '@/utils/persistResult'")
    })
    expect(selfWritten.map((r) => r).join(', '), '有文件自造了去重提示出口').toBe('')
    // 消费点计数自证：面内确实存在经通道消费写入结局的站点（不是靠"扫不到"得到的 0）
    const routed = FACE.filter((rel) => /persistResult/.test(readSrc(rel)))
    expect(routed.length, '接入唯一出口的站点数（少于 7 说明修法被绕开）').toBeGreaterThanOrEqual(7)
    console.warn(`[persistResult] 经唯一出口的站点 ${routed.length} 个 / R2 接线锁 ${WIRING.length} 条`)
  })

  it('R4 真实树：一个字面量存储键只有一条写入来路', () => {
    const face = FACE.map((rel) => ({ rel, src: readSrc(rel) }))
    const violations = auditDuplicateKeyOwners(face)
    expect(violations.join('\n'), '同一存储键出现第二条不消费结局的写入来路').toBe('')
  })

  it('R4 采集面自证：扫到的正是本仓真在写的那几个键（不是靠"扫不到"得到的 0）', () => {
    const face = FACE.map((rel) => ({ rel, src: readSrc(rel) }))
    const owners = literalKeyOwners(face)
    // 已知站点必须被读到：`pwdChrtype` 的属主只能是 passwordRule（user store 那条第二来路本轮已删）
    expect([...(owners.get('pwdChrtype') ?? [])]).toEqual(['utils/passwordRule.ts'])
    // 同文件多分支 = 一条来路：`sessionObj` 在 request.ts 里有两个出口，属主集合必须恰为 1
    expect([...(owners.get('sessionObj') ?? [])]).toEqual(['utils/request.ts'])
    // 面不得是空的：键数与写入点数都要有下限（扫少了与扫干净了在报告里必须可分，⑥/⑬）
    // ⚠ 这两个下限本批由 4 键 / 6 点降到 2 键 / 3 点，成因是**事实变了不是判据松了**：
    // `user-prefs` 与 `tags-view-visited` 的字面量在 b150 收成了导出常量（USER_PREFS_KEY /
    // TAGS_VIEW_PERSIST_KEY），因此不再进"字面量键"这一条的语义。覆盖面没有缩小——
    // 那两个键改为由上面 R2 接线锁按**常量**逐条反查来路与结局消费（同一条纪律的另一个形状）。
    // 把落差写在这里而不是悄悄改数：将来若有人把常量又写回字面量，本条会立刻多出键数，
    // 而那时"两处写同一个键"的重复来路判据就把它抓住了。
    expect(owners.size, '字面量存储键数量').toBeGreaterThanOrEqual(2)
    const sites = face.reduce((acc, f) => acc + literalWriteSites(f.rel, f.src).length, 0)
    expect(sites, '字面量写入点总数（sessionObj 两处 ⇒ 至少 3）').toBeGreaterThanOrEqual(3)
    // 收进常量的那两个键不得再被读成字面量（读成字面量 = 掩码视图坏了，两视图会串）
    expect(owners.has('user-prefs'), 'user-prefs 已收成 USER_PREFS_KEY，不得再出现在字面量面里').toBe(false)
    expect(owners.has('tags-view-visited'), 'tags-view-visited 已收成 TAGS_VIEW_PERSIST_KEY').toBe(false)
    console.warn(`[persistResult] R4 采集面：${owners.size} 个字面量键 / ${sites} 处写入点 / 重复来路 0 条`)
  })

  it('R4 合成违规必抓 + 合规形状不误报', () => {
    // ① 两个文件写同一个键 ⇒ 必须点名，且把两条来路都列出来
    const dup = auditDuplicateKeyOwners([
      { rel: 'a.ts', src: 'function w(v) { cache.session.set("dup-key", v) }' },
      { rel: 'b.ts', src: 'function w2(v) { cache.local.setJSON("dup-key", v) }' }
    ])
    expect(dup).toHaveLength(1)
    expect(dup[0]).toContain('dup-key')
    expect(dup[0]).toContain('a.ts / b.ts')
    // ② 同文件两处（真实 request.ts 的形状）⇒ 不得报
    expect(
      auditDuplicateKeyOwners([
        { rel: 'c.ts', src: 'f() { cache.session.setJSON("k", a) } g() { cache.session.setJSON("k", b) }' }
      ])
    ).toEqual([])
    // ③ 变量键 / 常量键不在本条语义内（各走自己的通道守卫）⇒ 不得报，也不得被当成"扫到了"
    expect(literalWriteSites('d.ts', 'f() { cache.local.set(props.storageKey, v) }')).toEqual([])
    expect(literalWriteSites('e.ts', 'f() { cache.local.setJSON(LAYOUT_SETTING_KEY, v) }')).toEqual([])
    // ④ 模板串里带运行期插值 ⇒ 键名读不出来，不得半读成字面量（那会把两个不同前缀误并成同一条来路）
    expect(literalWriteSites('f.ts', 'f() { cache.local.set(`search-persist:${name}`, v) }')).toEqual([])
    // ⑤ 注释与字符串里提到的"另一个文件也写这个键"不得被算成写入点（两视图分开的刀口）
    expect(
      literalWriteSites(
        'g.ts',
        '// f() { cache.local.set("ghost-key", v) }\nconst doc = "cache.local.set(\'ghost-key\', v)"'
      )
    ).toEqual([])
    // 反证：同一形状去掉注释外壳必须立刻被读到 ⇒ 证"不参与"是掩码生效，不是判据没跑
    expect(literalWriteSites('h.ts', 'f() { cache.local.set("ghost-key", v) }')).toEqual(['ghost-key'])
  })

  it('R5 真实树：收成常量的存储键，其字面量不得再出现在任何代码里', () => {
    const face = FACE.map((rel) => ({ rel, src: readSrc(rel) }))
    const { definitions, strays } = scanKeyLiterals(face, CONSTANT_OWNED_KEYS)
    // 定义计数排在流窜计数之前：常量被改名/删除时，"零流窜"是空跑出来的，不是判出来的（⑥/⑬）
    expect(definitions, '每个登记键必须还能在属主文件里找到那一行常量定义（取不到 = 判据输入坏了，不是干净）').toBe(
      CONSTANT_OWNED_KEYS.length
    )
    console.warn(
      `[persistResult] R5 采集面：${CONSTANT_OWNED_KEYS.length} 个常量键 / 定义 ${definitions} 处 / 流窜字面量 ${strays.length} 处`
    )
    expect(strays.join('\n'), '把常量写回字面量 = 同一个键第二条来路（改名时那一侧静默失效）').toBe('')
  })

  /**
   * R5 的合成双向。每条都对应一种"如果放宽就会失效"的读法：
   * 只写真判据不写这批反证，`scanKeyLiterals` 退化成恒返空表时 R5 那一把照样绿（⑥）。
   */
  it('R5 合成违规必抓 + 合规形状不误报（注释 / 更长键名 / 未登记的键 / 定义缺失）', () => {
    const owned = [{ rel: 'utils/x.ts', constName: 'X_KEY', literal: 'x-key' }]
    const defOnly = [{ rel: 'utils/x.ts', src: 'export const X_KEY = "x-key"\n' }]
    // 正控：只有定义 ⇒ 定义 1、流窜 0（这条是"上面那把不是空跑"的唯一证据）
    expect(scanKeyLiterals(defOnly, owned), '合规形状：字面量只在定义行').toEqual({ definitions: 1, strays: [] })
    // ① 别处写回字面量 ⇒ 必须点名到行
    const elsewhere = [...defOnly, { rel: 'utils/y.ts', src: 'const a = 1\ncache.local.remove("x-key")\n' }]
    expect(scanKeyLiterals(elsewhere, owned).strays, '第二个文件的字面量必须被抓').toEqual(['X_KEY → utils/y.ts:2'])
    // ② 同文件的第二处（另一分支）同样不合法 ⇒ 合法位置只有那一行
    expect(
      scanKeyLiterals(
        [{ rel: 'utils/x.ts', src: 'export const X_KEY = "x-key"\nfunction f() { return getItem("x-key") }\n' }],
        owned
      ).strays
    ).toEqual(['X_KEY → utils/x.ts:2'])
    // ③ 注释里提到旧键名 ⇒ 不得报（历史说明不是代码）
    expect(
      scanKeyLiterals(
        [{ rel: 'utils/x.ts', src: 'export const X_KEY = "x-key"\n// 旧实现里读写都写 "x-key"\n' }],
        owned
      ).strays,
      '注释里的键名不得算流窜'
    ).toEqual([])
    // ④ 更长的键名不是同一个键 ⇒ 不得报（子串匹配会把 `x-key:suffix` 误并进来）
    expect(
      scanKeyLiterals([{ rel: 'utils/x.ts', src: 'export const X_KEY = "x-key"\nconst k = "x-key:suffix"\n' }], owned)
        .strays
    ).toEqual([])
    // ⑤ 常量整行被删 ⇒ 定义数必须掉下来（R5 真实树那把用 == 判它，不得把"取不到定义"读成"没有流窜"）
    expect(scanKeyLiterals([{ rel: 'utils/y.ts', src: 'const a = 1\n' }], owned)).toEqual({
      definitions: 0,
      strays: []
    })
    // ⑥ 没登记成常量的键不在本条语义内 ⇒ 不得报（那是 R4 的字面量单属主判据管的形状）
    expect(
      scanKeyLiterals([{ rel: 'utils/z.ts', src: 'const a = localStorage.getItem("unregistered-key")\n' }], owned)
        .strays
    ).toEqual([])
    // ⑦ 反证 ③ 的掩码不是"整条判据没跑"：同一形状去掉注释外壳必须立刻被抓
    expect(
      scanKeyLiterals([{ rel: 'utils/x.ts', src: 'export const X_KEY = "x-key"\nconst k = "x-key"\n' }], owned).strays
    ).toEqual(['X_KEY → utils/x.ts:2'])
    // ⑧ 块注释里**顶格重述定义那一行**（本批在 userPrefs.ts 真实踩到的形状）：
    //    只比原文 ⇒ 会被认成第二处定义（definitions 2，真实树那条 == 当场红，且红得莫名其妙）；
    //    两视图同时成立 ⇒ 这里必须还是 1 处定义、0 处流窜。
    expect(
      scanKeyLiterals(
        [{ rel: 'utils/x.ts', src: "export const X_KEY = 'x-key'\n/**\n  export const X_KEY = 'x-key'\n */\n" }],
        owned
      ),
      '注释里重述的定义行不得算第二处定义'
    ).toEqual({ definitions: 1, strays: [] })
    // ⑨ 带 `*` 前缀的注释重述（真实载体就是这一种）：原文行首是 `*` ⇒ 不是定义；掩码把整行抹平
    //    ⇒ 也没有字面量。这一条是 ⑧ 的另一半：只比掩码会把 `* export const…` 读成流窜。
    expect(
      scanKeyLiterals(
        [{ rel: 'utils/x.ts', src: "export const X_KEY = 'x-key'\n/**\n * export const X_KEY = 'x-key'\n */\n" }],
        owned
      )
    ).toEqual({ definitions: 1, strays: [] })
    // ⑩ 定义行整行被注释掉（文件里再没有真定义）⇒ 定义数必须掉下来，不得读成"没有流窜"
    expect(scanKeyLiterals([{ rel: 'utils/x.ts', src: "// export const X_KEY = 'x-key'\n" }], owned)).toEqual({
      definitions: 0,
      strays: []
    })
  })
})
