/**
 * 静态守卫：`window.open(..., '_blank', features)` 的 features 必须含 `noopener`（b204 P2-2）。
 *
 * ## 立的案
 *
 * 模板侧的 `target="_blank"` 由 `blankNoopener.guard.test.ts` 守着，但 JS 侧的
 * `window.open(url, '_blank', features)` 不在它的采集面（它只扫 SFC 模板标签）。
 * 实测全仓 10 处 `window.open(_blank)`：9 处 features 都写了 `noopener,noreferrer`，
 * 唯 `utils/printTable.ts` 写的是 `'width=1024,height=768'`——一致性缺口。
 * about:blank + 本站 document.write 的 tabnabbing 风险虽低，但 opener 反向引用是真实存在的，
 * 且与全仓口径一致是最好的防御（未来有人把 URL 换成外部地址时不用再补一次）。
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
}

/** 纯判据：一份源码 → JS window.open(_blank) 缺 noopener 的站点（真实树与合成夹具共用） */
export function scanWindowOpens(rel: string, src: string): WindowOpenScan {
  const out: WindowOpenScan = { violations: [], blankSites: 0, boundTargets: 0 }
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
        out.violations.push({ rel, line: lineNumberAt(code, m.index), features })
      }
    } else if (target && !/^(['"])/.test(target)) {
      // 绑定型 target（变量/表达式）——看不出值，只计数不判定
      out.boundTargets++
    }
  }
  return out
}

function scanAll(files: Array<{ rel: string; src: string }>): WindowOpenScan {
  const acc: WindowOpenScan = { violations: [], blankSites: 0, boundTargets: 0 }
  for (const f of files) {
    const r = scanWindowOpens(f.rel, f.src)
    acc.violations.push(...r.violations)
    acc.blankSites += r.blankSites
    acc.boundTargets += r.boundTargets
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
    console.warn(`[windowOpenNoopener] 扫描面 ${sources.length} 文件 / _blank ${scan.blankSites} 处 / 违规 0 处`)
  })

  it('真实树：JS window.open(_blank) 缺 noopener 必须 0 处', () => {
    const report = scanAll(sources).violations.map((v) => `${v.rel}:${v.line} features="${v.features}"`)
    expect(report, `缺 noopener 的 window.open：\n${report.join('\n')}`).toEqual([])
  })

  it('已修的 printTable.ts 必须真的带 noopener（防删掉也算合规）', () => {
    const rel = 'utils/printTable.ts'
    const hit = sources.find((s) => s.rel === rel)
    expect(hit, '扫描面必须包含 printTable.ts').toBeDefined()
    const r = scanWindowOpens(rel, hit!.src)
    expect(r.blankSites, `${rel} 必须有字面 _blank 站点`).toBeGreaterThanOrEqual(1)
    expect(r.violations, `${rel} 的 _blank 必须带 noopener`).toEqual([])
  })

  it('合成双向 · 坏形状必须被抓且报行号', () => {
    const bad: Array<[string, string, number]> = [
      ['features 缺 noopener', "const w = window.open('', '_blank', 'width=1024')\n", 1],
      ['没有第三个参数', "const w = window.open(url, '_blank')\n", 1],
      ['双引号 _blank 同样进面', 'const w = window.open(url, "_blank", "width=1")\n', 1]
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

  it('刀口活性：合成违规插入后命中数 +1', () => {
    const plant = "window.open('', '_blank', 'width=1')"
    let caught = 0
    for (const s of sources) {
      const base = scanWindowOpens(s.rel, s.src).violations.length
      const after = scanWindowOpens(s.rel, s.src + '\n' + plant).violations.length
      if (after === base + 1) caught++
    }
    expect(caught, '每条合成违规都必须让命中数 +1').toBe(sources.length)
  })
})
