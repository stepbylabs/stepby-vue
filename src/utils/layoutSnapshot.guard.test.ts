/**
 * 静态守卫：`layout-setting` 的**键字面量**与**写入点**都必须只有一处（b150）。
 *
 * ## 立的案
 *
 * 改造前同一个快照有**三份**手写实现（`store/modules/settings.ts`、
 * `layout/components/Settings/index.vue`、`components/ThemeEditor/index.vue`），字段集互不
 * 相同——store 那份缺 `navType`、Settings 那份缺 `footerVisible`。因为这个键是**整体覆盖写**，
 * 少写一个字段等价于把用户那一项设置静默重置成出厂值：在设置抽屉改一次主色就把导航布局洗回
 * 默认，在主题编辑器调一次颜色就把页脚设置抹掉，而界面上什么都不会说。
 * 收口成 `utils/layoutSnapshot` 一条通道之后，还要防两件反向失效：
 * ① 别处重新写回键字面量或另起一处 `setJSON` ⇒ 绕过字段表，缺陷形状原地复活；
 * ② 通道的**消费者**被整段摘掉 ⇒ 只剩一个没人调的导出（AGENTS「写了没接线=没写」）。
 * 所以本守卫同时判"违规 0 处"与"已知站点仍在"：只有前者的锁，会在有人整段删除时保持绿
 * （AGENTS 67(c) 同一条纪律在消费者面上的形态）。
 *
 * ## 判据形状
 *
 * 采集面由事实派生：`collectByExt` 收 `src/**` 的 `.ts` + `.vue`，排除 `*.test.ts`
 * （夹具里的合成违规不该让别人红；本文件自己那些带键名的字符串正因为这条排除才不进面）。
 * `.vue` 只取 `<script>` 区间——模板属性值在 JS 状态机里是字符串会被抹掉，而 Vue 3 的实例代理
 * **不回落全局对象**，模板里写存储调用是不可能发生的事；这个前提由 `webStorage.guard` 钉着。
 *
 * **两条 needle 各读自己的视图**（这是本守卫唯一不显然的地方）：
 * - 键字面量必须读**字面量内容** ⇒ 用 `muteComments`（只剔注释，字符串保留）；
 * - 写入点判的是"代码里把常量交给存储 API" ⇒ 用 `muteNonCode`（字符串一并抹掉），
 *   否则一句说明文字 `"setJSON(LAYOUT_SETTING_KEY) 只允许出现在通道里"` 会被读成站点。
 * 两个掩码器都保持等长 ⇒ 行号可信。共用 `e2eSuiteScanKit` 那台状态机，不另写一份
 * 注释剥离器（两份实现必漂，AGENTS ㉘）。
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
} from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CHANNEL = 'src/utils/layoutSnapshot.ts'

/**
 * 消费者接线表：`file` 上必须出现 `needle` 至少 `atLeast` 次。
 *
 * 取**计数**而不是"出现过"（AGENTS 66(c)）：`Settings/index.vue` 有两个写点（`saveSetting`
 * 走通道、`resetSetting` 删键），只判"文件里提到过"的话，摘掉其中一个照样绿。
 */
