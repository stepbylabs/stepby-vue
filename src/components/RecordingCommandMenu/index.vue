<template>
  <!-- b 链路：全局右键快捷任务菜单。
       只在右键目标落入 [data-recording-command-zone] 区域时激活，不劫持浏览器原生右键。
       a11y：role=menu + menuitem/tabindex/Enter，打开聚焦首项，Esc/外部点击/滚动关闭并归还焦点。 -->
  <Transition name="fade-slide">
    <ul
      v-show="visible"
      ref="menuRef"
      :style="{ left: left + 'px', top: top + 'px', zIndex: menuZ }"
      class="rec-cmd-menu"
      role="menu"
      :aria-label="t('recordingCommand.contextMenuLabel')"
      @keydown="onMenuKeydown"
      @focusout="onMenuFocusout"
    >
      <li class="rec-cmd-title" role="presentation">{{ t('recordingCommand.contextMenuLabel') }}</li>
      <li v-if="commands.length === 0" class="rec-cmd-empty" role="presentation">
        {{ t('recordingCommand.noCommands') }}
      </li>
      <li
        v-for="(cmd, idx) in commands"
        :key="cmd.commandId"
        role="menuitem"
        :tabindex="idx === activeIndex ? 0 : -1"
        :aria-label="cmd.name"
        :aria-disabled="isArchived(cmd) || undefined"
        :class="{ 'rec-cmd-disabled': isArchived(cmd) }"
        :title="isArchived(cmd) ? t('recordingCommand.archivedHint') : undefined"
        @click="onRun(cmd)"
        @keydown.enter.prevent="onRun(cmd)"
        @keydown.space.prevent="onRun(cmd)"
      >
        <el-icon class="rec-cmd-icon"><component :is="iconFor(cmd)" /></el-icon>
        <span class="rec-cmd-label">{{ cmd.name }}</span>
        <span v-if="isArchived(cmd)" class="rec-cmd-hint">{{ t('recordingCommand.archivedHint') }}</span>
        <span v-else-if="!cmd.recordingName" class="rec-cmd-hint">{{ t('recordingCommand.emptyBinding') }}</span>
      </li>
    </ul>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { ElMessage, useZIndex } from 'element-plus'
import type { Component } from 'vue'
// b328：图标名域是有限的（编辑器只从 COMMAND_ICON_CHOICES 选），用具名白名单解析。
// 用命名空间会把 293 个图标拉进与首屏共享的 chunk；用 `?catalog` 全量实例则会把
// 41.5KB 全集挂在 layout 的静态依赖上（每个已登录页都下）。两者都不对。
import { resolveCommandIcon } from '@/components/RecordingCommand/commandIcons'
import useRecordingCommandStore from '@/store/modules/recordingCommand'
import { useCommandRun } from '@/composables/useCommandRun'
import { useWindowResize } from '@/composables/useWindowResize'
import { isImeComposing } from '@/utils/keyboard'
import type { RecordingCommand } from '@/api/tool/recordingCommand'

const { t } = useI18n()
const route = useRoute()
const store = useRecordingCommandStore()

const visible = ref(false)
const left = ref(0)
const top = ref(0)
const menuRef = useTemplateRef<HTMLElement>('menuRef')

// b352：z-index 走 EP 弹层池且**显示时**取号——原硬编码 3100 是静态值，EP 弹层池
// 单调递增，长会话累计超 3100 后已打开的弹层会压住本菜单（b347 TaskProgress 同案）。
// 删除 CSS 里的 z-index: 3100。
const { nextZIndex } = useZIndex()
const menuZ = ref<number>(2000)
watch(visible, (on) => {
  if (on) menuZ.value = nextZIndex()
})
/** 当前高亮项（roving tabindex：仅活动项进 Tab 序列，方向键切换） */
const activeIndex = ref(0)
/** 打开菜单前的焦点元素，关闭时归还 */
let triggerEl: HTMLElement | null = null
/** 触屏长按兜底：contextmenu 事件在触摸设备上派发不可靠，长按 450ms 触发同一菜单 */
let longPressTimer: ReturnType<typeof setTimeout> | null = null
const LONG_PRESS_MS = 450
/** 手指移动超过该距离视为滚动，取消长按（避免滚动页面时误弹菜单） */
const LONG_PRESS_MOVE_TOLERANCE = 10
let touchStart: { x: number; y: number } | null = null

