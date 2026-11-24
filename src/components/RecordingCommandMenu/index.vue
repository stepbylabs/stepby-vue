<template>
  <!-- b 链路：全局右键快捷任务菜单。
       只在右键目标落入 [data-recording-command-zone] 区域时激活，不劫持浏览器原生右键。
       a11y：role=menu + menuitem/tabindex/Enter，打开聚焦首项，Esc/外部点击/滚动关闭并归还焦点。 -->
  <Transition name="fade-slide">
    <ul
      v-show="visible"
      ref="menuRef"
      :style="{ left: left + 'px', top: top + 'px' }"
      class="rec-cmd-menu"
      role="menu"
      :aria-label="t('recordingCommand.contextMenuLabel')"
    >
      <li class="rec-cmd-title" role="presentation">{{ t('recordingCommand.contextMenuLabel') }}</li>
      <li v-if="commands.length === 0" class="rec-cmd-empty" role="presentation">
        {{ t('recordingCommand.noCommands') }}
      </li>
      <li
        v-for="cmd in commands"
        :key="cmd.commandId"
        role="menuitem"
        tabindex="0"
        :aria-label="cmd.name"
        @click="onRun(cmd)"
        @keydown.enter.prevent="onRun(cmd)"
        @keydown.space.prevent="onRun(cmd)"
      >
        <el-icon class="rec-cmd-icon"><component :is="iconFor(cmd)" /></el-icon>
        <span class="rec-cmd-label">{{ cmd.name }}</span>
        <span v-if="!cmd.recordingName" class="rec-cmd-hint">{{ t('recordingCommand.emptyBinding') }}</span>
      </li>
    </ul>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { Component } from 'vue'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import useRecordingCommandStore from '@/store/modules/recordingCommand'
import type { RecordingCommand } from '@/api/tool/recordingCommand'

// 项目移除了 ElementPlus 全量注册：<component :is> 必须是组件对象，不能是字符串名。
const ICON_MAP = ElementPlusIconsVue as unknown as Record<string, Component>

const { t } = useI18n()
const route = useRoute()
const store = useRecordingCommandStore()

const visible = ref(false)
const left = ref(0)
const top = ref(0)
const menuRef = useTemplateRef<HTMLElement>('menuRef')
/** 打开菜单前的焦点元素，关闭时归还 */
let triggerEl: HTMLElement | null = null

/** 当前路由下可见的命令（store 数据 + scope 过滤，单一事实源） */
const commands = computed(() => store.commandsForRoute(String(route.path || '')))

/** 图标：配置名不在图标表里时回退到播放图标，避免 undefined 组件渲染告警 */
function iconFor(cmd: RecordingCommand): Component {
  return (cmd.icon && ICON_MAP[cmd.icon]) || ElementPlusIconsVue.VideoPlay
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

function onContextMenu(e: MouseEvent): void {
  const target = e.target
  if (!(target instanceof Element)) return
  // 白名单：只在声明了命令区的容器内激活
  if (!target.closest('[data-recording-command-zone]')) return
  // 输入框/可编辑区仍用原生右键，避免打断复制粘贴
  if (target.closest('input, textarea, [contenteditable="true"]')) return

  void store.load()
  const list = store.commandsForRoute(String(route.path || ''))
  if (list.length === 0) return // 无可调用命令：完全不拦截原生右键

  e.preventDefault()
  triggerEl = target instanceof HTMLElement ? target : null
  left.value = e.clientX
  top.value = e.clientY
  visible.value = true
  positionAt(e.clientX, e.clientY)
}

/** 命令执行：调 store.execute，后台 WS taskProgress 会自动驱动全局进度浮层 */
async function onRun(cmd: RecordingCommand): Promise<void> {
  closeMenu()
  const started = await store.execute(cmd.commandId)
  if (started) {
    ElMessage.success(t('recordingCommand.started', { name: cmd.name, total: started.total }))
  }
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
  if (e.key === 'Escape') {
    e.preventDefault()
    closeMenu()
  }
}

/** 打开后把焦点放进第一个 menuitem（与 TagsView/ContextMenu、CommandPalette 同一范式） */
watch(
  () => visible.value,
  (vis) => {
    if (!vis) return
    void nextTick(() => {
      menuRef.value?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    })
  }
)

onMounted(() => {
  document.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('scroll', closeMenu, true)
  window.addEventListener('resize', closeMenu)
})
onBeforeUnmount(() => {
  document.removeEventListener('contextmenu', onContextMenu)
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
  z-index: 3100;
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
