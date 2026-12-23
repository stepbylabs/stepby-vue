/**
 * 通用导出的筛选参数闭合守卫（b372，b418 泛化）。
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
 * b418 泛化（同类横向检索的第四维「共享判据」）：
 * b372 的判据只认 `dateRange` 这个名字，而缺陷的**形状**是"搜索条件不在 queryParams 里"。
 * 监控 / WebHook 页的「事件类型」放在 `searchEventTypes` 这个独立 ref，只在 `handleQuery`
 * 里合并进 queryParams ⇒ 选完事件类型直接点导出，导出的仍是全量（同一形状、同一个后果，
 * 只是变量名不同）。所以采集面改为**从模板派生**：搜索表单（`:model="queryParams"` 的
 * `el-form`）内绑定的任何非 `queryParams.*` 状态都算"组合子看不见的筛选"。
 *
 * 判据（可证伪）：任何接入页只要**同时**配置了 `exportUrl` 与独立搜索状态，就必须提供
 * `exportParams`；缺一个 ⇒ 红。采集面由事实派生（扫全部 .vue），不是按文件名枚举；
 * 合成夹具双向自证（缺 exportParams 判红、有则放行、无独立状态不误报）。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

/**
 * 纯 UI 开关：绑定在搜索表单里但**不是查询条件**（不改写请求参数），不进判据。
 * 只登记确证属于此类的名字；新增项必须能说明"它不会进 GET/POST 参数"。
 */
const UI_ONLY_BINDINGS = new Set(['showSearch'])

