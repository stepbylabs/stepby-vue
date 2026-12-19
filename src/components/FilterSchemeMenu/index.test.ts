import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  listFilterSchemes: vi.fn(),
  listSharedFilterSchemes: vi.fn(),
  saveFilterScheme: vi.fn(),
  deleteFilterScheme: vi.fn()
}))
const modal = vi.hoisted(() => ({
  msgSuccess: vi.fn(),
  msgWarning: vi.fn(),
  msgError: vi.fn(),
  confirm: vi.fn(() => Promise.resolve())
}))

vi.mock('@/api/system/pref', () => api)
vi.mock('@/plugins/modal', () => ({ default: modal }))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params && params.name ? `${key}:${String(params.name)}` : key
  })
}))

import FilterSchemeMenu from './index.vue'
import { clearFilterSchemeCache, registerFilterContext, useFilterSchemes } from '@/composables/useFilterSchemes'
import type { SavedFilterScheme } from '@/types'

const scheme: SavedFilterScheme = {
  id: 'fs_1',
  pageKey: '/system/user',
  name: '启用账号',
  query: { status: '0', userName: 'admin' },
  updatedAt: 1700000000000
}

const ok = (data: SavedFilterScheme[]) => ({ code: 200, msg: 'ok', data })

const ElDropdownStub = defineComponent({
  name: 'ElDropdown',
  emits: ['command', 'visible-change'],
  setup(_, { slots }) {
    return () => h('div', { class: 'el-dropdown' }, [slots.default?.(), slots.dropdown?.()])
  }
})

const ElDialogStub = defineComponent({
  name: 'ElDialog',
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(props, { slots }) {
    return () => (props.modelValue ? h('div', { class: 'el-dialog' }, [slots.default?.(), slots.footer?.()]) : null)
  }
})

const ElInputStub = defineComponent({
  name: 'ElInput',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue', 'keyup'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        class: 'el-input',
        value: props.modelValue,
        onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
        onKeyup: (e: KeyboardEvent) => emit('keyup', e)
      })
  }
})

const ElCheckboxStub = defineComponent({
  name: 'ElCheckbox',
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(props, { slots, emit }) {
    return () =>
      h('label', { class: 'el-checkbox' }, [
        h('input', {
          type: 'checkbox',
          checked: props.modelValue,
          onChange: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).checked)
        }),
        slots.default?.()
      ])
  }
})

const ElSelectStub = defineComponent({
  name: 'ElSelect',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup(props, { slots, emit }) {
    return () =>
      h(
        'select',
        {
          class: 'el-select',
          value: props.modelValue,
          onChange: (e: Event) => emit('update:modelValue', (e.target as HTMLSelectElement).value)
        },
        slots.default?.()
      )
  }
})

const ElOptionStub = defineComponent({
  name: 'ElOption',
  props: { label: String, value: String },
  setup(props) {
    return () => h('option', { value: props.value }, props.label)
  }
})

const ElButtonStub = defineComponent({
  name: 'ElButton',
  emits: ['click'],
  setup(_, { slots, emit }) {
    return () => h('button', { class: 'el-button', onClick: (e: Event) => emit('click', e) }, slots.default?.())
  }
})

const passthrough = (name: string, tag = 'div') =>
  defineComponent({
    name,
    setup(_, { slots }) {
      return () => h(tag, slots.default?.())
    }
  })

function mountMenu() {
  return mount(FilterSchemeMenu, {
    global: {
      stubs: {
        ElTooltip: passthrough('ElTooltip'),
        ElDropdown: ElDropdownStub,
        ElDropdownMenu: passthrough('ElDropdownMenu', 'ul'),
        ElDropdownItem: passthrough('ElDropdownItem', 'li'),
        ElDialog: ElDialogStub,
        ElForm: passthrough('ElForm', 'form'),
        ElFormItem: passthrough('ElFormItem'),
        ElInput: ElInputStub,
        ElCheckbox: ElCheckboxStub,
        ElSelect: ElSelectStub,
        ElOption: ElOptionStub,
        ElButton: ElButtonStub,
        ElIcon: passthrough('ElIcon', 'i'),
        Filter: passthrough('Filter', 'i'),
        Plus: passthrough('Plus', 'i'),
        RefreshLeft: passthrough('RefreshLeft', 'i'),
        Setting: passthrough('Setting', 'i')
      }
    }
  })
}

