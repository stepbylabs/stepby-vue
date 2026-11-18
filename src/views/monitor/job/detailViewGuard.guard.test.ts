/**
 * 静态守卫（b197）：monitor/job 的「任务详情」入口 handleView 必须接 detailGuard 判票，
 * 并对空载荷做校验后才打开详情框。
 *
 * 立的案：handleView 是全流程唯一未接 detailGuard 的详情取数入口——慢网下先点 A 行名称、
 * 再点 B 行名称，A 的迟到响应把 form 写成 A 并以详情框展示 A（用户最后点的是 B）。
 * 同时 handleView 与 handleUpdate/handleAdd 共用 form/openView；A 的迟到响应还会污染表单。
 * 另：getJob 200 + data:null 时若直接 form.value = null + openView=true，job-detail 的
 * jobForm 直接用 props.row 渲染 jobId 等字段，会抛 TypeError 被 ErrorBoundary 接管成整页兜底。
 *
 * 为什么用静态形状锁：这条缺陷的本质是「一处接线缺失 / 一处校验缺失」。挂载测试要 mock
 * useCrudTable + 十余个 job API/router 依赖才能走到 handleView，脆弱且与行为无关；形状锁
 * 直接取 handleView 函数体，钉住「invalidate + begin + isCurrent 判票 + data 非空校验」，
 * 删掉任一条即精确变红，与仓内 latestRequest.guard.test.ts 同族（判接线而非具体实现）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const SOURCE = resolve(HERE, 'index.vue')

/** 取 `function handleView(...) { ... }` 的完整函数体（大括号平衡） */
function handleViewBody(src: string): string {
  const marker = 'function handleView('
  const from = src.indexOf(marker)
  if (from === -1) return ''
  const open = src.indexOf('{', from)
  let depth = 0
  let inStr: string | null = null
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (ch === inStr && src[i - 1] !== '\\') inStr = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return ''
}

describe('monitor/job 任务详情竞态守卫（b197）', () => {
  const src = readFileSync(SOURCE, 'utf8')
  const body = handleViewBody(src)

  it('handleView 函数体可定位（否则下面的断言全不作数）', () => {
    expect(body).toMatch(/function handleView|detailGuard/)
    expect(body.length).toBeGreaterThan(40)
  })

  it('取数前必须 invalidate 在飞请求并 begin 新票据', () => {
    expect(body).toMatch(/detailGuard\.invalidate\(\)/)
    expect(body).toMatch(/const ticket = detailGuard\.begin\(\)/)
  })

  it('落地前必须 isCurrent 判票（旧响应不得改写 form/打开详情）', () => {
    expect(body).toMatch(/if \(!detailGuard\.isCurrent\(ticket\)\) return/)
  })

  it('空载荷（data:null / 非对象）不得打开详情（否则模板渲染 null 抛错）', () => {
    expect(body).toMatch(/if \(!data \|\| typeof data !== 'object'\) return/)
  })

  it('正控：把判票改坏必须被本锁抓到（合成反证，不依赖真实树）', () => {
    const broken = body.replace('detailGuard.isCurrent(ticket)', 'detailGuard.isCurrentX(ticket)')
    expect(broken).not.toMatch(/if \(!detailGuard\.isCurrent\(ticket\)\) return/)
  })
})
