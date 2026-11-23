/**
 * b282：限流补充速率（refillPerSecond）的合法下限三处同源。
 *
 * 立案：`initialize/rate_limit.rs` 的种子表有 30 档低于 0.1（审计销毁面刻意 0.02/s
 * = 每 50s 一个额度），而后端 garde 与前端表单都写 `min=0.1` ⇒ 管理员打开这些
 * 种子行、原样保存即 400（合法配置无法回存）。修法是放宽校验到种子最小值，
 * 而不是抬高种子值削弱防护。本守卫把三处钉在一起，任一侧漂移即红：
 * - L1 后端 garde min ≤ 种子表最小档；
 * - L2 前端表单 min === 后端 garde min；
 * - L3 Add/Edit 两个 DTO 的 min 必须同值；
 * - L4 两语言 i18n 文案里的下限与后端一致（不得再写 0.1）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const AXUM = resolve(SRC, '..', '..', 'stepby-axum', 'src')
const SEED = resolve(AXUM, 'initialize', 'rate_limit.rs')
const DTO = resolve(AXUM, 'service', 'sys_rate_limit_service.rs')
const VIEW = resolve(SRC, 'views', 'system', 'rateLimit', 'index.vue')
const I18N = [
  resolve(SRC, 'i18n', 'locales', 'zh-CN', 'system.ts'),
  resolve(SRC, 'i18n', 'locales', 'en-US', 'system.ts')
]

function seedMin(): number {
  const text = readFileSync(SEED, 'utf8')
  const vals = [...text.matchAll(/\(\s*"[^"]+",\s*\d+,\s*([\d.]+),/g)].map((m) => Number(m[1]))
  expect(vals.length, '种子表采集面消失（正则失配/文件改名）⇒ 本守卫失效').toBeGreaterThan(10)
  return Math.min(...vals)
}

function backendMin(): number {
  const text = readFileSync(DTO, 'utf8')
  const vals = [...text.matchAll(/garde\(range\(min\s*=\s*([\d.]+),\s*max\s*=\s*1000\.0\)\)\]/g)].map((m) =>
    Number(m[1])
  )
  expect(vals.length, 'DTO garde 采集面消失').toBeGreaterThanOrEqual(2)
  expect(new Set(vals).size, 'RateLimitAddDto / RateLimitEditDto 下限漂移').toBe(1)
  return vals[0]
}

function frontendMin(): number {
  const text = readFileSync(VIEW, 'utf8')
  const m = text.match(/refillPerSecond:\s*\[[\s\S]{0,400}?type:\s*'number',\s*min:\s*([\d.]+)/)
  expect(m, '前端 refillPerSecond 规则采集面消失').not.toBeNull()
  return Number(m![1])
}

/** 判据函数化，供变异实证使用（不是对着固定文件恒真的正控） */
function coherent(seed: number, backend: number, frontend: number): boolean {
  return backend <= seed && frontend === backend
}

describe('b282 · 限流补充速率下限同源', () => {
  it('后端校验下限不超过种子表最小档，前端与后端同值', () => {
    expect(coherent(seedMin(), backendMin(), frontendMin())).toBe(true)
  })

  it('两语言 i18n 文案里的下限与后端一致', () => {
    const min = backendMin()
    for (const file of I18N) {
      const text = readFileSync(file, 'utf8')
      expect(text, `${file} 文案未写当前下限 ${min}`).toContain(`${min}-1000`)
    }
  })

  it('活性实证：任一侧回退到 0.1 都必须判否', () => {
    expect(coherent(0.02, 0.02, 0.1)).toBe(false) // 前端回退
    expect(coherent(0.02, 0.1, 0.1)).toBe(false) // 后端回退（种子侧不认）
    expect(coherent(0.02, 0.02, 0.02)).toBe(true) // 正控
  })
})
