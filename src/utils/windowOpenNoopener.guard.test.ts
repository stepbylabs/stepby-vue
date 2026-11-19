/**
 * 静态守卫：`window.open(..., '_blank', features)` 的 features 必须含 `noopener`（b204 P2-2）。
 *
 * ## 立的案
 *
 * 模板侧的 `target="_blank"` 由 `blankNoopener.guard.test.ts` 守着，但 JS 侧的
 * `window.open(url, '_blank', features)` 不在它的采集面（它只扫 SFC 模板标签）。
 * 实测全仓 10 处 `window.open(_blank)`：9 处 features 都写了 `noopener,noreferrer`，
 * 唯 `utils/printTable.ts` 是 `'width=1024,height=768'` + 代码显式 `printWindow.opener = null`。
 *
 * b204-full 教训（全量 e2e F52 抓回的真实回归）：给 printTable 的 features 加 `noopener`
 * 后，Chromium 建的是无 opener 关系的浏览上下文，`printWindow.document.write` 写不进内容
 * ⇒ 打印弹窗空白（行数=0、标题=''），F52 判红。撤回后 F52 恢复绿（行数=2）。
 * 因此该站点走**条件型豁免**：features 可以不带 noopener，但源码必须含 `opener = null`
 * 的显式断开——安全由代码保证而非靠破坏功能的 flag（与 A.10「能力全备、默认安全」一致）。
 * 其它 9 处外部 URL 窗口仍强制 features 含 noopener，不放宽。
 *
 * ## 判定
 *
 * - 扫 `src` 下所有 `.ts` / `.vue`（含 SFC 的 script 段），匹配 `window.open(`。
 * - 用括号平衡取实参；第二个参数字面为 `'_blank'` / `"_blank"` 的进面。
 * - 第三个参数（features）必须逐字含 `noopener`；缺第三个参数 / 不含 ⇒ 违规。
 * - 绑定型第二参数（变量）静态看不出值 ⇒ 不进面但单独计数（"看不见"必须可归因）。
 * - 注释里的 `window.open` 用 muteComments 剔除，避免注释误报。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, lineNumberAt, muteComments, topLevelArgs } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCAN_DIR = resolve(VUE_ROOT, 'src')

export interface WindowOpenSite {
  rel: string
  line: number
  features: string
}

export interface WindowOpenScan {
  violations: WindowOpenSite[]
  /** 字面 _blank 站点总数（体量自证） */
  blankSites: number
  /** 绑定型 target 站点数（不参与判定，但必须数得到） */
  boundTargets: number
  /** 条件型豁免命中数（本轮真正被用到的站点，未命中即应撤销登记） */
  exempted: number
}

/**
 * 条件型豁免表（不是无条件白名单）：features 不带 noopener 时，只有该站点确实在
 * 写文档前显式断开 opener 才放行。逐条自足理由，禁止跨条目指代。
 */
const OPENER_CLEAR_EXEMPTIONS: Array<{ rel: string; why: string }> = [
  {
    rel: 'utils/printTable.ts',
    why: 'about:blank 打印窗：本站 document.write 写入内容；features 带 noopener 会让 Chromium 建无 opener 上下文致写入失效（全量 e2e F52 实测弹窗空白），故改用代码显式 printWindow.opener = null 断开，功能与安全兼得。'
  }
]

/** 合成样本验证"显式断开 opener"存在（排除注释，保留字符串） */
function hasExplicitOpenerClear(code: string): boolean {
  return /(?:window|printWindow|newWindow|popup)\s*\.\s*opener\s*=\s*null/.test(code)
}

