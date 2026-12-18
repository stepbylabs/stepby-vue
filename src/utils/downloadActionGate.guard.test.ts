/**
 * 静态守卫：文件/备份/归档/代码生成/模板下载按钮必须有同步重入闸（b608）。
 *
 * 立的案：exportReentry.guard.test 只登记了 11 处 xlsx 导出 handler，直接走下载通道的
 * 5 个动作此前漏在采集面之外——`tool/gen` 生成代码 ZIP、备份行下载、文件行下载、
 * 操作日志归档下载、Excel 模板下载均只有 UI 态甚至没有 UI 态，同拍双击会重复打包/
 * 重复传输、重复落盘并叠两次提示；代码生成在服务端还可能触发重复的 20 表模板渲染。
 *
 * 判据：
 * 1. 每条承诺站点在模板中确有 `:loading` 绑定与 `@click` 接线；
 * 2. 源码确有下载/打包调用（删掉调用不能靠静态代码蒙过）；
 * 3. ref 闸形态要求 `if (GATE.value) return` 位于 `GATE.value = true` 之前；
 *    row 闸形态要求处理器调用 `useRowActionGuard` 产出的 `guard*`（其内部同步 Set
 *    占位已在 useRowActionGuard.test 有行为锁），且 `runningIds` 别名与模板 loading 同源。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')

interface DownloadSite {
  file: string
  fn: string
  kind: 'ref' | 'row'
  gate: string
  guardFn?: string
  loading: RegExp
  download: RegExp
  why: string
}

const SITES: DownloadSite[] = [
  {
    file: 'views/system/backup/index.vue',
    fn: 'handleDownload',
    kind: 'row',
    gate: 'downloadingIds',
    guardFn: 'guardDownload',
    loading: /:loading="downloadingIds\.includes\(scope\.row\.backupId\)"/,
    download: /\bdownloadBackup\s*\(/,
    why: '备份文件行下载走 useRowActionGuard 行级闸，按 backupId 防同拍双击重复流式下载'
  },
  {
    file: 'views/system/file/index.vue',
    fn: 'handleDownload',
    kind: 'row',
    gate: 'downloadingNames',
    guardFn: 'guardDownload',
    loading: /:loading="downloadingNames\.includes\(row\.fileName\)"/,
    download: /\bdownload\.name\s*\(/,
    why: '文件行下载按 fileName 走 useRowActionGuard 行级闸，避免双击两次 /common/download 代理请求'
  },
  {
    file: 'views/monitor/operlog/index.vue',
    fn: 'downloadArchive',
    kind: 'row',
    gate: 'archiveDownloadingIds',
    guardFn: 'guardArchiveDownload',
    loading: /:loading="archiveDownloadingIds\.includes\(row\.anchorId\)"/,
    download: /\bdownloadArchiveFile\s*\(/,
    why: '归档 JSONL 下载按 anchorId 走 useRowActionGuard 行级闸，避免重复拉取 512MB 级归档卷'
  },
  {
    file: 'views/tool/gen/index.vue',
    fn: 'handleGenTable',
    kind: 'ref',
    gate: 'genLoading',
    loading: /:loading="genLoading"/,
    download: /\bdownloadPlugin\s*\.zip\s*\(/,
    why: '代码生成 ZIP 单飞闸 genLoading，批量与单表按钮共享，防止 20 表模板渲染并发生成两次'
  },
  {
    file: 'components/ExcelImportDialog/index.vue',
    fn: 'handleDownloadTemplate',
    kind: 'ref',
    gate: 'templateDownloading',
    loading: /:loading="templateDownloading"/,
    download: /\bdownload\s*\(\s*props\.templateAction/,
    why: '导入模板下载同步闸 templateDownloading，双击只发一次模板请求'
  }
]

function fnBody(src: string, name: string): string | null {
  const m = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)[^{]*\\{`).exec(src)
  if (!m) return null
  const i = m.index + m[0].length - 1
  let depth = 0
  let quote: string | null = null
  let esc = false
  let lc = false
  let bc = false
  for (let j = i; j < src.length; j++) {
    const c = src[j]
    const n = src[j + 1]
    if (lc) {
      if (c === '\n') lc = false
      continue
    }
    if (bc) {
      if (c === '*' && n === '/') {
        bc = false
        j++
      }
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && n === '/') {
      lc = true
      j++
      continue
    }
    if (c === '/' && n === '*') {
      bc = true
      j++
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return src.slice(i, j + 1)
    }
  }
  return null
}

function executable(src: string): string {
  let out = ''
  let quote: string | null = null
  let esc = false
  let lc = false
  let bc = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (lc) {
      if (c === '\n') {
        lc = false
        out += c
      }
      continue
    }
    if (bc) {
      if (c === '*' && n === '/') {
        bc = false
        i++
      } else if (c === '\n') out += c
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && n === '/') {
      lc = true
      i++
      continue
    }
    if (c === '/' && n === '*') {
      bc = true
      i++
      continue
    }
    out += c
  }
  return out
}

function read(rel: string): string {
  return readFileSync(resolve(SRC, rel), 'utf8')
}

export function auditDownloadAction(src: string, site: DownloadSite): string[] {
  const out: string[] = []
  const template = src.slice(0, src.indexOf('<script'))
  if (!new RegExp(`@click\\s*=\\s*"${site.fn}\\b`).test(template)) {
    out.push(`${site.file}: 模板缺少 ${site.fn} 的 @click 接线（承诺站点坏）`)
  }
  if (!site.loading.test(template)) {
    out.push(`${site.file}: 模板缺少对应 :loading 绑定（${site.gate}）`)
  }
  const body = fnBody(src, site.fn)
  if (!body) {
    out.push(`${site.file}::${site.fn}: 函数体找不到（承诺站点坏）`)
    return out
  }
  if (!site.download.test(body)) {
    out.push(`${site.file}::${site.fn}: 下载/打包调用消失（承诺站点坏）`)
  }
  const code = executable(body)
  if (site.kind === 'ref') {
    const claimAt = code.indexOf(`${site.gate}.value = true`)
    if (claimAt < 0) {
      out.push(`${site.file}::${site.fn}: 未找到 ${site.gate}.value = true 占闸点`)
      return out
    }
    const before = code.slice(0, claimAt)
    const early = new RegExp(`if\\s*\\(\\s*${site.gate}\\.value\\s*\\)\\s*return`).exec(before)
    const syncEarly = early !== null && !/\bawait\b/.test(before.slice(0, early.index))
    if (!syncEarly) {
      out.push(`${site.file}::${site.fn}: 缺同步早退闸 if (${site.gate}.value) return（b608）`)
    }
    return out
  }
  const guardFn = site.guardFn ?? ''
  const callRe = new RegExp(`(?:^|[^\\w])${guardFn}\\s*\\(`)
  if (!callRe.test(code)) {
    out.push(`${site.file}::${site.fn}: 未调用行级闸 ${guardFn}(（b608）`)
  }
  if (!src.includes('useRowActionGuard')) {
    out.push(`${site.file}: 未接入 useRowActionGuard（行级闸承诺坏）`)
  }
  const aliasRe = new RegExp(`runningIds:\\s*${site.gate}\\b`)
  if (!aliasRe.test(src)) {
    out.push(`${site.file}: 行级闸 runningIds 未与模板 loading 使用的 ${site.gate} 同源`)
  }
  return out
}

describe('下载/打包/生成动作同步重入闸（b608 承诺面）', () => {
  it('① 合成双向：ref 早退闸与行级闸各自放行，缺闸/晚闸/无 loading 精确报红', () => {
    const refSite: DownloadSite = {
      file: 'x.vue',
      fn: 'handleGenTable',
      kind: 'ref',
      gate: 'genLoading',
      loading: /:loading="genLoading"/,
      download: /\bdownloadPlugin\.zip\s*\(/,
      why: ''
    }
    const refSrc = (guard: string) =>
      `<template><el-button :loading="genLoading" @click="handleGenTable">生成</el-button></template>\n` +
      `<script setup>\nconst genLoading = ref(false)\nfunction handleGenTable() {\n${guard}\nvoid downloadPlugin.zip(gen(), 'x.zip')\n}\n</script>`
    expect(auditDownloadAction(refSrc('if (genLoading.value) return; genLoading.value = true'), refSite)).toEqual([])
    expect(auditDownloadAction(refSrc('genLoading.value = true'), refSite).length).toBeGreaterThan(0)
    expect(
      auditDownloadAction(refSrc('await pre(); if (genLoading.value) return; genLoading.value = true'), refSite).length
    ).toBeGreaterThan(0)
    expect(
      auditDownloadAction(
        refSrc('if (genLoading.value) return; genLoading.value = true').replace(':loading="genLoading"', ''),
        refSite
      ).length
    ).toBeGreaterThan(0)

    const rowSite: DownloadSite = {
      file: 'y.vue',
      fn: 'handleDownload',
      kind: 'row',
      gate: 'downloadingIds',
      guardFn: 'guardDownload',
      loading: /:loading="downloadingIds\.includes\(scope\.row\.backupId\)"/,
      download: /\bdownloadBackup\s*\(/,
      why: ''
    }
    const rowSrc = (call: string) =>
      `<template><el-button :loading="downloadingIds.includes(scope.row.backupId)" @click="handleDownload(scope.row)">下载</el-button></template>\n` +
      `<script setup>\nconst { runningIds: downloadingIds, guarded: guardDownload } = useRowActionGuard()\nfunction handleDownload(row) {\n${call}\n}\n</script>`
    expect(
      auditDownloadAction(
        rowSrc('void guardDownload(row.id, async () => true, async () => { await downloadBackup(row.id) })'),
        rowSite
      )
    ).toEqual([])
    expect(
      auditDownloadAction(rowSrc('downloadBackup(row.id)'), rowSite).length,
      '绕过行级闸直调下载必须报红'
    ).toBeGreaterThan(0)
  })

  it('② 真实树：5 处下载/打包/生成承诺站点全部有同步闸与 loading', () => {
    const problems = SITES.flatMap((s) => auditDownloadAction(read(s.file), s))
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('③ 采集面体量：承诺面覆盖 5 处下载动作（删站点必须显式改守卫）', () => {
    expect(SITES.length).toBe(5)
  })

  it('④ 差异法活性：逐处摘掉同步闸必须精确报红', () => {
    for (const site of SITES) {
      const src = read(site.file)
      const body = fnBody(src, site.fn)
      expect(body, `${site.file}::${site.fn} 函数体应可读`).not.toBeNull()
      const mutated =
        site.kind === 'ref'
          ? body!.replace(new RegExp(`if\\s*\\(\\s*${site.gate}\\.value\\s*\\)\\s*return`), '')
          : body!.replace(new RegExp(`\\b${site.guardFn}\\s*\\(`), 'unGuardedDownload(')
      expect(mutated, `${site.file}: 变异未生效`).not.toBe(body)
      const brokenSrc = src.replace(body!, mutated)
      expect(auditDownloadAction(brokenSrc, site).length, `${site.file}::${site.fn} 摘闸后应精确报红`).toBeGreaterThan(
        0
      )
    }
  })
})
