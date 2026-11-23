/**
 * `utils/e2eSuiteScanKit` 的**掩码器自己**也是被判对象（b150）。
 *
 * ## 为什么单独立一把
 *
 * 这个模块是**所有**静态守卫共用的刀（谁在用由 `grep -rl e2eSuiteScanKit src` 现打，
 * 本文件刻意不抄那个数——抄一次就漂一次）。它有一条跨所有守卫的前提：掩码后与原文
 * **逐字节等长** ⇒ 报出来的行号可信。此前这条前提只被各守卫**间接**自证（`e2eCwdPath.guard` 打掩码长度不变式、`layoutSnapshot.guard` 打差异法
 * 活性），于是"某个新形状把状态机带偏"这件事只能在**某一把守卫的报错**里现形，而那句话读的
 * 是"某个文件有违规"——红在产品身上，实际坏在采集面上（前言 ⑨ 的又一形态）。
 *
 * 立的案是真红过的两条（都写在本模块的注释里，本批把它们第一次做成可执行的回归锁）：
 * ① `muteNonCode` 只看"前一字符"判正则 ⇒ `src/utils/csv.ts:21` 的 `return /[",\r\n]/…`
 *    里那个 `"` 被当成字符串起点，把**文件余下部分整片抹掉**，追加在末尾的合成违规因此
 *    从未被看见（活性用例红在 "expected 500 to be 501"）。
 * ② 模板字符串的 `${ … }` 深度必须记在**栈帧**上：单一全局计数会被内层 `${}` 覆盖，
 *    实测 `run-detached.mjs:153` 的 `${signal ? ` signal=${signal}` : ''}` 让后续整段代码被吞。
 *
 * ## 一条**负结论**（按实登记，并且撤掉了据此写下的改动）
 *
 * 本批一度把 `blankOutsideVueScripts` 改成"跳过 HTML 注释里的假 `<script …>`"，注释写成
 * "b150 实测 Settings/index.vue 就是这个形状"。盘上探针证伪（两份只读取证脚本留在
 * `_scratch/b150_mask_face_diff.mjs` / `_scratch/b150_script_close_probe.mjs`）：
 * 真实树 **202** 个 `.vue`，旧/新区间取法产出的采集面**逐字节相同（0 个文件有差异）**，
 * 且"标签数与区间数不符"的文件 **0** 个——即"注释里的假脚本标签"与"字符串里的 `'</script>'`"
 * 这两族**当前都没有载体**。按 b79 ⑤ 与 b127 ④ 的纪律，**为不可能发生的场景加通道**的正确
 * 动作是撤改动、留探针、把负结论写在这里，而不是留着"更健壮但前提不成立"的分支让下一个人维护。
 * 真实红过的那一条另有其人：`utils/userPrefs.ts` 的 **JS 文档注释**里重述了一遍
 * `export const USER_PREFS_KEY = 'user-prefs'`，于是"只看掩码后的行形状"的定义判据把注释行
 * 读成第二处定义（载体是 `.ts` 的块注释，与 SFC 区间无关）——修法在 R5 里：定义行**同时**看
 * 原文形状与掩码身份，见 `persistResult.guard.test.ts` 的 `scanKeyLiterals`。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  blankHtmlComments,
  blankOutsideVueScripts,
  collectByExt,
  lineNumberAt,
  maskVueForScan,
  muteComments,
  muteNonCode,
  namedFunctionRanges,
  plantInVueScript,
  plantInVueTemplate,
  scanFunctionRanges,
  topLevelArgs,
  vueTemplateRegion
} from '@/utils/e2eSuiteScanKit'

// 仓根由脚本位置反推，不写死任何副本树（前言 ②）
const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string) => readFileSync(resolve(VUE_ROOT, rel), 'utf8')

/** ① 的历史载体：`return` 后面直接跟正则，正则里有引号 */
const CSV_REAL = 'src/utils/csv.ts'
/** 没有脚本块的纯展示 SFC（真实树里确实存在，本批实测） */
const NO_SCRIPT_SFC = 'src/components/ParentView/index.vue'
/** 两个脚本块（setup + 普通）的真实载体 */
const TWO_SCRIPT_SFC = 'src/views/report/components/ChartCard.vue'
/** 模板里有 HTML 注释的真实载体 */
const HTML_COMMENT_SFC = 'src/App.vue'

