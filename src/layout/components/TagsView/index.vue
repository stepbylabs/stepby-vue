<template>
  <div
    id="tags-view-container"
    class="tags-view-container"
    :class="{ 'tags-view-container--chrome': tagsViewStyle === 'chrome' }"
  >
    <!-- 左切换箭头 -->
    <span
      class="tags-nav-btn tags-nav-btn--left"
      :class="{ disabled: !canScrollLeft }"
      role="button"
      tabindex="0"
      :aria-label="safeT('layout.tagsView.scrollLeft')"
      @click="scrollLeft"
      @keydown.enter.prevent="scrollLeft"
      @keydown.space.prevent="scrollLeft"
    >
      <el-icon><arrow-left /></el-icon>
    </span>

    <!-- 标签滚动区 -->
    <scroll-pane ref="scrollPaneRef" class="tags-view-wrapper" @scroll="handleScroll" @update-arrows="updateArrowState">
      <div v-auto-animate class="inline-flex items-center h-full">
        <router-link
          v-for="(tag, idx) in visitedViews"
          :key="tag.fullPath"
          :data-path="tag.path"
          :draggable="!isAffix(tag)"
          :class="{
            active: isActive(tag),
            'has-icon': tagsIcon,
            dragging: draggingIdx === idx,
            'drag-over': dragOverIdx === idx
          }"
          :to="{ path: tag.path, query: tag.query }"
          class="tags-view-item"
          :style="tagActiveStyle(tag)"
          :aria-current="isActive(tag) ? 'page' : undefined"
          @click.middle="!isAffix(tag) ? closeSelectedTag(tag) : ''"
          @contextmenu.prevent="openMenu(tag, $event)"
          @dragstart="onDragStart($event, idx)"
          @dragover.prevent="onDragOver($event, idx)"
          @dragleave="onDragLeave(idx)"
          @drop.prevent="onDrop(idx)"
          @dragend="onDragEnd"
        >
          <svg-icon
            v-if="tagsIcon && tagIcon(tag)"
            :icon-class="tagIcon(tag)"
            style="margin-right: 3px"
            aria-hidden="true"
          />
          {{ translateTitle(tag.meta) }}
          <span
            v-if="!isAffix(tag)"
            @click.prevent.stop="closeSelectedTag(tag)"
            @keydown.enter.prevent.stop="closeSelectedTag(tag)"
            @keydown.space.prevent.stop="closeSelectedTag(tag)"
            class="tags-close-btn inline-flex items-center justify-center w-5 h-5 ml-1 rounded-full cursor-pointer p-0.5 box-border"
            role="button"
            tabindex="0"
            :aria-label="safeT('layout.tagsView.closeTag', { title: translateTitle(tag.meta) })"
          >
            <close class="w-[1em] h-[1em] el-icon-close" />
          </span>
        </router-link>
      </div>
    </scroll-pane>

    <!-- 右切换箭头 -->
    <span
      class="tags-nav-btn tags-nav-btn--right"
      :class="{ disabled: !canScrollRight }"
      role="button"
      tabindex="0"
      :aria-label="safeT('layout.tagsView.scrollRight')"
      @click="scrollRight"
      @keydown.enter.prevent="scrollRight"
      @keydown.space.prevent="scrollRight"
    >
      <el-icon><arrow-right /></el-icon>
    </span>

    <!-- 下拉操作菜单 -->
    <el-dropdown
      class="tags-action-dropdown shrink-0 flex items-center"
      trigger="click"
      placement="bottom-end"
      @command="handleDropdownCommand"
    >
      <!-- 无障碍：触发器必须有可读名称（a11y 全站扫描暴露）；role/tabindex/键盘触发由 el-dropdown 自动处理 -->
      <span class="tags-action-btn" :aria-label="safeT('layout.tagsView.tagActions')">
        <el-icon><arrow-down /></el-icon>
      </span>
      <template #dropdown>
        <el-dropdown-menu class="tags-dropdown-menu">
          <el-dropdown-item v-if="!isAffix(selectedDropdownTag)" command="close">
            <close class="w-[1em] h-[1em]" />
            {{ safeT('layout.tagsView.closeCurrent') }}
          </el-dropdown-item>
          <el-dropdown-item command="closeOthers">
            <circle-close class="w-[1em] h-[1em]" />
            {{ safeT('layout.tagsView.closeOthers') }}
          </el-dropdown-item>
          <el-dropdown-item command="closeLeft" :disabled="isFirstView()">
            <back class="w-[1em] h-[1em]" />
            {{ safeT('layout.tagsView.closeLeft') }}
          </el-dropdown-item>
          <el-dropdown-item command="closeRight" :disabled="isLastView()">
            <right class="w-[1em] h-[1em]" />
            {{ safeT('layout.tagsView.closeRight') }}
          </el-dropdown-item>
          <el-dropdown-item command="closeAll">
            <circle-close class="w-[1em] h-[1em]" />
            {{ safeT('layout.tagsView.closeAll') }}
          </el-dropdown-item>
          <el-dropdown-item command="fullscreen" divided>
            <template v-if="!isFullscreen">
              <full-screen class="w-[1em] h-[1em]" />
              {{ safeT('layout.tagsView.fullscreen') }}
            </template>
            <template v-else>
              <close class="w-[1em] h-[1em]" />
              {{ safeT('layout.tagsView.exitFullscreen') }}
            </template>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <!-- 刷新按钮 -->
    <span
      class="tags-action-btn tags-refresh-btn"
      role="button"
      tabindex="0"
      :aria-label="safeT('layout.tagsView.refreshCurrent')"
      @click="refreshSelectedTag(selectedDropdownTag)"
      @keydown.enter.prevent="refreshSelectedTag(selectedDropdownTag)"
      @keydown.space.prevent="refreshSelectedTag(selectedDropdownTag)"
    >
      <el-icon><refresh-right class="w-[1em] h-[1em]" /></el-icon>
      {{ safeT('common.refresh') }}
    </span>

    <!-- 右键上下文菜单 -->
    <ContextMenu
      :visible="visible"
      :left="left"
      :top="top"
      :selected-tag="selectedTag"
      :is-affix-fn="isAffix"
      :is-first-fn="isFirstView"
      :is-last-fn="isLastView"
      @refresh="refreshSelectedTag(selectedTag)"
      @close="closeSelectedTag(selectedTag)"
      @close-others="closeOthersTags"
      @close-left="closeLeftTags"
      @close-right="closeRightTags"
      @close-all="closeAllTags(selectedTag)"
    />
  </div>
