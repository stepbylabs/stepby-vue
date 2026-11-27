<template>
  <el-breadcrumb class="app-breadcrumb" separator="/">
    <transition-group name="breadcrumb">
      <el-breadcrumb-item v-for="(item, index) in levelList" :key="item.path">
        <span v-if="item.redirect === 'noRedirect' || index === levelList.length - 1" class="no-redirect">
          {{ translateTitle(item.meta) }}
        </span>
        <router-link v-else :to="item.redirect || item.path" class="redirect">
          {{ translateTitle(item.meta) }}
        </router-link>
      </el-breadcrumb-item>
    </transition-group>
  </el-breadcrumb>
</template>

<script setup lang="ts">
import usePermissionStore from '@/store/modules/permission'
import { useMenuTitle } from '@/composables/useMenuTitle'
import type { RouteLocationNormalized, RouteRecordNormalized } from 'vue-router'

interface BreadcrumbItem {
  path: string
  redirect?: string
  name?: unknown
  meta?: { title?: string; icon?: string; breadcrumb?: boolean; [k: string]: unknown }
  children?: BreadcrumbItem[]
}

const { t } = useI18n()
const { translateTitle } = useMenuTitle()
const route = useRoute()
const permissionStore = usePermissionStore()
const levelList = ref<BreadcrumbItem[]>([])

function getBreadcrumb(): void {
  // only show routes with meta.title
  let matched: BreadcrumbItem[] = []
  const pathNum = findPathNum(route.path)
  // multi-level menu
  if (pathNum > 2) {
    // b349：段切分改「非斜杠任意字符」——原 /\w+/ 不含连字符，`dict-data`/`user-auth`/
    // `job-log` 这类连字符段被截成 `dict`/`user`/`job`，getMatched 命中错误菜单
    // ⇒ 面包屑把"字典数据详情"错挂成"字典管理"且当前页整段丢失。
    const reg = /\/[^/]+/g
    const pathList =
      route.path.match(reg)?.map((item: string, index: number) => {
        if (index !== 0) item = item.slice(1)
        return item
      }) || []
    getMatched(pathList, permissionStore.defaultRoutes as unknown as BreadcrumbItem[], matched)
    // b349：隐藏详情路由（gen-edit / dict-data / job-log / user-auth 等前端
    // dynamicRoutes）不在 defaultRoutes 树里，getMatched 只能命中到父级菜单——
    // 若匹配链尾段与当前路由不符，说明这是错挂（最后一项渲染为不可点的
    // "当前页"，与实际所在页完全不符），回落 route.matched（隐藏路由的父记录
    // 才在 matched 里，能得到正确的「首页/父菜单/当前页」链）。
    const tailName = matched.length ? String(matched[matched.length - 1]?.name ?? '') : ''
    const routeName = String(route.name ?? '')
    if (!routeName || tailName !== routeName) {
      matched = route.matched.filter(
        (item: RouteRecordNormalized) => item.meta && item.meta.title
      ) as unknown as BreadcrumbItem[]
    }
  } else {
    matched = route.matched.filter(
      (item: RouteRecordNormalized) => item.meta && item.meta.title
    ) as unknown as BreadcrumbItem[]
  }
  // 判断是否为首页
  if (!isDashboard(matched[0])) {
    const homeItem: BreadcrumbItem = { path: '/index', meta: { title: t('breadcrumb.home') } }
    matched = [homeItem].concat(matched)
  }
  levelList.value = matched.filter(
    (item) => item.meta && item.meta.title && (item.meta.breadcrumb as boolean) !== false
  )
}
function findPathNum(str: string, char = '/'): number {
  let index = str.indexOf(char)
  let num = 0
  while (index !== -1) {
    num++
    index = str.indexOf(char, index + 1)
  }
  return num
}
function getMatched(pathList: string[], routeList: BreadcrumbItem[], matched: BreadcrumbItem[]): void {
  const data = routeList.find(
    (item) => item.path === pathList[0] || String(item.name ?? '').toLowerCase() === pathList[0]
  )
  if (data) {
    matched.push(data)
    if (data.children && pathList.length) {
      pathList.shift()
      getMatched(pathList, data.children, matched)
    }
  }
}
function isDashboard(r?: BreadcrumbItem | RouteLocationNormalized): boolean {
  const name = r && (r as BreadcrumbItem).name
  if (!name) {
    return false
  }
  return String(name).trim() === 'Index'
}

watchEffect(() => {
  // if you go to the redirect page, do not update the breadcrumbs
  if (route.path.startsWith('/redirect/')) {
    return
  }
  getBreadcrumb()
})
getBreadcrumb()
</script>

<style lang="scss" scoped>
.app-breadcrumb.el-breadcrumb {
  display: inline-block;
  font-size: 14px;
  line-height: 50px;

  .no-redirect {
    color: var(--el-text-color-regular);
    cursor: text;
  }

  .redirect {
    color: var(--el-color-primary);
    text-decoration: none;
    transition: color 0.2s;

    &:hover {
      color: var(--el-color-primary-light-3);
    }
  }
}
</style>
