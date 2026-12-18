<template>
  <div
    class="tree-sidebar flex flex-col overflow-hidden relative bg-bg-overlay border-r border-border-light shrink-0"
    :class="{ collapsed: collapsed, resizing: isResizing, 'no-initial-transition': isLoadingFromStorage }"
    :style="{ width: sidebarWidth + 'px' }"
  >
    <!-- 右侧拖动条。b89 项 9：原先只有 mousedown/touchstart ⇒ 键盘完全调不了宽度，
         而且静态守卫把 `@mousedown` 也算"只有指针通道的交互"。补 WAI-ARIA Split View
         那一档：role=separator + tabindex + 方向键步进 + 当前值/上下限读屏播报。 -->
    <div
      v-if="!collapsed"
      class="resize-handle"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      :aria-label="t('treePanel.resizeAriaLabel')"
      :aria-valuenow="sidebarWidth"
      :aria-valuemin="minWidth"
      :aria-valuemax="maxWidth"
      :aria-valuetext="`${sidebarWidth}px`"
      @mousedown="startResize"
      @touchstart="startResize"
      @keydown.left.prevent="stepResize(-KEYBOARD_RESIZE_STEP)"
      @keydown.right.prevent="stepResize(KEYBOARD_RESIZE_STEP)"
      :class="{ active: isResizing }"
    />
    <div class="tree-header">
      <span class="tree-title" v-show="!collapsed">
        <el-icon><component :is="titleIcon" /></el-icon>
        {{ displayTitle }}
      </span>
      <div class="tree-actions" v-show="!collapsed">
        <el-tooltip :content="isExpandedAll ? t('treePanel.collapseAll') : t('treePanel.expandAll')" placement="right">
          <el-button
            size="small"
            class="tree-action-icon"
            :aria-label="isExpandedAll ? t('treePanel.collapseAll') : t('treePanel.expandAll')"
            :aria-expanded="isExpandedAll"
            @click="toggleExpandAll"
          >
            <el-icon>
              <ArrowDown v-if="isExpandedAll" />
              <ArrowUp v-else />
            </el-icon>
          </el-button>
        </el-tooltip>
        <el-tooltip :content="t('treePanel.refresh')" placement="right">
          <el-button
            size="small"
            class="tree-action-icon"
            :aria-label="t('treePanel.refresh')"
            :loading="loading"
            @click="handleRefresh"
          >
            <el-icon><Refresh /></el-icon>
          </el-button>
        </el-tooltip>
        <slot name="actions"></slot>
      </div>
    </div>

    <!-- 侧边栏展开/收起按钮 -->
    <div class="collapse-button-container">
      <el-tooltip :content="collapsed ? t('treePanel.expand') : t('treePanel.collapse')" placement="right">
        <el-button
          size="small"
          class="collapse-button"
          :aria-label="collapsed ? t('treePanel.expand') : t('treePanel.collapse')"
          :aria-expanded="!collapsed"
          @click="toggleCollapsed"
        >
          <el-icon>
            <DArrowRight v-if="collapsed" />
            <DArrowLeft v-else />
          </el-icon>
        </el-button>
      </el-tooltip>
    </div>

    <Transition name="fade">
      <div class="tree-search shrink-0 px-2.5 pt-2.5 pb-1" v-if="!collapsed && showSearch">
        <el-input
          v-model="searchKeyword"
          :placeholder="displaySearchPlaceholder"
          :aria-label="displaySearchPlaceholder"
          :maxlength="50"
          clearable
        >
          <template #prefix>
            <el-icon><Search /></el-icon>
          </template>
        </el-input>
      </div>
    </Transition>

    <Transition name="fade">
      <div class="tree-wrap" v-if="!collapsed" v-loading="loading">
        <!-- 树数据加载失败的显式标注（UX：区分「加载失败」与「真的没有节点」）：
             此前失败被页面 catch 静默吞成空树，侧栏与"无部门"观感同形。
             默认 loadError=false 渲染原树，存量接入页零行为变化 -->
        <list-empty v-if="loadError" :load-error="true" @retry="emit('retry')" />
        <el-tree
          v-else
          ref="treeRef"
          :data="treeData"
          :props="treeProps"
          :expand-on-click-node="expandOnClickNode"
          :filter-node-method="filterNodeMethod"
          :default-expand-all="defaultExpandAll"
          :default-expanded-keys="defaultExpandedKeys"
          :node-key="nodeKey"
          :check-strictly="checkStrictly"
          :show-checkbox="showCheckbox"
          @node-click="onNodeClick"
          @check="onCheck"
          @node-expand="onNodeExpand"
          @node-collapse="onNodeCollapse"
        >
          <template #default="{ node, data }">
            <slot name="node" :node="node" :data="data">
              <span class="tree-node">
                <el-icon class="node-icon">
                  <Folder v-if="data.children && data.children.length" />
                  <Document v-else />
                </el-icon>
                <span class="node-label" :title="node.label">{{ node.label }}</span>
              </span>
            </slot>
          </template>
        </el-tree>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import type { ComponentInternalInstance, PropType } from 'vue'