</template>

<script setup lang="ts">
import type { View } from '@/store/modules/tagsView'
import type { AppRouteRecord } from '@/types/api/menu'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import ScrollPane from './ScrollPane.vue'
import ContextMenu from './ContextMenu.vue'
import useTagsViewDrag from './useTagsViewDrag'
import { getNormalPath } from '@/utils/stepby'
import useTagsViewStore from '@/store/modules/tagsView'
import useSettingsStore from '@/store/modules/settings'
import usePermissionStore from '@/store/modules/permission'
import useAppStore from '@/store/modules/app'
import tab from '@/plugins/tab'
import { useMenuTitle } from '@/composables/useMenuTitle'
import { vAutoAnimate } from '@formkit/auto-animate/vue'
import { safeT } from '@/utils/safeI18n'
import { isImeComposing } from '@/utils/keyboard'

const visible = ref<boolean>(false)
const top = ref<number>(0)
const left = ref<number>(0)
const selectedTag = ref<View>({ path: '', meta: {} })
/**
 * b232：打开右键菜单前的焦点归属——关闭时必须把焦点还给它，否则焦点停在已隐藏菜单的
 * menuitem（display:none 后浏览器把焦点丢回 body），键盘用户得从头 Tab 一遍才能回到 tag。
 */
const menuTrigger = ref<HTMLElement | null>(null)
const affixTags = ref<View[]>([])
const scrollPaneRef = useTemplateRef<InstanceType<typeof ScrollPane>>('scrollPaneRef')
const canScrollLeft = ref<boolean>(false)
const canScrollRight = ref<boolean>(false)
const isFullscreen = ref<boolean>(false)
const savedSidebarHide = ref<boolean>(false)

const route = useRoute()
const router = useRouter()
const { translateTitle } = useMenuTitle()