function cancelLongPress(): void {
  if (longPressTimer !== null) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
  touchStart = null
}

/**
 * 触屏长按：把 touch 起点合成为一次右键判据。
 * contextmenu 在触屏上因浏览器/元素而异（Android Chrome 长按多数派发，iOS Safari 对普通
 * 元素常不派发），placement=context 的命令在触屏上会完全不可达 ⇒ 这里显式兜底。
 */
function onTouchStart(e: TouchEvent): void {
  const touch = e.touches.item(0)
  if (!touch) return
  const target = e.target
  if (!(target instanceof Element)) return
  if (!target.closest('[data-recording-command-zone]')) return
  if (target.closest('input, textarea, [contenteditable="true"]')) return
  cancelLongPress()
  touchStart = { x: touch.clientX, y: touch.clientY }
  longPressTimer = setTimeout(() => {
    longPressTimer = null
    const path = String(route.path || '')
    const x = touch.clientX
    const y = touch.clientY
    // 与右键同一判据；长按触发时可能仍在加载，走同一异步回填分支
    const show = () => {
      if (hasCommandsAt(path)) openAt(x, y, target)
    }
    if (store.loaded) show()
    else
      void store
        .load()
        .then(show)
        .catch(() => {}) // 拦截器已提示；孤儿链守卫要求终端认领
  }, LONG_PRESS_MS)
}

function onTouchMove(e: TouchEvent): void {
  if (!touchStart) return
  const touch = e.touches.item(0)
  if (!touch) return
  if (
    Math.abs(touch.clientX - touchStart.x) > LONG_PRESS_MOVE_TOLERANCE ||
    Math.abs(touch.clientY - touchStart.y) > LONG_PRESS_MOVE_TOLERANCE
  ) {
    cancelLongPress() // 在滚动，不是长按
  }
}

/** 当前路由下可见的命令（store 数据 + scope 过滤，单一事实源） */
const commands = computed(() => store.commandsForRoute(String(route.path || '')))

/** 图标：配置名不在白名单里时回退到播放图标，避免 undefined 组件渲染告警 */
function iconFor(cmd: RecordingCommand): Component {
  return resolveCommandIcon(cmd.icon)
}

/** 菜单定位：贴着右键点，但不越出视口右下边界 */
function positionAt(clientX: number, clientY: number): void {
  void nextTick(() => {
    const el = menuRef.value
    const w = el?.offsetWidth ?? 200
    const h = el?.offsetHeight ?? 120
    left.value = Math.max(4, Math.min(clientX, window.innerWidth - w - 8))
    top.value = Math.max(4, Math.min(clientY, window.innerHeight - h - 8))
  })
}

/** 长按/右键命中判断后是否真有命令可显示（含未加载时的异步预取） */
function hasCommandsAt(path: string): boolean {
  return store.commandsForRoute(path).length > 0
}

