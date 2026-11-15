<template>
  <section id="main-content" class="app-main w-full relative overflow-hidden">
    <!-- 面包屑（UX-1）：内容区顶部层级定位；随内容滚动（TagsView 常驻提供访问历史） -->
    <breadcrumb v-if="!route.meta.link" class="app-breadcrumb-wrap" />
    <router-view v-slot="{ Component, route }">
      <!-- P1 修复：key 曾用 fullPath（含 query），使同一路径不同参数（详情页带参跳转）重建组件。
           b131 订正：路由参数在 **path 里**（`/system/dict/data/:dictId` 等），query 在列表页是
           **筛选状态**（`useCrudTable.syncUrlQuery` 每次搜索都会写）——用 fullPath 当身份会让
           每搜一次就整页重建：组件卸载重挂、列表请求发两次、keep-alive 按筛选组合膨胀、页签同名重复。
           身份只认 path（与 TagsView 的 viewKey 同一口径）。 -->
      <ErrorBoundary v-if="!route.meta.link">
        <transition name="fade-transform" mode="out-in">
          <keep-alive :include="tagsViewStore.cachedViews" :max="20">
            <component :is="Component" :key="route.path" />
          </keep-alive>
        </transition>
      </ErrorBoundary>
    </router-view>
    <iframe-toggle />
    <!-- 回到顶部（UX-2）：滚动容器为 .app-main 自身（overflow-y: auto） -->
    <el-backtop target=".app-main" :right="24" :bottom="48" />
    <copyright />
  </section>
</template>

<script setup lang="ts">
import copyright from './Copyright/index.vue'
import iframeToggle from './IframeToggle/index.vue'
import Breadcrumb from './Breadcrumb/index.vue'
import ErrorBoundary from '@/components/ErrorBoundary/index.vue'
import useTagsViewStore from '@/store/modules/tagsView'

const route = useRoute()
const tagsViewStore = useTagsViewStore()

// watch route.meta.link 变化时按需添加 iframe 视图，避免 watchEffect 过度追踪
watch(
  () => route.meta.link,
  () => addIframe(),
  { immediate: true }
)

function addIframe(): void {
  const link = route.meta.link
  if (!link) return
  // 投影成 tagsView 的 View 形状：路由名可能是 symbol（`RouteRecordName`），
  // 而页签身份/持久化只认字符串名 —— 收窄放在这里，而不是把 View 放宽成 symbol（b176）
  tagsViewStore.addIframeView({
    path: route.path,
    fullPath: route.fullPath,
    name: typeof route.name === 'string' ? route.name : undefined,
    query: route.query,
    meta: { ...route.meta, link }
  })
}
</script>

<style lang="scss" scoped>
.app-main {
  /* 50= navbar；实际高度由 Layout 的 ResizeObserver 写入 --fixed-header-height
     （公告/Env 横幅出现时 >50），回落值只用于变量尚未就绪的首帧。 */
  min-height: calc(100vh - var(--fixed-header-height, 50px));
}

/* 面包屑容器：内容区顶部，深目录页面的层级定位（UX-1） */
.app-breadcrumb-wrap:empty {
  display: none;
}

.fixed-header + .app-main {
  overflow-y: auto;
  scrollbar-gutter: auto;
  height: calc(100vh - var(--fixed-header-height, 50px));
  min-height: 0px;
}

.app-main:has(.copyright) {
  padding-bottom: 36px;
}

.fixed-header + .app-main {
  margin-top: var(--fixed-header-height, 50px);
}

.hasTagsView {
  .app-main {
    /* 84 = navbar + tags-view = 50 + 34（无横幅时的历史口径）；有横幅时以实测变量为准 */
    min-height: calc(100vh - var(--fixed-header-height, 84px));
  }

  .fixed-header + .app-main {
    margin-top: var(--fixed-header-height, 84px);
    height: calc(100vh - var(--fixed-header-height, 84px));
    min-height: 0px;
  }
}

/* 移动端fixed-header优化 */
@media screen and (max-width: 991px) {
  /* 收尾十一：:has(.copyright) 36px 规则 specificity 与本块相当但顺序靠后会覆盖
     safe-area padding，移动端 TabBar 遮挡 copyright/内容底部——显式补 :has 版本 */
  .fixed-header + .app-main {
    padding-bottom: max(60px, calc(constant(safe-area-inset-bottom) + 40px));
    padding-bottom: max(60px, calc(env(safe-area-inset-bottom) + 40px));
    overscroll-behavior-y: none;
  }

  .fixed-header + .app-main:has(.copyright),
  .hasTagsView .fixed-header + .app-main:has(.copyright) {
    padding-bottom: max(76px, calc(constant(safe-area-inset-bottom) + 56px));
    padding-bottom: max(76px, calc(env(safe-area-inset-bottom) + 56px));
  }

  .hasTagsView .fixed-header + .app-main {
    padding-bottom: max(60px, calc(constant(safe-area-inset-bottom) + 40px));
    padding-bottom: max(60px, calc(env(safe-area-inset-bottom) + 40px));
    overscroll-behavior-y: none;
  }
}

@supports (-webkit-touch-callout: none) {
  @media screen and (max-width: 991px) {
    .fixed-header + .app-main {
      padding-bottom: max(17px, calc(constant(safe-area-inset-bottom) + 10px));
      padding-bottom: max(17px, calc(env(safe-area-inset-bottom) + 10px));
      height: calc(100svh - var(--fixed-header-height, 50px));
      height: calc(100dvh - var(--fixed-header-height, 50px));
    }

    .hasTagsView .fixed-header + .app-main {
      padding-bottom: max(17px, calc(constant(safe-area-inset-bottom) + 10px));
      padding-bottom: max(17px, calc(env(safe-area-inset-bottom) + 10px));
      height: calc(100svh - var(--fixed-header-height, 84px));
      height: calc(100dvh - var(--fixed-header-height, 84px));
    }
  }
}
</style>

<style lang="scss">
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background-color: var(--el-fill-color-light);
}

::-webkit-scrollbar-thumb {
  background-color: var(--el-border-color-darker);
  border-radius: 3px;
}
</style>