const tagsViewStore = useTagsViewStore()
const visitedViews = computed(() => tagsViewStore.visitedViews)
const routes = computed(() => usePermissionStore().routes)
const theme = computed(() => useSettingsStore().theme)
const tagsIcon = computed(() => useSettingsStore().tagsIcon)
const tagsViewPersist = computed(() => useSettingsStore().tagsViewPersist)
const tagsViewStyle = computed(() => useSettingsStore().tagsViewStyle)

// 拖拽排序（affix 标签禁止拖拽，逻辑封装于 useTagsViewDrag）
// onDragEnd 必须一并取出：拖拽中途取消（Esc / 在窗口外松开）时 @dragend 是唯一的复位点，
// 少了它 dragging/drag-over 高亮会一直挂着（模板里一直有 @dragend="onDragEnd"）
const { draggingIdx, dragOverIdx, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd } = useTagsViewDrag({
  isAffix,
  visitedViews
})

// 下拉菜单针对当前激活的 tag
const selectedDropdownTag = computed(() => visitedViews.value.find((v: View) => isActive(v)) || ({} as View))

watch(route, () => {
  addTags()
  moveToCurrentTag()
})

watch(visible, (value: boolean) => {
  if (value) {
    document.body.addEventListener('click', closeMenu)
  } else {
    document.body.removeEventListener('click', closeMenu)
  }
})

watch(visitedViews, () => {
  nextTick(() => updateArrowState())
})

onMounted(() => {
  initTags()
  addTags()
  window.addEventListener('resize', updateArrowState)
  window.addEventListener('keydown', handleKeyDown)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateArrowState)
  window.removeEventListener('keydown', handleKeyDown)
  // 清理 body click 监听器，避免组件卸载后事件泄漏
  document.body.removeEventListener('click', closeMenu)
  // b353：全屏态下经锁屏/登出走布局卸载，必须归还 body overflow 与侧栏状态
  //（锁屏 /lock 与登录页是独立路由，不卸载本组件就回不来）
  if (isFullscreen.value) {
    restoreFullscreenState()
  }
})

function handleKeyDown(event: KeyboardEvent): void {
  // b114：组合态里的 Esc 是「取消候选词」，不是「退出全屏」
  if (isImeComposing(event)) return
  // b232：菜单打开时 Esc 先关菜单——必须早于全屏分支，否则全屏态下 Esc 会误退全屏而菜单还在。
  // 菜单内部收到的 Esc 由 ContextMenu 的 @dismiss 也汇入这里，两条路径共用 closeMenu 的焦点归还。
  if (event.key === 'Escape' && visible.value) {
    event.preventDefault()
    closeMenu()
    return
  }
  // 当按下Esc键且处于全屏状态时，退出全屏
  if (event.key === 'Escape' && isFullscreen.value) {
    toggleFullscreen()
  }
}

function isActive(r: View): boolean {
  // b131：标签身份 = path（与 store 的 viewKey、AppMain 的组件 key 同一口径）。
  // 原先比较 fullPath —— 筛选写回 URL 后 fullPath 与标签保存的值不同，当前页标签会失去高亮，
  // 同时搜索会不断新增同名标签（身份包含 query 的直接后果）。
  return !!r.path && r.path === route.path
}

function tagIcon(tag: View): string {
  const icon = tag.meta?.icon
  return typeof icon === 'string' && icon !== '#' ? icon : ''
}

function tagActiveStyle(tag: View): Record<string, string> {
  if (!isActive(tag) || tagsViewStyle.value !== 'card') return {}
  return {
    'background-color': theme.value,
    'border-color': theme.value
  }
}

function isAffix(tag: View): boolean {
  return !!tag?.meta?.affix
}

function isFirstView(): boolean {
  const tag = selectedTag.value && selectedTag.value.path ? selectedTag.value : selectedDropdownTag.value
  if (!tag || !tag.path) return false
  // 优先以首个 affix（固定）标签作为"第一个视图"判断，避免硬编码下标
  const firstAffix = visitedViews.value.find((v: View) => v.meta && v.meta.affix)
  const firstView = firstAffix || visitedViews.value[0]
  return !!firstView && tag.path === firstView.path
}

