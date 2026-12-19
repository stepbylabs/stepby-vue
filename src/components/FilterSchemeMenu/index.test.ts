import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, type PropType } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  listFilterSchemes: vi.fn(),
  listSharedFilterSchemes: vi.fn(),
  saveFilterScheme: vi.fn(),
  deleteFilterScheme: vi.fn(),
  listFilterSchemeShareOptions: vi.fn(),
  transferFilterScheme: vi.fn()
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
  props: {
    modelValue: { type: [String, Number, Array] as PropType<string | number | number[]>, default: '' },
    multiple: Boolean
  },
  emits: ['update:modelValue'],
  setup(props, { slots, emit }) {
    return () =>
      h(
        'select',
        {
          class: 'el-select',
          multiple: props.multiple,
          value: props.modelValue,
          onChange: (e: Event) => {
            const target = e.target as HTMLSelectElement
            if (!props.multiple) {
              emit('update:modelValue', target.value)
              return
            }
            const values = Array.from(target.selectedOptions).map((opt) =>
              /^\d+$/.test(opt.value) ? Number(opt.value) : opt.value
            )
            emit('update:modelValue', values)
          }
        },
        slots.default?.()
      )
  }
})

const ElOptionStub = defineComponent({
  name: 'ElOption',
  props: { label: String, value: [String, Number] },
  setup(props) {
    return () => h('option', { value: String(props.value) }, props.label)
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
    api.listFilterSchemeShareOptions.mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: {
        users: [
          { userId: 201, userName: 'bob', nickName: 'Bob' },
          { userId: 202, userName: 'carol', nickName: '' }
        ],
        roles: [{ roleId: 301, roleName: 'Ops', roleKey: 'ops' }]
      }
    })
    api.transferFilterScheme.mockResolvedValue(ok([]))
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

  it('保存弹窗选择指定用户/角色共享：提交自定义 ACL 列表', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.saveFilterScheme.mockResolvedValueOnce(
      ok([
        {
          ...scheme,
          shared: true,
          shareScope: 'custom',
          sharedUserIds: [201],
          sharedRoleIds: [301],
          ownerName: 'admin'
        }
      ])
    )
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    await wrapper.find('input.el-input').setValue('定制方案')
    await wrapper.find('input[type="checkbox"]').setValue(true)
    await wrapper.find('select.el-select').setValue('custom')
    await flushPromises()

    expect(wrapper.text()).toContain('filterScheme.shareCustomHint')
    expect(api.listFilterSchemeShareOptions).toHaveBeenCalled()
    const selects = wrapper.findAllComponents(ElSelectStub)
    expect(selects.length).toBe(3)
    selects[1].vm.$emit('update:modelValue', [201])
    selects[2].vm.$emit('update:modelValue', [301])
    await nextTick()
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: '定制方案',
      query: { status: '0' },
      shared: true,
      shareScope: 'custom',
      sharedUserIds: [201],
      sharedRoleIds: [301]
    })
    wrapper.unmount()
  })

  it('指定用户/角色共享未选目标时阻止提交并提示', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    await wrapper.find('input.el-input').setValue('空目标方案')
    await wrapper.find('input[type="checkbox"]').setValue(true)
    await wrapper.find('select.el-select').setValue('custom')
    await flushPromises()
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(modal.msgWarning).toHaveBeenCalledWith('filterScheme.shareTargetRequired')
    expect(api.saveFilterScheme).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('保存弹窗本部门共享勾选包含子部门后提交 includeSubDepts:true', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ status: '0' }),
      hasActiveFilters: () => true,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.saveFilterScheme.mockResolvedValueOnce(
      ok([{ ...scheme, shared: true, shareScope: 'department', includeSubDepts: true, ownerName: 'admin' }])
    )
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__save__')
    await nextTick()
    await wrapper.find('input.el-input').setValue('部门及子部门方案')
    await wrapper.find('input[type="checkbox"]').setValue(true)
    await wrapper.find('select.el-select').setValue('department')
    await nextTick()
    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    expect(checkboxes.length).toBe(2)
    await checkboxes[1].setValue(true)
    expect(wrapper.text()).toContain('filterScheme.shareDeptSubHint')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: '部门及子部门方案',
      query: { status: '0' },
      shared: true,
      shareScope: 'department',
      includeSubDepts: true
    })
    wrapper.unmount()
  })

  it('团队共享区按自定义/含子部门范围展示对应标签', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.listSharedFilterSchemes.mockResolvedValue(
      ok([
        {
          ...scheme,
          id: 'fs_custom',
          name: '指定方案',
          shared: true,
          shareScope: 'custom',
          sharedUserIds: [201],
          ownerName: 'bob'
        },
        {
          ...scheme,
          id: 'fs_dept_sub',
          name: '子部门方案',
          shared: true,
          shareScope: 'department',
          includeSubDepts: true,
          ownerName: 'carol'
        }
      ])
    )
    const wrapper = mountMenu()
    await flushPromises()
    const tags = wrapper.findAll('.filter-scheme-scope').map((item) => item.text())
    expect(tags).toEqual(['filterScheme.customTag', 'filterScheme.deptSubTag'])
    wrapper.unmount()
  })

  it('管理弹窗展示扩展共享徽标，自定义方案不展示不明确的范围切换按钮', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.listFilterSchemes.mockResolvedValue(
      ok([
        {
          ...scheme,
          id: 'fs_dept_sub',
          name: '子部门方案',
          shared: true,
          shareScope: 'department',
          includeSubDepts: true,
          ownerName: 'admin'
        },
        {
          ...scheme,
          id: 'fs_custom',
          name: '指定方案',
          shared: true,
          shareScope: 'custom',
          sharedUserIds: [201],
          sharedRoleIds: [301],
          ownerName: 'admin'
        }
      ])
    )
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    const badges = wrapper.findAll('.filter-scheme-shared-badge').map((item) => item.text())
    expect(badges).toEqual(['filterScheme.sharedDeptSubBadge', 'filterScheme.sharedCustomBadge'])
    const buttonTexts = wrapper.findAll('button').map((item) => item.text())
    expect(buttonTexts.filter((text) => text === 'filterScheme.toTenantScope').length).toBe(1)
    expect(buttonTexts.filter((text) => text === 'filterScheme.toDeptScope').length).toBe(0)
    expect(buttonTexts.filter((text) => text === 'filterScheme.shareSettings').length).toBe(2)
    wrapper.unmount()
  })

  it('管理弹窗转移方案：选择同租户用户后调用转移接口并刷新共享列表', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    api.listFilterSchemes.mockResolvedValue(ok([{ ...scheme, shared: true, ownerName: 'admin' }]))
    api.transferFilterScheme.mockResolvedValueOnce(ok([]))
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    const transferBtn = wrapper.findAll('button').find((b) => b.text() === 'filterScheme.transfer')
    expect(transferBtn).toBeTruthy()
    await transferBtn!.trigger('click')
    await flushPromises()
    expect(api.listFilterSchemeShareOptions).toHaveBeenCalled()
    const transferSelect = wrapper.findComponent(ElSelectStub)
    expect(transferSelect.exists()).toBe(true)
    transferSelect.vm.$emit('update:modelValue', 201)
    await nextTick()
    const confirmBtn = wrapper.findAll('button').find((b) => b.text() === 'filterScheme.transferConfirm')
    expect(confirmBtn).toBeTruthy()
    await confirmBtn!.trigger('click')
    await flushPromises()
    expect(api.transferFilterScheme).toHaveBeenCalledWith({ schemeId: 'fs_1', targetUserId: 201 })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.transferred:启用账号')
    expect(api.listSharedFilterSchemes).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('管理弹窗共享设置：编辑已有自定义方案保留 id/query 并更新目标，切换全租户时不携带自定义列表', async () => {
    registerFilterContext({
      pageKey: '/system/user',
      snapshot: () => ({ userName: 'current-open-page-filter' }),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    })
    const customShared: SavedFilterScheme = {
      ...scheme,
      shared: true,
      shareScope: 'custom',
      sharedUserIds: [201],
      sharedRoleIds: [],
      ownerName: 'admin'
    }
    api.listFilterSchemes.mockResolvedValue(ok([customShared]))
    api.saveFilterScheme.mockResolvedValueOnce(
      ok([{ ...customShared, sharedUserIds: [201, 202], sharedRoleIds: [301] }])
    )
    api.saveFilterScheme.mockResolvedValueOnce(
      ok([{ ...scheme, shared: true, shareScope: 'tenant', ownerName: 'admin' }])
    )
    const wrapper = mountMenu()
    await flushPromises()
    wrapper.findComponent(ElDropdownStub).vm.$emit('command', '__manage__')
    await nextTick()
    const openShareSettings = async () => {
      const btn = wrapper.findAll('button').find((b) => b.text() === 'filterScheme.shareSettings')
      await btn!.trigger('click')
      await flushPromises()
    }
    await openShareSettings()
    expect(wrapper.findAll('input.el-input').length).toBe(0)
    expect(wrapper.text()).toContain('启用账号')
    let selects = wrapper.findAllComponents(ElSelectStub)
    expect(selects.length).toBe(3)
    expect(selects[1].props('modelValue')).toEqual([201])
    selects[1].vm.$emit('update:modelValue', [201, 202])
    selects[2].vm.$emit('update:modelValue', [301])
    await nextTick()
    let saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(1, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: true,
      shareScope: 'custom',
      sharedUserIds: [201, 202],
      sharedRoleIds: [301]
    })
    expect(modal.msgSuccess).toHaveBeenCalledWith('filterScheme.shareSettingsSaved:启用账号')

    await openShareSettings()
    selects = wrapper.findAllComponents(ElSelectStub)
    await selects[0].vm.$emit('update:modelValue', 'tenant')
    await nextTick()
    saveBtn = wrapper.findAll('button').find((b) => b.text().includes('filterScheme.save'))
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(api.saveFilterScheme).toHaveBeenNthCalledWith(2, {
      id: 'fs_1',
      pageKey: '/system/user',
      name: '启用账号',
      query: { status: '0', userName: 'admin' },
      shared: true,
      shareScope: 'tenant'
    })
    wrapper.unmount()
  })
})
