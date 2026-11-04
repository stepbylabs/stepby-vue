/**
 * 字典加载失败的**单出口**接线锁（b154 立，治 b151 N-150-A 的复发面）。
 *
 * 立的案：`useDict` 把"加载失败"折成空选项，于是"因为失败而空"与"这个字典本来就没项"
 * 在界面上逐像素同形。b151 的修法是把出口做成**一处**（App 级 `DictFailureNotice`），
 * 因为 30 个消费点逐个挂出口等于把同一句纪律抄 60 遍（㉘：两份实现必漂）。
 *
 * 但"做成一处"这件事本身没有判据就会漂：下一个批次完全可以再写第二个出口、
 * 或某页自己读 `store.failed` 弹一条措辞不同的提示，而两件事都**不产生红**——
 * 页面照常显示、失败照常能重试，只是同一件事从此有两副面孔。所以这里判四件事：
 *
 *  R1 重试通道的调用点必须恰为出口那一个（`utils/dict.ts` 的**定义**不算调用）；
 *  R2 读失败归因（`failed`）且与字典 store 有依赖的文件必须恰为
 *     {出口, store 本体, utils 通道}——多一个就是第二个出口；
 *  R3 `dictNotice.*` 文案键只能由出口消费（同一句失败话术不得有两份措辞）；
 *  R4 `App.vue` 必须**同时** import 并挂载 `<DictFailureNotice />`（挂在别处 = 换一层壳就失效，
 *     只 import 不挂 = 出口结构上不可能出现）。
 *
 * 掩码一律复用 `utils/e2eSuiteScanKit`：`.vue` 模板里的注释是 `<!-- -->`，
 * JS 那台状态机看不见（kit 的 `blankHtmlComments` 专门补这一刀），而 CSS 里的 `&.failed`
 * 与 i18n 键这类"本来就是字符串字面量"的 needle 必须读**保留字符串**的那一份视图。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankHtmlComments, collectByExt, muteComments, muteNonCode } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')

const OUTLET = 'components/DictFailureNotice/index.vue'
const DICT_STORE = 'store/modules/dict.ts'
const DICT_UTILS = 'utils/dict.ts'
const APP = 'App.vue'

interface Face {
  rel: string
  /** 剔注释 + 字符串（读代码形状） */
  code: string
  /** 只剔注释与 HTML 注释（模板属性、文案键、CSS 都保留原样） */
  text: string
}

function toFace(rel: string): Face {
  const raw = readFileSync(resolve(SRC_DIR, rel), 'utf8')
  return { rel, code: muteNonCode(raw), text: blankHtmlComments(muteComments(raw)) }
}

/** 采集面：src 下全部 `.vue` 与 `.ts`，单测自身不进面（判据不能把自己算成消费者） */
const FACE: Face[] = ['.vue', '.ts']
  .flatMap((ext) => collectByExt(SRC_DIR, '', ext))
  .filter((rel) => !rel.endsWith('.test.ts') && !rel.startsWith('types/api/generated/'))
  .map(toFace)