function collectVue(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collectVue(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

/**
 * 提取搜索表单内**不属于 queryParams** 的 v-model 绑定名（去重排序）。
 *
 * 搜索表单判据：`<el-form ... :model="queryParams" ...>` —— 这是本仓列表页的统一形态
 * （`el-form-item` 的校验/重置都挂它）。取到它之后的第一个 `</el-form>` 为边界：
 * 列表页的搜索表单不嵌套 el-form，对话框表单在模板更后面，不会混入。
 */
export function searchFormBindings(code: string): string[] {
  const open = /<el-form\b[^>]*:model="queryParams"[^>]*>/m.exec(code)
  if (!open) return []
  const start = open.index + open[0].length
  const end = code.indexOf('</el-form>', start)
  if (end < 0) return []
  const body = code.slice(start, end)
  const found = new Set<string>()
  // 覆盖 `v-model="x"`、`v-model.trim="x"`、`v-model:page="x"` 三种形态
  for (const m of body.matchAll(/v-model(?::[\w-]+|(?:\.[\w-]+)*)="([^"]+)"/g)) {
    const expr = m[1].trim()
    // 只认裸标识符：`queryParams.x`（已同源）与表达式都不在此列
    if (!/^[A-Za-z_$][\w$]*$/.test(expr)) continue
    if (expr === 'queryParams') continue
    if (UI_ONLY_BINDINGS.has(expr)) continue
    found.add(expr)
  }
  return [...found].sort()
}

export interface ExportWiringAudit {
  /** 该文件是否配置了通用导出 */
  hasExportUrl: boolean
  /** 该文件是否存在组合子感知不到的搜索状态（搜索表单绑定 + 任意处 dateRange） */
  independentSearchState: string[]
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
  const independent = new Set(searchFormBindings(code))
  // 兼容 b372 的历史形态：`dateRange` 可能绑在搜索表单外（插槽/自定义控件）或只出现在
  // 脚本里，但组合子同样看不见它 ⇒ 保留文本判定，避免泛化后反而漏掉旧缺陷面。
  if (/\bdateRange\b/.test(code)) independent.add('dateRange')
  const independentSearchState = [...independent].sort()
  const hasExportParams = /^\s*exportParams\s*:/m.test(code)
  let problem: string | null = null
  if (hasExportUrl && independentSearchState.length > 0 && !hasExportParams) {
    problem = `页面有独立搜索状态 ${independentSearchState.join('/')} 且接入通用导出，但未配置 exportParams ⇒ 导出会忽略这些筛选（导全量）`
  }
  return { hasExportUrl, independentSearchState, hasExportParams, problem }
}

describe('通用导出的筛选参数闭合守卫（b372 / b418 泛化）', () => {
  it('全仓：配置了 exportUrl 且带独立搜索状态的页面必须接 exportParams', () => {
    // 采集面 = 全部业务视图（新增页面自动入册，不按目录枚举留缺口）
    const files = collectVue(path.join(SRC, 'views'))
    expect(files.length).toBeGreaterThan(50)
    const bad: string[] = []
    const wired: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      const audit = auditExportWiring(fs.readFileSync(f, 'utf8'))
      if (audit.problem) bad.push(`${rel}: ${audit.problem}`)
      if (audit.hasExportUrl && audit.independentSearchState.length > 0 && audit.hasExportParams) {
        wired.push(rel)
      }
    }
    expect(bad, `以下页面的导出会忽略独立筛选：\n${bad.join('\n')}`).toEqual([])
    // 登记面：今天真正同时满足"有导出 + 有独立搜索状态"的页面有这六处（b665 复核：
    // monitor/job 与 system/post 已完成 exportParams 接线，独立筛选为 dateRange）；
    // 数量变化说明新增/删除了独立筛选，必须连同后端参数一起复核
    // （防止"控件删了、导出参数还在发"这类反向漂移）。
    expect(wired.sort()).toEqual([
      'views/monitor/job/index.vue',
      'views/system/config/index.vue',
      'views/system/dict/index.vue',
      'views/system/post/index.vue',
      'views/system/role/index.vue',
      'views/system/webHook/index.vue'
    ])
  })

  it('判据双向自证：缺 exportParams 判红、接上后放行、无独立筛选不误报', () => {
    const listing = `
      <template>
        <el-form :model="queryParams" :inline="true">
          <el-form-item label="创建时间">
            <el-date-picker v-model="dateRange" type="daterange" />
          </el-form-item>
        </el-form>
      </template>
      <script setup lang="ts">
      const { handleExport } = useCrudTable({
        listApi: (p) => listX(addDateRange(p, dateRange.value)),
        exportUrl: '/x/export'
      })
      </script>
    `
    expect(auditExportWiring(listing).problem).not.toBeNull()

    const fixed = listing.replace(
      "exportUrl: '/x/export'",
      "exportUrl: '/x/export',\n        exportParams: () => addDateRange({ ...queryParams.value }, dateRange.value)"
    )
    expect(auditExportWiring(fixed).problem).toBeNull()

    // b418 新面：非 dateRange 的独立状态（WebHook 的 searchEventTypes）同样进判据
    const eventFilterPage = `
      <template>
        <el-form :model="queryParams" :inline="true">
          <el-select v-model="searchEventTypes" multiple />
        </el-form>
      </template>
      <script setup lang="ts">
      useCrudTable({
        listApi,
        exportUrl: '/monitor/webHook/export'
      })
      </script>
    `
    expect(auditExportWiring(eventFilterPage).problem).toContain('searchEventTypes')
    const eventFixed = eventFilterPage.replace(
      "exportUrl: '/monitor/webHook/export'",
      "exportUrl: '/monitor/webHook/export',\n      exportParams: () => ({ ...queryParams.value, eventTypes: searchEventTypes.value.join(',') })"
    )
    expect(auditExportWiring(eventFixed).problem).toBeNull()

    // 没有独立搜索状态的页面（岗位 / 定时任务 / 告警）本就不需要 exportParams
    expect(
      auditExportWiring(
        `useCrudTable({\n  listApi,\n  exportUrl: '/system/post/export'\n})\n<template><el-form :model="queryParams"><el-input v-model="queryParams.postName" /></el-form></template>`
      ).problem
    ).toBeNull()
    // 搜索表单里的纯 UI 开关不算筛选（不会进请求参数）
    expect(
      auditExportWiring(
        `<el-form :model="queryParams"><right-toolbar v-model:show-search="showSearch" /></el-form>\nuseCrudTable({\n  listApi,\n  exportUrl: '/x/export'\n})`
      ).problem
    ).toBeNull()
    // 只读页没有导出入口，同样不适用
    expect(auditExportWiring('const dateRange = ref([])').problem).toBeNull()
  })

  it('搜索表单绑定提取只看表单区间：对话框里的 v-model 不算搜索状态', () => {
    const code = `
      <el-form :model="queryParams">
        <el-input v-model="queryParams.name" />
      </el-form>
      <el-dialog><el-form :model="form"><el-input v-model="form.name" /></el-form></el-dialog>
    `
    expect(searchFormBindings(code)).toEqual([])
    // 反向正控：确实是搜索表单里的非 queryParams 绑定就会被取出来
    expect(searchFormBindings('<el-form :model="queryParams"><el-select v-model="tags" /></el-form>')).toEqual(['tags'])
  })
})
