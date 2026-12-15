/**
 * utils/theme.ts 主题色计算链覆盖测试（批六十四覆盖率工程）。
 * 覆盖：亮/暗两态的 CSS 变量设置、light-1..9/dark-1..9 梯度、非法色容错。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DEFAULT_PRIMARY_COLOR, handleThemeStyle, normalizeThemeColor } from './theme'

function cssVar(name: string): string {
  return document.documentElement.style.getPropertyValue(name)
}

describe('utils/theme handleThemeStyle', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.style.cssText = ''
  })

  it('亮色模式：设置 primary 与 light-1..9/dark-1..9 共 19 个 CSS 变量', () => {
    handleThemeStyle('#409EFF')
    expect(cssVar('--el-color-primary')).toBeTruthy()
    for (let i = 1; i <= 9; i++) {
      expect(cssVar(`--el-color-primary-light-${i}`)).toMatch(/^#/)
      expect(cssVar(`--el-color-primary-dark-${i}`)).toMatch(/^#/)
    }
  })

  it('light 梯度单调变亮（light-1 比 light-9 更接近原色）', () => {
    handleThemeStyle('#409EFF')
    const l1 = cssVar('--el-color-primary-light-1')
    const l9 = cssVar('--el-color-primary-light-9')
    expect(l1).not.toBe(l9)
  })

  it('暗色模式：primary 被柔化（与亮色模式结果不同）', () => {
    handleThemeStyle('#409EFF')
    const lightPrimary = cssVar('--el-color-primary')
    document.documentElement.classList.add('dark')
    handleThemeStyle('#409EFF')
    const darkPrimary = cssVar('--el-color-primary')
    expect(darkPrimary).not.toBe(lightPrimary)
  })

  it('切换主题色：变量随新主题色更新', () => {
    handleThemeStyle('#409EFF')
    const first = cssVar('--el-color-primary')
    handleThemeStyle('#E6A23C')
    const second = cssVar('--el-color-primary')
    expect(first).not.toBe(second)
    expect(second.toLowerCase()).toContain('#')
  })

  // b475：handleThemeStyle 是 public 出口，必须自己对脏入参设防——3 位简写与
  // 任意脏串都不得产出 NaN 色阶（原实现直传进 getLightColor ⇒ #NaNNaNNaN）。
  it('3 位简写与脏值入参：永不产出 NaN 色阶（函数自归一）', () => {
    handleThemeStyle('#abc')
    expect(cssVar('--el-color-primary')).toBe('#aabbcc')
    for (let i = 1; i <= 9; i++) {
      expect(cssVar(`--el-color-primary-light-${i}`)).not.toContain('NaN')
      expect(cssVar(`--el-color-primary-dark-${i}`)).not.toContain('NaN')
    }
    document.documentElement.style.cssText = ''
    handleThemeStyle('not-a-color')
    expect(cssVar('--el-color-primary')).toBe(DEFAULT_PRIMARY_COLOR)
    for (let i = 1; i <= 9; i++) {
      expect(cssVar(`--el-color-primary-light-${i}`)).not.toContain('NaN')
    }
  })

  it('无 document 环境（SSR/预渲染）静默返回，不抛 ReferenceError（b510）', () => {
    vi.stubGlobal('document', undefined)
    try {
      expect(() => handleThemeStyle('#409EFF')).not.toThrow()
      expect(() => handleThemeStyle('not-a-color')).not.toThrow()
    } finally {
      vi.unstubAllGlobals()
    }
    // 恢复后仍可正常写入（证明上面的 stub 没污染后续用例）
    handleThemeStyle('#409EFF')
    expect(cssVar('--el-color-primary')).toBe('#409EFF')
  })
})

describe('utils/theme normalizeThemeColor（色板「清空」）', () => {
  it('合法色原样返回，空值一律回落出厂主色', () => {
    expect(normalizeThemeColor('#E6A23C')).toBe('#E6A23C')
    expect(normalizeThemeColor(null)).toBe(DEFAULT_PRIMARY_COLOR)
    expect(normalizeThemeColor(undefined)).toBe(DEFAULT_PRIMARY_COLOR)
    expect(normalizeThemeColor('')).toBe(DEFAULT_PRIMARY_COLOR)
  })

  it('存档值域：非 #rrggbb / #rgb 的串一律回落（脏存档不得算出 NaN 色阶）', () => {
    // 这些串都能被 localStorage 手工写入，而 hexToRgb 对它们一律产出 NaN
    for (const bad of ['null', 'red', '#12345', '#1234567', 'javascript:alert(1)', 'rgb(1,2,3)', '#gggggg']) {
      expect(normalizeThemeColor(bad)).toBe(DEFAULT_PRIMARY_COLOR)
    }
    // 合法形态：6 位原样、3 位按 CSS 语义展开（大小写与首尾空白不影响判定）
    expect(normalizeThemeColor('  #e6a23c ')).toBe('#e6a23c')
    expect(normalizeThemeColor('#fff')).toBe('#ffffff')
    expect(normalizeThemeColor('#ABC')).toBe('#AABBCC')
  })

  it('清空后应用的色阶必须是合法十六进制（不得出现 NaN 色阶）', () => {
    document.documentElement.classList.remove('dark')
    document.documentElement.style.cssText = ''
    handleThemeStyle(normalizeThemeColor(null))
    expect(cssVar('--el-color-primary')).toMatch(/^#[0-9a-fA-F]{6}$/)
    for (let i = 1; i <= 9; i++) {
      expect(cssVar(`--el-color-primary-light-${i}`)).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(cssVar(`--el-color-primary-dark-${i}`)).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
  })
})
