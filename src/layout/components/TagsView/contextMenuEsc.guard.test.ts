/**
 * TagsView 右键菜单 Esc 关闭 + 焦点归还的静态守卫（b232）。
 *
 * 为什么是静态守卫：TagsView/index.vue 顶部 useRoute/useRouter/五个 store/composable，
 * 完整挂载要桩一整套路由与 pinia 状态，脆弱且测不到"Esc 分支是否排在全屏分支之前"这种
 * 顺序语义。项目惯例（busyGateOrder.guard.test.ts / outboundSyncGate.guard.test.ts）
 * 对这类"接线 + 顺序"判据用真源码形状锁，且必须带活性反证（改掉任一要素要转红）。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 与同目录 tabIdentity.guard.test.ts 同一口径：fileURLToPath 直接吃当前模块 URL（vitest 下
// new URL('./x', import.meta.url) 会带非 file scheme，fileURLToPath 拒收 ⇒ 整个 suite 崩溃）。
const SRC = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue'), 'utf-8')
// 只取 <script setup> 段，排除模板/注释里的同名字样干扰
const script = SRC.slice(SRC.indexOf('<script setup'), SRC.indexOf('</script>'))

function fnBody(name: string): string {
  const start = script.indexOf(`function ${name}(`)
  if (start < 0) return ''
  // 简单花括号配对（函数体内无嵌套到需要词法分析的程度；这里只判接线与顺序）
  const open = script.indexOf('{', start)
  let depth = 0
  for (let i = open; i < script.length; i++) {
    if (script[i] === '{') depth++
    else if (script[i] === '}') {
      depth--
      if (depth === 0) return script.slice(start, i + 1)
    }
  }
  return ''
}

describe('layout/TagsView 右键菜单键盘出口接线（b232）', () => {
  const keyDown = fnBody('handleKeyDown')
  const openMenu = fnBody('openMenu')
  const closeMenu = fnBody('closeMenu')

  it('handleKeyDown 的 Esc 关菜单分支存在且早于全屏分支', () => {
    expect(keyDown).toContain('Escape')
    expect(keyDown).toContain('visible.value')
    expect(keyDown).toContain('closeMenu()')
    const escClose = keyDown.indexOf('visible.value')
    const fullscreen = keyDown.indexOf('isFullscreen.value')
    expect(escClose, '关菜单分支必须在全屏分支前，否则全屏态 Esc 误退全屏而菜单还在').toBeLessThan(fullscreen)
    expect(keyDown.indexOf('return', escClose), '关菜单后必须 return，不得继续落到全屏分支').toBeGreaterThan(escClose)
  })

  it('openMenu 在置 visible 之前记录焦点触发源', () => {
    expect(openMenu).toContain('menuTrigger.value')
    expect(openMenu).toContain('document.activeElement')
    const recorded = openMenu.indexOf('document.activeElement')
    const shown = openMenu.indexOf('visible.value = true')
    expect(recorded, '必须先记 trigger 再显示菜单，否则拿到的是菜单项而非原 tag').toBeLessThan(shown)
  })

  it('closeMenu 归还焦点给 trigger 且清理引用', () => {
    expect(closeMenu).toContain('visible.value = false')
    expect(closeMenu).toContain('nextTick(')
    expect(closeMenu).toContain('.focus()')
    expect(closeMenu).toContain('menuTrigger.value = null')
    expect(closeMenu).toContain('document.contains(trigger)')
  })

  it('activeElement 取样点在该文件只有 openMenu 一处（无第二口径）', () => {
    // 防止后来有人在别处又取一次 activeElement，和 openMenu 的 trigger 打架
    const hits = script.split('document.activeElement').length - 1
    expect(hits, `实测 ${hits} 处，期望恰好 1 处`).toBe(1)
  })
})