describe('e2eSuiteScanKit：掩码器等长不变式（所有共用它的守卫的行号尺）', () => {
  it('真实树每个 .ts/.vue 在两种视图下都逐字节等长（行号可信的前提）', () => {
    const files = [...collectByExt(VUE_ROOT, 'src', '.ts'), ...collectByExt(VUE_ROOT, 'src', '.vue')].sort()
    expect(files.length, `采集面必须够大（实测 ${files.length}）`).toBeGreaterThanOrEqual(500)
    let checked = 0
    for (const rel of files) {
      const raw = read(rel)
      const scoped = rel.endsWith('.vue') ? blankOutsideVueScripts(raw) : raw
      for (const [name, out] of [
        ['muteNonCode', muteNonCode(scoped)],
        ['muteComments', muteComments(scoped)]
      ] as Array<[string, string]>) {
        if (out.length !== raw.length) throw new Error(`${rel}: ${name} 破坏等长不变式`)
      }
      checked += 1
    }
    expect(checked, '必须逐只核对（0 只等于这条用例从未执行）').toBe(files.length)
    console.warn(`[e2eSuiteScanKit] 等长不变式覆盖 ${checked} 文件 × 2 视图`)
  })

  it('①的反证回归：return 后的正则不得吞掉文件余下部分（真 csv.ts + 合成形状）', () => {
    const probe = 'const __b150Probe = localStorage.getItem("x")\n'
    for (const rel of [CSV_REAL, 'src/utils/index.ts']) {
      const raw = read(rel)
      const muted = muteNonCode(`${raw}\n${probe}`)
      expect(muted, `${rel} 的掩码把追加的合成违规吞掉了（正则/引号状态机走偏）`).toContain('localStorage.getItem')
      // 等长 ⇒ 同一个下标在原文与掩码后落在**同一行**（行号可归因回原文）
      const joined = `${raw}\n${probe}`
      expect(lineNumberAt(muted, muted.indexOf('localStorage.getItem'))).toBe(
        lineNumberAt(joined, joined.indexOf('localStorage.getItem'))
      )
    }
    // 对照：全剔字符串的视图里，正则**内容**必须没了（否则判据能读到字面量）
    const synth = 'export function go(s: string) {\n  return /[",\\r\\n]/.test(s)\n}\n'
    expect(muteNonCode(synth)).not.toContain('r\\n')
    expect(muteComments(synth), '只剔注释的视图必须原样留着正则').toContain('/[",\\r\\n]/')
  })

  it('②的反证回归：嵌套 ${} 的真实载体必须等长且尾部探针可见（blobTimeout.guard.test.ts）', () => {
    // 真实载体是 `src/api/blobTimeout.guard.test.ts:107` 那一行：
    // `（实际 ${expr === null ? '未声明' : `timeout: ${expr}`}）` —— 插值里再开模板，
    // 与历史事故 run-detached.mjs:153 同形。合成形状没有真文件有力（㉓：夹具要等于产出形状）。
    const rel = 'src/api/blobTimeout.guard.test.ts'
    const raw = read(rel)
    expect(raw, '真实载体必须含"插值里套模板串"，否则这条正控是空跑').toContain('${expr === null')
    expect(muteNonCode(raw).length, '深度不记在栈帧上 ⇒ 外层模板永不闭合 ⇒ 破等长（盘上变异 A 实测）').toBe(raw.length)
    // 外层收掉之后，**模板之后的代码**必须回到面里；深度算歪时整段尾巴被当成模板内容吞掉
    const probe = 'const __b150Probe = localStorage.getItem("x")'
    const muted = muteNonCode(`${raw}\n${probe}\n`)
    expect(muted, `${rel} 的掩码把追加在文件尾的合成违规吞掉了`).toContain('localStorage.getItem')
  })
})