const WIRING: Array<{ file: string; needle: RegExp; atLeast: number; why: string }> = [
  {
    file: CHANNEL,
    needle: /cache\.local\.setJSON\(/g,
    atLeast: 1,
    why: '通道必须真的经存储通道写（改成裸 localStorage 会让 b89 的四类失败结局失去出口）'
  },
  {
    file: 'src/store/modules/settings.ts',
    needle: /persistLayoutSettings\(/g,
    atLeast: 1,
    why: 'store 的 persistLayoutSetting 必须转调唯一通道，否则这里会长出第四份手写快照'
  },
  {
    file: 'src/store/modules/settings.ts',
    needle: /LAYOUT_SETTING_KEY/g,
    atLeast: 1,
    why: 'store 读回侧必须用同一个键常量（读与写各留一份字面量 ⇒ 改名时静默失去存量设置）'
  },
  {
    file: 'src/components/ThemeEditor/index.vue',
    needle: /persistLayoutSetting\(\)/g,
    atLeast: 1,
    why: '主题编辑器保存必须落盘（不接 ⇒ 改完主色刷新即丢，而界面上已经重涂成功）'
  },
  {
    file: 'src/layout/components/Settings/index.vue',
    needle: /persistLayoutSetting\(\)/g,
    atLeast: 1,
    why: '设置抽屉保存必须落盘（改造前这里是第二份手写快照，缺 footerVisible）'
  },
  {
    file: 'src/layout/components/Settings/index.vue',
    needle: /remove\(LAYOUT_SETTING_KEY\)/g,
    atLeast: 1,
    why: '"恢复默认"必须删的是同一个键（写回字面量 ⇒ 常量改名后恢复默认变成空操作）'
  }
]

/** 判据视图：剔注释（`.vue` 先只留 `<script>` 区间），字符串按 `mode` 决定去留。 */
function view(src: string, file: string, mode: 'keep-strings' | 'mute-strings'): string {
  const js = file.endsWith('.vue') ? blankOutsideVueScripts(src) : src
  const out = mode === 'keep-strings' ? muteComments(js) : muteNonCode(js)
  if (out.length !== src.length) throw new Error(`${file}: 掩码长度不变式被打破，行号不再可信`)
  return out
}

/** 键字面量：三种引号形态都算（写反例的人换一种引号不得绕过闸） */
const LITERAL_SOURCE = '(?:\'layout-setting\'|"layout-setting"|`layout-setting`)'
/** 写入点：把键常量当第一个实参交给存储写入 API（`remove` 不算——恢复默认必须删这个键） */
const WRITE_SOURCE = String.raw`\b(?:setJSON|setItem)\s*\(\s*LAYOUT_SETTING_KEY\s*[,)]`

function lineNumbers(text: string, source: string): number[] {
  const out: number[] = []
  const scan = new RegExp(source, 'g')
  let m: RegExpExecArray | null
  while ((m = scan.exec(text))) out.push(lineNumberAt(text, m.index))
  return out
}

/**
 * 一个文件里的两类坏形状（纯函数：真实文件与合成夹具共用同一份实现）。
 * - `literals`：键字面量出现点 —— 通道外必须 0 处，通道内必须恰好 1 处（只许常量定义）
 * - `writes`：把键常量直接交给存储写入 API 的站点 —— 通道外必须 0 处，通道内恰好 1 处
 */
export function scanLayoutKeySites(src: string, file: string): { literals: number[]; writes: number[] } {
  return {
    literals: lineNumbers(view(src, file, 'keep-strings'), LITERAL_SOURCE),
    writes: lineNumbers(view(src, file, 'mute-strings'), WRITE_SOURCE)
  }
}

const sourceFiles = [...collectByExt(VUE_ROOT, 'src', '.ts'), ...collectByExt(VUE_ROOT, 'src', '.vue')]
  .filter((r) => !r.endsWith('.test.ts'))
  .sort()
const read = (file: string) => readFileSync(resolve(VUE_ROOT, file), 'utf8')
const siteByFile = sourceFiles.map((file) => ({ file, sites: scanLayoutKeySites(read(file), file) }))

/**
 * 通道的消费者清单（b150 F7：**由事实派生，不手抄文件名**）。
 *
 * 原先活性自证的插桩点是硬编码的两个 `.vue` + 一个 `.ts`——那是一份手抄清单，
 * 而手抄清单的失效方向很具体：有人把某个消费页改名或整段删掉，插桩点还在原名单上，
 * 探针就会去插一个"已经不再消费通道的文件"，命中数照样 +1，判据照样绿，
 * 而"消费点没了"这件事只有上面那条接线计数闸看得见。把插桩面**取自同一个 consumers**，
 * 两条闸读的就是同一批事实（㉘：同一句纪律写两遍必然漂）。
 */
const consumers = sourceFiles.filter(
  (file) => file !== CHANNEL && /\bpersistLayoutSettings?\s*\(/.test(view(read(file), file, 'mute-strings'))
)

/**
 * 两条**互相独立**的消费者口径必须给出同一批文件（b150 F7 的承重腿）。
 *
 * `consumers` 由"文件里调了通道函数"派生，`wiringConsumers` 由人工逐条登记"哪个文件必须有几个写点"。
 * 只留其中一条都不够：WIRING 单独立 ⇒ 有人新接一个页面但忘了登记，那条改进不受任何判据约束；
 * consumers 单独立 ⇒ 把派生式改回按名字硬编码（本批之前的形状）照样绿，因为"少插一个文件"
 * 不产生红，只是探针少跑一个文件。两侧对齐后，"收窄派生面"与"漏登记新站点"两个方向都会红，
 * 而且红出来的是**集合差**、不是"某个文件没扫到"那种猜不出方向的话。
 */
const wiringConsumers = [...new Set(WIRING.map((w) => w.file))].filter((f) => f !== CHANNEL)

/**
 * 两个消费者视图的集合差（真判据与合成反证**共用这一份实现**）。
 *
 * 抽成纯函数不是为了复用几行代码，是为了让反脆弱那条腿**承重**：如果只写真判据、
 * 把"两侧一致"这件事靠 `toEqual([])` 直接嵌在断言里，那么有人把这里改成恒返空表时，
 * 真判据照样绿、而没有任何用例能发现这把尺断了。
 */
export function consumerFaceGaps(
  derived: readonly string[],
  declared: readonly string[]
): { unregistered: string[]; notConsuming: string[] } {
  const d = new Set(derived)
  const c = new Set(declared)
  return {
    unregistered: derived.filter((f) => !c.has(f)),
    notConsuming: declared.filter((f) => !d.has(f))
  }
}

describe('layout-setting 键与写入点唯一通道守卫', () => {
  it('采集面自证：面够大、通道本体在面内且真的采到了字面量（否则下面全是空跑）', () => {
    expect(sourceFiles.length, `采集面必须覆盖全 src（实测 ${sourceFiles.length}）`).toBeGreaterThanOrEqual(400)
    const channel = siteByFile.find((s) => s.file === CHANNEL)
    expect(channel, `通道文件必须仍在采集面里：${CHANNEL}`).toBeDefined()
    // "通道里那条字面量都没扫到"意味着掩码器或区间切坏了 ⇒ 输入坏了，不是产品坏了
    expect(channel?.sites.literals.length, '通道内的键字面量必须数得到').toBe(1)
    expect(channel?.sites.writes.length, '通道内的写入点必须数得到').toBe(1)
  })

  it('真实树：键字面量只出现在通道的常量定义处，其余站点 0 处', () => {
    const offenders = siteByFile
      .filter((s) => s.file !== CHANNEL)
      .flatMap((s) => s.sites.literals.map((line) => `${s.file}:${line}`))
    const writeOffenders = siteByFile
      .filter((s) => s.file !== CHANNEL)
      .flatMap((s) => s.sites.writes.map((line) => `${s.file}:${line}`))
    console.warn(
      `[layoutSnapshot] 采集面 ${siteByFile.length} 文件 / 通道外字面量 ${offenders.length} / 通道外写入点 ${writeOffenders.length}`
    )
    expect(offenders, '新增站点必须改用 LAYOUT_SETTING_KEY（快照字段集只由通道给）').toEqual([])
  })

  it('真实树：把键常量交给存储写入 API 的站点只有通道一处（第二处 = 第二份字段表）', () => {
    const offenders = siteByFile
      .filter((s) => s.file !== CHANNEL)
      .flatMap((s) => s.sites.writes.map((line) => `${s.file}:${line}`))
    expect(offenders, '写入点必须收敛在通道里，否则每次写都用各自那份字段表，本案原地复活').toEqual([])
  })

  it('消费者接线：逐条按计数反查（"文件里提过"不能证明每个写点都接了）', () => {
    for (const w of WIRING) {
      const hits = lineNumbers(view(read(w.file), w.file, 'mute-strings'), w.needle.source).length
      expect(hits, `${w.file} 的 ${w.needle.source} 至少 ${w.atLeast} 处 —— ${w.why}`).toBeGreaterThanOrEqual(w.atLeast)
    }
    // 通道不得退化成"没人调的导出"：按文件计数，不按"存在一次"。
    // 取下限而不是精确数——新增一个消费页是**改进**，把它判红只会换来有人放宽这条闸。
    expect(consumers.length, `布局快照的消费者（${consumers.join(', ')}）不得少于 2 个文件`).toBeGreaterThanOrEqual(2)
  })

  it('两条消费者口径必须给出同一批文件（派生面 ↔ 登记表，两侧集合差都不得非空）', () => {
    const gaps = consumerFaceGaps(consumers, wiringConsumers)
    console.warn(
      `[layoutSnapshot] 派生消费者 ${consumers.length} / 登记消费者 ${wiringConsumers.length} / ` +
        `未登记 ${gaps.unregistered.length} / 已不调用 ${gaps.notConsuming.length}`
    )
    // 方向一：登记表里那一页**不再调用通道** ⇒ 消费点被摘掉或文件改名。
    // 摘掉消费点正是本案的原形（抽屉里改了主色但从不落盘），所以这一侧必须红。
    expect(
      gaps.notConsuming,
      'WIRING 登记的文件必须真的在调用通道；若该页确实改名/换实现，改的是**登记表与代码**，不是把这条闸关掉'
    ).toEqual([])
    // 方向二：新接了一页却没登记 ⇒ 那页的写点数量不受任何判据约束（66(c) 的"存在一次"退化）。
    // 这里的动作是**补一条带自足 why 的登记**，不是放宽判据——登记是本项目承认的动作通道。
    expect(gaps.unregistered, '新接入的消费页必须在 WIRING 里逐条登记 needle + why（否则它的写点数没人管）').toEqual([])
  })

  /**
   * 上面那条是"两侧都空"的断言 ⇒ 它自己**没有任何红**能证明这把尺在量东西。
   * 这里给集合差配一对双向：造出两侧各差一个文件的夹具，两个方向必须分别报出来；
   * 再配一条"两侧一致必须全空"的正控（否则恒返全表的实现也能过前两条）。
   */
  it('控制组：集合差的两个方向必须各自能报（反证"把 consumerFaceGaps 改成恒空表"）', () => {
    const derived = ['src/store/modules/settings.ts', 'src/views/synthetic-new/index.vue']
    const declared = ['src/store/modules/settings.ts', 'src/layout/components/Settings/index.vue']
    const gaps = consumerFaceGaps(derived, declared)
    expect(gaps.unregistered, '派生面多出来的那页必须进"未登记"').toEqual(['src/views/synthetic-new/index.vue'])
    expect(gaps.notConsuming, '登记表多出来的那页必须进"已不调用"').toEqual([
      'src/layout/components/Settings/index.vue'
    ])
    // 正控：两侧同源必须全空（全空在这把尺上是**结论**，不是默认返回值）
    const same = consumerFaceGaps(derived, [...derived])
    expect(same.unregistered).toEqual([])
    expect(same.notConsuming).toEqual([])
  })

  it('控制组：坏形状必抓、注释/字符串/模板里的反例不误报（刀口双向有效）', () => {
    const key = 'layout' + '-setting'
    const cases: Array<{ title: string; src: string; file: string; literals: number; writes: number }> = [
      {
        title: '字面量写进代码 ⇒ literals 必须 1',
        src: `localStorage.setItem('${key}', '{}')\n`,
        file: 'synthetic.ts',
        literals: 1,
        writes: 0
      },
      {
        title: '双引号与模板串同样算 ⇒ literals 必须 2',
        src: `const a = "${key}"\nconst b = \`${key}\`\n`,
        file: 'synthetic.ts',
        literals: 2,
        writes: 0
      },
      {
        title: '用常量调存储写入 ⇒ writes 必须 1',
        src: `export function go(s: unknown) { return cache.local.setJSON(LAYOUT_SETTING_KEY, s) }\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 1
      },
      {
        title: 'setItem(LAYOUT_SETTING_KEY, …) 同样算写入点 ⇒ writes 必须 1',
        src: `export function go(s: string) { return setItem(LAYOUT_SETTING_KEY, s) }\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 1
      },
      {
        title: '行注释里的反例 ⇒ 两侧必须 0（掩码器在位）',
        src: `// 旧实现：localStorage.setItem('${key}', '{}')\nexport const ok = 1\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 0
      },
      {
        title: '块注释里的反例 ⇒ 两侧必须 0',
        src: `/** 存储键 ${key} 的读写收敛到 utils/layoutSnapshot */\nexport const ok = 1\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 0
      },
      {
        title: 'remove(LAYOUT_SETTING_KEY) 不是写入点 ⇒ writes 必须 0（否则恢复默认那处被误报）',
        src: `export function go() { cache.local.remove(LAYOUT_SETTING_KEY) }\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 0
      },
      {
        title: '说明文字里提到 setJSON(LAYOUT_SETTING_KEY ⇒ writes 必须 0（写入点读代码视图）',
        src: `export const doc = "setJSON(LAYOUT_SETTING_KEY) 只允许出现在通道里"\n`,
        file: 'synthetic.ts',
        literals: 0,
        writes: 0
      },
      {
        title: 'SFC 模板区间不算站点（实例代理不回落全局对象）⇒ 两侧必须 0',
        src: `<template><div>${key}</div></template>\n<script setup lang="ts">\nconst ok = 1\n</script>\n`,
        file: 'synthetic.vue',
        literals: 0,
        writes: 0
      },
      {
        title: 'SFC 脚本里的字面量 ⇒ literals 必须 1',
        src: `<template><div>ok</div></template>\n<script setup lang="ts">\nlocalStorage.setItem('${key}', '{}')\n</script>\n`,
        file: 'synthetic.vue',
        literals: 1,
        writes: 0
      }
    ]
    let caughtLiterals = 0
    let caughtWrites = 0
    for (const c of cases) {
      const got = scanLayoutKeySites(c.src, c.file)
      expect(got.literals.length, c.title).toBe(c.literals)
      expect(got.writes.length, c.title).toBe(c.writes)
      caughtLiterals += c.literals
      caughtWrites += c.writes
    }
    expect(caughtLiterals, '必须被抓到的字面量用例总数（期望值全写 0 等于没判）').toBeGreaterThanOrEqual(4)
    expect(caughtWrites, '必须被抓到的写入点用例总数').toBeGreaterThanOrEqual(2)
  })

  /**
   * 差异法活性：往**每个**消费者插一条坏形状，命中数必须恰好 +1（插桩面由 `consumers` 派生）。
   *
   * 两个计数器各插一次——"字面量能被抓"不证明"写入点也能被抓"，反之亦然；
   * 摘掉其中一支的刀口，另一支照常绿，这就是它必须分开证的理由（㉖：每条腿单独证）。
   * `.vue` 只能往 `<script>` 区间插（模板区间不参与判据，插在那里等于没插），
   * 插不进就是空跑 ⇒ 必须响亮报，不得读成"这个文件不需要覆盖"（AGENTS ⑥）。
   */
  it('差异法活性：往每个真实消费文件插两条坏形状，命中必须各 +1', () => {
    expect(consumers.length, '插桩面来自 consumers，不得是空集（空集 = 这条探针从未执行）').toBeGreaterThanOrEqual(2)
    /** 往文件的**代码区间**插一条：`.vue` 走共用插入器（模板区间不参与判据，插那里等于没插） */
    const plant = (file: string, src: string, payload: string): string | null => {
      if (file.endsWith('.vue')) {
        const planted = plantInVueScript(src, payload)
        return planted === src ? null : planted
      }
      return `${src}\n${payload}\n`
    }
    let covered = 0
    for (const file of consumers) {
      const src = read(file)
      const before = scanLayoutKeySites(src, file)

      // 插的是**完整字面量**（`'layout' + '-setting'` 那种拼串形状本来就判不了，
      // 已知局限写在通道守卫的注释里）；本文件不进采集面（`.test.ts` 被排除），
      // 所以这里的字面量不会让判据扫到自己。
      const literalPlanted = plant(file, src, `localStorage.setItem('layout-setting', '{}')`)
      expect(literalPlanted, `${file} 必须有可插入的代码区间，否则活性自证是空跑`).not.toBeNull()
      const literalAfter = scanLayoutKeySites(literalPlanted as string, file)
      expect(literalAfter.literals.length, `${file} 插入一条字面量后命中数必须 +1`).toBe(before.literals.length + 1)

      // 两个计数器各插一次——"字面量能被抓"不证明"写入点也能被抓"（㉖：每条腿单独证）
      const writePlanted = plant(
        file,
        src,
        'function __layoutGuardProbe(s: unknown) { return cache.local.setJSON(LAYOUT_SETTING_KEY, s) }'
      )
      expect(writePlanted, `${file} 必须有可插入的代码区间（写入点那一支）`).not.toBeNull()
      const writeAfter = scanLayoutKeySites(writePlanted as string, file)
      expect(writeAfter.writes.length, `${file} 插一处第二写入点后命中数必须 +1`).toBe(before.writes.length + 1)
      covered += 1
    }
    console.warn(`[layoutSnapshot] 活性自证覆盖 ${covered}/${consumers.length} 个消费文件 × 两支计数器`)
  })
})
