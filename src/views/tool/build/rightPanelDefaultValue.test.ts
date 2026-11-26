/**
 * b326 C1：默认值框把「未设置」显示成字面文本的可证伪回归锁。
 *
 * 立案：config.js 的输入类模板把 defaultValue 播成 `undefined`，而原 setDefaultValue
 * 走 `String(val)` 一路 ⇒ 面板显示字面 "undefined"。用户在后面续写 "X" 就把脏值
 * "undefinedX" 固化进配置，复制/下载代码后 formData 字段默认值跟着变脏。
 *
 * 不变量：`setDefaultValue` 把 null/undefined 显示成空框（布尔仍显示 true/false）、
 * `onDefaultValueInput` 收到空串折回 undefined（与模板种子同形）。
 */
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, type Slot } from 'vue'
import { shallowMount } from '@vue/test-utils'

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

// vuedraggable 的 module 入口是 UMD（含另一份 Vue），测试里只需它在模块加载时不炸。
vi.mock('vuedraggable', () => ({ default: { name: 'DraggableStub', render: () => null } }))

import RightPanel from './RightPanel.vue'
import type { BuildFormConf, BuildNodeData } from './types'

type PanelVm = {
  setDefaultValue: (val: unknown) => string
  onDefaultValueInput: (str: string) => void
}

// 面板模板引用的组件这里一个都不需要真渲染（被测的只是 setup 里的两个函数），
// 给空壳避免几十条 Failed to resolve component 警告淹没测试输出。
const shell = (name: string) =>
  defineComponent({
    name,
    setup(_props, { slots }) {
      return () =>
        h(
          'div',
          { class: name },
          Object.values(slots).map((render) => (render as Slot)())
        )
    }
  })
const stubs = Object.fromEntries(
  [
    'el-tabs',
    'el-tab-pane',
    'el-icon',
    'Link',
    'Remove',
    'Close',
    'svg-icon',
    'el-scrollbar',
    'el-form',
    'el-form-item',
    'el-input',
    'el-select',
    'el-option',
    'el-option-group',
    'el-slider',
    'el-input-number',
    'el-radio-group',
    'el-radio-button',
    'el-switch',
    'el-color-picker',
    'el-divider',
    'el-tree',
    'el-button',
    'el-col',
    'icons-dialog',
    'treeNode-dialog',
    'form-props-panel'
  ].map((name) => [name, shell(name)])
)

function mountPanel(defaultValue: BuildNodeData['defaultValue']) {
  const activeData = reactive<BuildNodeData>({
    vModel: 'field',
    tag: 'el-input',
    defaultValue,
    'active-value': true,
    'inactive-value': false
  })
  const formConf = reactive<BuildFormConf>({ span: 24 })
  const wrapper = shallowMount(RightPanel, { props: { showField: true, activeData, formConf }, global: { stubs } })
  return { wrapper, activeData, vm: wrapper.vm as unknown as PanelVm }
}

describe('setDefaultValue：未设置显示空框，布尔照常显示字面量', () => {
  it('undefined 必须显示为空串，不再是字面文本 "undefined"', () => {
    const { vm, wrapper } = mountPanel(undefined)
    expect(vm.setDefaultValue(undefined)).toBe('')
    expect(vm.setDefaultValue(undefined)).not.toBe(String(undefined))
    wrapper.unmount()
  })

  it('null 同样显示为空串（日期/滑块等种子是 null，显示口径要与 undefined 一致）', () => {
    const { vm, wrapper } = mountPanel(null)
    expect(vm.setDefaultValue(null)).toBe('')
    wrapper.unmount()
  })

  it('布尔 true/false 必须仍显示 "true"/"false"——开关 active/inactive-value 走同一函数', () => {
    const { vm, wrapper } = mountPanel(undefined)
    expect(vm.setDefaultValue(true)).toBe('true')
    expect(vm.setDefaultValue(false)).toBe('false')
    wrapper.unmount()
  })

  it('数组/字符串/数字的原有显示不变（本次只改未设置判据）', () => {
    const { vm, wrapper } = mountPanel(undefined)
    expect(vm.setDefaultValue([1, 2])).toBe('1,2')
    expect(vm.setDefaultValue('abc')).toBe('abc')
    expect(vm.setDefaultValue(0)).toBe('0')
    wrapper.unmount()
  })
})

describe('onDefaultValueInput：空串折回 undefined，不把脏值固化进配置', () => {
  it('清空后 defaultValue 必须是 undefined（不是空串，也不是 "undefined"）', () => {
    const { vm, activeData, wrapper } = mountPanel(undefined)
    // 复现脏值：修复前输入框显示的 "undefined" 被续写后就长这样
    activeData.defaultValue = 'undefinedX'
    vm.onDefaultValueInput('')
    expect(activeData.defaultValue).toBeUndefined()
    wrapper.unmount()
  })

  it('从空框续写 "X" 得到的是干净字符串 "X"——不会带出 "undefined" 前缀', () => {
    const { vm, activeData, wrapper } = mountPanel(undefined)
    vm.onDefaultValueInput('')
    expect(activeData.defaultValue).toBeUndefined()
    vm.onDefaultValueInput('X')
    expect(activeData.defaultValue).toBe('X')
    wrapper.unmount()
  })

  it('数组种子被清空也折回 undefined，不残留空数组', () => {
    const { vm, activeData, wrapper } = mountPanel([1, 2])
    vm.onDefaultValueInput('')
    expect(activeData.defaultValue).toBeUndefined()
    wrapper.unmount()
  })
})
