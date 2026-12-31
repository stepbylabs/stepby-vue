// src/components/MarkdownEditor/index.a11y.test.ts
// U4（第十八批后续）：Markdown 编辑器的**键盘／读屏可达性**回归锁。
//
// 真实取证（jsdom 挂载真实组件）：
//   · md-editor-v3 已为工具栏按钮写好**本地化** aria-label + title（上游已达标，本测试锁住不回退）；
//   · 但其输入区（CodeMirror 的 `.cm-content`，`role="textbox"`）**没有可访问名称**，
//     根容器 `.md-editor` 也没有区域名称 ⇒ 本组件在 onMounted 后补齐（见 index.vue 的 applyA11y）。
//
// 可证伪：若移除 index.vue 里的 applyA11y 注入，`aria-label` 断言立即变红。
// 注意：jsdom 下 CodeMirror 偶尔打印 `getClientRects is not a function` 的 stderr（其自身测量逻辑），
// 与本测试断言无关，不影响通过。
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import MarkdownEditor from './index.vue'

// b496：jsdom 没实现 Range.getClientRects，CodeMirror 的测量逻辑会在 stderr 刷
// `textRange(...).getClientRects is not a function`。这不是被测行为，给缺失的
// 布局 API 一个空矩形列表即可让真实断言保持干净（断言仍只看 aria/role）。
beforeAll(() => {
  if (!Range.prototype.getClientRects) {
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => []
    })
  }
})

// b694：md-editor-v3 的目录渲染 watcher 挂了一个 `renderDelay: 500ms` 的
// `window.setTimeout(() => H(), 500)`（lib/cjs/chunks/index4.cjs），且组件卸载时
// 该 timer 不会被取消。本文件三个用例挂载/卸载都很快，CI（run 53047432058）在
// jsdom 环境拆除后 timer 才触发 → `ReferenceError: document is not defined` 被
// Vitest 记为 1 个 Unhandled Rejection，4250 条断言全过仍 exit 1（本地快/慢机时序不同会偶发绿）。
// 这里在文件收尾保留 jsdom 到所有挂载的 500ms 延迟回调都执行完再拆除（一次 600ms，
// 不 mock 上游行为，也不改被测可达性断言）。
afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 600))
})

async function mountEditor() {
  setActivePinia(createPinia())
  const wrapper = mount(MarkdownEditor, {
    props: { modelValue: '# hello' },
    attachTo: document.body
  })
  // 等 onMounted → nextTick 的注入完成。
  // b346：原为固定 `setTimeout(50)`——慢机器/CI 满载时 50ms 不够会让本文件整体假红，
  // 快机上又是白等。改为轮询"注入结果真的出现"，既有上界也不浪费。
  await vi.waitFor(
    () => {
      const area = (wrapper.element as HTMLElement).querySelector('[role="textbox"]')
      expect(area, '输入区尚未渲染（onMounted 的 applyA11y 注入未完成）').toBeTruthy()
    },
    { timeout: 3000, interval: 20 }
  )
  return wrapper
}

describe('MarkdownEditor 键盘可达性（U4）', () => {
  it('输入区有 role=textbox + aria-multiline + 非空可访问名称', async () => {
    const wrapper = await mountEditor()
    try {
      const root = wrapper.element as HTMLElement
      const area = root.querySelector('[role="textbox"]')
      expect(area, '输入区应带 role="textbox"（CodeMirror 提供）').toBeTruthy()
      expect(area?.getAttribute('aria-multiline')).toBe('true')
      const label = area?.getAttribute('aria-label') ?? ''
      expect(label.length, '输入区必须有非空可访问名称（本组件注入）').toBeGreaterThan(0)
    } finally {
      wrapper.unmount()
    }
  })

  it('根容器是带名称的 group（读屏可定位到"Markdown 编辑器"区域）', async () => {
    const wrapper = await mountEditor()
    try {
      const root = wrapper.element as HTMLElement
      expect(root.getAttribute('role')).toBe('group')
      const label = root.getAttribute('aria-label') ?? ''
      expect(label.length, '根容器必须有非空区域名称').toBeGreaterThan(0)
      expect(label).toContain('Markdown')
    } finally {
      wrapper.unmount()
    }
  })

  it('工具栏按钮均有非空可访问名称（上游 md-editor-v3 提供，防回退）', async () => {
    const wrapper = await mountEditor()
    try {
      const root = wrapper.element as HTMLElement
      const buttons = Array.from(root.querySelectorAll('button'))
      expect(buttons.length, '应渲染出工具栏按钮').toBeGreaterThan(0)
      const unnamed = buttons
        .filter((b) => !(b.getAttribute('aria-label') || '').trim() && !(b.textContent || '').trim())
        .map((b) => b.className)
      expect(unnamed, `存在无可访问名称的按钮: ${unnamed.join(', ')}`).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })
})
