<template>
  <Transition name="fade-slide">
    <!-- b89 项 9：这一整块原先是 `role="menuitem" tabindex="-1" @click`——右键菜单里
         **一个键盘出口都没有**（Tab 到不了、回车没反应），而它是"刷新页面/关闭其他/关闭全部"
         的唯一入口。改成每一项 `tabindex="0"` + 回车激活：菜单只在右键后 `v-show` 显示，
         隐藏时 `display:none` 不进 Tab 序列，因此不会给正常浏览增加 6 个停靠点。 -->
    <ul
      ref="menuRef"
      v-show="visible"
      :style="{ left: left + 'px', top: top + 'px', zIndex: menuZ }"
      class="contextmenu"
      role="menu"
    >
      <li role="menuitem" tabindex="0" @click="emit('refresh')" @keydown.enter.prevent="emit('refresh')">
        <refresh-right class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.refreshPage') }}
      </li>
      <li
        v-if="!isAffixFn(selectedTag)"
        role="menuitem"
        tabindex="0"
        @click="emit('close')"
        @keydown.enter.prevent="emit('close')"
      >
        <close class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.closeCurrent') }}
      </li>
      <li role="menuitem" tabindex="0" @click="emit('closeOthers')" @keydown.enter.prevent="emit('closeOthers')">
        <circle-close class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.closeOthers') }}
      </li>
      <li
        v-if="!isFirstFn()"
        role="menuitem"
        tabindex="0"
        @click="emit('closeLeft')"
        @keydown.enter.prevent="emit('closeLeft')"
      >
        <back class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.closeLeft') }}
      </li>
      <li
        v-if="!isLastFn()"
        role="menuitem"
        tabindex="0"
        @click="emit('closeRight')"
        @keydown.enter.prevent="emit('closeRight')"
      >
        <right class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.closeRight') }}
      </li>
      <li role="menuitem" tabindex="0" @click="emit('closeAll')" @keydown.enter.prevent="emit('closeAll')">
        <circle-close class="w-[1em] h-[1em]" />
        {{ safeT('layout.tagsView.closeAll') }}
      </li>
    </ul>
  </Transition>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'
import type { View } from '@/store/modules/tagsView'
import { safeT } from '@/utils/safeI18n'
import { useZIndex } from 'element-plus'

const props = defineProps<{
  visible: boolean
  left: number
  top: number
  selectedTag: View
  isAffixFn: (tag: View) => boolean
  isFirstFn: () => boolean
  isLastFn: () => boolean
}>()

const menuRef = useTemplateRef<HTMLElement>('menuRef')

// b352：z-index 走 EP 弹层池且**显示时**取号——原硬编码 3000 是静态值，EP 弹层池
// （dialog/select-dropdown/message 共池）单调递增，长会话累计超 3000 后已打开的
// 下拉/弹层会压住本菜单（b347 TaskProgress 同案）。删除 CSS 里的 z-index: 3000。
const { nextZIndex } = useZIndex()
const menuZ = ref<number>(2000)
watch(
  () => props.visible,
  (vis) => {
    if (vis) menuZ.value = nextZIndex()
  },
  { immediate: true }
)

/**
 * b232：菜单打开后把焦点放进第一个可见 menuitem——此前 openMenu 只置 visible，
 * 焦点仍停在原 tag，键盘用户要连按 Tab 穿过整条 tag 栏才够得着菜单项（b89 只补了
 * menuitem 的 tabindex/回车，没解决"怎么进得去"）。与 EditableCell/CommandPalette 同一焦点范式。
 * 关闭不在这里归还（父级记录了 trigger 并统一归还），避免焦点职责分散在两处。
 */
watch(
  () => props.visible,
  (vis) => {
    if (!vis) return
    void nextTick(() => {
      const first = menuRef.value?.querySelector<HTMLElement>('[role="menuitem"]')
      first?.focus()
    })
  }
)

const emit = defineEmits<{
  (e: 'refresh'): void
  (e: 'close'): void
  (e: 'closeOthers'): void
  (e: 'closeLeft'): void
  (e: 'closeRight'): void
  (e: 'closeAll'): void
}>()
</script>

<style lang="scss" scoped>
.contextmenu {
  margin: 0;
  background: var(--el-bg-color-overlay, #fff);
  position: fixed;
  list-style-type: none;
  padding: 5px 0;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 400;
  color: var(--tags-item-text, #333);
  box-shadow: 2px 2px 3px 0 rgba(0, 0, 0, 0.3);
  border: 1px solid var(--el-border-color-light, #e4e7ed);

  li {
    margin: 0;
    padding: 7px 16px;
    cursor: pointer;
    transition: background-color 0.15s ease;
    /* icon + 文字强制单行：避免窗口边缘/长文案时被挤成两行（用户实测缺陷） */
    display: flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;

    :deep(svg) {
      flex-shrink: 0;
    }

    &:hover {
      background: var(--tags-item-hover, #eee);
    }
  }
}
</style>