function onContextMenu(e: MouseEvent): void {
  const target = e.target
  if (!(target instanceof Element)) return
  // 白名单：只在声明了命令区的容器内激活
  if (!target.closest('[data-recording-command-zone]')) return
  // 输入框/可编辑区仍用原生右键，避免打断复制粘贴
  if (target.closest('input, textarea, [contenteditable="true"]')) return

  const path = String(route.path || '')
  const x = e.clientX
  const y = e.clientY
  if (store.loaded) {
    // 已加载：同步判空，有命令才拦截原生菜单（无命令时不打扰用户）
    if (!hasCommandsAt(path)) return
    e.preventDefault()
    openAt(x, y, target)
  } else {
    // 首次竞态：先拦截原生菜单 + 预加载，加载完成后回填再决定是否显示
    e.preventDefault()
    void store
      .load()
      .then(() => {
        if (!hasCommandsAt(path)) return
        openAt(x, y, target)
      })
      .catch(() => {}) // 拦截器已提示；孤儿链守卫要求终端认领
  }
}

/** 统一开启菜单（定位 + 焦点 + 活动项归零）；原生菜单在 onContextMenu 已阻止 */
function openAt(clientX: number, clientY: number, target: Element): void {
  triggerEl = target instanceof HTMLElement ? target : null
  activeIndex.value = 0
  left.value = clientX
  top.value = clientY
  visible.value = true
  positionAt(clientX, clientY)
}

/** 命令执行：启动 + 有界轮询取终态（WS 断线时仍有反馈），与工作台共用 useCommandRun */
const { runAndWatch, invalidate: invalidateRun } = useCommandRun()

/** 绑定的录制已归档 ⇒ 禁点（b406：菜单内直接可见，点了才 400 是伪装可执行） */
function isArchived(cmd: RecordingCommand): boolean {
  return cmd.recordingStatus === 'archived'
}

async function onRun(cmd: RecordingCommand): Promise<void> {
  if (isArchived(cmd)) return
  closeMenu()
  // b406：终态通知收敛到 useCommandRun 单源（含失败/超时的"查看回放明细"跳转），
  // 本组件只保留启动即时提示
  await runAndWatch(cmd, (started) =>
    ElMessage.success(t('recordingCommand.started', { name: cmd.name, total: started.total }))
  )
}

function closeMenu(): void {
  if (!visible.value) return
  visible.value = false
  // 焦点归还给触发元素（若仍在文档中）
  if (triggerEl && document.contains(triggerEl)) {
    triggerEl.focus?.()
  }
  triggerEl = null
}

function onDocumentClick(e: MouseEvent): void {
  if (!visible.value) return
  const target = e.target
  if (menuRef.value && target instanceof Node && menuRef.value.contains(target)) return
  closeMenu()
}

function onKeydown(e: KeyboardEvent): void {
  if (!visible.value) return
  // b114 同款判据：输入法组合态的 Esc = 取消候选，不得顺带关菜单
  if (isImeComposing(e)) return
  if (e.key === 'Escape') {
    e.preventDefault()
    closeMenu()
  }
}

/** roving tabindex 焦点跟随活动项 */
function focusActive(): void {
  void nextTick(() => {
    const items = menuRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    items?.item(activeIndex.value)?.focus()
  })
}

/**
 * role=menu 的方向键导航（WAI-ARIA 惯例）：↑↓ 移动、Home/End 跳首尾、Esc 关闭。
 * 此前只处理 Escape，每个 menuitem 都 tabindex=0 ⇒ Tab 逐个穿过且可 Tab 出菜单不关闭，
 * 与 CommandPalette 的 combobox 键盘范式不一致；改为 roving tabindex + 方向键。
 */
function onMenuKeydown(e: KeyboardEvent): void {
  if (!visible.value) return
  const count = commands.value.length
  if (count === 0) return
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      activeIndex.value = (activeIndex.value + 1) % count
      focusActive()
      break
    case 'ArrowUp':
      e.preventDefault()
      activeIndex.value = (activeIndex.value - 1 + count) % count
      focusActive()
      break
    case 'Home':
      e.preventDefault()
      activeIndex.value = 0
      focusActive()
      break
    case 'End':
      e.preventDefault()
      activeIndex.value = count - 1
      focusActive()
      break
  }
}

