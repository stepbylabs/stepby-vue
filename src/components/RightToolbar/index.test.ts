/**
 * RightToolbar 列显隐记忆的写入结局（b126 ⑤）。
 *
 * 立案的缺陷形状：`saveStorage()` 用 `try { cache.local.setJSON(...) } catch { DEV warn }` 包写入——
 * 而 `cache.local.setJSON` **从不抛错**，隐私模式 / 配额满时它返回 `false`。于是 catch 分支结构上
 * 不可达，生产里一个失败出口都没有：用户取消勾选的列在下次访问全回来，且一句解释都没有。
 *
 * 夹具形状 = 生产形状（㉓）：故障注入打在 `window.localStorage.setItem` 上（抛 QuotaExceededError），
 * 让真实通道自己降级成 `false`；**不**把 `cache.local.setJSON` 伪造成会抛。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { errorHub } from '@/utils/errorHub'
import { __resetPersistPromptForTest } from '@/utils/persistResult'

import RightToolbar from './index.vue'

const KEY = 'user-list-columns'

// 组件用真实 `useI18n()`（`@/i18n` 与 errorHub 都依赖 vue-i18n 本体，整包 mock 会把它们打空）；
// 这里只给一个最小实例，缺键回落到键名本身。
const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  missingWarn: false,
  fallbackWarn: false,
  messages: { 'zh-CN': {} }
})

const REAL_LOCAL = window.localStorage

/** 配额满：写抛 → 通道返回 false（不抛） */
function makeLocalWriteThrow(): void {
  const real = window.localStorage
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      }
    },
    configurable: true,
    writable: true
  })
}

/** 存储整个不可用（Safari 隐私模式：读属性就抛） */
function makeLocalUnavailable(): void {
  Object.defineProperty(window, 'localStorage', {
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
    configurable: true
  })
}

