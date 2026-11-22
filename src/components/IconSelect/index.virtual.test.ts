// src/components/IconSelect/index.virtual.test.ts
//
// R6-PERF-21 回归测试：IconSelect 图标列表虚拟滚动。
// 可证伪点（任一失效即说明虚拟化没生效或破坏了既有能力）：
//   ① 全量图标下真实渲染的 DOM 节点数远小于图标总数；
//   ② 过滤后仍能逐个命中任意图标（能力未被虚拟化破坏）；
//   ③ 滚动到底部可达列表末尾图标；
//   ④ 过滤结果多于一个窗口时节点数仍受限，但滚动高度反映全部结果。
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import icons from './requireIcons'
import IconSelect from './index.vue'

const i18n = createI18n({ legacy: false, locale: 'en', global: { messages: {} } })

// 虚拟窗口上限：可见 5 行（200/44）+ 上下各 2 行 overscan = 9 行 × 2 列 = 18
// b178：行高 25→44（触控目标 ≥44px）、列数 3→2，几何常量与 CSS 同步。
const ICON_COLUMNS = 2
const ICON_ROW_HEIGHT = 44
const MAX_RENDERED = 9 * ICON_COLUMNS

// 真实挂载 element-plus 会让 vitest worker 超时（项目既有测试一致做法：用轻量桩替换）。
// el-input 桩需同时 emit update:modelValue（v-model）与 input（@input="filterIcons"）。
function factory(props: Record<string, unknown> = {}) {
  return mount(IconSelect, {
    props: { activeIcon: '', ...props },
    global: {
      plugins: [i18n],
      stubs: {
        'svg-icon': true,
        'el-input': {
          props: ['modelValue'],
          emits: ['update:modelValue', 'input', 'clear'],
          template: `<input class="stub-input" :value="modelValue" @input="$emit('update:modelValue', $event.target.value); $emit('input', $event.target.value)" />`
        }
      }
    },
    attachTo: document.body
  })
}

function renderedNames(w: ReturnType<typeof factory>): string[] {
  return w.findAll('.icon-item-wrapper').map((n) => n.text())
}

describe('components/IconSelect 虚拟滚动（R6-PERF-21）', () => {
  it('全量图标下只渲染有限数量的 DOM 节点', () => {
    expect(icons.length).toBeGreaterThan(MAX_RENDERED) // 保证样本量足以证伪
    const w = factory()
    const rendered = renderedNames(w)
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThanOrEqual(MAX_RENDERED)
    expect(rendered.length).toBeLessThan(icons.length)
    expect(rendered[0]).toBe(icons[0])
    w.unmount()
  })

  it('滚动到底部可触达列表末尾图标（虚拟化不丢数据）', async () => {
    const w = factory()
    const list = w.find('.icon-list')
    // 给一个极大 scrollTop，组件内部会做上限收窄；能触达末尾即证明收窄逻辑正确
    Object.defineProperty(list.element, 'scrollTop', { value: 1_000_000, configurable: true })
    await list.trigger('scroll')
    const rendered = renderedNames(w)
    expect(rendered).toContain(icons[icons.length - 1])
    expect(rendered.length).toBeLessThanOrEqual(MAX_RENDERED)
    w.unmount()
  })

  it('过滤：任意图标都能被逐个命中', async () => {
    const w = factory()
    const input = w.find('input.stub-input')
    for (const name of icons) {
      await input.setValue(name)
      expect(renderedNames(w)).toContain(name)
    }
    w.unmount()
  })

  it('过滤结果多于一个窗口时：节点数仍受限，滚动高度反映全部结果', async () => {
    const term = 'e'
    const matched = icons.filter((i) => i.indexOf(term) !== -1)
    expect(matched.length).toBeGreaterThan(MAX_RENDERED) // 保证样本量足以证伪
    const w = factory()
    await w.find('input.stub-input').setValue(term)
    const rendered = renderedNames(w)
    expect(rendered.length).toBeLessThanOrEqual(MAX_RENDERED)
    expect(rendered.length).toBeLessThan(matched.length)
    const container = w.find('.list-container').element as HTMLElement
    expect(container.style.height).toBe(`${Math.ceil(matched.length / ICON_COLUMNS) * ICON_ROW_HEIGHT}px`)
    w.unmount()
  })

  it('交互契约不变：回车 emit selected，activeIcon 高亮保留', async () => {
    const target = icons[1]
    const w = factory({ activeIcon: target })
    const active = w.find('.icon-item.active')
    expect(active.exists()).toBe(true)
    expect(active.text()).toBe(target)

    await w.findAll('.icon-item-wrapper')[0].trigger('keydown.enter')
    expect(w.emitted('selected')?.at(-1)).toEqual([icons[0]])
    w.unmount()
  })
})

