/**
 * WebHook 订阅三态判定的接线锁与跨语言镜像锁（b157 项 6）。
 *
 * 立的案（三处独立叠成一次"看起来成功"）：视图把库里读不出来的 `subscribed_events`
 * 折成空数组 ⇒ 下拉框显示"订阅全部"；`submitForm` 无条件把它写回 ⇒ 后端今天一条都不派发
 * 的配置被**扩大**成所有事件都推；而提示只写在 DEV console ⇒ 生产构建里没人看见。
 *
 * 判据一律按"这条链在别处会不会再长出一份"来立，而不是按"这一页现在对不对"：
 *  W1 三态解析与决策表**只能有一份实现**（`utils/webhookSubscription.ts` 的定义点恰各 1 处，
 *     且不得出现在其它文件里 —— 两份实现必漂，AGENTS ㉘）；
 *  W2 消费页必须**import** 这两个出口（注释里提一句不算，串 66(c)"存在一次 ≠ 每个入口都有"）；
 *  W3 打开对话框时：解析结果必须同时驱动「下拉值」与「脏标记」，且每次打开**复位显式确认**
 *     —— 不复位则上一条记录勾过的"改为订阅全部"会跟着落到这一条（跨记录串写）；
 *  W4 提交时：必须经决策表，`'keep'` 分支必须**删掉这个字段**而不是发空数组；
 *     旧的无条件回写形状 `subscribedEvents = formSubscribedEvents.value` 必须 0 处；
 *  W5 脏标记必须在模板里有可见出口（`v-if` + 双语键 + 显式确认勾选框）——
 *     "有事实、没出口"等于没判（前言 65③"看得见、点得动、能重试"）；
 *  W6 与后端 `hook_matches_subscribed` 的三档**同源对账**：空 ⇒ 全部、合法数组 ⇒ 命中判定、
 *     非法 ⇒ 不派发且留 WARN。服务端把那三档改成两档，这一把必须先红，
 *     否则前端"三态"只是对着一个已经不存在的事实讲故事；
 *  W7 面由事实派生：凡代码里持有 `formSubscribedEvents`（那个下拉框的模型）的文件，
 *     必须经 `decideSubscribedPayload(` —— 复制页面或另开写回路径都当场红。
 *
 * 掩码归属（b150 ㉗）：代码形状读 `code`（注释与字符串内容已剔），
 * i18n 键与 `'keep'` 这类**本来就是字符串字面量**的 needle 读 `text`（只剔注释）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankHtmlComments, collectByExt, muteComments, muteNonCode, scanFunctionRanges } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')
const UTIL_REL = 'utils/webhookSubscription.ts'
const VIEW_REL = 'views/system/webHook/index.vue'
/** 跨仓镜像的对端：服务端订阅匹配的唯一实现 */
const AXUM_WEBHOOK_SVC = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'service', 'sys_web_hook_service.rs')

/** 采集面与活性下限：记关系不记数字（前言 72(a)） */
const MIN_FACE_FILES = 300
const MIN_VIEW_CHARS = 4000
const MIN_RUST_BODY_CHARS = 300

interface Face {
  rel: string
  /** 剔注释 + 字符串：判代码形状 */
  code: string
  /** 只剔注释与 HTML 注释：判字符串字面量与模板属性 */
  text: string
}

function toFace(rel: string, abs?: string): Face {
  const raw = readFileSync(abs ?? resolve(SRC_DIR, rel), 'utf8')
  return { rel, code: muteNonCode(raw), text: blankHtmlComments(muteComments(raw)) }
}

function faceOf(raw: string): Face {
  return { rel: '<synthetic>', code: muteNonCode(raw), text: blankHtmlComments(muteComments(raw)) }
}

const FACE: Face[] = ['.vue', '.ts']
  .flatMap((ext) => collectByExt(SRC_DIR, '', ext))
  .filter((rel) => !rel.endsWith('.test.ts') && !rel.startsWith('types/api/generated/'))
  .map((rel) => toFace(rel))

/** 取具名函数在 masked 文本里的区间体（取不到返回 null ⇒ 调用方按"接线不在"判红，不得静默通过） */
function bodyOf(fn: Face, name: string): string | null {
  const hits = scanFunctionRanges(fn.code).filter((r) => r.name === name)
  if (hits.length === 0) return null
  return fn.code.slice(hits[0].start, hits[0].end)
}

