<template>
  <div class="icon-body">
    <el-input
      v-model="iconName"
      class="icon-search"
      clearable
      :placeholder="t('iconSelect.placeholder')"
      :maxlength="100"
      @clear="filterIcons"
      @input="filterIcons"
    >
      <template #suffix><i class="el-icon-search el-input__icon" /></template>
    </el-input>
    <!-- b272：listbox 语义 + 方向键导航（b202 给 HeaderSearch 定下的口径）。
         虚拟滚动下窗口外的 DOM 不存在，导航走"光标绝对索引 + 按行滚动 + 窗口内
         querySelector 聚焦"，aria-selected 标当前选中、roving tabindex 保证网格
         内恰好一个可 tab 项（光标项）。 -->
    <div
      class="icon-list"
      ref="listRef"
      role="listbox"
      :aria-label="t('iconSelect.listboxLabel')"
      @scroll.passive="handleScroll"
      @keydown="onGridKeydown"
    >
      <!--
        虚拟滚动：list-container 只作为「撑起滚动高度」的占位层，
        list-viewport 按 scrollTop 计算出的窗口区间做 translateY 位移，
        因此无论过滤出多少图标，真实 DOM 节点数都恒定受窗口大小约束。
      -->
      <div class="list-container" :style="{ height: totalHeight + 'px' }">
        <TransitionGroup
          name="icon-grid"
          tag="div"
          class="list-viewport"
          :style="{ transform: `translateY(${offsetY}px)` }"
        >
          <div
            v-for="(item, i) in visibleIcons"
            class="icon-item-wrapper"
            :key="item"
            role="option"
            :data-icon-index="startRow * ICON_COLUMNS + i"
            :aria-selected="activeIcon === item"
            :aria-label="t('iconSelect.selectIcon', { name: item })"
            :tabindex="startRow * ICON_COLUMNS + i === cursorIndex ? 0 : -1"
            @click="selectedIcon(item)"
            @keydown.enter.prevent="selectedIcon(item)"
            @focusin="cursorIndex = startRow * ICON_COLUMNS + i"
          >
            <div :class="['icon-item', { active: activeIcon === item }]">
              <svg-icon :icon-class="item" class-name="icon" class="h-[25px] w-4" aria-hidden="true" />
              <span>{{ item }}</span>
            </div>
          </div>
        </TransitionGroup>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import icons from './requireIcons'

const { t } = useI18n()
const props = defineProps({
  activeIcon: {
    type: String
  }
})

// 虚拟滚动几何参数：与下方 .icon-list / .icon-item-wrapper 的 CSS 尺寸保持一致
// （每行 2 列、行高 44px、可视区高 200px ⇒ 可见 5 行），改动 CSS 时须同步此处。
// b178：行高由 25px 提到 44px 以满足 MOBILE-UX-GUIDELINES 的"触控目标 ≥44px"——
// 图标项 role=button 可点，25px 高在手机档误触率高；列数 3→2 让每项宽度也 ≥44px。
// icon-item.ts.guard.test.ts 钉住这些常量与 CSS 逐值一致，改一处不改另一处即红。
const ICON_COLUMNS = 2
const ICON_ROW_HEIGHT = 44
const VIEWPORT_HEIGHT = 200
// 上下各多渲染 2 行，避免快速滚动时出现空白
const OVERSCAN_ROWS = 2

const visibleRows = Math.ceil(VIEWPORT_HEIGHT / ICON_ROW_HEIGHT)

const iconName = ref('')
const iconList = ref(icons)
const emit = defineEmits(['selected'])

const listRef = useTemplateRef('listRef')
const scrollTop = ref(0)
// b272：键盘光标（iconList 过滤结果中的**绝对索引**）。初值从选中项解析——
// 打开面板直接方向键应从当前图标出发，而不是跳回第一项。
const initialCursor = () => {
  const idx = props.activeIcon ? iconList.value.indexOf(props.activeIcon) : -1
  return idx >= 0 ? idx : 0
}
const cursorIndex = ref(initialCursor())

function handleScroll(e: Event): void {
  scrollTop.value = (e.target as HTMLElement).scrollTop
}

const totalRows = computed(() => Math.ceil(iconList.value.length / ICON_COLUMNS))

const startRow = computed(() => {
  // 上限收窄：保证窗口末尾不会越过真实数据（否则切片会出现空白）
  const maxStartRow = Math.max(0, totalRows.value - visibleRows)
  const raw = Math.floor(scrollTop.value / ICON_ROW_HEIGHT) - OVERSCAN_ROWS
  return Math.min(Math.max(0, raw), maxStartRow)
})