// b178：触控目标 ≥44px（MOBILE-UX-GUIDELINES 全局标准第 2 条）。
// IconSelect 图标项是 role=button 的可点元素，a11yClickTarget 守卫只验键盘三件套、
// 不验尺寸，故这里锁定 JS 虚拟滚动几何与 CSS 逐值一致，且触控目标高度 ≥44px。
describe('components/IconSelect 触控目标与几何一致性（b178）', () => {
  const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue'), 'utf8')

  // 只切 .icon-item-wrapper 块再取尺寸：直接对整份源码取 `height:` 会先命中
  // `.icon-list { height: 200px }`（可视区高度），rather than 触控目标行高。
  const wrapperBlock = /\.icon-item-wrapper\s*\{([^}]*)\}/.exec(src)?.[1] ?? ''
  const columns = Number(/const ICON_COLUMNS = (\d+)/.exec(src)?.[1])
  const rowHeight = Number(/const ICON_ROW_HEIGHT = (\d+)/.exec(src)?.[1])
  const cssWidth = Number(/width:\s*calc\(100% \/ (\d+)\)/.exec(wrapperBlock)?.[1])
  const cssHeight = Number(/height:\s*(\d+)px/.exec(wrapperBlock)?.[1])

  it('JS 几何常量与 CSS 逐值一致（改一处不改另一处即红）', () => {
    expect(wrapperBlock, '必须取到 .icon-item-wrapper 的 CSS 块（取不到 = 采集面坏了）').not.toBe('')
    expect(columns).toBe(ICON_COLUMNS)
    expect(rowHeight).toBe(ICON_ROW_HEIGHT)
    expect(cssWidth).toBe(columns)
    expect(cssHeight).toBe(rowHeight)
  })

  it('图标项触控目标高度 ≥44px（手机档误触防护）', () => {
    expect(rowHeight).toBeGreaterThanOrEqual(44)
    expect(cssHeight).toBeGreaterThanOrEqual(44)
  })
})

// b272：listbox 语义 + 方向键导航（b202 给 HeaderSearch 定下的口径——"输入 + 联想列表"
// 形状的组件不得只有裸 tabindex）。虚拟滚动窗口上限 18 项，窗口内的方向键步进（±1/±2）
// 目标 DOM 恒存在，可直接断言焦点；跨窗口滚动（Home/End）依赖真实 layout，jsdom 不验。
describe('components/IconSelect listbox 语义与键盘导航（b272）', () => {
  it('容器 role=listbox、项 role=option 且 aria-selected 跟随 activeIcon', () => {
    const target = icons[1]
    const w = factory({ activeIcon: target })
    expect(w.find('.icon-list').attributes('role')).toBe('listbox')
    expect(w.find('.icon-list').attributes('aria-label')).toBeTruthy()
    const opts = w.findAll('.icon-item-wrapper')
    expect(opts[0].attributes('role')).toBe('option')
    expect(opts[1].attributes('aria-selected')).toBe('true')
    expect(opts[0].attributes('aria-selected')).toBe('false')
    w.unmount()
  })

  it('roving tabindex：只有光标项可 tab（初始光标落在当前选中项）', () => {
    const target = icons[1]
    const w = factory({ activeIcon: target })
    const opts = w.findAll('.icon-item-wrapper')
    expect(opts[0].attributes('tabindex')).toBe('-1')
    expect(opts[1].attributes('tabindex')).toBe('0')
    w.unmount()
  })

  it('ArrowRight/ArrowLeft 逐步移动光标并聚焦目标项', async () => {
    const w = factory()
    const list = w.find('.icon-list')
    await list.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-icon-index')).toBe('1')
    await list.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-icon-index')).toBe('2')
    await list.trigger('keydown', { key: 'ArrowLeft' })
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-icon-index')).toBe('1')
    w.unmount()
  })

  it('ArrowDown 跨列移动（+2）且到达行末不越界，Enter 选择光标项', async () => {
    const w = factory()
    const list = w.find('.icon-list')
    // 索引 0 处按 ArrowDown → 0+2=2；再 ArrowRight → 3
    await list.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await list.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-icon-index')).toBe('3')
    // document.activeElement 是裸 DOM，须回 wrapper 触发
    const focused = w.findAll('.icon-item-wrapper').find((n) => n.element === document.activeElement)
    await focused!.trigger('keydown.enter')
    expect(w.emitted('selected')?.at(-1)).toEqual([icons[3]])
    w.unmount()
  })

  it('过滤后光标重置：选中项在结果里则回到它，否则回第一项', async () => {
    const target = icons[1]
    const w = factory({ activeIcon: target })
    const input = w.find('input.stub-input')
    // 选中项被过滤掉 → 结果为空：没有可聚焦项，不得报错
    await input.setValue('____no_such_icon_name____')
    expect(w.findAll('.icon-item-wrapper').length).toBe(0)
    // 清空过滤 → 选中项回到结果集 ⇒ 光标必须回到选中项（index 1），不是第一项
    await input.setValue('')
    const opts = w.findAll('.icon-item-wrapper')
    expect(opts[0].attributes('data-icon-index')).toBe('0')
    expect(opts[1].attributes('data-icon-index')).toBe('1')
    expect(opts[1].attributes('tabindex')).toBe('0')
    expect(opts[0].attributes('tabindex')).toBe('-1')
    w.unmount()
  })
})