import type { TreeInstance, TreeKey } from 'element-plus'
import cache from '@/plugins/cache'
import { parseSavedTreeWidth } from './widthStorage'

/** 树节点数据结构（最小约束：label 用于过滤，children 用于层级） */
interface TreeNodeData {
  label?: string
  children?: TreeNodeData[]
  [key: string]: unknown
}

/** ElTree 内部 Node 结构（未公开类型，仅约束本组件用到的属性） */
interface TreeInternalNode {
  expanded?: boolean
  childNodes?: TreeInternalNode[]
  [key: string]: unknown
}

const { t } = useI18n()
const props = defineProps({
  // 树形数据
  treeData: {
    type: Array as PropType<TreeNodeData[]>,
    default: () => []
  },
  // 标题
  title: {
    type: String,
    default: undefined
  },
  // 标题图标
  titleIcon: {
    type: [String, Object],
    default: 'OfficeBuilding'
  },
  // 是否显示搜索框
  showSearch: {
    type: Boolean,
    default: true
  },
  // 搜索框占位符
  searchPlaceholder: {
    type: String,
    default: undefined
  },
  // 是否默认收起侧边栏
  defaultCollapsed: {
    type: Boolean,
    default: false
  },
  // 树配置项
  treeProps: {
    type: Object,
    default: () => ({
      children: 'children',
      label: 'label'
    })
  },
  // 节点唯一标识字段
  nodeKey: {
    type: String,
    default: 'id'
  },
  // 是否在点击节点时展开或收起
  expandOnClickNode: {
    type: Boolean,
    default: false
  },
  // 是否显示复选框
  showCheckbox: {
    type: Boolean,
    default: false
  },
  // 是否严格的遵循父子不互相关联
  checkStrictly: {
    type: Boolean,
    default: false
  },
  // 是否默认展开所有节点
  defaultExpandAll: {
    type: Boolean,
    default: false
  },
  // 默认展开的节点的key数组
  defaultExpandedKeys: {
    type: Array as PropType<TreeKey[]>,
    default: () => []
  },
  // 默认宽度
  defaultWidth: {
    type: Number,
    default: 220
  },
  // 收起时的宽度
  collapsedWidth: {
    type: Number,
    default: 20
  },
  // 最小宽度
  minWidth: {
    type: Number,
    default: 180
  },
  // 最大宽度
  maxWidth: {
    type: Number,
    default: 400
  },
  // 本地存储的宽度key
  storageKey: {
    type: String,
    default: 'tree-sidebar-width'
  },
  // 是否启用本地存储宽度
  enableStorage: {
    type: Boolean,
    default: true
  },
  // 自定义过滤方法
  filterMethod: {
    type: Function,
    default: null
  },
  // 树数据加载失败标记（true = 树区域显示「加载失败 + 重试」而非空树；默认 false = 现状零变化）
  loadError: {
    type: Boolean,
    default: false
  },
  // 树数据加载中标记（b612）：用于刷新按钮 loading 与树区域遮罩；默认 false = 其它接入零变化
  loading: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits([
  'collapsed-change',
  'expanded-all-change',
  'refresh',
  'node-click',
  'check',
  'node-expand',
  'node-collapse',
  'search',
  // 失败态「重试」按钮点击（调用方接自己的树数据加载函数）
  'retry'
])

const treeRef = useTemplateRef<TreeInstance>('treeRef')

// props 默认值通过 computed 实现 i18n 响应式
const displayTitle = computed(() => props.title || t('treePanel.title'))
const displaySearchPlaceholder = computed(() => props.searchPlaceholder || t('treePanel.searchPlaceholder'))

// 响应式数据
const searchKeyword = ref<string>('')
const collapsed = ref<boolean>(props.defaultCollapsed)
const sidebarWidth = ref<number>(props.defaultCollapsed ? props.collapsedWidth : props.defaultWidth)
const isResizing = ref<boolean>(false)
const startX = ref<number>(0)
const startWidth = ref<number>(0)
const saveWidthTimer = ref<NodeJS.Timeout | null>(null)
const rafId = ref<number | null>(null)
const isLoadingFromStorage = ref<boolean>(false)
const expandedAll = ref<boolean>(props.defaultExpandAll)

// 计算属性
const isExpandedAll = computed<boolean>({
  get: () => expandedAll.value,
  set: (val: boolean) => {
    expandedAll.value = val
  }
})

// 节点过滤方法
const filterNodeMethod = (value: string, data: TreeNodeData): boolean => {
  if (props.filterMethod) {
    return props.filterMethod(value, data)
  }
  if (!value) return true
  return !!(data.label && data.label.indexOf(value) !== -1)
}

// 监听折叠状态
watch(collapsed, (newVal: boolean, oldVal: boolean) => {
  if (newVal !== oldVal) {
    handleCollapseChange(newVal)
    emit('collapsed-change', newVal)
  }
})

// 监听内部展开状态变化，触发实际树的展开/收起
watch(expandedAll, (newVal: boolean) => {
  nextTick(() => {
    if (newVal) {
      expandAllNodes()
    } else {
      collapseAllNodes()
    }
  })
  emit('expanded-all-change', newVal)
})

// 监听搜索关键词
watch(searchKeyword, (val: string) => {
  if (treeRef.value) {
    treeRef.value.filter(val)
    emit('search', val)
  }
})

// 清理定时器和动画帧
const cleanup = (): void => {
  if (rafId.value) {
    cancelAnimationFrame(rafId.value)
    rafId.value = null
  }
  if (saveWidthTimer.value) {
    clearTimeout(saveWidthTimer.value)
    saveWidthTimer.value = null
  }
}

// 处理收起/展开状态变化
const handleCollapseChange = (isCollapsed: boolean): void => {
  if (isCollapsed) {
    saveWidthToStorage()
    sidebarWidth.value = props.collapsedWidth
  } else {
    const savedWidth = getSavedWidth()
    sidebarWidth.value = savedWidth !== null ? savedWidth : props.defaultWidth
  }
}

// 获取保存的宽度
const getSavedWidth = (): number | null => {
  if (!props.enableStorage) {
    return null
  }
  try {
    const savedWidth = cache.local.get(props.storageKey)
    if (savedWidth) {
      const width = parseSavedTreeWidth(savedWidth, props.minWidth, props.maxWidth)
      if (width !== null) {
        return width
      }
    }
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn(`Failed to load sidebar width from storage with key ${props.storageKey}:`, error)
  }
  return null
}

// 保存宽度到本地存储
const saveWidthToStorage = (): void => {
  if (collapsed.value || !props.enableStorage) return
  try {
    cache.local.set(props.storageKey, sidebarWidth.value.toString())
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn(`Failed to save sidebar width to storage with key ${props.storageKey}:`, error)
  }
}

// 切换侧边栏收起/展开状态
const toggleCollapsed = (): void => {
  collapsed.value = !collapsed.value
}

// 切换展开/折叠所有节点
const toggleExpandAll = (): void => {
  expandedAll.value = !expandedAll.value
}

// 展开所有节点
const expandAllNodes = (): void => {
  if (!treeRef.value) return
  const allNodes = getAllNodes(treeRef.value.root as TreeInternalNode)
  allNodes.forEach((node) => {
    if (node.expanded !== undefined && !node.expanded) {
      node.expanded = true
    }
  })
}

// 获取所有节点（ElTree 内部 Node 结构未公开类型，用 TreeInternalNode 约束）
const getAllNodes = (rootNode: TreeInternalNode): TreeInternalNode[] => {
  const nodes: TreeInternalNode[] = []
  const traverse = (node: TreeInternalNode): void => {
    if (!node) return
    nodes.push(node)
    if (node.childNodes && node.childNodes.length) {
      node.childNodes.forEach((child: TreeInternalNode) => traverse(child))
    }
  }
  traverse(rootNode)
  return nodes
}

// 收起所有节点
const collapseAllNodes = (): void => {
  if (!treeRef.value) return
  const allNodes = getAllNodes(treeRef.value.root as TreeInternalNode)
  allNodes.forEach((node) => {
    if (node.expanded !== undefined && node.expanded) {
      node.expanded = false
    }
  })
}

// 处理刷新操作
const handleRefresh = (): void => {
  emit('refresh')
}

// 节点点击事件
// el-tree 的 emit 签名是 (data, node, nodeInstance, evt)：第三参是组件实例而不是 DOM 事件。
// 旧实现把第三参写成了 `e: Event`，实际收到的是 nodeInstance（对外抛出的事件因此名不副实）。
// 这里按真实形状接四个参数，对外只抛 (data, node, evt)。
const onNodeClick = (
  data: TreeNodeData,
  node: unknown,
  _nodeInstance: ComponentInternalInstance | null,
  e: MouseEvent
): void => {
  emit('node-click', data, node, e)
}

// 复选框选中事件
const onCheck = (data: TreeNodeData, checkedInfo: unknown): void => {
  emit('check', data, checkedInfo)
}

// 节点展开/折叠事件：el-tree 只提供三个参数（没有事件对象，见 tree.d.ts:97-98），
// 第三个仍是组件实例而非 MouseEvent —— 对外只抛 (data, node)，调用方拿不到也不该拿到 evt。
const onNodeExpand = (data: TreeNodeData, node: unknown, _nodeInstance: ComponentInternalInstance | null): void => {
  emit('node-expand', data, node)
}

const onNodeCollapse = (data: TreeNodeData, node: unknown, _nodeInstance: ComponentInternalInstance | null): void => {
  emit('node-collapse', data, node)
}

const setCurrentKey = (key: TreeKey | null): void => {
  if (treeRef.value) {
    treeRef.value.setCurrentKey(key)
  }
}

const getCurrentNode = (): TreeNodeData | null => {
  if (treeRef.value) {
    return treeRef.value.getCurrentNode() as TreeNodeData
  }
  return null
}

const getCurrentKey = (): string | number | null => {
  if (treeRef.value) {
    return treeRef.value.getCurrentKey()
  }
  return null
}

const setCheckedKeys = (keys: (string | number)[]): void => {
  if (treeRef.value && props.showCheckbox) {
    treeRef.value.setCheckedKeys(keys)
  }
}

const getCheckedKeys = (): (string | number)[] => {
  if (treeRef.value && props.showCheckbox) {
    return treeRef.value.getCheckedKeys()
  }
  return []
}

const getCheckedNodes = (): TreeNodeData[] => {
  if (treeRef.value && props.showCheckbox) {
    return treeRef.value.getCheckedNodes() as TreeNodeData[]
  }
  return []
}

const clearSearch = (): void => {
  searchKeyword.value = ''
  if (treeRef.value) {
    treeRef.value.filter('')
  }
}

const filter = (value: string): void => {
  searchKeyword.value = value
}

const startResize = (e: MouseEvent | TouchEvent): void => {
  e.preventDefault()
  e.stopPropagation()
  isResizing.value = true
  startX.value = e.type === 'mousedown' ? (e as MouseEvent).clientX : (e as TouchEvent).touches[0].clientX
  startWidth.value = sidebarWidth.value

  if (e.type === 'mousedown') {
    document.addEventListener('mousemove', handleResizeMove)
    document.addEventListener('mouseup', stopResize)
  } else {
    document.addEventListener('touchmove', handleResizeMove, { passive: false })
    document.addEventListener('touchend', stopResize)
    // b318 AT-1：触摸被系统中断（来电/系统手势/多指越界）时 UA 派发 touchcancel
    // 而**不**补 touchend。缺这一支会让 isResizing 卡 true、user-select:none 全局残留、
    // touchmove 监听悬挂（之后在页面任意滑动都在改侧栏宽度）。
    document.addEventListener('touchcancel', stopResize)
  }
  // 同一"起止配对"判据的另一入口：拖拽中切走窗口（alt-tab / 手机切 App）时
  // mouseup/touchend 落在别的窗口，本页收不到 ⇒ 同样脏态。失焦即收尾。
  window.addEventListener('blur', stopResize)
  disableUserSelect()
}

const handleResizeMove = (e: MouseEvent | TouchEvent): void => {
  if (!isResizing.value) return
  if (rafId.value) {
    cancelAnimationFrame(rafId.value)
  }
  rafId.value = requestAnimationFrame(() => {
    e.preventDefault()
    e.stopPropagation()
    const clientX = e.type === 'mousemove' ? (e as MouseEvent).clientX : (e as TouchEvent).touches[0].clientX
    const deltaX = clientX - startX.value
    const newWidth = startWidth.value + deltaX
    const clampedWidth = Math.max(props.minWidth, Math.min(props.maxWidth, newWidth))
    if (Math.abs(clampedWidth - sidebarWidth.value) >= 1) {
      sidebarWidth.value = clampedWidth
    }
  })
}

const stopResize = (): void => {
  if (!isResizing.value) return
  isResizing.value = false
  if (rafId.value) {
    cancelAnimationFrame(rafId.value)
    rafId.value = null
  }
  startX.value = 0
  startWidth.value = 0
  document.removeEventListener('mousemove', handleResizeMove)
  document.removeEventListener('mouseup', stopResize)
  document.removeEventListener('touchmove', handleResizeMove)
  document.removeEventListener('touchend', stopResize)
  // b318 AT-1：与 startResize 新挂的两支成对移除，避免监听器残留累积。
  document.removeEventListener('touchcancel', stopResize)
  window.removeEventListener('blur', stopResize)
  enableUserSelect()
  saveWidthToStorage()
}

/** 键盘调宽的步长（px）：与把手的可视宽度同一量级——一次按键看得见变化，又不至于一步跨过想要的尺寸 */
const KEYBOARD_RESIZE_STEP = 16

/**
 * 方向键调整面板宽度（鼠标拖动的键盘等价物，b89 项 9）。
 *
 * 钳制口径与拖动路径完全一致（同一个 minWidth/maxWidth），差别只在**立即落盘**：
 * 拖动有 mouseup 可以等"松手再存"，键盘没有"结束"这个事件——延后保存的结果是
 * 用户切走页面后宽度静默丢失。
 */
const stepResize = (delta: number): void => {
  const next = Math.max(props.minWidth, Math.min(props.maxWidth, sidebarWidth.value + delta))
  if (next === sidebarWidth.value) {
    return
  }
  sidebarWidth.value = next
  saveWidthToStorage()
}

const disableUserSelect = (): void => {
  const bodyStyle = document.body.style
  bodyStyle.userSelect = 'none'
  bodyStyle.setProperty('-webkit-user-select', 'none')
  bodyStyle.setProperty('-moz-user-select', 'none')
  bodyStyle.setProperty('-ms-user-select', 'none')
}

const enableUserSelect = (): void => {
  const bodyStyle = document.body.style
  bodyStyle.userSelect = ''
  bodyStyle.setProperty('-webkit-user-select', '')
  bodyStyle.setProperty('-moz-user-select', '')
  bodyStyle.setProperty('-ms-user-select', '')
}

const resetWidth = (): void => {
  sidebarWidth.value = props.defaultWidth
  saveWidthToStorage()
}

const getCurrentWidth = (): number => {
  return sidebarWidth.value
}

const setWidth = (width: number): void => {
  if (typeof width === 'number' && width >= props.minWidth && width <= props.maxWidth) {
    sidebarWidth.value = width
    if (!collapsed.value) {
      saveWidthToStorage()
    }
  }
}

defineExpose({
  setCurrentKey,
  getCurrentNode,
  getCurrentKey,
  setCheckedKeys,
  getCheckedKeys,
  getCheckedNodes,
  clearSearch,
  filter,
  resetWidth,
  getCurrentWidth,
  setWidth,
  expandAllNodes,
  collapseAllNodes,
  toggleCollapsed,
  treeRef
})

onMounted(() => {
  isLoadingFromStorage.value = true
  // S5（UX-RESPONSIVE-PLAN）：手机视口下树面板默认折叠——「左树右表」布局在
  // 窄屏并排会把内容区挤压到不可用（实测 375px 下搜索框仅 ~40px 宽）。
  // 折叠为横条后用户仍可点击展开临时查看树。
  if (window.innerWidth < 768 && !collapsed.value) {
    collapsed.value = true
  }
  if (!collapsed.value && props.enableStorage) {
    const savedWidth = getSavedWidth()
    if (savedWidth !== null) {
      sidebarWidth.value = savedWidth
    }
  }
  nextTick(() => {
    isLoadingFromStorage.value = false
  })
  if (expandedAll.value) {
    nextTick(() => {
      expandAllNodes()
    })
  }
})

onBeforeUnmount(() => {
  cleanup()
  stopResize()
})
</script>

<style lang="scss" scoped>
.tree-sidebar {
  width: 220px;
  transition: width 0.25s ease;

  &.collapsed {
    width: 42px;
  }

  &.resizing {
    transition: none;
    will-change: width;

    * {
      pointer-events: none !important;
    }
  }

  &.no-initial-transition {
    transition: none;
  }
}

.resize-handle {
  position: absolute;
  top: 0;
  right: 0;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 20;
  background: transparent;
  transition: background 0.2s;

  &:hover {
    background: color-mix(in srgb, var(--el-color-primary) 30%, transparent);
  }

  &.active {
    background: color-mix(in srgb, var(--el-color-primary) 50%, transparent);
  }
}

.collapse-button-container {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 20px;
  background: var(--el-bg-overlay);
  border-radius: 0 4px 4px 0;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  transition: all 0.2s ease;

  .tree-sidebar.collapsed & {
    right: 0;
    background: var(--el-fill-color-light);
    border-radius: 0 4px 4px 0;
  }

  .tree-sidebar.resizing & {
    pointer-events: none;
  }
}

/*
 * 豁免说明（前端样式规范③：覆盖第三方组件深层 DOM）：图标改 el-button 取得键盘可达性后，
 * 用与改造前同级别的单类选择器抹掉 el-button 自带的边框/底色/固定高度，
 * 使 20px 图标 + 4px 内边距 + 次级文字色 + 主色浅底 hover 的现状逐像素保持，
 * 且不提高特异性（暗黑态全局覆盖 .tree-sidebar .collapse-button:hover 仍需继续生效）。
 */
.collapse-button {
  font-size: 20px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  padding: 4px;
  height: auto;
  border: 0;
  background: transparent;
  border-radius: 4px;
  transition: all 0.2s;

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }
}

.tree-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  height: 40px;
  border-bottom: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-light);
  flex-shrink: 0;

  .tree-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    white-space: nowrap;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 5px;

    .el-icon {
      color: var(--el-color-primary);
      font-size: 16px;
    }
  }

  .tree-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;

    /* EP 的 `.el-button + .el-button` 自带 margin-left:12px，会顶开上面 4px 的 gap 间距 */
    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }
}

