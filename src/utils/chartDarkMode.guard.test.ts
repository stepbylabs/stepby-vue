/**
 * 静态守卫：命令式 ECharts 页面必须注入暗色配置（b215 第六族 / 主题维度）。
 *
 * ## 立案取证
 *
 * b211 修了命令式 option 的 i18n 冻结（locale 纳入重绘通道），但同一批页面里
 * JobStatsPanel 绕过 useChart 直接 `echarts.init`、ChartCard 解构 useChart 却漏 `withDark`：
 * `setOption({ legend:{textStyle 默认深灰}, xAxis/series })` 的文字在暗色背景下不可读，
 * 且切主题时无重绘触发 ⇒ 必须刷新页面才恢复。同仓 server/index、CacheOverview、首页、
 * reportBoard 都用 `withDark(chart, option)` 注入暗色配置，是同一渲染分支的已适配副本——
 * 本族是"修一处未修一类"的典型（i18nChartOption.guard 只校验 locale，不校验主题）。
 *
 * ## 判据（承诺面从真树派生，不硬编码名单）
 *
 * 扫描 src 下所有生产 `.vue`/`.ts`：同时含 ECharts 实例创建（`echarts.init(` 或
 * `getChart(`）与 `.setOption(` 的文件即承诺站点。每个站点必须含 `withDark` 或
 * `withDarkOption`（统一读 CSS 变量的单一源），否则切暗黑主题后文字保持默认深色 ⇒ 红。
 * DOM 事件处理里的 `setOptionValue(element, $event)` 不含实例创建，自然不在面内。
 *
 * 双向自检：合成"有实例+setOption 但无 withDark"必须被点名；合规样例不误报；
 * 站点消失（文件不再 setOption）响亮失败；逐站点差异法（把真实某个文件的 withDark 摘掉）必须红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = resolve(VUE_ROOT, 'src')

/** 递归收集生产源文件（排除测试/守卫自身与 node_modules） */
export function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, out)
    } else if (/\.(vue|ts|js)$/.test(name) && !/\.(test|spec)\./.test(name)) {
      out.push(full)
    }
  }
  return out
}

/** 去掉注释与字符串/模板内容，避免注释里的示例代码被当真代码证据 */
export function codeOnly(src: string): string {
  const out: string[] = []
  let quote: string | null = null
  let esc = false
  let lineComment = false
  let blockComment = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (lineComment) {
      if (c === '\n') {
        lineComment = false
        out.push(c)
      }
      continue
    }
    if (blockComment) {
      if (c === '*' && n === '/') {
        blockComment = false
        i++
      } else if (c === '\n') out.push(c)
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      out.push(' ')
      continue
    }
    if (c === '/' && n === '/') {
      lineComment = true
      i++
      continue
    }
    if (c === '/' && n === '*') {
      blockComment = true
      i++
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      out.push(' ')
      continue
    }
    out.push(c)
  }
  return out.join('')
}