function isLastView(): boolean {
  try {
    const tag = selectedTag.value && selectedTag.value.path ? selectedTag.value : selectedDropdownTag.value
    return tag.path === visitedViews.value[visitedViews.value.length - 1].path
  } catch {
    return false
  }
}

function filterAffixTags(routes: AppRouteRecord[], basePath = ''): View[] {
  const tags: View[] = []
  routes.forEach((route) => {
    if (route.meta?.affix) {
      const tagPath = getNormalPath(basePath + '/' + route.path)
      tags.push({
        fullPath: tagPath,
        path: tagPath,
        name: typeof route.name === 'string' ? route.name : undefined,
        meta: { ...route.meta } as View['meta']
      })
    }
    if (route.children) {
      const tempTags = filterAffixTags(route.children, route.path)
      if (tempTags.length >= 1) {
        tags.push(...tempTags)
      }
    }
  })
  return tags
}

/**
 * 路由记录 → 标签条目。直接把 `RouteLocationNormalizedLoaded` 当 `View` 传是类型层不允许的
 * （`name` 可能是 symbol、`meta` 不是标签侧声明的形状），转换器顺带把 `matched` 原样带过去：
 * `viewKeepAliveName` 靠它解析 keep-alive 身份，丢了就等于把 b151 修好的缓存链路重新弄断。
 */
function toView(r: RouteLocationNormalizedLoaded): View {
  return {
    path: r.path,
    fullPath: r.fullPath,
    name: typeof r.name === 'string' ? r.name : undefined,
    query: r.query,
    meta: r.meta as View['meta'],
    matched: r.matched
  }
}

function initTags(): void {
  if (tagsViewPersist.value) {
    useTagsViewStore().loadPersistedViews()
  }
  const res = filterAffixTags(routes.value)
  affixTags.value = res
  for (const tag of res) {
    if (tag.name) {
      useTagsViewStore().addAffixView(tag)
    }
  }
}

function addTags(): void {
  const { name } = route
  if (name) {
    useTagsViewStore().addView(toView(route))
  }
}

function moveToCurrentTag(): void {
  nextTick(() => {
    for (const r of visitedViews.value) {
      if (r.path === route.path) {
        scrollPaneRef.value?.moveToTarget(r)
        if (r.fullPath !== route.fullPath) {
          useTagsViewStore().updateVisitedView(toView(route))
        }
      }
    }
  })
}

function scrollLeft(): void {
  if (!canScrollLeft.value) return
  scrollPaneRef.value?.scrollToStart()
}

function scrollRight(): void {
  if (!canScrollRight.value) return
  scrollPaneRef.value?.scrollToEnd()
}

function updateArrowState(): void {
  nextTick(() => {
    if (scrollPaneRef.value) {
      const state = scrollPaneRef.value.getScrollState()
      canScrollLeft.value = state.canLeft
      canScrollRight.value = state.canRight
    }
  })
}

function toggleFullscreen() {
  const appStore = useAppStore()
  const mainContainer = document.querySelector('.main-container') as HTMLElement | null
  if (!mainContainer) return

  if (!isFullscreen.value) {
    mainContainer.classList.add('fullscreen-mode')
    document.body.style.overflow = 'hidden'
    savedSidebarHide.value = appStore.sidebar.hide
    appStore.toggleSideBarHide(true)
    isFullscreen.value = true
  } else {
    restoreFullscreenState()
    const tagsBtn = document.querySelector('.tags-action-btn') as HTMLElement | null
    tagsBtn?.blur()
    isFullscreen.value = false
  }
}

/**
 * b353：全屏态的回收单点。`overflow` 写在 `document.body` 上（组件树外），恢复此前
 * 只存在于 toggle 的关闭分支——锁屏（/lock 独立路由，Layout 整体卸载）或登出（/login）
 * 直接跳走时 onBeforeUnmount 不还原，`overflow='hidden'` 永久残留且组件重建后
 * isFullscreen 复位 ⇒ toggle 永远走不进恢复分支，主内容区从此无法滚动；
 * 侧栏 savedSidebarHide 随实例丢失也无法还原。锁屏/登出走本函数兜底回收。
 */