/*
 * 豁免说明（前端样式规范③：覆盖第三方组件深层 DOM）：同 .collapse-button ——
 * el-button 改造后按原规格抹平边框/底色/固定高度，保持改造前 20px 图标 + 4px 内边距的观感。
 */
.tree-action-icon {
  font-size: 20px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  padding: 4px;
  height: auto;
  border: 0;
  background: transparent;
  border-radius: 4px;
  transition: all 0.2s;

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }
}

.tree-wrap {
  flex: 1;
  overflow-y: auto;
  padding: 6px 6px 12px;

  .tree-sidebar.resizing & {
    overflow: hidden;
  }

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--el-border-color);
    border-radius: 4px;

    &:hover {
      background: var(--el-text-color-disabled);
    }
  }

  :deep(.el-tree-node__content) {
    height: 32px;
    border-radius: 4px;
    margin-bottom: 1px;

    &:hover {
      background: var(--el-color-primary-light-9);
    }
  }

  :deep(.el-tree-node.is-current > .el-tree-node__content) {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-weight: 600;

    .node-icon {
      color: var(--el-color-primary) !important;
    }
  }
}

.tree-node {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  overflow: hidden;

  .node-icon {
    font-size: 14px;
    color: var(--el-color-warning);
    flex-shrink: 0;
  }

  .node-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