const EP_STUBS = {
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-tooltip': { template: '<div><slot /></div>' },
  'el-button': { props: ['icon'], template: '<button><slot /></button>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-dropdown': { template: '<div><slot /></div>' },
  'el-dropdown-menu': { template: '<div><slot /></div>' },
  'el-dropdown-item': { template: '<div><slot /></div>' },
  'el-checkbox': { props: ['label', 'modelValue'], template: '<label><slot /></label>' },
  'el-dialog': { template: '<div><slot /></div>' },
  'el-transfer': { template: '<div />' },
  Transition: false
}

function factory(columns: Record<string, { label: string; visible: boolean }>, storageKey = KEY) {
  return mount(RightToolbar, {
    props: { columns, storageKey, search: true, showPrint: false },
    global: { plugins: [i18n], stubs: EP_STUBS }
  })
}

/** 取 `<script setup>` 内部方法（VTU 在 DEV 下挂在 vm 上） */
function api(vm: ReturnType<typeof factory>) {
  return vm.vm as unknown as {
    saveStorage: () => boolean
    checkboxChange: (event: boolean, key: string) => void
    toggleCheckAll: () => void
  }
}

describe('components/RightToolbar · 列显隐记忆', () => {
  beforeEach(() => {
    localStorage.clear()
    __resetPersistPromptForTest()
    errorHub.clear()
    errorHub.setToastHandler(() => {})
  })

  afterEach(() => {
    errorHub.setToastHandler(null)
    errorHub.clear()
    Object.defineProperty(window, 'localStorage', { value: REAL_LOCAL, configurable: true, writable: true })
  })

  it('写成功：状态落盘且不说任何话', () => {
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    const vm = api(w)
    expect(vm.saveStorage()).toBe(true)
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ name: true, age: true })
    expect(errorHub.issues).toEqual([])
    w.unmount()
  })

  it('写失败（配额满）：必须可见，同一键只说一次', () => {
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    const vm = api(w)
    makeLocalWriteThrow()
    expect(vm.saveStorage()).toBe(false)
    expect(vm.saveStorage()).toBe(false)
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].count).toBe(1)
    expect(errorHub.issues[0].level).toBe('warning')
    w.unmount()
  })

  it('取消勾选这一列：当场生效保留（用户点的东西不能吞回去），持久化失败另有解释', () => {
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    const vm = api(w)
    makeLocalWriteThrow()
    vm.checkboxChange(false, 'age')
    expect(columns.age.visible).toBe(false)
    expect(errorHub.issues).toHaveLength(1)
    w.unmount()
  })

  it('全选/反选同样要把结局说出口（多列一次点满也只提示一次）', () => {
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    const vm = api(w)
    makeLocalWriteThrow()
    vm.toggleCheckAll()
    vm.toggleCheckAll()
    expect(errorHub.issues).toHaveLength(1)
    w.unmount()
  })

  it('挂载时按已保存的记忆恢复列显隐（写成功过的下次访问真的还在）', () => {
    localStorage.setItem(KEY, JSON.stringify({ name: false, age: true }))
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    expect(columns.name.visible).toBe(false)
    expect(columns.age.visible).toBe(true)
    expect(errorHub.issues).toEqual([])
    w.unmount()
  })

  it('脏记忆只接受真实布尔：字符串 "false" 不得被当成 truthy 显示该列（b502）', () => {
    localStorage.setItem(KEY, JSON.stringify({ name: 'false', age: 0 }))
    const columns = { name: { label: '名称', visible: true }, age: { label: '年龄', visible: true } }
    const w = factory(columns)
    expect(columns.name.visible).toBe(true)
    expect(columns.age.visible).toBe(true)
    w.unmount()
  })

  it('读侧：存储不可用时把"读不出上次保存的列显隐"说出来，只说一次（㊷①）', () => {
    makeLocalUnavailable()
    const columns = { name: { label: '名称', visible: true } }
    const w = factory(columns)
    // 第二个实例读同一键：不能再补第二句
    const w2 = factory({ age: { label: '年龄', visible: true } }, KEY)
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].level).toBe('warning')
    w.unmount()
    w2.unmount()
  })

  it('数组列（字符串 key）按数组下标切换显隐而非按 col.key 查找（b558）', () => {
    const columns = [
      { key: 'userName', label: '用户名', visible: true },
      { key: 'status', label: '状态', visible: true }
    ]
    const w = mount(RightToolbar, {
      props: { columns, storageKey: '', search: true, showColumnsType: 'checkbox' },
      global: { plugins: [i18n], stubs: EP_STUBS }
    })
    const vm = w.vm as unknown as {
      checkboxChange: (event: boolean, key: string | number) => void
      dataChange: (data: Array<string | number>) => void
    }
    vm.checkboxChange(false, 1)
    expect(columns[0].visible).toBe(true)
    expect(columns[1].visible).toBe(false)
    vm.checkboxChange(true, '0')
    expect(columns[0].visible).toBe(true)
    // 显式传列 key 仍可兜底命中
    vm.checkboxChange(false, 'status')
    expect(columns[1].visible).toBe(false)
    w.unmount()
  })

  it('穿梭框模式数组列按 transferData 下标隐藏/显示（b558）', () => {
    const columns = [
      { key: 'userName', label: '用户名', visible: true },
      { key: 'status', label: '状态', visible: true }
    ]
    const w = mount(RightToolbar, {
      props: { columns, storageKey: '', search: true, showColumnsType: 'transfer' },
      global: { plugins: [i18n], stubs: EP_STUBS }
    })
    const vm = w.vm as unknown as { dataChange: (data: Array<string | number>) => void }
    vm.dataChange([1])
    expect(columns[0].visible).toBe(true)
    expect(columns[1].visible).toBe(false)
    vm.dataChange([0])
    expect(columns[0].visible).toBe(false)
    expect(columns[1].visible).toBe(true)
    vm.dataChange([])
    expect(columns[0].visible).toBe(true)
    expect(columns[1].visible).toBe(true)
    w.unmount()
  })

  it('没传 storageKey 时不记忆、也不提示（不给自己造一个不存在的承诺）', () => {
    const w = mount(RightToolbar, {
      props: { columns: { name: { label: '名称', visible: true } }, storageKey: '' },
      global: { plugins: [i18n], stubs: EP_STUBS }
    })
    makeLocalWriteThrow()
    expect(api(w).saveStorage()).toBe(true)
    expect(errorHub.issues).toEqual([])
    w.unmount()
  })
})