describe('e2eSuiteScanKit：SFC 区间采集', () => {
  it('真脚本块全部进面（不是只取第一个）：ChartCard.vue 两段都在面上', () => {
    const raw = read(TWO_SCRIPT_SFC)
    const kept = blankOutsideVueScripts(raw)
    expect(kept.length, '等长搬运 ⇒ 行号仍然对得上原文').toBe(raw.length)
    const first = raw.slice(raw.indexOf('<script setup lang="ts">'), raw.indexOf('</script>'))
    const secondStart = raw.indexOf('<script lang="ts">', raw.indexOf('</script>') + 1)
    const second = raw.slice(secondStart + '<script lang="ts">'.length, raw.indexOf('</script>', secondStart))
    for (const [label, body] of [
      ['第一个脚本块', first],
      ['第二个脚本块', second]
    ] as Array<[string, string]>) {
      const token = body
        .split('\n')
        .find((l) => l.trim().length > 20)
        ?.trim()
      expect(token, `${label} 必须有可识别的内容`).toBeTruthy()
      expect(kept, `${label} 的内容必须仍在采集面里`).toContain(token as string)
    }
    // 模板与样式必须不在面里（Vue 3 实例代理不回落全局对象 ⇒ 模板里写存储调用不可能发生）
    expect(kept).not.toContain('<div')
  })

  it('无脚本块的纯展示 SFC ⇒ 整份等长置空，插桩必须原样返回（空跑要能被调用方判出来）', () => {
    const raw = read(NO_SCRIPT_SFC)
    expect(raw).not.toMatch(/<script/)
    const kept = blankOutsideVueScripts(raw)
    expect(kept.length).toBe(raw.length)
    expect(kept.trim(), '没有脚本块 ⇒ 面里一个字都不该剩').toBe('')
    expect(plantInVueScript(raw, 'const x = 1'), '没有脚本块时不得凭空造一个区间').toBe(raw)
    // 合成同形状（只有模板）也要走同一支
    const synth = '<template><p>only</p></template>\n'
    expect(blankOutsideVueScripts(synth)).toBe(synth.replace(/[^\n]/g, ' '))
    expect(plantInVueScript(synth, 'const x = 1')).toBe(synth)
  })

  it('有脚本块时插桩落在最后一个脚本块（`.vue` 的活性自证唯一可用形状）', () => {
    const raw = read(TWO_SCRIPT_SFC)
    const planted = plantInVueScript(raw, 'const __b150Probe = 1')
    expect(planted).not.toBe(raw)
    const secondStart = raw.lastIndexOf('<script lang="ts">')
    expect(planted.slice(secondStart)).toContain('const __b150Probe = 1')
    // 插桩必须落在**脚本区间**内：区间外的位置等于没插
    expect(blankOutsideVueScripts(planted)).toContain('const __b150Probe = 1')
    // 单脚本块形状：紧跟开始标签那一行
    const one = '<template><p>a</p></template>\n<script setup lang="ts">\nconst b = 1\n</script>\n'
    expect(plantInVueScript(one, 'const z = 9')).toBe(
      '<template><p>a</p></template>\n<script setup lang="ts">\nconst z = 9\nconst b = 1\n</script>\n'
    )
  })

  it('b275 VUE-1：maskVueForScan 剥掉含反引号插值属性的模板，脚本里的违规不再被吞', () => {
    // 真树形状还原：模板属性里的 `${}` 反引号会让裸 muteNonCode 从模板一路脱轨，
    // 把后面 script 里的 getApi 桩整段吞掉（oauth/provider/index.vue 实证）。
    const sfc =
      '<template>\n  <el-input :aria-label="`${row.name} ${t(\'x\')}`" />\n</template>\n' +
      '<script setup lang="ts">\nconst probe = useCrudTable({ getApi: () => Promise.resolve({}) })\n</script>\n'
    const masked = maskVueForScan(sfc, true)
    expect(masked, '剥模板后脚本里的桩必须可见').toContain('Promise.resolve')
    expect(masked.length, '掩码必须等长，行号才可信').toBe(sfc.length)
    // 真树回归由 stubApi/loadBeforeWrite 两把守卫的活性测试钉住（oauth/provider 那个
    // 真实文件的反引号模板就是触发体）——这里只证明本工具对 SFC 的正向行为。
  })

  it('b275 VUE-1：maskVueForScan 对纯代码片段与 .ts 不剥模板（守③合成用例不塌）', () => {
    const snippet = 'useCrudTable({ getApi: () => Promise.resolve({}) })'
    expect(maskVueForScan(snippet, false)).toBe(muteNonCode(snippet))
    expect(maskVueForScan(snippet, false)).toContain('Promise.resolve')
    // 即便 .ts 文本里有成对 <script>…</script> 文档示例，isVue=false 也不得剥模板
    // （listPageSurface.ts 实证：靠文本猜 SFC 会把整份 .ts 置空、吞掉合成探针）
    const tsWithDocExample = '/** 示例：<script>const a = 1</script> */\n' + snippet
    expect(maskVueForScan(tsWithDocExample, false)).toBe(muteNonCode(tsWithDocExample))
    expect(maskVueForScan(tsWithDocExample, false)).toContain('Promise.resolve')
  })

  it('模板视图：HTML 注释与 JS 注释都不进面，属性值照旧读得到（App.vue 真载体）', () => {
    const raw = read(HTML_COMMENT_SFC)
    expect(raw, '真实载体必须有 HTML 注释，否则这条正控是空跑').toContain('<!--')
    const region = vueTemplateRegion(raw)
    expect(region, 'App.vue 必须取到模板区间').not.toBeNull()
    expect(region!.code, '注释里的说明文字不是站点').not.toContain('BUILD-002')
    expect(region!.code.length).toBeLessThan(raw.length)
    // 未闭合注释按既有口径一直置空到末尾
    const open = '<template><div>keep</div><!-- 没闭合\n<p>x</p></template>'
    expect(blankHtmlComments(open)).not.toContain('没闭合')
    expect(blankHtmlComments(open)).toContain('keep')
    expect(blankHtmlComments(open).length, '置空而非删除 ⇒ 等长').toBe(open.length)
    // 属性值必须留在模板面里（两把 a11y 守卫判的就是它）
    const clicky = '<template>\n  <div @click="collapsed = !collapsed">t</div>\n</template>\n'
    expect(vueTemplateRegion(clicky)!.code).toContain('@click="collapsed = !collapsed"')
    // 插入点必须紧跟 `<template>` 那一行（插到文件末尾=落在区间外，活性自证恒不成立）
    expect(plantInVueTemplate(clicky, '<span aria-label="x" />')).toBe(
      '<template>\n<span aria-label="x" />\n  <div @click="collapsed = !collapsed">t</div>\n</template>\n'
    )
  })

  // b203 回归锁：Windows 编辑器带 BOM 保存的 .vue 曾让 /^<template/m 失配，
  // 整份文件被判"无模板块" ⇒ 所有基于 vueTemplateRegion 的守卫对其逃逸扫描（真实假绿）。
  it('带 UTF-8 BOM 的 SFC 仍取到模板区间，且掩码等长/行号不偏', () => {
    const plain = '<template>\n  <div @click="go()">t</div>\n</template>\n'
    const withBom = '\uFEFF' + plain
    const r = vueTemplateRegion(withBom)
    expect(r, '带 BOM 的模板必须仍被识别（不得返回 null 而逃逸扫描）').not.toBeNull()
    expect(r!.code).toContain('@click="go()"')
    // BOM 作为行首字符留在 code 前缀（不影响标签/属性识别）；关键是与无 BOM 版
    // 只差这一个 BOM 字符，模板体逐字一致。
    expect(r!.code.replace(/^\uFEFF/, '')).toBe(vueTemplateRegion(plain)!.code)
    // 行号不偏：BOM 在第一行，不影响换行计数
    expect(r!.lineOffset).toBe(vueTemplateRegion(plain)!.lineOffset)
    // 合成反例：无 BOM 的正常形状仍得工作（证明没有把判据改成"只认 BOM"）
    expect(vueTemplateRegion(plain)!.code).toContain('<div')
  })

  it('两种视图的方向相反且都对：字符串去留决定判据能读什么', () => {
    const src = `export const label = ':has-text("确 定")'\n// localStorage.getItem('注释里的')\n`
    const keepStrings = muteComments(src)
    const code = muteNonCode(src)
    expect(keepStrings, '读字面量内容的判据（文案空格守卫）必须看得见').toContain('确 定')
    expect(code, '读代码形状的判据不得被字面量喂出假站点').not.toContain('确 定')
    for (const v of [keepStrings, code]) expect(v, '注释在两种视图里都不算代码').not.toContain('注释里的')
    // 模板串里的注释形状不得反过来影响边界
    const tricky = 'const s = "// 这不是注释"\nconst t = 1\n'
    expect(muteNonCode(tricky)).not.toContain('这不是注释')
    expect(muteComments(tricky), '字符串里的 // 不得被当行注释起点').toContain('这不是注释')
  })
})