const IMPORTS_DICT_STORE = /from\s*['"]@\/store\/modules\/dict['"]/

/** R1：`retryFailedDicts(` 的调用点（定义行 `function retryFailedDicts` 不算） */
export function retryCallSites(files: Face[]): string[] {
  return files
    .filter((f) =>
      f.code
        .split('\n')
        .some((line) => /retryFailedDicts\s*\(/.test(line) && !/\bfunction\s+retryFailedDicts\b/.test(line))
    )
    .map((f) => f.rel)
}

/** R2：与字典 store 有依赖关系（本体或显式 import）且正文出现 `failed` 的文件 */
export function failureReaders(files: Face[]): string[] {
  return files
    .filter((f) => /\bfailed\b/.test(f.text) && (f.rel === DICT_STORE || IMPORTS_DICT_STORE.test(f.text)))
    .map((f) => f.rel)
}

/** R3：消费 `dictNotice.*` 文案键的文件 */
export function noticeCopyUsers(files: Face[]): string[] {
  return files.filter((f) => /t\(\s*['"]dictNotice\./.test(f.text)).map((f) => f.rel)
}

/** R4：App 级挂载的两条腿——缺任何一条，出口结构上不可能出现在屏幕上 */
export function appMountGaps(app: Face | undefined): string[] {
  if (!app) return ['App.vue 不在采集面里 ⇒ 判据输入坏了']
  const gaps: string[] = []
  if (!/<DictFailureNotice\b/.test(app.text)) gaps.push('App.vue 没有挂载 <DictFailureNotice />')
  if (!/import\s+\w+\s+from\s*['"]@\/components\/DictFailureNotice/.test(app.text))
    gaps.push('App.vue 没有 import 出口组件')
  return gaps
}

describe('字典失败提示的单出口接线锁（b154）', () => {
  it('① 采集面自证：体量够大且三个锚点文件真的在面里', () => {
    const rels = new Set(FACE.map((f) => f.rel))
    // 下限的作用：ext 参数写错、目录改名这类"派生走偏"会让面缩到几个文件，而 R1/R3/R4
    // 在这种情况下**一条都不报**——"没扫到"与"扫了且干净"在结果里逐字节同形（前言 ⑥）。
    // 取值由本轮实测给：面 = 467（`.vue` 203 + 非单测 `.ts` 264），四枚锚点都在面里。
    // 刻意不取 467：新增视图是常态，等于每轮必红的尺最后只会被人放宽（⑯(c)）；
    // 也刻意不低于 400：那已经低于"整个 src 少扫了一大半"的形状，起不到证伪作用。
    expect(FACE.length, `采集面只有 ${FACE.length} 个文件 ⇒ 派生走偏，本条判据不作数`).toBeGreaterThan(400)
    for (const anchor of [OUTLET, DICT_STORE, DICT_UTILS, APP]) {
      expect(rels.has(anchor), `${anchor} 必须出现在采集面里`).toBe(true)
    }
  })

  it('② R1：重试通道只有出口一个调用点', () => {
    expect(retryCallSites(FACE)).toEqual([OUTLET])
  })

  it('③ R2：读失败归因的文件恰为出口 + store 本体 + utils 通道', () => {
    expect(failureReaders(FACE).sort()).toEqual([DICT_STORE, DICT_UTILS, OUTLET].sort())
  })

  it('④ R3：失败话术只有出口一份措辞', () => {
    expect(noticeCopyUsers(FACE)).toEqual([OUTLET])
  })

  it('⑤ R4：App.vue 真的 import 且挂载了出口（两条腿）', () => {
    const app = FACE.find((f) => f.rel === APP)
    expect(appMountGaps(app), app ? appMountGaps(app).join('；') : 'App.vue 缺失').toEqual([])
  })

  it('⑥ 合成违规：四类"看起来照常工作"的旁通都必须被点名', () => {
    const synth: Face[] = [
      // 第二出口：某页自己重试，措辞与全局提示条不同（同一件事的第二份实现）
      {
        rel: 'views/system/param/secondOutlet.vue',
        code: muteNonCode(`<script setup>import { retryFailedDicts } from '@/utils/dict'
retryFailedDicts()</script>`),
        text: blankHtmlComments(
          muteComments(`<script setup>import { retryFailedDicts } from '@/utils/dict'
retryFailedDicts()</script>`)
        )
      },
      // 某页直接读归因，自己弹一条提示
      {
        rel: 'views/system/user/adhocReader.vue',
        code: muteNonCode(`<script setup>import useDictStore from '@/store/modules/dict'
const store = useDictStore()
if (store.failed.length) toast('字典挂了')</script>`),
        text: blankHtmlComments(
          muteComments(`<script setup>import useDictStore from '@/store/modules/dict'
const store = useDictStore()
if (store.failed.length) toast('字典挂了')</script>`)
        )
      },
      // 同一句话术的第二份拷贝（文案键被别处消费）
      {
        rel: 'views/monitor/copy/again.vue',
        code: muteNonCode(`<template>{{ t('dictNotice.summary') }}</template>`),
        text: blankHtmlComments(muteComments(`<template>{{ t('dictNotice.summary') }}</template>`))
      }
    ]
    expect(retryCallSites(synth)).toEqual(['views/system/param/secondOutlet.vue'])
    expect(failureReaders(synth)).toEqual(['views/system/user/adhocReader.vue'])
    expect(noticeCopyUsers(synth)).toEqual(['views/monitor/copy/again.vue'])
    // R4 的两个方向：只 import 不挂 / 只挂不 import，都必须报
    expect(
      appMountGaps({
        rel: APP,
        code: '',
        text: blankHtmlComments(
          muteComments(`<template><div /></template><script setup>
import DictFailureNotice from '@/components/DictFailureNotice/index.vue'</script>`)
        )
      })
    ).toContain('App.vue 没有挂载 <DictFailureNotice />')
    expect(
      appMountGaps({
        rel: APP,
        code: '',
        text: blankHtmlComments(muteComments(`<template><DictFailureNotice /></template>`))
      })
    ).toContain('App.vue 没有 import 出口组件')
    // App.vue 不在面里时不得静默放行（取不到 ≠ 通过）
    expect(appMountGaps(undefined).length).toBe(1)
  })

  it('⑦ 合规反例：定义行、CSS 里的同名词、只消费 useDict 的页面都不得报', () => {
    const benign: Face[] = [
      // utils 通道里的**定义**不是调用点
      {
        rel: 'utils/defOnly.ts',
        code: muteNonCode(`export function retryFailedDicts(): string[] { return [] }`),
        text: blankHtmlComments(muteComments(`export function retryFailedDicts(): string[] { return [] }`))
      },
      // CSS 里的 `.failed` 类名与字典归因无关（且它不 import 字典 store）
      {
        rel: 'components/TaskProgressLike/index.vue',
        code: muteNonCode(`<style scoped>.x { &.failed { color: red } }</style>`),
        text: blankHtmlComments(muteComments(`<style scoped>.x { &.failed { color: red } }</style>`))
      },
      // 普通字典消费者：只用 useDict，不碰归因
      {
        rel: 'views/system/normal/Consumer.vue',
        code: muteNonCode(`<script setup>import { useDict } from '@/utils/dict'
const { sys_yes_no } = useDict('sys_yes_no')</script>`),
        text: blankHtmlComments(
          muteComments(`<script setup>import { useDict } from '@/utils/dict'
const { sys_yes_no } = useDict('sys_yes_no')</script>`)
        )
      },
      // 注释里提到出口不是真站点（HTML 注释与 JS 注释都不算）
      {
        rel: 'views/docs/mentions.vue',
        code: muteNonCode(`<script setup>// 这里以前调 retryFailedDicts()，现在交给全局出口
</script>`),
        text: blankHtmlComments(
          muteComments(`<!-- 说明：<DictFailureNotice /> 由 App.vue 挂载，本页不重复挂 -->
<script setup>// 这里以前调 retryFailedDicts()，现在交给全局出口
</script>`)
        )
      }
    ]
    expect(retryCallSites(benign)).toEqual([])
    expect(failureReaders(benign)).toEqual([])
    expect(noticeCopyUsers(benign)).toEqual([])
  })
})
