/**
 * useListboxActiveScroll 单元测试（b340）。
 *
 * 立案：combobox 焦点留在 input（aria-activedescendant 模式），方向键改 activeIndex
 * 时浏览器不会自动滚动，用户会 "盲按执行" 屏幕外的命令/搜索结果。
 * 判据：activeId 变化时对列表内对应 option 调 scrollIntoView({block:'nearest'})；
 * 列表卸载 / id 找不到 / option 不在容器内时静默跳过（关闭竞态无受害者）。
 *
 * 宿主必须真 mount：composable 在 onMounted 里建 watch（setup 期间建链会取 activeId 初值，
 * 早于组件 computed 依赖链声明就撞 TDZ）。effectScope 不触发 mounted hook，测不出真实路径。
 */
import { defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useListboxActiveScroll } from './useListboxActiveScroll'

function makeDom(withOutside = false): { box: HTMLElement; option: HTMLElement; outside: HTMLElement | null } {
  document.body.innerHTML = ''
  const box = document.createElement('div')
  box.id = 'test-listbox'
  const option = document.createElement('div')
  option.id = 'test-option-0'
  box.appendChild(option)
  document.body.appendChild(box)
  let outside: HTMLElement | null = null
  if (withOutside) {
    outside = document.createElement('div')
    outside.id = 'test-option-outside'
    document.body.appendChild(outside)
  }
  return { box, option, outside }
}

/** 真挂载一个宿主：把 activeId 暴露给测试改写，验证 watch 触发滚动。 */
function mountHarness(initial: string | undefined) {
  const active = ref<string | undefined>(initial)
  const Host = defineComponent({
    setup() {
      useListboxActiveScroll(
        () => 'test-listbox',
        () => active.value
      )
      return () => null
    }
  })
  const wrapper = mount(Host)
  return { active, wrapper }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('useListboxActiveScroll', () => {
  it('activeId 变化 → 列表内 option 调用 scrollIntoView({block:nearest})', async () => {
    const { option } = makeDom()
    const scrollSpy = vi.fn()
    option.scrollIntoView = scrollSpy
    const { active, wrapper } = mountHarness(undefined)

    active.value = 'test-option-0'
    await nextTick() // flush:'post' 的 watch
    expect(scrollSpy).toHaveBeenCalledTimes(1)
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' })
    wrapper.unmount()
  })

  it('activeId 为空 / id 不在容器内 → 不滚动（关闭竞态、外部 id 不误伤）', async () => {
    const { option, outside } = makeDom(true)
    const scrollSpy = vi.fn()
    option.scrollIntoView = scrollSpy
    if (outside) outside.scrollIntoView = vi.fn()
    const { active, wrapper } = mountHarness(undefined)

    active.value = undefined
    await nextTick()
    expect(scrollSpy, '空 id 不得触发').not.toHaveBeenCalled()

    active.value = 'test-option-outside'
    await nextTick()
    expect(scrollSpy, '容器外同 id 元素不得滚动').not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('activeId 变化只跟随最新值（不重复滚旧项）', async () => {
    makeDom()
    const box = document.getElementById('test-listbox')!
    const opt1 = document.createElement('div')
    opt1.id = 'test-option-1'
    box.appendChild(opt1)
    const spy0 = vi.fn()
    const spy1 = vi.fn()
    ;(document.getElementById('test-option-0') as HTMLElement).scrollIntoView = spy0
    opt1.scrollIntoView = spy1
    const { active, wrapper } = mountHarness(undefined)

    active.value = 'test-option-0'
    await nextTick()
    active.value = 'test-option-1'
    await nextTick()
    expect(spy0).toHaveBeenCalledTimes(1)
    expect(spy1).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
