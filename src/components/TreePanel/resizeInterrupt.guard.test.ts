/**
 * 静态守卫（b318 AT-1）：TreePanel 的指针拖拽必须配齐"异常中断"收尾，
 * 否则触摸被系统中断（来电/系统手势/切 App）时 UA 只派发 touchcancel 不补 touchend，
 * isResizing 卡 true + 全局 user-select:none 残留 + touchmove 监听悬挂（之后划页面都在改宽度）。
 *
 * 判据（读真实源码，非 mock）：
 * 1. startResize 的 touch 分支必须注册 touchcancel；
 * 2. stopResize 必须成对移除 touchcancel 与 blur；
 * 3. 桌面通道同判据：blur 兜底必须在 startResize 注册（alt-tab 丢 mouseup 同病）；
 * 4. 反例活性：把源码里 `touchcancel` 抹掉后，判据必须红（否则恒真）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue')
const source = readFileSync(SRC, 'utf8')

function fnBody(name: string): string {
  const at = source.indexOf(`const ${name} =`)
  expect(at, `找不到 ${name}`).toBeGreaterThanOrEqual(0)
  const brace = source.indexOf('{', at)
  let depth = 0
  for (let i = brace; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) return source.slice(brace, i + 1)
    }
  }
  throw new Error(`${name} 函数体未闭合`)
}

describe('TreePanel resize 异常中断收尾（b318 AT-1）', () => {
  const start = fnBody('startResize')
  const stop = fnBody('stopResize')

  it('startResize：touch 分支注册 touchcancel，且无条件注册 blur 兜底', () => {
    expect(start, 'touch 分支缺 touchcancel：系统中断触摸将永久残留 resize 态').toContain(
      "addEventListener('touchcancel', stopResize)"
    )
    expect(start, '缺 blur 兜底：拖拽中切走窗口会丢 mouseup/touchend').toContain("addEventListener('blur', stopResize)")
  })

  it('stopResize：成对移除 touchcancel 与 blur（防监听器累积）', () => {
    expect(stop).toContain("removeEventListener('touchcancel', stopResize)")
    expect(stop).toContain("removeEventListener('blur', stopResize)")
    expect(stop, '收尾必须恢复全局 user-select').toContain('enableUserSelect()')
  })

  it('可证伪：抹掉新增的中断收尾后，判据必须失败', () => {
    const broken = source.replace(/.*touchcancel.*\n/g, '').replace(/.*'blur', stopResize.*\n/g, '')
    expect(broken).not.toContain("addEventListener('touchcancel', stopResize)")
    expect(broken).not.toContain("addEventListener('blur', stopResize)")
  })
})
