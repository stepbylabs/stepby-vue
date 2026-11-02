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
  muteComments,
  muteNonCode,
  plantInVueScript,
  plantInVueTemplate,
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
