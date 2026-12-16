/**
 * 全局快捷键组合式函数
 * Copyright (c) 2026 Stepby
 *
 * 基于 @vueuse/core 的 useMagicKeys，无需新增依赖
 *
 * 支持的快捷键（默认）：
 * - ?             : 显示快捷键帮助面板
 * - Ctrl+K        : 打开命令面板（替代 HeaderSearch）
 * - Ctrl+Shift+F  : 切换全屏
 * - Ctrl+Shift+L  : 锁屏
 * - Ctrl+Shift+D  : 切换暗黑模式
 * - Ctrl+Shift+S  : 打开设置面板
 * - Ctrl+,        : 打开设置面板（macOS 风格）
 * - Ctrl+Shift+,  : 切换侧边栏折叠
 * - Alt+T         : 切换主题色（循环）
 *
 * 用户可在偏好设置中自定义快捷键
 * 用法：在 layout/index.vue 中调用 useGlobalHotkeys()
 */

import { useMagicKeys, whenever } from '@vueuse/core'
import { computed, watch, onBeforeUnmount, getCurrentInstance, type Ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import i18n from '@/i18n'
import useAppStore from '@/store/modules/app'
import useSettingsStore, { DEFAULT_HOTKEYS } from '@/store/modules/settings'
import useUserStore from '@/store/modules/user'
import { navigate } from '@/utils/navigation'
import { toggleFullscreen } from '@/utils/fullscreen'
import useLockStore from '@/store/modules/lock'
import modal from '@/plugins/modal'
import { isEditableTarget, shouldIgnoreGlobalHotkey } from '@/utils/keyboard'
import { formatHotkey } from '@/utils/hotkeys'

// 兼容既有导入点（views/tool/shortcuts 与单测）；实现已迁到零依赖的 utils/hotkeys
export { formatHotkey }

const KEY_TOKEN_ALIASES: Record<string, string[]> = {
  slash: ['/', '?'],
  comma: [',', '<'],
  period: ['.', '>'],
  semicolon: [';', ':'],
  quote: ["'", '"'],
  bracketleft: ['[', '{'],
  bracketright: [']', '}'],
  backslash: ['\\', '|'],
  minus: ['-', '_'],
  equal: ['=', '+'],
  plus: ['+'],
  backquote: ['`', '~'],
  space: [' '],
  left: ['arrowleft'],
  right: ['arrowright'],
  up: ['arrowup'],
  down: ['arrowdown'],
  escape: ['escape'],
  esc: ['escape'],
  enter: ['enter'],
  tab: ['tab'],
  delete: ['delete'],
  backspace: ['backspace']
}

interface HotkeySpec {
  key: string
  ctrl: boolean
  meta: boolean
  shift: boolean
  alt: boolean
}

/** 把 `ctrl_shift_k` 这类配置拆成"主键 + 修饰键"；空值/非法值返回 null */
function parseHotkey(keyName: string): HotkeySpec | null {
  const tokens = String(keyName || '')
    .toLowerCase()
    .split('_')
    .filter(Boolean)
  if (tokens.length === 0) return null
  const key = tokens.pop() as string
  return {
    key,
    ctrl: tokens.includes('ctrl'),
    meta: tokens.includes('meta'),
    shift: tokens.includes('shift'),
    alt: tokens.includes('alt')
  }
}

/**
 * 键盘事件是否命中指定快捷键。
 * 配置里要求的修饰键必须按下；未配置的 Ctrl/Meta 额外按下会拒绝（macOS 下 Ctrl 与 Cmd
 * 互作等效），Shift/Alt 不额外拒绝——`?` 依赖 Shift+/ 的物理事实，且 useMagicKeys 本身
 * 也不排斥额外修饰键。
 */
function matchesHotkey(
  event: Pick<KeyboardEvent, 'type' | 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  keyName: string,
  isMac: boolean
): boolean {
  if (event.type !== 'keydown') return false
  const spec = parseHotkey(keyName)
  if (!spec) return false
  const eventKey = String(event.key || '').toLowerCase()
  const aliases = KEY_TOKEN_ALIASES[spec.key]
  if (!(aliases ? aliases.includes(eventKey) : eventKey === spec.key)) return false
  // macOS 的 Cmd 是 ctrl_* 配置的等效键；bindWithMeta 已按同一口径绑定
  const ctrlPressed = isMac ? event.ctrlKey || event.metaKey : event.ctrlKey
  if (spec.ctrl && !ctrlPressed) return false
  if (!spec.ctrl && event.ctrlKey) return false
  if (spec.meta && !event.metaKey) return false
  if (!spec.meta && !(isMac && spec.ctrl) && event.metaKey) return false
  if (spec.shift && !event.shiftKey) return false
  if (spec.alt && !event.altKey) return false
  return true
}

/** HTML 转义：快捷键来自用户偏好，帮助框又用 dangerouslyUseHTMLString 渲染 */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

/** 快捷键帮助文案（函数式确保 i18n 响应式，语言切换后立即生效；组合键取用户当前生效配置） */
function getHotkeyHelp(active: Record<string, string>): string {
  const t = i18n.global.t
  const display = (action: string): string => (active[action] ? formatHotkey(active[action]) : '—')
  // 使用 shortcuts.helpItem + formatHotkey 组装，避免硬编码中文/默认组合键
  const items: Array<{ key: string; label: string }> = [
    { key: display('help'), label: t('shortcuts.helpItem.help') },
    { key: display('search'), label: t('shortcuts.helpItem.search') },
    { key: display('fullscreen'), label: t('shortcuts.helpItem.fullscreen') },
    { key: display('lockScreen'), label: t('shortcuts.helpItem.lockScreen') },
    { key: display('toggleDark'), label: t('shortcuts.helpItem.toggleDark') },
    { key: display('settings'), label: t('shortcuts.helpItem.settings') },
    { key: display('toggleSidebar'), label: t('shortcuts.helpItem.toggleSidebar') },
    { key: display('cycleTheme'), label: t('shortcuts.helpItem.cycleTheme') }
  ]
  const rows = items.map((it) => `<p><b>${escapeHtml(it.key)}</b> &nbsp;${escapeHtml(it.label)}</p>`).join('')
  return `<div style="line-height: 2;">${rows}</div>`
}

export function useGlobalHotkeys() {
  const appStore = useAppStore()
  const settingsStore = useSettingsStore()
  const userStore = useUserStore()
  const lockStore = useLockStore()

  // 合并默认快捷键和用户自定义快捷键
  const hotkeys = computed(() => ({
    ...DEFAULT_HOTKEYS,
    ...(settingsStore.userPrefs.customHotkeys || {})
  }))

  /** 最近一次 keydown 落在哪个元素（快捷键是 keydown 触发，焦点可能已被处理器挪走） */
  let lastKeyTarget: EventTarget | null = null

  // macOS 平台检测（jsdom/SSR 下 navigator 可能缺失，做安全兜底）
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent || '')

  const keys = useMagicKeys({
    passive: false,
    onEventFired(e) {
      if (e.type === 'keydown') lastKeyTarget = e.target
      // b114：焦点在可编辑目标时不抢默认手势——Quill 等编辑器的 Ctrl+K 是「插入链接」，
      // 抢掉 preventDefault 会让它失效；真正的动作抑制在 bind() 里做（两条腿缺一都不完整）。
      if (isEditableTarget(e.target)) return
      // b499：默认行为拦截必须跟随**当前配置的 search 组合键**。旧实现写死 `ctrl_k`，
      // 用户改成 Ctrl+J 后浏览器默认动作不再被拦截（命令面板仍会打开，但地址栏/下载等
      // 浏览器行为同时发生）。matchesHotkey 与绑定层共用同一份解析，避免两套严格度。
      if (matchesHotkey(e, hotkeys.value.search, isMac)) {
        e.preventDefault()
      }
    }
  })

  /**
   * b114：按键落在输入面里时不触发任何全局快捷键。
   * 真机取证：搜索框内按 `?` 会弹出「键盘快捷键」模态框且字符丢失，`Alt+T`/`Ctrl+Shift+D`
   * 会改掉主题，`Ctrl+Shift+L` 会在编辑途中锁屏——这些都是"用户的输入被全局副作用抢走"。
   * 判据取**事件目标**（这次按键真的落在哪）与**当前焦点**（按键被程序转发时目标可能是 body）。
   */
  function hotkeySuppressed(): boolean {
    return shouldIgnoreGlobalHotkey(lastKeyTarget, document.activeElement)
  }

  /** 待绑定的动作（handler 与是否补 macOS meta 变体）；配置变化时整组重绑 */
  const bindings: Array<{ action: string; handler: () => void; withMeta: boolean }> = []
  let bindingStops: Array<(() => void) | undefined> = []

  function bindRef(ref: Ref<boolean>, handler: () => void): (() => void) | undefined {
    return whenever(ref, () => {
      if (hotkeySuppressed()) return
      handler()
    })
  }

  /** 只登记动作，真正绑定留给 applyBindings（支持不重载页面即生效） */
  function register(action: string, handler: () => void, withMeta: boolean): void {
    bindings.push({ action, handler, withMeta })
  }

  function bind(action: string, handler: () => void): void {
    register(action, handler, false)
  }

  // macOS 下 Cmd 等效 Ctrl：useMagicKeys 不做平台映射（ctrl_k 只匹配左 Ctrl），
  // 故对 ctrl_* 快捷键额外绑定同名的 meta_* 变体（Cmd+K / Cmd+Shift+D 等）
  function bindWithMeta(action: string, handler: () => void): void {
    register(action, handler, true)
  }

  /**
   * 按当前 hotkeys 重新绑定。旧实现只在 setup 时解析一次 keyName：用户改了偏好后，
   * 旧组合键仍然生效、新组合键完全没绑（"保存成功但快捷键没变"）。
   */
  function applyBindings(): void {
    bindingStops.forEach((stop) => stop?.())
    bindingStops = []
    for (const binding of bindings) {
      const keyName = hotkeys.value[binding.action]
      if (!keyName || !keys[keyName as keyof typeof keys]) continue
      bindingStops.push(bindRef(keys[keyName as keyof typeof keys] as Ref<boolean>, binding.handler))
      if (!binding.withMeta || !isMac || !keyName.startsWith('ctrl_')) continue
      const metaName = 'meta_' + keyName.slice('ctrl_'.length)
      const metaRef = keys[metaName as keyof typeof keys]
      if (metaRef) bindingStops.push(bindRef(metaRef as Ref<boolean>, binding.handler))
    }
  }

  // ?：显示快捷键帮助面板
  bind('help', () => {
    ElMessageBox.alert(getHotkeyHelp(hotkeys.value), i18n.global.t('shortcuts.keyboardShortcuts'), {
      confirmButtonText: i18n.global.t('common.gotIt'),
      dangerouslyUseHTMLString: true,
      customClass: 'hotkeys-help-dialog'
    }).catch(() => {})
  })

  // Ctrl+K（macOS 为 Cmd+K）：打开命令面板（通过自定义事件触发，
  // 命令面板组件监听该事件；不再兜底点击 HeaderSearch，避免两者同时弹出）
  bindWithMeta('search', () => {
    window.dispatchEvent(new CustomEvent('stepby:open-command-palette'))
  })

  // Ctrl+Shift+F（macOS 为 Cmd+Shift+F）：切换全屏
  // b112：全屏是**会 reject 的通道**——被 iframe 策略拒绝 / 目标不可见 / 非用户手势时
  // 旧实现只写 `?.()`（挡不住拒绝），用户按了快捷键毫无反应且留下 unhandledrejection。
  bindWithMeta('fullscreen', async () => {
    const ok = await toggleFullscreen()
    if (!ok) modal.msgWarning(i18n.global.t('common.fullscreenFail'))
  })

  // Ctrl+Shift+L（macOS 为 Cmd+Shift+L）：锁屏
  bindWithMeta('lockScreen', () => {
    if (userStore.id) {
      lockStore.lockScreen(location.pathname + location.search)
      navigate('/lock')
    }
  })

  // Ctrl+Shift+D（macOS 为 Cmd+Shift+D）：切换暗黑模式
  bindWithMeta('toggleDark', () => {
    settingsStore.toggleTheme()
  })

  // Ctrl+Shift+S（macOS 为 Cmd+Shift+S）：打开设置面板
  bindWithMeta('settings', () => {
    const settingsBtn = document.querySelector(
      '.setting-trigger, .el-drawer__container[data-setting="true"], #setting-drawer'
    ) as HTMLElement
    if (settingsBtn) {
      settingsBtn.click()
    } else {
      modal.msgInfo(i18n.global.t('shortcuts.openSettingsTip'))
    }
  })

  // Ctrl+Shift+,（macOS 为 Cmd+Shift+,）：切换侧边栏折叠
  bindWithMeta('toggleSidebar', () => {
    appStore.toggleSideBar()
  })

  // Alt+T：循环切换主题色
  bind('cycleTheme', () => {
    const themes = ['#409EFF', '#13ce66', '#f56c6c', '#ffba00', '#909399', '#5ac8fa', '#ff5722']
    const current = settingsStore.theme
    const idx = themes.indexOf(current)
    const next = themes[(idx + 1) % themes.length]
    settingsStore.changeSetting({ key: 'theme', value: next })
  })

  // 配置变化后重绑，避免"偏好已保存但快捷键还是旧的"（setup 时只解析一次是旧缺陷）
  applyBindings()
  const stopHotkeysWatch = watch(hotkeys, applyBindings, { deep: true })
  // 单测会直接调用 composable（无组件实例）；只有真实 setup 才注册卸载钩子，
  // 否则 Vue 会为每个用例打一条 "no active component instance" 警告。
  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      stopHotkeysWatch()
      bindingStops.forEach((stop) => stop?.())
      bindingStops = []
    })
  }
}
