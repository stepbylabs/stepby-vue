/**
 * b238：confirmAction 重入闸的**静态**守卫。
 *
 * 立的案：confirm.test.ts 的行为测试证明"当前实现"能挡连点；但闸若在某次重构里被
 * 删掉/挪到 await 之后，行为测试只在有人专门跑它时才红，而调用方（8+ 个页面）自身
 * 没有任何静态形状约束。这把尺把"闸必须长这样"钉进源码形状：
 *   ① 标志必须是**模块级**（每次调用新建的局部锁挡不住并发）；
 *   ② 早退 `if (flag) return` 必须在 `await modal.confirm` **之前**（同步置位）；
 *   ③ `finally` 里必须有释放（否则一次取消把后续确认永久挡死）。
 *
 * 三腿都做合成两面：删掉/挪动任一腿必须报，原样必须不报——防止守卫自身变虚锁。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const CONFIRM_SRC = readFileSync(resolve(HERE, 'confirm.ts'), 'utf8')

/** 只取函数体，避免文档注释里引用的 `await modal.confirm` 误进判据 */
function bodyOf(src: string): string {
  const at = src.indexOf('export async function confirmAction')
  if (at < 0) return ''
  return src.slice(at)
}

export interface ReentrancyShape {
  moduleFlag: boolean
  earlyBeforeAwait: boolean
  finallyRelease: boolean
}

export function checkConfirmReentrancy(src: string): ReentrancyShape {
  const body = bodyOf(src)
  // 模块级标志：在 `export async function` 之前用 `let` 声明一个布尔
  const head = src.slice(0, src.indexOf('export async function confirmAction'))
  const flagMatch = /(?:^|\n)\s*let\s+(confirmInFlight)\s*=\s*false\b/.exec(head)
  const flag = flagMatch?.[1] ?? ''
  const moduleFlag = Boolean(flag)

  const awaitAt = body.indexOf('await modal.confirm')
  const earlyRe = flag ? new RegExp(`if\\s*\\(\\s*${flag}\\s*\\)\\s*return\\s+false`) : null
  const earlyAt = earlyRe ? body.search(earlyRe) : -1

  const finallyAt = body.indexOf('finally')
  const releaseRe = flag ? new RegExp(`${flag}\\s*=\\s*false`) : null

  return {
    moduleFlag,
    earlyBeforeAwait: earlyAt >= 0 && awaitAt >= 0 && earlyAt < awaitAt,
    finallyRelease: finallyAt >= 0 && releaseRe !== null && releaseRe.test(body.slice(finallyAt))
  }
}

function gaps(shape: ReentrancyShape): string[] {
  const out: string[] = []
  if (!shape.moduleFlag) out.push('重入标志不是模块级 let ⇒ 每次调用新建锁，挡不住并发')
  if (!shape.earlyBeforeAwait) out.push('同步早退不在 await modal.confirm 之前 ⇒ 连点仍叠两个框')
  if (!shape.finallyRelease) out.push('finally 未释放锁 ⇒ 一次取消把后续确认永久挡死')
  return out
}

describe('confirmAction 重入闸形状锁（b238）', () => {
  it('真实源码三腿齐全', () => {
    expect(gaps(checkConfirmReentrancy(CONFIRM_SRC))).toEqual([])
  })

  it('反例①：删掉模块级标志必须报', () => {
    const broken = CONFIRM_SRC.replace(/let confirmInFlight = false\n/, '')
    expect(gaps(checkConfirmReentrancy(broken))).toContain('重入标志不是模块级 let ⇒ 每次调用新建锁，挡不住并发')
  })

  it('反例②：把早退挪到 await 之后必须报', () => {
    const broken = CONFIRM_SRC.replace(
      '  if (confirmInFlight) return false\n  confirmInFlight = true\n',
      '  confirmInFlight = true\n'
    ).replace(
      '    await modal.confirm(content)\n',
      '    await modal.confirm(content)\n  if (confirmInFlight) return false\n'
    )
    expect(gaps(checkConfirmReentrancy(broken))).toContain('同步早退不在 await modal.confirm 之前 ⇒ 连点仍叠两个框')
  })

  it('反例③：去掉 finally 释放必须报', () => {
    const broken = CONFIRM_SRC.replace(/ {2}} finally \{\n[\s\S]*?\n {2}\}\n\}/, '  }\n}')
    expect(gaps(checkConfirmReentrancy(broken))).toContain('finally 未释放锁 ⇒ 一次取消把后续确认永久挡死')
  })
})