const count = (text: string, needle: string) => text.split(needle).length - 1

/** W1：两个出口的定义点必须都只落在 util 一个文件里 */
export function duplicateImplementations(files: Face[]): string[] {
  const out: string[] = []
  for (const fn of files) {
    for (const name of ['parseSubscribedEvents', 'decideSubscribedPayload']) {
      const defs = count(fn.code, `function ${name}`)
      if (defs === 0) continue
      if (fn.rel !== UTIL_REL) out.push(`${fn.rel} 自己定义了 ${name}（两份实现必漂）`)
      else if (defs !== 1) out.push(`${fn.rel} 里 ${name} 定义了 ${defs} 次`)
    }
  }
  return out
}

/** W2 + W3 + W4 + W7：消费页的接线（全部判代码形状） */
export function viewWiringGaps(fn: Face): string[] {
  const out: string[] = []
  // W2：两个出口都得 import（读 text：模块说明符是字符串字面量，掩码后看不见）
  const imported = fn.text.includes(`from '@/utils/webhookSubscription'`)
  if (!imported) out.push('未 import @/utils/webhookSubscription（注释里提一句不算接线）')

  // W3：打开对话框 ⇒ 解析结果同时驱动下拉值与脏标记，并复位显式确认
  const open = bodyOf(fn, 'onFormDialogOpen')
  if (open === null) out.push('找不到 onFormDialogOpen 函数体（采集锚已腐化）')
  else {
    if (count(open, 'parseSubscribedEvents(') < 1) out.push('onFormDialogOpen 未经 parseSubscribedEvents 解析')
    if (count(open, 'subscribedDirty.value =') < 1) out.push('onFormDialogOpen 没把脏标记写进状态（事实没被消费）')
    if (count(open, 'subscribedAllConfirmed.value = false') < 1)
      out.push('onFormDialogOpen 未复位显式确认（上一条记录勾选的"改为订阅全部"会串到这一条）')
  }

  // W4：提交必须经决策表，keep 分支必须删字段
  const submit = bodyOf(fn, 'submitForm')
  if (submit === null) out.push('找不到 submitForm 函数体（采集锚已腐化）')
  else {
    if (count(submit, 'decideSubscribedPayload(') < 1) out.push('submitForm 未经 decideSubscribedPayload 决策')
    if (count(submit, 'delete') < 1) out.push("submitForm 的 keep 分支没有 delete（'keep' 只能靠不发这一列实现）")
    if (fn.code.includes('subscribedEvents = formSubscribedEvents.value'))
      out.push('存在无条件回写 subscribedEvents = formSubscribedEvents.value（正是本批消除的形状）')
  }
  return out
}

/** W4 的另一半：'keep' 结局必须在**字符串层面**被消费（代码掩码看不见它） */
export function keepBranchGaps(fn: Face): string[] {
  const out: string[] = []
  if (!fn.text.includes(`=== 'keep'`)) out.push("决策结果没有与 'keep' 比较（决策表被旁路）")
  return out
}

/** W5：脏标记要有可见出口（模板属性与 i18n 键都在 text 面上） */
export function affordanceGaps(fn: Face): string[] {
  const out: string[] = []
  const need: Array<[string, string]> = [
    ['v-if="subscribedDirty"', '脏数据提示条没有渲染条件（有事实、没出口）'],
    ['webHook.form.subscribedDirty', '脏数据提示没有文案键（写死中文 = i18n 键锁看不见）'],
    ['webHook.form.subscribedDirtyConfirm', '显式确认勾选框缺文案键'],
    // 拆成 `:model-value` + `@change` 两半（而不是一个 `v-model`）是为了不给类型债加新站点，
    // 判据因此也必须**两半各判一次**：只绑模型不接写回 = 勾了但决策表永远收到 false，
    // 只接写回不绑模型 = 勾选框画出来永远空着。任何一半缺失，这个控件都是装饰。
    [':model-value="subscribedAllConfirmed"', '显式确认没有绑定模型（勾选框画出来永远空着）'],
    ['@change="setSubscribedAllConfirmed"', '显式确认没有写回通道（勾了但决策表永远收到 false）']
  ]
  for (const [needle, why] of need) if (!fn.text.includes(needle)) out.push(why)
  return out
}