/**
 * 函数体解析器（b152 提升为共用实现）。
 *
 * 立项原因：两把守卫（`busyGateOrder` 的"占闸晚于 await"、`visiblePolling` 的"同名自排期"）
 * 要的是同一把尺，花括号配平写两份必然漂（㉘）。而这条尺**坏法安静**——泛型形参、
 * TS 返回类型注解、默认参数里的对象字面量任一形状不认识，代价是"整个函数体不进面"，
 * 报出来的仍然是"0 违规"（前言 ⑥：扫不到与干净逐字节同形）。所以刀口的输入形状必须在
 * **真实载体**上被断言，而不是只在合成夹具里自证。
 */
describe('e2eSuiteScanKit：函数体解析器（两把守卫共用的刀）', () => {
  const SRC = 'src'
  const srcCode = (rel: string): string => {
    const raw = read(rel)
    return rel.endsWith('.vue') ? muteNonCode(blankOutsideVueScripts(raw)) : muteNonCode(raw)
  }

  it('真实载体：泛型形参 + TS 返回注解的声明必须解析出名字与块体', () => {
    const names = [...new Set(namedFunctionRanges(srcCode('src/composables/useCrudTable.ts')).map((r) => r.name))]
    // `export function resetQueryDefaults<Q extends object>(queryParams: Ref<Q>): void {`
    // 两个会让朴素实现放弃的形状同时在场：前导泛型参数 + `)` 与 `{` 之间的返回类型注解
    for (const must of ['resetQueryDefaults', 'snapshotQueryDefaults']) {
      expect(names, `${must} 未进面 ⇒ 解析器又不认识泛型/注解了`).toContain(must)
    }
    expect(
      [...new Set(namedFunctionRanges(srcCode('src/composables/useChart.ts')).map((r) => r.name))],
      'withDark<T extends EChartsOption>(…): T 必须具名进面'
    ).toContain('withDark')
  })

  it('区间形状自证：每个区间的起点是 {、终点前一个字符是 }（全 src 面，报出来的行号靠这个）', () => {
    const bad: string[] = []
    let total = 0
    for (const rel of [...collectByExt(VUE_ROOT, SRC, '.ts'), ...collectByExt(VUE_ROOT, SRC, '.vue')]) {
      const code = srcCode(rel)
      for (const r of scanFunctionRanges(code)) {
        total += 1
        if (code[r.start] !== '{' || code[r.end - 1] !== '}') bad.push(`${rel}@${r.start}`)
      }
    }
    console.warn(`[e2eSuiteScanKit] 函数体解析面：${total} 个区间`)
    expect(total, '一个函数体都没解析出来 ⇒ 刀口空跑').toBeGreaterThanOrEqual(2000)
    expect(bad, `起止不落在花括号上的区间：\n${bad.slice(0, 10).join('\n')}`).toEqual([])
  })

  it('合成双向：具名形态都取得到名字；匿名与成员赋值不得有名字', () => {
    const named = `function pick<T>(x: T): void { void x }
const run = (): Promise<void> => { void 1 }
const step = (n: number) => { void n }
const one = (n: number) => n + 1
const id = x => { void x }
`
    const names = [...new Set(namedFunctionRanges(muteNonCode(named)).map((r) => r.name))]
    for (const must of ['pick', 'run', 'step', 'id']) expect(names, `${must} 必须具名进面`).toContain(must)
    // 表达式体箭头（`one`）没有块体 ⇒ 不产生区间，也就永远不会被当成自排期载体
    expect(names, '表达式体箭头不得产生区间').not.toContain('one')

    const anonymous = `const obj = { handler: () => { void 1 } }
obj.handler = () => { void 2 }
list.forEach((x) => { void x })
`
    const ranges = scanFunctionRanges(muteNonCode(anonymous))
    expect(ranges.length, '夹具本身要能被解析（否则这条断言恒真）').toBeGreaterThan(0)
    for (const r of ranges) expect(r.name, `成员赋值的右值不得拿到属性名当函数名：${JSON.stringify(r.name)}`).toBeNull()
  })

  it('形状已坏不得吞掉文件余下部分（不配平的函数被跳过，后面的仍要扫得到）', () => {
    // 前言 ① 的那一族换了个面：掩码器坏时会吞掉余下文本，解析器坏时是"少一片区间"，
    // 两种都表现为"0 违规"。方向一律取"少一段也不吞整份"。
    const broken = 'function a() { if (b) {\nconst x = 1\nfunction afterShapeBreak() { void 0 }\n'
    const ranges = scanFunctionRanges(muteNonCode(broken))
    expect(ranges.length, '不配平的那一支不得产出区间').toBeLessThanOrEqual(1)
    expect(
      namedFunctionRanges(muteNonCode(broken)).map((r) => r.name),
      '后面的具名函数必须照常进面'
    ).toContain('afterShapeBreak')
  })
})

