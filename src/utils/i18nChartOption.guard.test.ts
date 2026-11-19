/**
 * 静态守卫：命令式 ECharts option 内的 t() 必须随 locale 重绘（i18n 冻结第五族，b211）。
 *
 * ## 立案取证
 *
 * b206(message:t)/b208(label:t)/b209(裸 t: + 工厂实参)/b210(createXxx((key)=>t(key))) 四族
 * 都是"setup 期立即求值成字符串快照"。本族是**命令式渲染期快照**：render 函数内
 * `chart.setOption({ legend:{data:[t('x')]}, series:[{name:t('y')}] })`，t() 在 setOption
 * 那一刻求值写进 ECharts option（非 Vue 响应式）。切语言只改 locale，重绘只由
 * `watch(isDark)` / `watchEffect(stats)` / 取数触发，无一依赖 locale ⇒ 图例、系列名、
 * 空数据占位永久停在旧语言（同屏已英文化的标题/表格形成中英混杂）。
 *
 * 修复：把 locale 纳入各文件已有的重绘通道——`watch([isDark, locale], render)` /
 * `watch(locale, render)` / `watchEffect` 内显式读 `locale.value`；共享组合子
 * `useEchartsWidget` 一次覆盖 3 个 widget 调用方。
 *
 * ## 判据（承诺面，因拆分文件无法纯派生）
 *
 * render 构造 t() 的文件与持有 locale watch 的文件可能不同（useAuditCharts.ts 的 6 个
 * setOption 由 audit-dashboard/index.vue 的 watch 重绘）。故用承诺面登记每个受害单元的
 * 两处：optionWithT（t() 进 setOption 的文件）+ redrawSite（locale 重绘所在文件）。
 * 每条同时判：① optionWithT 的生产码确有 setOption + t('；② redrawSite 生产码确有 locale
 * 驱动重绘。任一缺失即红——防"只改一边"和"改回去"。
 *
 * 双向自检含：坏形状（去掉 locale / 去掉 t()）必须点名，好形状不误报，站点消失响亮失败，
 * 逐站点差异法活性（把 locale 从真实源码摘掉必须被抓）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

interface ChartI18nSite {
  /** t() 写进 setOption 的文件（option 构造体所在） */
  optionWithT: string
  /** 持有 locale 驱动重绘的文件（可能与上面不同：render 在 .ts、watch 在 .vue） */
  redrawSite: string
  why: string
}

/** b211 承诺面：7 个受害单元（6 独立 + 1 共享组合子覆盖 3 widget） */
const CHART_I18N_SITES: ChartI18nSite[] = [
  {
    optionWithT: 'src/views/index.vue',
    redrawSite: 'src/views/index.vue',
    why: '首页登录统计折线图 legend/series.name'
  },
  {
    optionWithT: 'src/views/monitor/audit-dashboard/useAuditCharts.ts',
    redrawSite: 'src/views/monitor/audit-dashboard/index.vue',
    why: '审计大屏 6 张图的 legend/name/空数据占位（render 在 .ts，watch 在 .vue）'
  },
  {
    optionWithT: 'src/views/monitor/cache/CacheOverview.vue',
    redrawSite: 'src/views/monitor/cache/CacheOverview.vue',
    why: '缓存命令/峰值饼图 series.name'
  },
  {
    optionWithT: 'src/views/monitor/server/index.vue',
    redrawSite: 'src/views/monitor/server/index.vue',
    why: '服务器 CPU/内存曲线 legend/series.name'
  },
  {
    optionWithT: 'src/views/monitor/job/JobStatsPanel.vue',
    redrawSite: 'src/views/monitor/job/JobStatsPanel.vue',
    why: '任务统计柱线图 legend/series.name（watchEffect 需显式读 locale.value）'
  },
  {
    optionWithT: 'src/views/monitor/frontendError/index.vue',
    redrawSite: 'src/views/monitor/frontendError/index.vue',
    why: '前端错误日趋势 series.name（原无重绘 watch，新增 watch(locale)）'
  },
  {
    optionWithT: 'src/composables/useEchartsWidget.ts',
    redrawSite: 'src/composables/useEchartsWidget.ts',
    why: '共享图表组合子 buildOption 由调用方 t() 构造；覆盖 3 个 dashboard widget'
  }
]

/** 取生产码语句：剔除注释与字符串，避免注释里的示例/字符串文案被当真代码 */
function statements(rel: string): string {
  const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
  // 去块注释与行注释（简单状态机，字符串内注释符不当注释）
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
      out.push(c)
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
      out.push(c)
      continue
    }
    out.push(c)
  }
  return out.join('')
}

/** locale 驱动重绘的三种合法形状：watch([...locale...]) / watch(locale, ...) / watchEffect 内 void locale(.?)value
 *  `locale?.value` 是合法健壮写法（测试桩只提供 t 时不得抛错），与 `locale.value` 等价收集依赖。 */