/** Rust 侧 `hook_matches_subscribed` 的函数体（花括号配平；取不到一律抛，不得返回空串恒绿） */
export function rustMatcherBody(src: string): string {
  const at = src.indexOf('pub fn hook_matches_subscribed(')
  if (at < 0) throw new Error('Rust 侧找不到 hook_matches_subscribed：采集锚已腐化，本次对账不作数')
  const open = src.indexOf('{', at)
  if (open < 0) throw new Error('hook_matches_subscribed 找不到函数体起点')
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) {
        const body = src.slice(open, i + 1)
        if (body.length < MIN_RUST_BODY_CHARS)
          throw new Error(`hook_matches_subscribed 函数体只有 ${body.length} 字符 ⇒ 采集面异常，本次对账不作数`)
        return body
      }
    }
  }
  throw new Error('hook_matches_subscribed 的花括号不配平')
}

/** W6：三档语义逐档对账 */
export function backendMirrorGaps(body: string): string[] {
  const out: string[] = []
  // 档 1：空 ⇒ 订阅全部（前端 dirty=false 的那一支必须仍然对应这里）
  if (!/if\s+raw\.is_empty\(\)\s*\{\s*return\s+true/.test(body))
    out.push('后端不再把空值当"订阅全部" ⇒ 前端的非脏档与后端语义已分岔')
  // 档 2：合法数组 ⇒ 逐项命中判定（不是"有值就放行"）
  if (!body.includes('Ok(list)') || !body.includes('.any('))
    out.push('后端合法数组档不再逐项命中 ⇒ 前端 values 的展示口径失效')
  // 档 3：读不出来 ⇒ 不派发 **且** 留痕（前端据此才能说"今天一条都没发"）
  const errAt = body.indexOf('Err(')
  if (errAt < 0) out.push('后端不再有"读不出来"这一档 ⇒ 前端第三档对着不存在的事实讲故事')
  else {
    const errArm = body.slice(errAt)
    if (!/false/.test(errArm)) out.push('后端"读不出来"不再 fail-closed（前端按脏数据提示的措辞就成了假话）')
    if (!errArm.includes('warn!')) out.push('后端"读不出来"不再留 WARN 痕（运维侧无从归因，前端的提示也失去依据）')
  }
  return out
}

/** W7：面由事实派生 —— 持有那个下拉框模型的文件必须经决策表 */
export function unguardedModelWriters(files: Face[]): string[] {
  const out: string[] = []
  for (const fn of files) {
    if (!fn.code.includes('formSubscribedEvents')) continue
    if (count(fn.code, 'decideSubscribedPayload(') < 1)
      out.push(`${fn.rel} 持有 formSubscribedEvents 却未经 decideSubscribedPayload 决策`)
  }
  return out
}

/** 一屏判完（真树与合成夹具共用同一份实现 ⇒ 反脆弱腿承重） */
export function judge(fn: Face, rustBody: string, files: Face[]): string[] {
  return [
    ...duplicateImplementations(files),
    ...viewWiringGaps(fn),
    ...keepBranchGaps(fn),
    ...affordanceGaps(fn),
    ...backendMirrorGaps(rustBody),
    ...unguardedModelWriters(files)
  ]
}

const RUST_BODY = rustMatcherBody(readFileSync(AXUM_WEBHOOK_SVC, 'utf8'))

describe('webHook 订阅三态：真实树 0 违规（且采集面自证）', () => {
  const view = toFace(VIEW_REL)
  const util = toFace(UTIL_REL)

  it('采集面成规模（扫少了 ≠ 干净）', () => {
    expect(FACE.length, `受约束文件数 ${FACE.length} 低于下限`).toBeGreaterThanOrEqual(MIN_FACE_FILES)
    expect(view.code.length, 'webHook 视图短到读不出函数体').toBeGreaterThanOrEqual(MIN_VIEW_CHARS)
    // 面自证：W7 必须真的至少抓到一页持有那个模型，否则那条腿空跑
    const holders = FACE.filter((f) => f.code.includes('formSubscribedEvents'))
    expect(holders.length).toBeGreaterThanOrEqual(1)
    expect(holders.map((f) => f.rel)).toContain(VIEW_REL)
    // 两个出口在 util 里**确实存在定义**，不是靠"没找到"通过
    expect(count(util.code, 'function parseSubscribedEvents')).toBe(1)
    expect(count(util.code, 'function decideSubscribedPayload')).toBe(1)
  })

  it('逐条腿在真实树上都不报', () => {
    expect(judge(view, RUST_BODY, FACE)).toEqual([])
  })

  it('掩码确实生效：needle 不在被掩掉的那一层里', () => {
    // 反向自证：'keep' 与模块说明符在 code 面上**取不到**（取到说明掩码坏了，
    // 而那些 needle 在 text 面上取得到（取不到说明读错了归属）——两个方向同时成立才算咬合。
    expect(view.code.includes(`=== 'keep'`)).toBe(false)
    expect(view.code.includes(`from '@/utils/webhookSubscription'`)).toBe(false)
    expect(view.text.includes(`=== 'keep'`)).toBe(true)
    expect(view.text.includes(`from '@/utils/webhookSubscription'`)).toBe(true)
  })
})

describe('合成夹具：每条腿都必须能被单独拆红', () => {
  const RAW_VIEW = readFileSync(resolve(SRC_DIR, VIEW_REL), 'utf8')

  /** 造夹具：先断"确实改动了"，否则"没报"与"没改"同形 */
  function mutate(from: string | RegExp, to: string, label: string): Face {
    const hit = typeof from === 'string' ? RAW_VIEW.includes(from) : from.test(RAW_VIEW)
    expect(hit, `${label}：锚点不在真实源码里，夹具是空的`).toBe(true)
    const built = RAW_VIEW.replace(from, to)
    expect(built !== RAW_VIEW, `${label}：替换后与原文相同`).toBe(true)
    return faceOf(built)
  }

  /**
   * 造 Rust 夹具：与 `mutate` 同一条纪律，只是对端由 `cargo fmt` 排版。
   *
   * **锚点一律不写死缩进与换行**：prettier 会把超宽的模板开标签拆成多行属性（本批实测
   * `<div v-if="subscribedDirty"` 被拆成 `<div` + 换行 + 属性），字节锚点当场失配 ⇒
   * 那条合成用例**结构上永远不会再受力**，而"抓不到"与"产品没问题"在报告里逐字节同形。
   * 判据读语义、夹具也按语义放（前言 ⑰/㉘）。锚点自证是唯一能分清"锚点腐化"与"判据不报"的东西。
   */
  function mutateRust(from: RegExp, to: string, label: string): string {
    expect(from.test(RUST_BODY), `${label}：Rust 锚点不在真实函数体里，夹具是空的`).toBe(true)
    const built = RUST_BODY.replace(from, to)
    expect(built !== RUST_BODY, `${label}：替换后与原文相同`).toBe(true)
    return built
  }

  it('① submitForm 绕开决策表 ⇒ 只有 W4 那一组报', () => {
    const fn = mutate(
      'const decision = decideSubscribedPayload({',
      'const decision = (selected => selected)({',
      '绕开决策表'
    )
    const gaps = viewWiringGaps(fn)
    expect(gaps.some((g) => g.includes('decideSubscribedPayload'))).toBe(true)
    // 其余腿不受牵连（各腿不得互顶）
    expect(affordanceGaps(fn)).toEqual([])
  })

  it('② 旧的无条件回写形状回来 ⇒ W4 点名该行', () => {
    const fn = mutate(
      'form.value.subscribedEvents = decision',
      'form.value.subscribedEvents = formSubscribedEvents.value',
      '无条件回写'
    )
    const gaps = viewWiringGaps(fn)
    expect(gaps.some((g) => g.includes('无条件回写'))).toBe(true)
    // 这一支同时把 unguardedModelWriters 的对照保住：文件仍 import 了决策表，所以那条不报
    expect(unguardedModelWriters([fn])).toEqual([])
  })

  it('③ 别处再写一份 parseSubscribedEvents ⇒ W1 点名那个文件', () => {
    const other = faceOf(
      `${'// 占位\n'.repeat(3)}export function parseSubscribedEvents(raw: unknown) {\n  return { values: [], dirty: false }\n}\n`
    )
    const gaps = duplicateImplementations([toFace(UTIL_REL), other])
    expect(gaps.filter((g) => g.includes('自己定义了')).length).toBe(1)
    expect(gaps[0]).toContain('parseSubscribedEvents')
  })

  it('④ 只在注释里提一句 ⇒ 不得算接线（正向锚点也不得被注释满足）', () => {
    const commented = faceOf(`${'// '.repeat(4)}const x = 1\n`)
    const withCommentOnly = `function onFormDialogOpen() {\n  // parseSubscribedEvents( 这里只是提一下\n}\n`
    const fn = faceOf(withCommentOnly)
    expect(viewWiringGaps(fn).some((g) => g.includes('未经 parseSubscribedEvents'))).toBe(true)
    expect(commented.code.includes('parseSubscribedEvents(')).toBe(false)
  })

  it('⑤ 提示条的渲染条件被摘掉 ⇒ W5 报"有事实、没出口"', () => {
    const fn = mutate(/<div\s+v-if="subscribedDirty"/, '<div', '摘掉渲染条件')
    expect(affordanceGaps(fn).some((g) => g.includes('没有渲染条件'))).toBe(true)
    // 其它腿照旧不报（出口这一维不能由"文件里还有那个键"顶掉）
    expect(viewWiringGaps(fn)).toEqual([])
  })

  it('⑤b 勾选框只绑模型、不接写回 ⇒ W5 点名写回那一半（另一半不得被顺带顶掉）', () => {
    const fn = mutate('@change="setSubscribedAllConfirmed"', '', '摘掉写回通道')
    expect(affordanceGaps(fn).some((g) => g.includes('没有写回通道'))).toBe(true)
    expect(affordanceGaps(fn).some((g) => g.includes('绑定模型'))).toBe(false)
    expect(viewWiringGaps(fn)).toEqual([])
  })

  it('⑥ 对话框不复位显式确认 ⇒ W3 点名（跨记录串写）', () => {
    const fn = mutate(
      'subscribedAllConfirmed.value = false',
      'subscribedAllConfirmed.value = subscribedAllConfirmed.value',
      '不复位'
    )
    expect(viewWiringGaps(fn).some((g) => g.includes('未复位显式确认'))).toBe(true)
  })

  it('⑦ 后端"读不出来"改成放行 ⇒ W6 报，且前端三条腿不受牵连', () => {
    const flipped = mutateRust(/(Err\([\s\S]*?)\bfalse\b/, '$1true', '摘掉 fail-closed')
    expect(backendMirrorGaps(flipped).some((g) => g.includes('fail-closed'))).toBe(true)
    expect(backendMirrorGaps(RUST_BODY)).toEqual([])
  })

  it('⑧ 后端把空值那一档改成不匹配 ⇒ W6 报（前端非脏档失去依据）', () => {
    const flipped = mutateRust(/(if\s+raw\.is_empty\(\)\s*\{\s*return\s+)true/, '$1false', '改掉空值档')
    expect(backendMirrorGaps(flipped).some((g) => g.includes('订阅全部'))).toBe(true)
  })

  it('⑨ 新页复制了那个下拉框却不经决策表 ⇒ W7 点名新页', () => {
    const copy = faceOf(
      `const formSubscribedEvents = ref<string[]>([])\nfunction submitForm() {\n  form.value.subscribedEvents = formSubscribedEvents.value\n}\n`
    )
    const gaps = unguardedModelWriters([toFace(VIEW_REL), copy])
    expect(gaps.length).toBe(1)
    expect(gaps[0]).toContain('<synthetic>')
  })

  it('⑩ 采集锚腐化（函数改名）⇒ 响亮报"找不到函数体"，不得静默通过', () => {
    const fn = mutate('function submitForm() {', 'function submitFormRenamed() {', '函数改名')
    expect(viewWiringGaps(fn).some((g) => g.includes('找不到 submitForm 函数体'))).toBe(true)
  })

  it('⑪ 找不到 Rust 对端 ⇒ 抛错而不是返回空集合（判据源缺失必须响亮失败）', () => {
    expect(() => rustMatcherBody('// 这里没有那个函数')).toThrow(/采集锚已腐化/)
    // 花括号不配平同样抛
    expect(() => rustMatcherBody('pub fn hook_matches_subscribed(a: Option<&str>) -> bool {\n    if x {')).toThrow(
      /不配平/
    )
    // 体积异常也抛（长度够长但被截断的形状不得读成"通过"）
    expect(() => rustMatcherBody('pub fn hook_matches_subscribed() {\n  return true;\n}')).toThrow(/采集面异常/)
  })
})