describe('components/FilterSchemeMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearFilterSchemeCache()
    api.listFilterSchemes.mockResolvedValue(ok([]))
    api.listSharedFilterSchemes.mockResolvedValue(ok([]))
  })

  it('无活动列表上下文时不渲染入口', () => {
    const wrapper = mountMenu()
    expect(wrapper.find('.filter-scheme-trigger').exists()).toBe(false)
  })

  it('保存当前筛选：调用 saveFilterScheme 并提示成功', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0', userName: 'admin' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.saveFilterScheme.mockResolvedValueOnce(ok([scheme]))
    const wrapper = mountMenu()
    await flushPromises()
    expect(api.listFilterSchemes).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.filter-scheme-trigger').exists()).toBe(true)

    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    const input = wrapper.find('input.el-input')
    expect(input.exists()).toBe(true)
    await input.setValue('启用账号')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    expect(saveBtn).toBeTruthy()
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: false
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.saved:启用账号')
    expect(wrapper.find('.el-dialog').exists()).toBe(false)
    wrapper.unmount()
  })

  it('应用与删除已保存方案：上下文收到 query，删除走接口并刷新', async () => {
    const apply = vi.fn()
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply,
      reset: vi.fn()
    })
    api.listFilterSchemes.mockResolvedValue(ok([scheme]))
    api.deleteFilterScheme.mockResolvedValueOnce(ok([]))
    const wrapper = mountMenu()
    await flushPromises()
    expect(wrapper.find('.filter-scheme-count').text()).toBe('1')

    wrapper.findComponent(ElDropdownStub).vm.$emit('command', 'apply:fs_1')
    expect(apply).toHaveBeenCalledWith({ status: '0', userName: 'admin' })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.applied:启用账号')

    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    expect(wrapper.text()).toContain('启用账号')
    const deleteBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.delete'))
    expect(deleteBtn).toBeTruthy()
    await deleteBtn!.trigger('click')
    await flushPromises()
    expect(modal.confirm).toHaveBeenCalledWith('filterScheme.deleteConfirm:启用账号')
    expect(api.deleteFilterScheme).toHaveBeenCalledWith('fs_1')
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.deleted:启用账号')
    expect(wrapper.find('.filter-scheme-count').exists()).toBe(false)
    wrapper.unmount()
  })

  it('无筛选条件时保存入口禁用，不打开弹窗', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    expect(wrapper.find('.el-dialog').exists()).toBe(false)
    // 确认上下文确实处于无筛选状态
    expect(useFilterSchemes().activeContext.value?.hasActiveFilters()).toBe(false)
    wrapper.unmount()
  })

  it('保存弹窗勾选分享后随保存请求提交 shared:true', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.saveFilterScheme.mockResolvedValueOnce(ok([{ ...scheme, shared: true, ownerName: 'admin' }]))
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    await wrapper.find('input.el-input').setValue('团队方案')
    await wrapper.find('input[type="checkbox"]').setValue(true)
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: '团队方案',
      query: { status: '0' },
      shared: true,
      shareScope: 'tenant'
    })
    wrapper.unmount()
  })

  it('保存弹窗选择仅本部门共享后随请求提交 shareScope:department', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.saveFilterScheme.mockResolvedValueOnce(
      ok([{ ...scheme, shared: true, shareScope: 'department', ownerName: 'admin' }])
    )
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    await wrapper.find('input.el-input').setValue('部门方案')
    expect(wrapper.find('select.el-select').exists()).toBe(false)
    await wrapper.find('input[type="checkbox"]').setValue(true)
    await nextTick()
    const scopeSelect = wrapper.find('select.el-select')
    expect(scopeSelect.exists()).toBe(true)
    await scopeSelect.setValue('department')
    expect(wrapper.text()).toContain('filterScheme.shareDeptHint')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: '部门方案',
      query: { status: '0' },
      shared: true,
      shareScope: 'department'
    })
    wrapper.unmount()
  })

  it('下拉展示团队共享方案并可应用，应用时回传共享方案 query', async () => {
    const apply = vi.fn()
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply,
      reset: vi.fn()
    })
    const sharedScheme: SavedFilterScheme = {
      ...scheme,
      id: 'fs_shared',
      name: '团队启用',
      shared: true,
      ownerName: 'alice'
    }
    api.listSharedFilterSchemes.mockResolvedValue(ok([sharedScheme]))
    const wrapper = mountMenu()
    await flushPromises()
    expect(api.listSharedFilterSchemes).toHaveBeenCalledWith('/system/user')
    expect(wrapper.find('.filter-scheme-scope').text()).toBe('filterScheme.tenantTag')
    expect(wrapper.find('.filter-scheme-owner').text()).toBe('alice')
    expect(wrapper.find('.filter-scheme-count').text()).toBe('1')
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', 'applyShared:fs_shared')
    expect(apply).toHaveBeenCalledWith({ status: '0', userName: 'admin' })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.sharedApplied:团队启用')
    wrapper.unmount()
  })

  it('管理弹窗可分享与取消分享个人方案，并同步更新分享标识', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.listFilterSchemes.mockResolvedValue(ok([scheme]))
    api.saveFilterScheme.mockResolvedValueOnce(ok([{ ...scheme, shared: true, ownerName: 'admin' }]))
    api.saveFilterScheme.mockResolvedValueOnce(ok([{ ...scheme, shared: false }]))
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    expect(wrapper.find('.filter-scheme-shared-badge').exists()).toBe(false)

    const findShareBtn = () => wrapper.findAll('button').find((b) => b.text() === 'filterScheme.share')
    await findShareBtn()!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(1, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: true,
      shareScope: 'tenant'
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.sharedDone:启用账号')
    expect(wrapper.find('.filter-scheme-shared-badge').exists()).toBe(true)

    const findUnshareBtn = () => wrapper.findAll('button').find((b) => b.text() === 'filterScheme.unshare')
    await findUnshareBtn()!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(2, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: false
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.unsharedDone:启用账号')
    expect(wrapper.find('.filter-scheme-shared-badge').exists()).toBe(false)
    wrapper.unmount()
  })

  it('管理弹窗可切换已共享方案范围并更新范围标识与文案', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    const sharedTenant: SavedFilterScheme = {
      ...scheme,
      shared: true,
      shareScope: 'tenant',
      ownerName: 'admin'
    }
    api.listFilterSchemes.mockResolvedValue(ok([sharedTenant]))
    api.saveFilterScheme.mockResolvedValueOnce(ok([{ ...sharedTenant, shareScope: 'department' }]))
    api.saveFilterScheme.mockResolvedValueOnce(ok([{ ...sharedTenant, shareScope: 'tenant' }]))
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    expect(wrapper.find('.filter-scheme-shared-badge').text()).toBe('filterScheme.sharedBadge')

    const findScopeBtn = (key: string) => wrapper.findAll('button').find((b) => b.text() === key)
    await findScopeBtn('filterScheme.toDeptScope')!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(1, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: true,
      shareScope: 'department'
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.scopeToDeptDone:启用账号')
    expect(wrapper.find('.filter-scheme-shared-badge').text()).toBe('filterScheme.sharedDeptBadge')

    await findScopeBtn('filterScheme.toTenantScope')!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(2, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: true,
      shareScope: 'tenant'
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.scopeToTenantDone:启用账号')
    expect(wrapper.find('.filter-scheme-shared-badge').text()).toBe('filterScheme.sharedBadge')
    wrapper.unmount()
  })
})