function restoreFullscreenState() {
  const appStore = useAppStore()
  const mainContainer = document.querySelector('.main-container') as HTMLElement | null
  mainContainer?.classList.remove('fullscreen-mode')
  document.body.style.overflow = ''
  appStore.toggleSideBarHide(savedSidebarHide.value)
  isFullscreen.value = false
}

function handleDropdownCommand(command: string): void {
  const tag = selectedDropdownTag.value
  selectedTag.value = tag
  switch (command) {
    case 'refresh':
      refreshSelectedTag(tag)
      break
    case 'fullscreen':
      toggleFullscreen()
      break
    case 'close':
      closeSelectedTag(tag)
      break
    case 'closeOthers':
      closeOthersTags()
      break
    case 'closeLeft':
      closeLeftTags()
      break
    case 'closeRight':
      closeRightTags()
      break
    case 'closeAll':
      closeAllTags(tag)
      break
  }
}

function refreshSelectedTag(view: View): void {
  tab.refreshPage(view).catch(() => {})
  if (route.meta.link) {
    useTagsViewStore().delIframeView(toView(route))
  }
}

function closeSelectedTag(view: View): void {
  tab
    .closePage(view)
    .then(({ visitedViews }) => {
      if (isActive(view)) {
        toLastView(visitedViews, view)
      }
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.error('[TagsView]', e)
    })
}

function closeRightTags(): void {
  tab
    .closeRightPage(selectedTag.value as View)
    .then((visitedViews) => {
      if (!visitedViews.find((i: View) => i.path === route.path)) {
        toLastView(visitedViews)
      }
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.error('[TagsView]', e)
    })
}

function closeLeftTags(): void {
  tab
    .closeLeftPage(selectedTag.value as View)
    .then((visitedViews) => {
      if (!visitedViews.find((i: View) => i.path === route.path)) {
        toLastView(visitedViews)
      }
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.error('[TagsView]', e)
    })
}

function closeOthersTags(): void {
  const tag = selectedTag.value as View
  router.push(tag.fullPath || tag.path).catch(() => {})
  tab
    .closeOtherPage(tag)
    .then(() => {
      moveToCurrentTag()
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.error('[TagsView]', e)
    })
}

function closeAllTags(view: View): void {
  tab
    .closeAllPage()
    .then(({ visitedViews }) => {
      if (affixTags.value.some((tag: View) => tag.path === route.path)) {
        return
      }
      toLastView(visitedViews, view)
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.error('[TagsView]', e)
    })
}

function toLastView(visitedViews: View[], view?: View): void {
  const latestView = visitedViews.slice(-1)[0]
  if (latestView) {
    router.push(latestView.fullPath || latestView.path)
  } else {
    if (view && view.name === 'Dashboard') {
      // vue-router 5 对象形式 `path` 不解析内嵌 query（会静默丢弃 ?a=b），
      // 必须显式分离 path/query 再走 /redirect 中转（与 permission.ts 守卫同一教训）
      router.replace({ path: '/redirect' + view.path, query: view.query })
    } else {
      router.push('/')
    }
  }
}

function openMenu(tag: View, e: MouseEvent): void {
  // b232：记录触发元素（右键命中的 tag），供关闭时归还焦点。必须在 visible=true 之前取——
  // 一旦菜单显示，activeElement 就可能已是菜单项，那时再取就丢了真正的触发源。
  menuTrigger.value = document.activeElement as HTMLElement | null
  left.value = e.clientX
  top.value = e.clientY
  visible.value = true
  selectedTag.value = tag
}

function closeMenu(): void {
  if (!visible.value) return
  visible.value = false
  // b232：菜单用 v-show（display:none），隐藏后聚焦在菜单项上的焦点会被浏览器丢回 body。
  // nextTick 等 DOM 更新后再还：立刻 focus 会被随后的隐藏元素把焦点带走（与 EditableCell exitEdit 同族）。
  const trigger = menuTrigger.value
  menuTrigger.value = null
  if (trigger && document.contains(trigger)) {
    nextTick(() => trigger.focus())
  }
}

function handleScroll(): void {
  closeMenu()
  updateArrowState()
}
</script>

