/**
 * b238：confirmAction 重入闸的**静态**守卫。
 *
 * 立的案：confirm.test.ts 的行为测试证明"当前实现"能挡连点；但闸若在某次重构里被
 * 删掉/挪到 await 之后，行为测试只在有人专门跑它时才红，而调用方（8+ 个页面）自身
 * 没有任何静态形状约束。这把尺把"闸必须长这样"钉进源码形状（b326 D2 补齐第四腿）：
 *   ① 标志必须是**模块级**（每次调用新建的局部锁挡不住并发）；
 *   ② 早退 `if (flag) return` 必须在 `await modal.confirm` **之前**（同步早退）；
 *   ③ **置位 `flag = true` 必须在早退之后、await 之前**（缺了它早退成死代码，
 *      连点会叠两个确认框、各自确认后双写——b238 缺陷复活）；
 *   ④ `finally` 块内必须有释放（否则一次取消把后续确认永久挡死）。
 *
 * 四腿都做合成两面：删掉/挪动任一腿必须报，原样必须不报——防止守卫自身变虚锁。
 * finally 腿刻意只截到 finally 块的闭括号：延到文件尾会让后续函数的 `= false`
 * 误满足（见"反例④"）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blockEndAfter, maskVueForScan } from './e2eSuiteScanKit'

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
  claimBeforeAwait: boolean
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
  // 置位腿：必须存在，且位于"早退之后、await 之前"。只认 `flag = true`，
  // 不会把模块头部的 `let flag = false` 算进来（bodyOf 已把头部切掉）。
  const claimRe = flag ? new RegExp(`\\b${flag}\\s*=\\s*true\\b`) : null
  const claimAt = claimRe ? body.search(claimRe) : -1

  // finally 腿：只截到 finally 块的闭大括号，文件后续函数的 `= false` 不得混进来。
  const masked = maskVueForScan(body, false)
  const finallyAt = masked.indexOf('finally')
  let finallyEnd = -1
  if (finallyAt >= 0) {
    let brace = finallyAt
    while (brace < masked.length && masked[brace] !== '{') brace++
    if (masked[brace] === '{') finallyEnd = blockEndAfter(masked, brace)
  }
  const releaseRe = flag ? new RegExp(`\\b${flag}\\s*=\\s*false\\b`) : null

  return {
    moduleFlag,
    earlyBeforeAwait: earlyAt >= 0 && awaitAt >= 0 && earlyAt < awaitAt,
    claimBeforeAwait: claimAt >= 0 && earlyAt >= 0 && awaitAt >= 0 && earlyAt < claimAt && claimAt < awaitAt,
    finallyRelease:
      finallyAt >= 0 &&
      finallyEnd > finallyAt &&
      releaseRe !== null &&
      releaseRe.test(masked.slice(finallyAt, finallyEnd))
  }
}

function gaps(shape: ReentrancyShape): string[] {
  const out: string[] = []
  if (!shape.moduleFlag) out.push('重入标志不是模块级 let ⇒ 每次调用新建锁，挡不住并发')
  if (!shape.earlyBeforeAwait) out.push('同步早退不在 await modal.confirm 之前 ⇒ 连点仍叠两个框')
  if (!shape.claimBeforeAwait) out.push('早退后/await 前缺 flag = true 置位 ⇒ 早退成死代码，连点双写')
  if (!shape.finallyRelease) out.push('finally 块内未释放锁 ⇒ 一次取消把后续确认永久挡死')
  return out
}

describe('confirmAction 重入闸形状锁（b238 / b326 D2）', () => {
  it('真实源码四腿齐全', () => {
    const shape = checkConfirmReentrancy(CONFIRM_SRC)
    expect(shape.claimBeforeAwait, '原源码的置位腿必须为真（正控）').toBe(true)
    expect(gaps(shape)).toEqual([])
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

  it('反例③：只删置位行必须报（早退成死代码）', () => {
    const broken = CONFIRM_SRC.replace('  confirmInFlight = true\n', '')
    expect(broken, '置位行必须真的被删掉').not.toBe(CONFIRM_SRC)
    expect(checkConfirmReentrancy(broken).claimBeforeAwait).toBe(false)
    expect(gaps(checkConfirmReentrancy(broken))).toContain(
      '早退后/await 前缺 flag = true 置位 ⇒ 早退成死代码，连点双写'
    )
  })

  it('反例④：把置位挪到 await 之后必须报', () => {
    const broken = CONFIRM_SRC.replace('  confirmInFlight = true\n', '').replace(
      '    await modal.confirm(content)\n',
      '    await modal.confirm(content)\n  confirmInFlight = true\n'
    )
    expect(gaps(checkConfirmReentrancy(broken))).toContain(
      '早退后/await 前缺 flag = true 置位 ⇒ 早退成死代码，连点双写'
    )
  })

  it('反例⑤：去掉 finally 释放必须报', () => {
    const broken = CONFIRM_SRC.replace(/ {2}} finally \{\n[\s\S]*?\n {2}\}\n\}/, '  }\n}')
    expect(gaps(checkConfirmReentrancy(broken))).toContain('finally 块内未释放锁 ⇒ 一次取消把后续确认永久挡死')
  })

  it('反例⑥：后续函数里的 = false 不得替 finally 块交差', () => {
    // 旧实现用 body.slice(finallyAt) 延到文件尾，这枚夹具会假绿；
    // 新实现截到 finally 块闭括号，必须转红。
    const broken = CONFIRM_SRC.replace(
      '    // 取消 / 关闭 / 异常三条路径都释放，否则一次取消会把后续所有确认永久挡死\n    confirmInFlight = false\n',
      ''
    ).concat('\nfunction unlockLater() { confirmInFlight = false }\n')
    expect(broken, '必须真的删掉 finally 内的释放').not.toContain('三条路径都释放')
    expect(checkConfirmReentrancy(broken).finallyRelease).toBe(false)
    expect(gaps(checkConfirmReentrancy(broken))).toContain('finally 块内未释放锁 ⇒ 一次取消把后续确认永久挡死')
  })
})
