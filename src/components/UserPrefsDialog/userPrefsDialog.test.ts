/**
 * 用户偏好保存的「持久化结局」回归锁（b141）。
 *
 * 立的案：`updateUserPrefs` 原先忽略 `cache.local.setJSON` 的布尔结果，而对话框无条件
 * 弹「偏好设置已保存」。存储不可用（Safari 隐私模式 / 配额满）时本次会话确实生效了，
 * 但下次启动会退回旧值——界面说"已保存"属于假成功（b89/b121「switched-not-persisted」同族）。
 *
 * 三条判据：
 * 1. 落盘成功 ⇒ 成功提示，且不得出现"未保存"警告；
 * 2. 落盘失败 ⇒ 警告文案（本次会话生效、下次启动恢复原值），且不得报成功；
 * 3. 两条路径都把整份表单交给 store（不是丢字段的部分更新），并关闭对话框。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'

const hoisted = vi.hoisted(() => ({
  msgSuccess: vi.fn(),
  msgWarning: vi.fn(),
  msgError: vi.fn(),
  updateUserPrefs: vi.fn(),
  store: {
    userPrefs: {
      tableDensity: 'default',
      autoRefreshInterval: 0,
      mobileTableCards: false,
      followSystemDark: false,
      watermarkEnabled: false,
      sessionTimeout: 0,
      tableColumns: {},
      tableColumnWidths: {},
      customHotkeys: {}
    }
  }
}))

vi.mock('@/store/modules/settings', () => ({
  default: () => ({ ...hoisted.store, updateUserPrefs: hoisted.updateUserPrefs }),
  DEFAULT_HOTKEYS: {
    help: 'shift_slash',
    search: 'ctrl_k',
    fullscreen: 'ctrl_shift_f',
    lockScreen: 'ctrl_shift_l',
    toggleDark: 'ctrl_shift_d',
    settings: 'ctrl_shift_s',
    toggleSidebar: 'ctrl_shift_comma',
    cycleTheme: 'alt_t'
  }
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a),
    msgWarning: (...a: unknown[]) => hoisted.msgWarning(...a),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('@/composables/useDialogDirtyGuard', () => ({
  useDialogDirtyGuard: () => ({ beforeClose: () => {}, cancel: () => {} })
}))

import UserPrefsDialog from './index.vue'

const stubs = {
  'el-dialog': {
    name: 'ElDialogStub',
    props: ['modelValue'],
    template: '<div class="dialog-stub"><slot /><slot name="footer" /></div>'
  },
  'el-form': { template: '<form><slot /></form>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-divider': { template: '<div><slot /></div>' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio': { template: '<label><slot /></label>' },
  'el-switch': { template: '<span />' },
  'el-input-number': { template: '<input />' },
  'el-input': {
    props: ['modelValue', 'placeholder', 'readonly'],
    template: '<input :value="modelValue" :placeholder="placeholder" :readonly="readonly" />'
  },
  'el-button': {
    props: ['loading', 'type'],
    emits: ['click'],
    template: '<button class="btn-stub" :data-type="type" @click="$emit(\'click\')"><slot /></button>'
  }
}

async function mountOpen() {
  const w = mount(UserPrefsDialog, { global: { stubs } })
  ;(w.vm as unknown as { open: () => void }).open()
  await nextTick()
  return w
}

function saveButton(w: Awaited<ReturnType<typeof mountOpen>>) {
  return w.findAll('.btn-stub').find((b) => b.text().includes('userPrefs.save'))!
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('用户偏好保存：持久化结局必须可见（b141）', () => {
  it('落盘成功 ⇒ 成功提示且无"未保存"警告', async () => {
    hoisted.updateUserPrefs.mockReturnValue(true)
    const w = await mountOpen()

    await saveButton(w).trigger('click')
    await flushPromises()

    expect(hoisted.updateUserPrefs).toHaveBeenCalledTimes(1)
    expect(hoisted.msgSuccess).toHaveBeenCalledTimes(1)
    expect(hoisted.msgWarning).not.toHaveBeenCalled()
    expect(w.findComponent({ name: 'ElDialogStub' }).props('modelValue')).toBe(false)
  })

  /**
   * b150（b125 ⑤）：同一次失败只许一条提示。
   *
   * 改造前这里会自己补一句 `saveNotPersisted`，而 store 侧的唯一出口在结局为 false 时
   * 已经经 `errorHub` 说了"浏览器没能保存「用户偏好设置」…"——两句措辞不同、去重各一套，
   * 用户看到的是同一件事弹两次。现在对话框只保留**成功**话术的闸（失败时不得报成功），
   * 失败那句话由通道说。`msgWarning` 不得被调用是这一条的判据，不是"顺手没断言"。
   */
  it('落盘失败 ⇒ 不得报成功，也不得自己补第二句（失败由唯一出口说）', async () => {
    hoisted.updateUserPrefs.mockReturnValue(false)
    const w = await mountOpen()

    await saveButton(w).trigger('click')
    await flushPromises()

    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
    expect(hoisted.msgWarning, '同一次失败只许一条提示（b125 ⑤）').not.toHaveBeenCalled()
    // 偏好本次会话已生效 ⇒ 对话框照常关闭（失败不等于"这次操作没做"）
    expect(w.findComponent({ name: 'ElDialogStub' }).props('modelValue')).toBe(false)
  })

  it('提交的是整份表单偏好（不是丢字段的部分更新），并关闭对话框', async () => {
    hoisted.updateUserPrefs.mockReturnValue(true)
    const w = await mountOpen()

    await saveButton(w).trigger('click')
    await flushPromises()

    const payload = hoisted.updateUserPrefs.mock.calls[0][0] as Record<string, unknown>
    expect(payload.autoRefreshInterval).toBe(0)
    expect(payload.tableDensity).toBe('default')
    expect(payload).not.toHaveProperty('defaultPageSize')
    expect(payload).not.toHaveProperty('defaultSortOrder')
    expect(payload).not.toHaveProperty('timezone')
    expect(w.findComponent({ name: 'ElDialogStub' }).props('modelValue')).toBe(false)
  })

  it('快捷键录入写入 customHotkeys 并随整份偏好保存', async () => {
    hoisted.updateUserPrefs.mockReturnValue(true)
    const w = await mountOpen()

    const input = w.find('input[aria-label="userPrefs.shortcutAria"]')
    await input.trigger('keydown', {
      key: 'J',
      code: 'KeyJ',
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false
    })
    await saveButton(w).trigger('click')
    await flushPromises()

    const payload = hoisted.updateUserPrefs.mock.calls[0][0] as { customHotkeys: Record<string, string> }
    expect(payload.customHotkeys.search).toBe('ctrl_j')
  })

  it('冲突的组合键（同主键）被拒绝：提示冲突且第二个动作不写入', async () => {
    hoisted.updateUserPrefs.mockReturnValue(true)
    const w = await mountOpen()
    const inputs = w.findAll('input[aria-label="userPrefs.shortcutAria"]')

    const first = {
      key: 'J',
      code: 'KeyJ',
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false
    }
    // ctrl_j 与 ctrl_shift_j 在 useMagicKeys 下会同时触发，必须按冲突处理
    const overlapping = { ...first, shiftKey: true }
    await inputs[0].trigger('keydown', first)
    await inputs[1].trigger('keydown', overlapping)
    expect(hoisted.msgWarning).toHaveBeenCalledWith('userPrefs.shortcutConflict')

    await saveButton(w).trigger('click')
    await flushPromises()
    const payload = hoisted.updateUserPrefs.mock.calls[0][0] as { customHotkeys: Record<string, string> }
    expect(payload.customHotkeys.search).toBe('ctrl_j')
    expect(payload.customHotkeys.help).toBeUndefined()
  })
})