const endRow = computed(() => Math.min(totalRows.value, startRow.value + visibleRows + OVERSCAN_ROWS * 2))

// 切片起点必须是 ICON_COLUMNS 的整数倍，才能保持 3 列网格的行对齐
const visibleIcons = computed(() => iconList.value.slice(startRow.value * ICON_COLUMNS, endRow.value * ICON_COLUMNS))

const offsetY = computed(() => startRow.value * ICON_ROW_HEIGHT)
const totalHeight = computed(() => totalRows.value * ICON_ROW_HEIGHT)

/** 把光标行滚进可视窗口（向上/向下越界才滚，避免每次按键都抖动滚动条） */
function revealCursorRow(): void {
  const listEl = listRef.value
  if (!listEl) return
  const targetTop = Math.floor(cursorIndex.value / ICON_COLUMNS) * ICON_ROW_HEIGHT
  if (targetTop < listEl.scrollTop) {
    listEl.scrollTop = targetTop
  } else if (targetTop + ICON_ROW_HEIGHT > listEl.scrollTop + VIEWPORT_HEIGHT) {
    listEl.scrollTop = targetTop + ICON_ROW_HEIGHT - VIEWPORT_HEIGHT
  }
}

/** 聚焦光标项：虚拟滚动下目标 DOM 可能刚由滚动渲染出来，nextTick 后查窗口 */
function focusCursorItem(): void {
  nextTick(() => {
    listRef.value?.querySelector<HTMLElement>(`[data-icon-index="${cursorIndex.value}"]`)?.focus()
  })
}

function onGridKeydown(e: KeyboardEvent): void {
  const list = iconList.value
  if (list.length === 0) return
  let next = cursorIndex.value
  switch (e.key) {
    case 'ArrowRight':
      next = Math.min(cursorIndex.value + 1, list.length - 1)
      break
    case 'ArrowLeft':
      next = Math.max(cursorIndex.value - 1, 0)
      break
    case 'ArrowDown':
      next = Math.min(cursorIndex.value + ICON_COLUMNS, list.length - 1)
      break
    case 'ArrowUp':
      next = Math.max(cursorIndex.value - ICON_COLUMNS, 0)
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = list.length - 1
      break
    default:
      return
  }
  e.preventDefault()
  cursorIndex.value = next
  revealCursorRow()
  focusCursorItem()
}

function filterIcons(): void {
  iconList.value = icons
  if (iconName.value) {
    // b349：大小写不敏感过滤——图标名全部来自小写文件名，裸 indexOf 使输入
    // `User`/`Menu` 恒空（"搜索无结果"与"图标库没有"在界面上同形；
    // HeaderSearch/CommandPalette 早已不区分大小写，全仓只剩这一处裸 indexOf）
    const needle = iconName.value.toLowerCase()
    iconList.value = icons.filter((item) => item.toLowerCase().includes(needle))
  }
  // 过滤后结果集变化，滚动位置归零，否则窗口区间会停在上一次的位置上
  scrollTop.value = 0
  if (listRef.value) {
    listRef.value.scrollTop = 0
  }
  // 光标随结果集重置：优先回到当前选中项，选中项不在过滤结果里则回第一项
  cursorIndex.value = initialCursor()
}

function selectedIcon(name: string): void {
  emit('selected', name)
  document.body.click()
}

function reset(): void {
  iconName.value = ''
  iconList.value = icons
  scrollTop.value = 0
  if (listRef.value) {
    listRef.value.scrollTop = 0
  }
  cursorIndex.value = initialCursor()
}

defineExpose({
  reset
})
</script>

<style lang="scss" scoped>
.icon-body {
  width: 100%;
  padding: 10px;
  .icon-search {
    position: relative;
    margin-bottom: 5px;
  }
  .icon-list {
    height: 200px;
    overflow: auto;
    .list-container {
      position: relative;
      .list-viewport {
        display: flex;
        flex-wrap: wrap;
        will-change: transform;
        .icon-item-wrapper {
          width: calc(100% / 2);
          height: 44px;
          line-height: 44px;
          cursor: pointer;
          display: flex;
          .icon-item {
            display: flex;
            max-width: 100%;
            height: 100%;
            padding: 0 5px;
            &:hover {
              background: var(--el-fill-color-light);
              border-radius: 5px;
            }
            .icon {
              flex-shrink: 0;
            }
            span {
              display: inline-block;
              vertical-align: -0.15em;
              fill: currentColor;
              padding-left: 2px;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }
          }
          .icon-item.active {
            background: var(--el-fill-color-light);
            border-radius: 5px;
          }
        }
      }
    }
  }
}

.icon-item {
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease;
}
</style>