const LOCALE_REDRAW = /watch\s*\(\s*\[[^\]]*\blocale\b[^\]]*\]|watch\s*\(\s*locale\b|void\s+locale\??\.value/

/** 纯函数：判一个承诺站点（真实树与合成夹具共用） */
export function auditChartI18n(site: ChartI18nSite, read: (rel: string) => string): string[] {
  const out: string[] = []
  const option = read(site.optionWithT)
  if (!/\.setOption\s*\(/.test(option)) {
    out.push(`${site.optionWithT}: 找不到 setOption（承诺站点消失或被改名，本轮不作数）`)
  }
  if (!/\bt\s*\(\s*['"]/.test(option)) {
    out.push(`${site.optionWithT}: option 构造体不再含 t()（承诺站点的冻结输入消失，需重新定性）`)
  }
  const redraw = read(site.redrawSite)
  if (!LOCALE_REDRAW.test(redraw)) {
    out.push(`${site.redrawSite}: 无 locale 驱动重绘（切语言后 ${site.why} 停在旧语言）`)
  }
  return out
}

describe('命令式图表 option 的 i18n 冻结守卫（b211 第五族）', () => {
  const realRead = (rel: string) => statements(rel)

  it('① 承诺面：7 个受害单元的文件必须存在', () => {
    expect(CHART_I18N_SITES.length).toBeGreaterThanOrEqual(7)
    for (const site of CHART_I18N_SITES) {
      expect(existsSync(resolve(VUE_ROOT, site.optionWithT)), `${site.optionWithT} 必须存在`).toBe(true)
      expect(existsSync(resolve(VUE_ROOT, site.redrawSite)), `${site.redrawSite} 必须存在`).toBe(true)
    }
    console.warn(`[i18nChartOptionGuard] 承诺站点 ${CHART_I18N_SITES.length} 个`)
  })

  it('② 真实树：每个站点都有 setOption+t() 与 locale 重绘（0 违规）', () => {
    const violations = CHART_I18N_SITES.flatMap((s) => auditChartI18n(s, realRead))
    expect(violations, `图表 i18n 冻结违规：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 合成双向：去 locale / 去 t() / 站点消失必须点名，合规不误报', () => {
    const good =
      (o: string, r: string): ((rel: string) => string) =>
      (rel) =>
        rel === 'opt.vue' ? o : rel === 'redraw.vue' ? r : ''
    const site: ChartI18nSite = { optionWithT: 'opt.vue', redrawSite: 'redraw.vue', why: 'test' }
    const okOpt = "chart.setOption({ legend: { data: [t('success')] } }, true)"
    const okRedraw = 'watch([() => store.isDark, locale], async () => render())'
    // 合规三种 locale 形状
    expect(auditChartI18n(site, good(okOpt, okRedraw))).toEqual([])
    expect(auditChartI18n(site, good(okOpt, 'watch(locale, () => render())'))).toEqual([])
    expect(auditChartI18n(site, good(okOpt, 'watchEffect(() => { void locale.value; render() })'))).toEqual([])
    // 坏①：无 locale 重绘
    expect(auditChartI18n(site, good(okOpt, 'watch(() => store.isDark, () => render())')).join()).toContain(
      '无 locale 驱动重绘'
    )
    // 坏②：option 无 t()（承诺输入消失）
    expect(auditChartI18n(site, good('chart.setOption({ legend: { data: [] } }, true)', okRedraw)).join()).toContain(
      '不再含 t()'
    )
    // 坏③：站点消失
    expect(auditChartI18n(site, good('const x = 1', okRedraw)).join()).toContain('找不到 setOption')
  })

  it('④ 差异法活性：逐站点把真实源码的 locale 摘掉必须被抓（判据不得恒绿）', () => {
    const missed: string[] = []
    for (const site of CHART_I18N_SITES) {
      const orig = statements(site.redrawSite)
      // 把 locale 重绘形状改坏（去 locale 词），必须判红
      const broken = orig
        .replace(
          /watch\s*\(\s*\[\s*\(\)\s*=>\s*settingsStore\.isDark\s*,\s*locale\s*\]/,
          'watch(() => settingsStore.isDark'
        )
        .replace(/watch\s*\(\s*locale\b/, 'watch(noopLocale')
        .replace(/void\s+locale\??\.value/g, 'void noopLocale')
      const probe = (rel: string) => {
        // redrawSite 优先：同一文件时 locale 重绘变异必须生效（否则先返回未变异的 option 视图）
        if (rel === site.redrawSite) return broken
        if (rel === site.optionWithT) return statements(site.optionWithT)
        return ''
      }
      if (!auditChartI18n(site, probe).some((m) => m.includes('无 locale 驱动重绘'))) {
        missed.push(`${site.redrawSite}: 摘掉 locale 未被抓`)
      }
    }
    expect(missed, `差异法活性失败：\n${missed.join('\n')}`).toEqual([])
  })
})
