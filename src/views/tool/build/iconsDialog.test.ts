/**
 * b326 C2：图标选择器搜索词跨开关残留的可证伪回归锁。
 *
 * 立案：`destroy-on-close` 只清 DOM、不清 `key` ref。第一次搜索 "Search" 选中关闭后，
 * 第二次打开另一字段时搜索框仍是 "Search"、列表仍被筛窄，用户以为全集只有那几个图标。
 *
 * 不变量：每次开窗（el-dialog 的 `open` 事件，与 CodeTypeDialog / TreeNodeDialog 同族）
 * 把 key 归零、iconList 恢复为全集。
 */
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import IconsDialog from './IconsDialog.vue'
import * as iconCatalog from '@element-plus/icons-vue?catalog'

type DialogVm = {
  key: string
  iconList: string[]
}

const DialogStub = defineComponent({
  name: 'ElDialogStub',
  props: { modelValue: Boolean },
  emits: ['open', 'close'],
  setup(_props, { slots }) {
    return () => h('div', { class: 'dialog-stub' }, [slots.header?.(), slots.default?.()])
  }
})

const InputStub = defineComponent({
  name: 'ElInputStub',
  props: { modelValue: [String, Number] },
  emits: ['update:modelValue'],
  setup(_props, { slots }) {
    return () => h('div', { class: 'input-stub' }, slots.default?.())
  }
})

const stubs = {
  'el-dialog': DialogStub,
  'el-input': InputStub,
  'el-icon': defineComponent({
    setup(_props, { slots }) {
      return () => h('span', slots.default?.())
    }
  })
}

describe('IconsDialog：搜索视图状态必须随开窗复位', () => {
  it('搜索 "Search" 后关闭再重开：key 归零、iconList 恢复全集', async () => {
    const wrapper = mount(IconsDialog, { props: { modelValue: false }, global: { stubs } })
    const dialog = wrapper.findComponent(DialogStub)
    const vm = wrapper.vm as unknown as DialogVm
    const full = Object.keys(iconCatalog)
    expect(full.length, '目录全集必须非空（采集面自证）').toBeGreaterThan(10)
    expect(vm.iconList).toEqual(full)

    // 第一次开窗，搜索 "Search" 把列表筛窄
    dialog.vm.$emit('open')
    await nextTick()
    wrapper.findComponent(InputStub).vm.$emit('update:modelValue', 'Search')
    await nextTick()
    expect(vm.key).toBe('Search')
    expect(vm.iconList.length).toBeLessThan(full.length)
    expect(wrapper.findAll('li').length, 'DOM 候选数必须跟着筛窄').toBe(vm.iconList.length)

    // 关闭 → 重开：真实 el-dialog 开窗时会发 open（同族对话框都以它作复位挂点）
    await wrapper.setProps({ modelValue: false })
    await nextTick()
    await wrapper.setProps({ modelValue: true })
    dialog.vm.$emit('open')
    await nextTick()

    expect(vm.key, '搜索框必须清空').toBe('')
    expect(vm.iconList, '列表必须恢复全集').toEqual(full)
    expect(wrapper.findComponent(InputStub).props('modelValue'), '搜索框显示值必须为空').toBe('')
    expect(wrapper.findAll('li').length, 'DOM 候选数必须回到全集').toBe(full.length)
    wrapper.unmount()
  })
})