const INSTANCE_RE = /echarts\.init\s*\(|getChart\s*\(/
const SET_OPTION_RE = /\.setOption\s*\(/
const DARK_ADAPT_RE = /\bwithDarkOption\s*\(|\bwithDark\s*\(/
// b219：切主题时暗色配置（withDark 在 setOption 那刻求值）必须重算。页面级站点须有
// isDark 依赖驱动重绘——或 watch([isDark,locale])、或 watchEffect 里 void isDark，
// 二者都是 b211/b215 已验证的有效通道。composable(.ts) 的重绘由宿主页面 watch 负责，
// 不在本判据面内（useAuditCharts.ts 自身无 isDark，宿主 audit-dashboard/index.vue 有）。
const REDRAW_RE = /settingsStore\??\.isDark|settingsStore['"]?\)?\s*,\s*['"]isDark['"]|isDark/

/** 纯判据：一个承诺站点是否缺暗色适配 / 主题重绘通道 */
export function auditChartDark(rel: string, code: string): string[] {
  const problems: string[] = []
  if (!INSTANCE_RE.test(code) || !SET_OPTION_RE.test(code)) {
    problems.push(`${rel}: 承诺站点消失（不再有实例创建+setOption，本轮不作数，需重新定性）`)
  }
  if (!DARK_ADAPT_RE.test(code)) {
    problems.push(`${rel}: 有命令式 ECharts setOption 但无 withDark/withDarkOption —— 暗黑主题下文字不可读`)
  }
  // b219：页面级（.vue）站点必须在自身含 isDark 重绘依赖；接了 withDark 但切主题不重绘
  // 是"半个修复"——withDark 只在 setOption 那刻求值，ECharts 不响应式，切主题配色卡旧值。
  // composable(.ts) 的重绘由宿主页面负责，不在此面内，避免 useAuditCharts.ts 误报。
  if (rel.endsWith('.vue') && DARK_ADAPT_RE.test(code) && !REDRAW_RE.test(code)) {
    problems.push(`${rel}: 有 withDark 但无 isDark 重绘通道 —— 切暗黑主题后图表配色卡在旧主题`)
  }
  return problems
}

describe('命令式 ECharts 页面暗黑主题适配守卫（b215 第六族）', () => {
  /** 从真树派生承诺面：有实例创建 + setOption 的生产文件 */
  function realSites(): string[] {
    return collectSourceFiles(SRC).filter((f) => {
      const code = codeOnly(readFileSync(f, 'utf8'))
      return INSTANCE_RE.test(code) && SET_OPTION_RE.test(code)
    })
  }

  it('① 采集面非空：真树确实有命令式 ECharts 页面（防止守卫空跑假绿）', () => {
    const sites = realSites()
    expect(sites.length, '真树应有命令式 ECharts 页面').toBeGreaterThanOrEqual(5)
    console.warn(
      `[chartDarkGuard] 承诺站点 ${sites.length} 个：${sites.map((f) => f.replace(SRC + '\\', '')).join(', ')}`
    )
  })

  it('② 真实树：每个站点都注入了暗色配置（0 违规）', () => {
    const violations = realSites().flatMap((f) => auditChartDark(f, codeOnly(readFileSync(f, 'utf8'))))
    expect(violations, `图表暗黑主题适配违规：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 合成双向：漏 withDark / 漏 isDark 重绘各自点名，合规不误报，站点消失响亮失败', () => {
    const bad = auditChartDark('bad.vue', codeOnly('const c = echarts.init(el)\nc.setOption({ legend: { data: [] } })'))
    expect(bad.some((p) => p.includes('暗黑主题下文字不可读'))).toBe(true)
    const good = auditChartDark(
      'good.vue',
      codeOnly(
        'const c = getChart(el)\nc.setOption(withDarkOption(option))\nwatch([() => settingsStore.isDark], render)'
      )
    )
    expect(good).toEqual([])
    const gone = auditChartDark('gone.vue', codeOnly('const x = 1'))
    expect(gone.some((p) => p.includes('承诺站点消失'))).toBe(true)
    // b219 半接线：有 withDark 但无 isDark 重绘 ⇒ 页面站点必须被点名
    const half = auditChartDark('half.vue', codeOnly('const c = getChart(el)\nc.setOption(withDarkOption(option))'))
    expect(half.some((p) => p.includes('无 isDark 重绘通道'))).toBe(true)
    // composable(.ts) 的重绘由宿主负责，不得因自身无 isDark 误报
    const composable = auditChartDark(
      'useX.ts',
      codeOnly('export function useX(){ const c = getChart(el); c.setOption(withDark(c, option)) }')
    )
    expect(composable).toEqual([])
    // DOM 事件处理里的 setOptionValue 不含实例创建，不得进面
    const domEvent = codeOnly('function setOptionValue(i,v){}\n<input @input="setOptionValue(i,$event)" />')
    expect(INSTANCE_RE.test(domEvent) && SET_OPTION_RE.test(domEvent)).toBe(false)
  })

  it('④ 逐站点差异法：摘掉任一真实站点的 withDark 必须被抓（防判据只对合成夹具活）', () => {
    const sites = realSites()
    expect(sites.length).toBeGreaterThan(0)
    for (const f of sites) {
      const code = codeOnly(readFileSync(f, 'utf8'))
      const stripped = code.replace(/\bwithDarkOption\s*\(/g, 'BRIDGE(').replace(/\bwithDark\s*\(/g, 'BRIDGE(')
      expect(
        auditChartDark(f, stripped).some((p) => p.includes('暗黑主题下文字不可读')),
        `${f}: 摘掉 withDark 后必须被抓`
      ).toBe(true)
    }
  })

  it('④b b219 逐站点差异：摘掉页面站点的 isDark 重绘依赖必须被抓', () => {
    // 只从"页面站点且当前合规"的文件做变异：把 settingsStore.isDark 替换掉后必须点名。
    // 若某站点用其它 isDark 形态（watchEffect 的 isDark 变量），用通用 isDark 抹除兜底。
    const pages = realSites().filter((f) => f.endsWith('.vue'))
    expect(pages.length).toBeGreaterThan(0)
    let mutated = 0
    for (const f of pages) {
      const code = codeOnly(readFileSync(f, 'utf8'))
      if (!REDRAW_RE.test(code)) continue // 非自身驱动站点（由宿主负责），跳过
      const stripped = code.replace(/isDark/g, 'THEME_FLAG')
      expect(
        auditChartDark(f, stripped).some((p) => p.includes('无 isDark 重绘通道')),
        `${f}: 摘掉 isDark 后必须被抓`
      ).toBe(true)
      mutated++
    }
    expect(mutated, '至少要有一个页面站点被成功变异（防判据空跑）').toBeGreaterThan(0)
  })

  it('⑤ 承诺面稳定性：已知两处修复站点必须仍在面内（防改动把站点洗出采集面）', () => {
    const sites = realSites().map((f) => f.replace(/\\/g, '/'))
    expect(sites.some((f) => f.endsWith('/views/monitor/job/JobStatsPanel.vue'))).toBe(true)
    expect(sites.some((f) => f.endsWith('/views/report/components/ChartCard.vue'))).toBe(true)
  })
})