<style lang="scss" scoped>
$tags-bar-height: 34px;

.tags-view-container {
  height: $tags-bar-height;
  width: 100%;
  background: var(--tags-bg, #fff);
  border-bottom: 1px solid var(--tags-item-border, #d8dce5);
  display: flex;
  align-items: center;
  overflow: hidden;

  $btn-width: 28px;
  $btn-color: var(--tags-item-text, #71717a);
  $btn-hover-bg: var(--tags-item-hover, #f0f2f5);
  $btn-hover-color: var(--el-text-color-primary, #303133);
  $btn-disabled-color: var(--el-text-color-disabled, #c0c4cc);
  $divider: 1px solid var(--tags-item-border, #d8dce5);

  .tags-nav-btn {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: $btn-width;
    height: $tags-bar-height;
    cursor: pointer;
    color: $btn-color;
    font-size: 13px;
    user-select: none;
    transition:
      background 0.15s,
      color 0.15s;

    &:hover:not(.disabled) {
      background: $btn-hover-bg;
      color: $btn-hover-color;
    }

    &.disabled {
      color: $btn-disabled-color;
      cursor: not-allowed;
    }

    &--left {
      border-right: $divider;
    }
    &--right {
      border-left: $divider;
    }
  }

  .tags-view-wrapper {
    flex: 1;
    min-width: 0;
    height: 100%;

    .tags-view-item {
      display: inline-flex;
      align-items: center;
      position: relative;
      cursor: pointer;
      height: 26px;
      line-height: 26px;
      border: 1px solid var(--tags-item-border, #d8dce5);
      color: var(--tags-item-text, #495060);
      background: var(--tags-item-bg, #fff);
      padding: 0 8px;
      font-size: 12px;
      margin-left: 5px;
      border-radius: 3px;
      text-decoration: none;
      vertical-align: middle;
      padding-top: 2px !important;
      transition:
        background-color 0.15s ease,
        border-color 0.15s ease,
        color 0.15s ease;

      &:first-of-type {
        margin-left: 6px;
      }
      &:last-of-type {
        margin-right: 15px;
      }

      // 拖拽样式
      &.dragging {
        opacity: 0.4;
        cursor: grabbing;
        transition: opacity 0.15s ease;
      }

      &.drag-over {
        border-color: var(--el-color-primary, #409eff) !important;
        box-shadow: 0 0 0 2px var(--el-color-primary-light-7, #a0cfff);
        transition:
          opacity 0.15s ease,
          border-color 0.15s ease,
          box-shadow 0.15s ease;
      }
    }
  }

  &:not(.tags-view-container--chrome) .tags-view-wrapper .tags-view-item.active {
    background-color: var(--el-color-primary);
    color: var(--el-color-white);
    border-color: var(--el-color-primary);

    &::before {
      content: '';
      background: var(--el-color-white);
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      position: relative;
      margin-right: 5px;
    }
  }

  &:not(.tags-view-container--chrome) .tags-view-wrapper .tags-view-item.active.has-icon::before {
    content: none !important;
  }

  .tags-action-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: $btn-width;
    height: $tags-bar-height;
    cursor: pointer;
    color: $btn-color;
    font-size: 13px;
    border-left: $divider;
    user-select: none;
    transition:
      background 0.15s,
      color 0.15s;

    &:hover {
      background: $btn-hover-bg;
      color: $btn-hover-color;
    }
  }

  .tags-refresh-btn {
    width: 60px;
  }

  &.tags-view-container--chrome {
    --chrome-strip-bg: var(--el-bg-page);
    --chrome-strip-border: var(--el-border-color-lighter, #e4e7ed);
    --chrome-tab-active-bg: var(--el-color-primary-light-9);
    --chrome-tab-text: var(--el-text-color-regular, #606266);
    --chrome-tab-text-active: var(--el-color-primary);
    --chrome-wing-r: 10px;

    overflow: visible;
    background: var(--chrome-strip-bg);
    border-bottom: 1px solid var(--chrome-strip-border);
    align-items: flex-end;

    .tags-nav-btn {
      align-self: stretch;
      height: auto;
      min-height: $tags-bar-height;
      border-color: var(--chrome-strip-border);
    }

    .tags-action-btn {
      border-color: var(--chrome-strip-border);
    }

    .tags-view-wrapper {
      .tags-view-item {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
        position: relative;
        z-index: 1;
        height: 30px;
        min-height: 30px;
        margin: 0 0 -1px;
        padding: 0 12px;
        font-size: 13px;
        font-weight: 400;
        line-height: 1.2;
        border: none !important;
        border-radius: 0;
        background: transparent !important;
        color: var(--chrome-tab-text);
        padding-top: 0 !important;
        box-shadow: none !important;
        transition:
          background 0.12s ease,
          color 0.12s ease,
          border-radius 0.12s ease;

        &::before,
        &::after {
          content: '' !important;
          display: block !important;
          position: absolute;
          bottom: 0;
          width: var(--chrome-wing-r);
          height: var(--chrome-wing-r);
          margin: 0 !important;
          pointer-events: none;
          background: transparent !important;
          border-radius: 0 !important;
          transition: box-shadow 0.12s ease;
        }

        &::before {
          left: calc(-1 * var(--chrome-wing-r));
          border-bottom-right-radius: var(--chrome-wing-r) !important;
          box-shadow: none;
        }

        &::after {
          right: calc(-1 * var(--chrome-wing-r));
          border-bottom-left-radius: var(--chrome-wing-r) !important;
          box-shadow: none;
        }

        &:first-of-type {
          margin-left: 6px;
        }

        &:last-of-type {
          margin-right: 10px;
        }

        &:not(.active) + .tags-view-item:not(.active) {
          border-left: 1px solid var(--el-border-color-lighter, #e4e7ed);
          padding-left: 11px;
        }

        &:hover:not(.active) {
          background: var(--el-fill-color-light, #f5f7fa) !important;
          border-radius: 6px 6px 0 0;
          color: var(--el-text-color-primary, #303133);
        }

        &.active {
          height: 31px;
          min-height: 31px;
          padding: 0 14px;
          color: var(--chrome-tab-text-active) !important;
          font-weight: 500;
          background: var(--chrome-tab-active-bg) !important;
          border: none !important;
          border-radius: var(--chrome-wing-r) var(--chrome-wing-r) 0 0;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);

          &::before {
            box-shadow: calc(var(--chrome-wing-r) * 0.5) calc(var(--chrome-wing-r) * 0.5) 0
              calc(var(--chrome-wing-r) * 0.5) var(--chrome-tab-active-bg);
          }

          &::after {
            box-shadow: calc(var(--chrome-wing-r) * -0.5) calc(var(--chrome-wing-r) * 0.5) 0
              calc(var(--chrome-wing-r) * 0.5) var(--chrome-tab-active-bg);
          }
        }
      }
    }
  }
}
</style>

<style lang="scss">
.tags-view-wrapper {
  .tags-view-item {
    .tags-close-btn {
      transition: all 0.3s cubic-bezier(0.645, 0.045, 0.355, 1);
      /* U17 优化：增大点击区域（padding 撑大可点击范围） */

      .el-icon-close {
        width: 1em;
        height: 1em;
        vertical-align: 0;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      &:hover {
        background-color: var(--tags-close-hover, #b4bccc);

        .el-icon-close {
          color: var(--el-color-white);
        }
      }
    }
  }
}

/* 页签全屏模式样式 */
.main-container.fullscreen-mode {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  margin-left: 0 !important;
  transition: none !important;
}

.main-container.fullscreen-mode .fixed-header {
  display: block !important;
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  width: 100% !important;
  z-index: 1000;
  transition: none !important;
}

.main-container.fullscreen-mode .fixed-header .navbar {
  display: none !important;
}

.main-container.fullscreen-mode .app-main {
  position: fixed;
  top: 34px;
  left: 0;
  right: 0;
  bottom: 0;
  margin: 0 !important;
  padding: 0 !important;
  /* S6：dvh 随软键盘收缩（回退 100vh） */
  height: calc(100vh - 34px) !important;
  height: calc(100dvh - 34px) !important;
  min-height: calc(100dvh - 34px) !important;
  overflow: auto;
}
</style>