/** roving tabindex 下 Tab/Shift+Tab 离开菜单 ⇒ 菜单失去焦点链，关闭并归还焦点（WAI-ARIA menu 惯例） */
function onMenuFocusout(e: FocusEvent): void {
  if (!visible.value) return
  const next = e.relatedTarget
  if (menuRef.value && next instanceof Node && menuRef.value.contains(next)) return
  closeMenu()
}

/** 打开后把焦点放进第一个 menuitem（与 TagsView/ContextMenu、CommandPalette 同一范式） */
watch(
  () => visible.value,
  (vis) => {
    if (!vis) return
    focusActive()
  }
)

onMounted(() => {
  // 全局常驻组件：挂载即预加载命令，让首次右键走同步分支（竞态窗口最小化）。
  // b615：失败提示由拦截器统一给出，这里必须 catch 收口，否则预加载失败会成为未处理拒绝。
  void store.load().catch(() => {})
  document.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('touchstart', onTouchStart, { passive: true })
  document.addEventListener('touchmove', onTouchMove, { passive: true })
  document.addEventListener('touchend', cancelLongPress, { passive: true })
  document.addEventListener('touchcancel', cancelLongPress, { passive: true })
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('scroll', closeMenu, true)
})
// b322：resize 走 useWindowResize 单一通道（注册/解绑生命周期归通道；
// 对非缓存的全局组件完全透明）——不再手写 add/removeEventListener。
useWindowResize(closeMenu)
onBeforeUnmount(() => {
  invalidateRun()
  cancelLongPress()
  document.removeEventListener('contextmenu', onContextMenu)
  document.removeEventListener('touchstart', onTouchStart)
  document.removeEventListener('touchmove', onTouchMove)
  document.removeEventListener('touchend', cancelLongPress)
  document.removeEventListener('touchcancel', cancelLongPress)
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('scroll', closeMenu, true)
  window.removeEventListener('resize', closeMenu)
})
</script>

<style lang="scss" scoped>
.rec-cmd-menu {
  margin: 0;
  background: var(--el-bg-color-overlay, #fff);
  position: fixed;
  list-style-type: none;
  padding: 5px 0;
  border-radius: 6px;
  font-size: 12px;
  color: var(--el-text-color-primary, #333);
  box-shadow: 2px 2px 12px 0 rgba(0, 0, 0, 0.18);
  border: 1px solid var(--el-border-color-light, #e4e7ed);
  min-width: 180px;
  max-width: 280px;
  /* 命令数量不受控（用户可配任意多条）：视口高度兜底，防菜单戳出屏幕底部 */
  max-height: calc(100vh - 16px);
  overflow-y: auto;

  li {
    margin: 0;
    padding: 7px 14px;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;

    &:not(.rec-cmd-title):not(.rec-cmd-empty):hover,
    &:not(.rec-cmd-title):not(.rec-cmd-empty):focus-visible {
      background: var(--el-fill-color-light, #f5f7fa);
      outline: none;
    }

    /* b406：绑定录制的 archived 禁点态（aria-disabled 可聚焦，title 说明原因） */
    &.rec-cmd-disabled {
      cursor: not-allowed;
      opacity: 0.55;

      .rec-cmd-icon {
        color: var(--el-text-color-placeholder, #c0c4cc);
      }
    }
  }

  .rec-cmd-title {
    font-size: 11px;
    color: var(--el-text-color-secondary, #909399);
    padding-bottom: 5px;
    border-bottom: 1px solid var(--el-border-color-lighter, #ebeef5);
    margin-bottom: 3px;
    cursor: default;
  }

  .rec-cmd-empty {
    color: var(--el-text-color-placeholder, #c0c4cc);
    cursor: default;
  }

  .rec-cmd-icon {
    flex-shrink: 0;
    color: var(--el-color-primary);
  }

  .rec-cmd-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rec-cmd-hint {
    flex-shrink: 0;
    color: var(--el-color-danger);
    font-size: 11px;
  }
}
</style>