/** 纯判据：一份源码 → JS window.open(_blank) 缺 noopener 的站点（真实树与合成夹具共用） */
export function scanWindowOpens(rel: string, src: string): WindowOpenScan {
  const out: WindowOpenScan = { violations: [], blankSites: 0, boundTargets: 0, exempted: 0 }
  // 注释抹成等长空白（保留行号），字符串内容保留（_blank/features 是字符串字面量）
  const code = muteComments(src)
  const re = /window\s*\.\s*open\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    const args = topLevelArgs(code, m.index + m[0].length - 1)
    if (!args || args.length < 2) continue
    const target = args[1].trim()
    if (/^(['"])_blank\1$/.test(target)) {
      out.blankSites++
      const features = (args[2] ?? '').trim()
      if (!/\bnoopener\b/.test(features)) {
        // 条件型豁免：必须"该文件登记过 + 源码确实显式断开 opener"两者同时成立
        const ex = OPENER_CLEAR_EXEMPTIONS.find((e) => e.rel === rel)
        if (ex && hasExplicitOpenerClear(code)) {
          out.exempted++
        } else {
          out.violations.push({ rel, line: lineNumberAt(code, m.index), features })
        }
      }
    } else if (target && !/^(['"])/.test(target)) {
      // 绑定型 target（变量/表达式）——看不出值，只计数不判定
      out.boundTargets++
    }
  }
  return out
}

function scanAll(files: Array<{ rel: string; src: string }>): WindowOpenScan {
  const acc: WindowOpenScan = { violations: [], blankSites: 0, boundTargets: 0, exempted: 0 }
  for (const f of files) {
    const r = scanWindowOpens(f.rel, f.src)
    acc.violations.push(...r.violations)
    acc.blankSites += r.blankSites
    acc.boundTargets += r.boundTargets
    acc.exempted += r.exempted
  }
  return acc
}

// .test.ts / .guard.test.ts 里含 window.open 合成夹具字面量，必须排除——
// 否则守卫扫自己的测试代码，真实树必然假红（与 a11y 守卫排除 .test. 同口径）。
const sourceFiles = [...collectByExt(SCAN_DIR, '', '.ts'), ...collectByExt(SCAN_DIR, '', '.vue')].filter(
  (rel) => !rel.includes('.test.')
)
const sources = sourceFiles.map((rel) => ({ rel, src: readFileSync(resolve(SCAN_DIR, rel), 'utf8') }))

describe('安全静态守卫 · JS window.open(_blank) 必须带 noopener（b204 P2-2）', () => {
  it('采集面自证：面由事实派生，真实 _blank 站点必须扫得到', () => {
    expect(sources.length, 'src 下 .ts/.vue 数量下限').toBeGreaterThanOrEqual(200)
    expect(
      sources.some((s) => s.rel.endsWith('.test.ts')),
      '单测文件不得混进采集面'
    ).toBe(false)
    const scan = scanAll(sources)
    expect(scan.blankSites, '字面 _blank 站点数（体量探针）').toBeGreaterThanOrEqual(8)
    expect(scan.exempted, 'printTable.ts 条件型豁免本轮必须真的命中（登记了没人用=该撤销）').toBe(1)
    console.warn(
      `[windowOpenNoopener] 扫描面 ${sources.length} 文件 / _blank ${scan.blankSites} 处 / 豁免 ${scan.exempted} 处 / 违规 0 处`
    )
  })

  it('真实树：JS window.open(_blank) 缺 noopener 且无豁免 必须 0 处', () => {
    const report = scanAll(sources).violations.map((v) => `${v.rel}:${v.line} features="${v.features}"`)
    expect(report, `缺 noopener 且未显式断开 opener 的 window.open：\n${report.join('\n')}`).toEqual([])
  })

  it('printTable.ts 走条件型豁免：必须真的显式断开 opener（防删掉也算合规）', () => {
    const rel = 'utils/printTable.ts'
    const hit = sources.find((s) => s.rel === rel)
    expect(hit, '扫描面必须包含 printTable.ts').toBeDefined()
    const r = scanWindowOpens(rel, hit!.src)
    expect(r.blankSites, `${rel} 必须有字面 _blank 站点`).toBeGreaterThanOrEqual(1)
    expect(r.exempted, `${rel} 必须命中 opener=null 豁免`).toBe(1)
    expect(r.violations, `${rel} 走了豁免后不得有违规`).toEqual([])
    // 豁免击穿：删掉 opener=null 那一行后，同一站点必须照常判违规（条件不成立豁免失效）。
    // 注意只匹配**代码行**（行首缩进 + printWindow）——注释里也引用了这行文字，
    // 若不加行首锚定会先改到注释，代码行仍在 ⇒ 豁免照样成立、测试恒真（本轮实测踩中）。
    const withoutClear = hit!.src.replace(/^(\s*)printWindow\.opener\s*=\s*null/m, '$1void 0')
    expect(withoutClear).not.toBe(hit!.src, '夹具必须真的改动了 opener=null 行（否则此测试恒真）')
    expect(hasExplicitOpenerClear(muteComments(withoutClear)), '夹具里代码行的 opener 断开必须真的没了').toBe(false)
    const punched = scanWindowOpens(rel, withoutClear)
    expect(punched.violations.length, '缺 opener=null 时豁免不得生效').toBe(1)
    expect(punched.exempted, '豁免不成立时不得计入命中').toBe(0)
  })

  it('合成双向 · 坏形状必须被抓且报行号', () => {
    const bad: Array<[string, string, number]> = [
      ['features 缺 noopener', "const w = window.open('', '_blank', 'width=1024')\n", 1],
      ['没有第三个参数', "const w = window.open(url, '_blank')\n", 1],
      ['双引号 _blank 同样进面', 'const w = window.open(url, "_blank", "width=1")\n', 1],
      [
        '豁免只对登记文件生效：未登记的 synthetic 即使写了 opener=null 也得报',
        "const w = window.open('', '_blank', 'width=1'); w.opener = null\n",
        1
      ]
    ]
    for (const [label, src, line] of bad) {
      const r = scanWindowOpens('synthetic/x.ts', src)
      expect(r.violations.length, `${label}：期望 1 处`).toBe(1)
      expect(r.violations[0].line, `${label}：行号`).toBe(line)
    }
  })

  it('合成双向 · 好形状不得误报', () => {
    const good = [
      "const w = window.open(url, '_blank', 'noopener,noreferrer')\n",
      "const w = window.open(url, '_blank', 'noopener,width=1')\n",
      "const w = window.open(url, '_self')\n",
      "// 注释里的旧写法：window.open(url, '_blank')\nconst x = 1\n"
    ]
    for (const src of good) {
      expect(scanWindowOpens('synthetic/y.ts', src).violations.length, src).toBe(0)
    }
    // 正控：好形状里必须有真的 _blank 站点，否则全 0 只是"没扫到"
    expect(scanWindowOpens('synthetic/y.ts', good[0]).blankSites).toBe(1)
  })

  it('刀口活性：非豁免文件的合成违规插入后命中数 +1', () => {
    const plant = "window.open('', '_blank', 'width=1')"
    // 豁免文件（printTable.ts）对整文件生效，插入的第二条违规也被豁免 ⇒ 不能混进本探针。
    // 它的刀口活性由上面"豁免击穿"专项测试单独证伪（删 opener=null 即报红）。
    const unexempted = sources.filter((s) => !OPENER_CLEAR_EXEMPTIONS.some((e) => e.rel === s.rel))
    let caught = 0
    for (const s of unexempted) {
      const base = scanWindowOpens(s.rel, s.src).violations.length
      const after = scanWindowOpens(s.rel, s.src + '\n' + plant).violations.length
      if (after === base + 1) caught++
    }
    expect(caught, '每条非豁免文件的合成违规都必须让命中数 +1').toBe(unexempted.length)
    expect(unexempted.length, '非豁免面体量探针').toBeGreaterThanOrEqual(500)
  })
})
