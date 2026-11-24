<template>
  <div v-if="!item.hidden">
    <template
      v-if="
        hasOneShowingChild(item.children, item) &&
        (!onlyOneChild?.children || onlyOneChild?.noShowingChildren) &&
        !item.alwaysShow
      "
    >
      <app-link v-if="onlyOneChild && onlyOneChild.meta" :to="resolveLink(onlyOneChild.path, onlyOneChild.query)">
        <el-menu-item :index="resolvePath(onlyOneChild.path)" :class="{ 'submenu-title-noDropdown': !isNest }">
          <svg-icon :icon-class="iconClassOf(onlyOneChild) || iconClassOf(item)" />
          <template #title>
            <span class="menu-title" :title="hasTitle(translateTitle(onlyOneChild.meta))">
              {{ translateTitle(onlyOneChild.meta) }}
            </span>
          </template>
        </el-menu-item>
      </app-link>
    </template>

    <el-sub-menu v-else ref="subMenu" :index="resolvePath(item.path)" teleported>
      <template v-if="item.meta" #title>
        <svg-icon :icon-class="iconClassOf(item)" />
        <span class="menu-title" :title="hasTitle(translateTitle(item.meta))">{{ translateTitle(item.meta) }}</span>
      </template>

      <sidebar-item
        v-for="child in item.children"
        :key="child.path"
        :is-nest="true"
        :item="child"
        :base-path="resolvePath(child.path)"
        class="nest-menu"
      />
    </el-sub-menu>
  </div>
</template>

<script setup lang="ts">
import { isExternal } from '@/utils/validate'
import AppLink from './Link.vue'
import { getNormalPath } from '@/utils/stepby'
import { parseMenuQuery } from '@/utils/menuQuery'
import { useMenuTitle } from '@/composables/useMenuTitle'
import type { AppRouteRecord } from '@/types'

const { translateTitle } = useMenuTitle()

const props = defineProps({
  // route object
  item: {
    type: Object as () => AppRouteRecord,
    required: true
  },
  isNest: {
    type: Boolean,
    default: false
  },
  basePath: {
    type: String,
    default: ''
  }
})

const onlyOneChild = ref<(AppRouteRecord & { noShowingChildren?: boolean }) | null>(null)

function hasOneShowingChild(children: AppRouteRecord[] = [], parent: AppRouteRecord) {
  if (!children) {
    children = []
  }
  // 先 filter 得到 showingChildren，避免在 filter 谓词中产生副作用
  const showingChildren = children.filter((item: AppRouteRecord) => !item.hidden)

  // When there is only one child router, the child router is displayed by default
  if (showingChildren.length === 1) {
    onlyOneChild.value = showingChildren[0]
    return true
  }

  // Show parent if there are no child router to display
  if (showingChildren.length === 0) {
    onlyOneChild.value = { ...parent, path: '', noShowingChildren: true }
    return true
  }

  return false
}

function resolvePath(routePath: string): string {
  if (isExternal(routePath)) {
    return routePath
  }
  if (isExternal(props.basePath)) {
    return props.basePath
  }
  return getNormalPath(props.basePath + '/' + routePath)
}

// `app-link` 的 `to` 除了字符串还接受 `{ path, query }`（菜单 query 走这里）；
// `el-menu-item` / `el-sub-menu` 的 `index` 与 `base-path` 只接受字符串，
// 所以两个入口分开：带 query 的那份只在 `app-link` 上使用。
function resolveLink(
  routePath: string,
  routeQuery?: string
): string | { path: string; query: Record<string, unknown> } {
  if (routeQuery) {
    // P1 修复: JSON.parse 在 routeQuery 非法时会抛错导致侧边栏渲染崩溃
    // b304：判据收敛到 utils/menuQuery 单源——除非法 JSON 外，"合法但非 plain
    // object"（如 "5" / "null" / "[1,2]"）同样回落为不传 query（三渲染分支同判据）
    const query = parseMenuQuery(routeQuery)
    if (query) {
      return { path: resolvePath(routePath), query }
    }
    if (import.meta.env.DEV) {
      console.warn('[SidebarItem] routeQuery JSON parse failed, query ignored:', routeQuery)
    }
  }
  return resolvePath(routePath)
}

// `RouteMeta` 是 `Record<PropertyKey, unknown>`（vue-router），`meta.icon` 因此是 unknown。
// 图标名只有字符串才有意义，其余形状一律按"没有图标"处理（保留 1em 占位，版式与本改动前一致）。
function iconClassOf(record: AppRouteRecord | null | undefined): string {
  const icon = record?.meta?.icon
  return typeof icon === 'string' ? icon : ''
}

function hasTitle(title: string): string {
  if (title.length > 5) {
    return title
  } else {
    return ''
  }
}
</script>
