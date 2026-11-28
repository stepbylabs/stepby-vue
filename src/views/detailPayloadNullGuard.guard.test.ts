/**
 * 详情/列表载荷的运行时判空守卫（b372）。
 *
 * 立的案（四处同形，均已真机链路确认可触发）：
 * 后端「详情」端点在记录被并发删除时返回 **HTTP 200 + `data: null`**（不是 404），
 * 而三处手写页与一处缓存面板把它直接写进表单：
 *
 *   `form.value = response.data!`          // 定时任务 / 字典数据 / 菜单
 *   `cacheForm.value = response.data!`     // 缓存键值
 *
 * TS 的 `!` 只是**编译期**断言，运行时不做任何检查 ⇒ `form.value = null`。
 * 随后：模板 `v-if="form.jobId"` 一读就抛 TypeError，整页被 ErrorBoundary 接管；
 * 角色页更隐蔽——下一行 `form.value.roleSort` 抛错被 catch 吞掉，form 留成 null，
 * 之后任意一次 `reset()`（`Object.assign(form.value, …)`）在点击处理器里直接崩。
 *
 * 判据两条（都可证伪）：
 *   A. `src/views/**` + `src/components/**` 禁止 `data!` 非空断言（运行时没有任何保证）；
 *   B. 详情表单（`form` / `cacheForm` …）不得把 `.data` **直接**赋给 `.value`——
 *      必须先落局部量并判空/兜底（`const data = response.data; if (!data) return`）。
 *
 * 采集面由事实派生（扫全部 .vue），合成夹具双向自证。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

/** 详情表单 ref 名（新增页面沿用这些名字即自动纳入采集面） */
const DETAIL_FORM_REFS = [
  'form',
  'cacheForm',
  'menuForm',
  'jobForm',
  'roleForm',
  'deptForm',
  'postForm',
  'dictForm',
  'configForm',
  'alertForm',
  'webHookForm',
  'channelForm'
] as const

function collectVue(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collectVue(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

/** 非空断言：`response.data!` / `res.data!` / `payload.data!.rows`（不含 `data !== x` 这类比较） */
const NON_NULL_ASSERT = /\b[\w$]+\.data!(?=[\s.;,)\]}])/

/** 详情表单直赋 `.data`（RHS 以 `.data` 结尾或 `.data` 后直接成员访问） */
export function auditDetailPayload(code: string): string[] {
  const out: string[] = []
  const refs = DETAIL_FORM_REFS.join('|')
  const directAssign = new RegExp(
    `^\\s*(?:${refs})\\.value\\s*=\\s*[\\w$]+(?:\\??\\.[\\w$]+)*\\.data\\b(?!\\s*\\?\\?)`,
    'm'
  )
  const lines = code.split('\n')
  lines.forEach((line, i) => {
    if (NON_NULL_ASSERT.test(line)) {
      out.push(`第 ${i + 1} 行使用了 \`data!\` 非空断言（200+空负载时会写入 null）：${line.trim()}`)
    }
    if (directAssign.test(line)) {
      out.push(`第 ${i + 1} 行把 .data 直接赋给详情表单（未判空）：${line.trim()}`)
    }
  })
  return out
}

describe('详情/列表载荷判空守卫（b372）', () => {
  it('全仓视图与组件：禁止 data! 断言、禁止详情表单直赋 .data', () => {
    const files = [...collectVue(path.join(SRC, 'views')), ...collectVue(path.join(SRC, 'components'))]
    expect(files.length).toBeGreaterThan(150)
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      for (const item of auditDetailPayload(fs.readFileSync(f, 'utf8'))) bad.push(`${rel}: ${item}`)
    }
    expect(bad, `以下位置在运行时没有空负载保护：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证：断言/直赋判红，局部量判空后赋值放行', () => {
    const unsafeAssert = 'form.value = response.data!\n'
    expect(auditDetailPayload(unsafeAssert).length).toBe(1)

    const unsafeDirect = 'cacheForm.value = res.data\n'
    expect(auditDetailPayload(unsafeDirect).length).toBe(1)

    const safe = [
      'const data = response.data',
      'if (!data || typeof data !== "object") {',
      '  modal.msgError(t("common.loadDetailFailed"))',
      '  return',
      '}',
      'form.value = data'
    ].join('\n')
    expect(auditDetailPayload(safe)).toEqual([])

    // 兜底表达式（`?? {}` / `?? []`）本身已消解空负载，不误报
    expect(auditDetailPayload('cacheForm.value = response.data ?? {}\n')).toEqual([])
    // 比较式里的 `!=` 不是非空断言
    expect(auditDetailPayload('if (response.data != null) { ok() }\n')).toEqual([])
    // 非详情表单的普通状态（模板自行 v-if 兜底）不在采集面
    expect(auditDetailPayload('stats.value = res.data\n')).toEqual([])
  })
})
