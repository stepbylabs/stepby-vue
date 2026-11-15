/**
 * SvgIcon 动态图标解析（b177 / N-175-B 收口）。
 *
 * 判据分三层：
 * 1. **纯函数**：空名 ≠ 未知名（前者保持空，后者回退）；
 * 2. **真实 DOM**：`spriteHasIcon` 读的是 `document` 里真实存在的 `<symbol id="icon-*">`；
 * 3. **组件行为**：挂载真实 SFC，已知图标原样渲染、未知图标渲染回退名且只记一条监控。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SvgIcon from './index.vue'
import { errorHub } from '@/utils/errorHub'
import {
  SPRITE_ICON_FALLBACK,
  __resetMissingSpriteIconReports,
  reportMissingSpriteIcon,
  resolveSpriteIcon,
  spriteHasIcon
} from './spriteIcon'

/** 在 document 里造出精灵图符号（与 vite-plugin-svg-icons 的 id 约定一致） */
function registerSprite(names: readonly string[]): void {
  document.body.innerHTML = names
    .map((name) => `<svg><symbol id="icon-${name}" data-test-sprite="1"></symbol></svg>`)
    .join('')
}

function hrefOf(wrapper: ReturnType<typeof mount>): string | null {
  const use = wrapper.find('use')
  return use.exists() ? use.element.getAttribute('xlink:href') : null
}

describe('SvgIcon 动态图标解析', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    __resetMissingSpriteIconReports()
    vi.restoreAllMocks()
  })

  it('spriteHasIcon 以真实 DOM 为准（有 symbol ⇒ true，没有 ⇒ false）', () => {
    registerSprite(['dashboard'])
    expect(spriteHasIcon('dashboard')).toBe(true)
    expect(spriteHasIcon('no-such-icon')).toBe(false)
    // 无 document 可判定的宿主不得改变渲染结果
    expect(spriteHasIcon('whatever', null)).toBe(true)
  })

  it('resolveSpriteIcon：空名保持空；已知原样；未知回退', () => {
    expect(resolveSpriteIcon('', () => false)).toBe('')
    expect(resolveSpriteIcon('dashboard', () => true)).toBe('dashboard')
    expect(resolveSpriteIcon('no-such-icon', () => false)).toBe(SPRITE_ICON_FALLBACK)
    // 回退名本身必须是一个真实存在的中性图标（否则回退又是一块空白）
    const svg = import.meta.glob('../../assets/icons/svg/component.svg', { eager: true })
    expect(Object.keys(svg).length).toBe(1)
  })

  it('组件：已知图标原样渲染为 #icon-<name>', () => {
    registerSprite(['dashboard'])
    const wrapper = mount(SvgIcon, { props: { iconClass: 'dashboard' } })
    expect(hrefOf(wrapper)).toBe('#icon-dashboard')
  })

  it('组件：未知图标渲染回退名（不再是一块空白）', () => {
    registerSprite(['dashboard'])
    const wrapper = mount(SvgIcon, { props: { iconClass: 'definitely-missing-icon' } })
    expect(hrefOf(wrapper)).toBe(`#icon-${SPRITE_ICON_FALLBACK}`)
  })

  it('组件：空图标名保持「没有图标」，不得被回退成方框', () => {
    registerSprite(['dashboard'])
    const wrapper = mount(SvgIcon, { props: { iconClass: '' } })
    expect(hrefOf(wrapper)).toBe('')
  })

  it('未知图标只记一条监控（每行/每次重渲染不得刷屏）', () => {
    registerSprite([])
    const spy = vi.spyOn(errorHub, 'record')
    reportMissingSpriteIcon('ghost-icon')
    reportMissingSpriteIcon('ghost-icon')
    reportMissingSpriteIcon('ghost-icon')
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0]?.[0]).toBe('warning')
    expect(spy.mock.calls[0]?.[1]).toBe('other')
    expect(String(spy.mock.calls[0]?.[2])).toContain('ghost-icon')
    // 换一个名字 ⇒ 另记一条（不同名字是不同事实）
    reportMissingSpriteIcon('other-ghost')
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('组件挂载即上报未知名，重复挂载不重复上报', () => {
    registerSprite([])
    const spy = vi.spyOn(errorHub, 'record')
    mount(SvgIcon, { props: { iconClass: 'missing-on-mount' } })
    mount(SvgIcon, { props: { iconClass: 'missing-on-mount' } })
    const hits = spy.mock.calls.filter((call) => String(call[2]).includes('missing-on-mount'))
    expect(hits.length).toBe(1)
  })

  it('reset 后可再次上报（同名字在修好并重新出现时不被历史集合掩盖）', () => {
    registerSprite([])
    const spy = vi.spyOn(errorHub, 'record')
    reportMissingSpriteIcon('resettable')
    __resetMissingSpriteIconReports()
    reportMissingSpriteIcon('resettable')
    expect(spy).toHaveBeenCalledTimes(2)
  })
})
