/**
 * 通用导出的筛选参数闭合守卫（b372）。
 *
 * 立的案（真机链路）：
 * `useCrudTable` 的 `handleExport` 默认只发 `queryParams`，而「创建时间」这类区间筛选
 * 在多数页面放在**独立 ref**（`dateRange`）里，只在 `listApi` 包装中用 `addDateRange`
 * 合并。于是角色 / 参数 / 字典三个页面出现了同一形状的缺陷：
 *
 *   屏幕上：按 2026-11-01 ~ 2026-11-02 筛选 → 列表 3 行
 *   点导出：请求体里没有日期 → 后端导出**全量** 200 行
 *
 * 用户拿到的文件与屏幕上那一屏对不上，且没有任何提示。`b372` 给组合子加了
 * `exportParams` 选项（缺省 = 当前 queryParams），三页各自接上。
 *
 * 判据（可证伪）：任何接入页只要**同时**配置了 `exportUrl` 与独立日期区间 `dateRange`，
 * 就必须提供 `exportParams`；缺一个 ⇒ 红。采集面由事实派生（扫全部 .vue），
 * 不是按文件名枚举；合成夹具双向自证（缺 exportParams 判红、有则放行）。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

function collectVue(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collectVue(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

export interface ExportWiringAudit {
  /** 该文件是否配置了通用导出 */
  hasExportUrl: boolean
  /** 该文件是否存在组合子感知不到的日期区间状态 */
  hasDateRange: boolean
  hasExportParams: boolean
  /** 违规原因；null = 合规 */
  problem: string | null
}

/**
 * 判一份页面源码的导出接线。导出供合成夹具复用（判据与全仓扫描同源）。
 */
export function auditExportWiring(code: string): ExportWiringAudit {
  // 只看"配置项"形态：`exportUrl: '…'`，注释里的说明文字不算接入
  const hasExportUrl = /^\s*exportUrl\s*:/m.test(code)
  const hasDateRange = /\bdateRange\b/.test(code)
  const hasExportParams = /^\s*exportParams\s*:/m.test(code)
  let problem: string | null = null
  if (hasExportUrl && hasDateRange && !hasExportParams) {
    problem = '页面有独立 dateRange 筛选并接入通用导出，但未配置 exportParams ⇒ 导出会忽略日期区间（导全量）'
  }
  return { hasExportUrl, hasDateRange, hasExportParams, problem }
}

describe('通用导出的筛选参数闭合守卫（b372）', () => {
  it('全仓：配置了 exportUrl 且带 dateRange 的页面必须接 exportParams', () => {
    // 采集面 = 全部业务视图（新增页面自动入册，不按目录枚举留缺口）
    const files = collectVue(path.join(SRC, 'views'))
    expect(files.length).toBeGreaterThan(50)
    const bad: string[] = []
    const wired: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      const audit = auditExportWiring(fs.readFileSync(f, 'utf8'))
      if (audit.problem) bad.push(`${rel}: ${audit.problem}`)
      if (audit.hasExportUrl && audit.hasDateRange && audit.hasExportParams) wired.push(rel)
    }
    expect(bad, `以下页面的导出会忽略日期筛选：\n${bad.join('\n')}`).toEqual([])
    // 登记面：今天真正同时满足三条的页面只有这三处；数量变化说明新增/删除了日期筛选，
    // 必须连同后端参数一起复核（防止"控件删了、导出参数还在发"这类反向漂移）。
    expect(wired.sort()).toEqual([
      'views/system/config/index.vue',
      'views/system/dict/index.vue',
      'views/system/role/index.vue'
    ])
  })

  it('判据双向自证：缺 exportParams 判红、接上后放行、无日期筛选不误报', () => {
    const listing = `
      const { handleExport } = useCrudTable({
        listApi: (p) => listX(addDateRange(p, dateRange.value)),
        exportUrl: '/x/export'
      })
    `
    expect(auditExportWiring(listing).problem).not.toBeNull()

    const fixed = listing.replace(
      "exportUrl: '/x/export'",
      "exportUrl: '/x/export',\n        exportParams: () => addDateRange({ ...queryParams.value }, dateRange.value)"
    )
    expect(auditExportWiring(fixed).problem).toBeNull()

    // 没有日期筛选的页面（岗位 / 定时任务 / WebHook）本就不需要 exportParams
    expect(auditExportWiring("useCrudTable({ listApi, exportUrl: '/system/post/export' })").problem).toBeNull()
    // 只读页没有导出入口，同样不适用
    expect(auditExportWiring('const dateRange = ref([])').problem).toBeNull()
  })
})