/**
 * 顶层实参切分器（b155 提升为共用实现）。
 *
 * 立项原因与上一条同族：两把守卫（`activatedEvents.guard` 读 `wsService.on(key, handler)`
 * 的**第二个实参**、`windowResizeAxis.guard` 读 `addEventListener('resize', handler)` 的
 * 同理）要的是同一把尺，写两份必然漂（㉘）。这一把的坏法同样安静：切点算歪 ⇒ 取到的
 * "处理器身份"是错的字符串 ⇒ 接线反查把**没接线**读成接了（假绿），或把接了读成没接（假红，
 * 结局是被放宽）。所以"读不全必须响亮报 `null`"这一支要有自己的用例输入，
 * 不能只靠调用方间接检验（⑥：`null` 与"实参为空"在下游是两种结论）。
 */
describe('e2eSuiteScanKit：顶层实参切分（两把守卫共用的第二把刀）', () => {
  /** 从"字面文本 + 锚点"取实参：锚点指向 `(`，返回切出来的段 */
  const argsAt = (src: string, anchor: string): string[] | null => {
    const at = src.indexOf(anchor)
    expect(at, `夹具里没有锚点 ${anchor} ⇒ 这条用例的输入坏了（不得读成"没有实参"）`).toBeGreaterThanOrEqual(0)
    return topLevelArgs(src, at + anchor.length - 1)
  }

  it('顶层逗号切分：嵌套括号与箭头体里的逗号都不得算切点', () => {
    const src = "wsService.on('flowTodo', (a, b) => { void obj.set(a, b) }, { once: true })\n"
    const args = argsAt(src, 'wsService.on(')
    expect(args, '夹具本身要能切出三段（否则下面的逐段断言恒真）').toHaveLength(3)
    expect(args![0]).toBe("'flowTodo'")
    // 第 2 段是**整个**箭头函数体：内部的 `,` 都在更深括号里，不得把这一刀切歪
    expect(args![1], '箭头体必须完整落在第 2 段').toContain('void obj.set(a, b)')
    expect(args![2]).toContain('once: true')
  })

  it('字面量里的括号不得参与配平（keepStrings 视图里字符串还在）', () => {
    // 真实形状：`on('resize', () => f("("))` —— 若只看字符不看引号状态，第一个 `)` 会被
    // 当成调用结束，于是"处理器身份"取到半截文本，接线反查当场失真。
    const src = 'window.addEventListener("resize", () => emit("((") )\n'
    const args = argsAt(src, 'window.addEventListener(')
    expect(args, '配平必须走到真正的收尾括号').toHaveLength(2)
    expect(args![1], '字符串里的 ( 不得改变深度').toContain('emit("((")')
  })

  it('模板串与转义引号：边界只能由状态机给', () => {
    const src = 'wsService.on(`chart-fit-${fitSeq++}`, () => scheduleFit(el))\n'
    const args = argsAt(src, 'wsService.on(')
    expect(args).toHaveLength(2)
    expect(args![0], '模板串的 ${} 是代码，但整体仍属第 1 段').toContain('chart-fit-')
    // 反证：字符串里的 \` 转义不得提前结束字面量（那样后面的逗号会被当成切点）
    const escaped = 'addEventListener("resize", () => say("a\\",b"))\n'
    const second = argsAt(escaped, 'addEventListener(')
    expect(second, '转义引号后的逗号仍在串内 ⇒ 只能切出两段').toHaveLength(2)
  })

  it('读不全必须报 null，不得切成空集合（null 与"没有实参"是两种结论）', () => {
    expect(argsAt('wsService.on("k", () => { void 1 }\n', 'wsService.on('), '括号未配平').toBeNull()
    expect(argsAt('wsService.on("k", "未闭合的串\n', 'wsService.on('), '字符串未闭合').toBeNull()
    // 正控（方向相反的一支）：同样这两句若被读成 `[]`，调用方会把"没实参"当成合规站点
    const ok = argsAt('wsService.on("k")', 'wsService.on(')
    expect(ok, '闭合良好时即使只有一个实参也必须给回数组').not.toBeNull()
    expect(ok).toHaveLength(1)
  })

  it('真实载体：守卫要读的那两处调用必须切得出处理器身份（刀口不空转）', () => {
    // ⚠ 视图是这把尺的一部分：切分器要读"第二个实参是谁"，所以只能喂 keepStrings 视图。
    // 第一版我就是喂了 `muteNonCode` ⇒ 事件名读成一串空白，而 topLevelArgs **照样返回两段**，
    // 于是"读了个空"在下游长得像"读了个空字符串实参"（⑯(a)：判据读的必须是全文与事实）。
    const raw = read('src/composables/useWindowResize.ts')
    const at = raw.indexOf('window.addEventListener(')
    expect(at, '通道里必须真有 addEventListener 调用（否则这条正控恒真）').toBeGreaterThan(-1)
    const open = at + 'window.addEventListener'.length
    const args = topLevelArgs(muteComments(raw), open)
    expect(args, '通道自身的注册点必须读得出实参').not.toBeNull()
    expect(args![0], "事件名必须是 'resize'").toContain('resize')
    expect(args![1].trim(), '第 2 段必须是 guard() 的返回值变量名').toMatch(/^[A-Za-z_$][\w$]*$/)
    // 反证：两把视图在这一处**确实不同形**，所以"读事件名"这一维只有 keepStrings 用得对
    const blanked = topLevelArgs(muteNonCode(raw), open)
    expect(blanked, '全掩码视图也切得出段数（不是抛错，是静默给空段）').toHaveLength(2)
    expect(blanked![0].trim(), '全掩码视图读不到事件名 ⇒ 拿它判事件就是恒假判据').toBe('')
  })
})
