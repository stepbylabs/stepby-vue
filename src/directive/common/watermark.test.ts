/**
 * v-watermark 指令单元测试（b217 F1）
 *
 * 回归点：水印颜色画进 canvas PNG，挂载时读一次；切主题（html.dark）若不重绘，
 * 暗色背景下深水印不可见、防截图泄露静默失效。本测试锁定"切 dark 触发以新颜色重绘"
 * 与"卸载断开主题订阅"两条，双向证伪。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import directive from './watermark'
import type { DirectiveBinding } from 'vue'

interface CtxStub {
  fillStyle: string
  fillText: ReturnType<typeof vi.fn>
  translate: ReturnType<typeof vi.fn>
  rotate: ReturnType<typeof vi.fn>
}

function makeCtx(): CtxStub {
  return {
    fillStyle: '',
    fillText: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn()
  }
}

function binding(value: string | object): DirectiveBinding {
  return { value } as unknown as DirectiveBinding
}

/** MutationObserver 回调在微任务里跑，等两轮 nextTick 确保重绘完成 */
async function flushObserver() {
  await nextTick()
  await nextTick()
}

afterEach(() => {
  document.documentElement.classList.remove('dark')
  vi.restoreAllMocks()
})

describe('v-watermark 主题切换重绘（b217 F1）', () => {
  it('挂载画水印；切到 dark 后以暗色主题色重绘（fillStyle 改变）', async () => {
    const ctx = makeCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,x')
    // getComputedStyle 默认无 CSS 变量 ⇒ resolveWatermarkColor 走 class 回退分支
    const el = document.createElement('div')
    document.body.appendChild(el)

    document.documentElement.classList.remove('dark')
    directive.mounted!(el, binding('admin'))
    expect(ctx.fillStyle).toBe('#303133') // 亮色黑字
    const lightFillCount = ctx.fillText.mock.calls.length
    expect(lightFillCount).toBeGreaterThan(0)

    document.documentElement.classList.add('dark')
    await flushObserver()
    expect(ctx.fillStyle).toBe('#e5eaf3') // 暗色白字
    expect(ctx.fillText.mock.calls.length).toBeGreaterThan(lightFillCount) // 确实重绘

    directive.unmounted!(el)
    el.remove()
  })

  it('切主题但 dark 态未翻转（无关 class 变化）不得重绘', async () => {
    const ctx = makeCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,x')
    const el = document.createElement('div')
    document.body.appendChild(el)

    document.documentElement.classList.remove('dark')
    directive.mounted!(el, binding('admin'))
    const baseline = ctx.fillText.mock.calls.length

    // 加一个无关的 class（模拟 View Transitions 临时类），dark 态未变
    document.documentElement.classList.add('vt-transition')
    await flushObserver()
    expect(ctx.fillText.mock.calls.length).toBe(baseline) // 未重绘

    directive.unmounted!(el)
    el.remove()
  })

  it('卸载后断开主题订阅：再切 dark 不触发重绘', async () => {
    const ctx = makeCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,x')
    const el = document.createElement('div')
    document.body.appendChild(el)

    document.documentElement.classList.remove('dark')
    directive.mounted!(el, binding('admin'))
    directive.unmounted!(el)
    const baseline = ctx.fillText.mock.calls.length

    document.documentElement.classList.add('dark')
    await flushObserver()
    expect(ctx.fillText.mock.calls.length).toBe(baseline) // observer 已断开

    el.remove()
  })
})
