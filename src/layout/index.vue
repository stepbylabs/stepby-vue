<template>
  <div
    :class="classObj"
    class="app-wrapper relative h-full w-full"
    :style="{
      '--current-color': theme,
      '--current-color-light': theme + '1a',
      '--current-color-dark-bg': theme + '33'
    }"
    v-watermark="watermarkValue"
  >
    <!-- 无障碍：跳过导航到主内容 -->
    <a href="#main-content" class="skip-link">{{ safeT('layout.navbar.skipToContent') }}</a>
    <Transition name="fade">
      <div
        v-if="(device === 'mobile' || device === 'tablet') && sidebar.opened"
        class="drawer-bg w-full h-full absolute top-0"
        @click.self="handleClickOutside"
      />
    </Transition>
    <Transition name="expand-fade">
      <Sidebar v-if="!sidebar.hide" key="sidebar" class="sidebar-container" />
    </Transition>
    <div :class="{ hasTagsView: needTagsView, sidebarHide: sidebar.hide }" class="main-container">
      <div ref="fixedHeaderRef" :class="{ 'fixed-header': fixedHeader }">
        <!-- 环境标识横幅（仅非生产环境渲染） -->
        <EnvBanner />
        <!-- 系统公告横幅 -->
        <announcement-banner />
        <navbar @setLayout="setLayout" />
        <Transition name="expand-fade">
          <tags-view v-if="needTagsView" key="tags-view" />
        </Transition>
      </div>
      <app-main />
      <mobile-tab-bar />
      <settings ref="settingRef" />
    </div>
    <!-- 新手引导 Tour -->
    <Tour
      v-model:visible="tourVisible"
      :steps="tourSteps"
      :storage-key="tourStorageKey"
      @shown="markTourSeenLocal"
      @finish="onTourDone"
      @skip="onTourDone"
      @unavailable="onTourUnavailable"
    />
    <!-- 任务进度浮层（监听 WS taskProgress 事件） -->
    <TaskProgress />
    <!-- 「边操作边录制」全局徽标（b171）：采集开关打开时每页可见，只停录按钮可点 -->
    <OpRecordingIndicator />
    <!-- 全局右键快捷任务菜单：仅在声明 data-recording-command-zone 的区域激活 -->
    <RecordingCommandMenu />
  </div>
</template>

<script setup lang="ts">
import { useWindowSize } from '@vueuse/core'
import Sidebar from './components/Sidebar/index.vue'
import { AppMain, Navbar, Settings, TagsView } from './components'
import MobileTabBar from './components/MobileTabBar/index.vue'
import AnnouncementBanner from '@/components/AnnouncementBanner/index.vue'
import EnvBanner from '@/components/EnvBanner/index.vue'
import TaskProgress from '@/components/TaskProgress/index.vue'
import OpRecordingIndicator from '@/components/OpRecordingIndicator/index.vue'
import RecordingCommandMenu from '@/components/RecordingCommandMenu/index.vue'
import useAppStore from '@/store/modules/app'
import useSettingsStore from '@/store/modules/settings'
import useUserStore from '@/store/modules/user'
import useNotificationStore from '@/store/modules/notification'
import { useGlobalHotkeys } from '@/composables/useGlobalHotkeys'
import { useRecentViews } from '@/composables/useRecentViews'
import { translateTitle } from '@/composables/useMenuTitle'
import { useFaviconBadge } from '@/composables/useFaviconBadge'
import { useSessionTimeout } from '@/composables/useSessionTimeout'
import { useAliveGuard } from '@/composables/useAliveGuard'
import { MOBILE_BREAKPOINT } from '@/composables/useMobileFilter'
import { safeT } from '@/utils/safeI18n'
import { hasUrlQueryValue } from '@/utils/queryUrl'
import Tour from '@/components/Tour/index.vue'
import type { TourStep } from '@/components/Tour/index.vue'
import cache from '@/plugins/cache'
import { getMessagePref, updateMessagePref } from '@/api/system/pref'
import { accountScopedKey, TOUR_LOCAL_STORAGE_BASE } from '@/utils/accountScopedStorage'

const settingsStore = useSettingsStore()
const appStore = useAppStore()
const userStore = useUserStore()
const theme = computed(() => settingsStore.theme)
const sidebar = computed(() => appStore.sidebar)
const device = computed(() => appStore.device)
const needTagsView = computed(() => settingsStore.tagsView)
const fixedHeader = computed(() => settingsStore.fixedHeader)
const route = useRoute()
const router = useRouter()
// b619：onMounted 的引导判定要等 getMessagePref 返回，await 期间可能已登出/切到锁屏页；
// 卸载判活后不得再在已销毁组件上排 setTimeout（onBeforeUnmount 早于排期执行，清不到它）。
const isAlive = useAliveGuard()

// 固定头部高度是**动态**的：EnvBanner / 公告横幅 / TagsView 都可能增删。
// b81 实测：公告横幅出现时 header=121px，而 AppMain 的 margin-top 硬编码 84px ⇒
// 内容区顶部的 37px 被 #tags-view-container 盖住，代码生成编辑页的「基本信息」页签
// 正好落在遮挡带里（真实用户点不动）。用 ResizeObserver 把实测高度写进 CSS 变量，
// AppMain 的 margin/height 全部改读该变量（保留 50/84 作为变量缺失时的回落）。
const fixedHeaderRef = ref<HTMLElement | null>(null)
let fixedHeaderObserver: ResizeObserver | null = null
onMounted(() => {
  const el = fixedHeaderRef.value
  if (!el) return
  const applyHeight = () => {
    const height = Math.round(el.getBoundingClientRect().height)
    document.documentElement.style.setProperty('--fixed-header-height', `${height}px`)
  }
  applyHeight()
  fixedHeaderObserver = new ResizeObserver(applyHeight)
  fixedHeaderObserver.observe(el)
})
/** 老取值归一：`completed`/`skipped` 等价于"看过当前版本" */
function normalizeSeen(raw: string | null): string | null {
  if (!raw) return null
  return LEGACY_TOUR_SEEN.includes(raw) ? TOUR_VERSION : raw
}

/**
 * 这个用户看过哪一版引导。
 *
 * 服务端是**唯一事实源**（每用户一行偏好，换设备也不会重复看）；读不到时（离线、
 * 后端抖、无权限）退回本地镜像 —— 否则一次网络失败会让引导重回"每次登录都弹"。
 */
async function resolveTourSeen(): Promise<string | null> {
  const local = normalizeSeen(cache.local.get(tourStorageKey.value))
  try {
    const res = await getMessagePref()
    const seen = res.data?.tourSeenVersion ?? null
    if (seen) return seen
  } catch {
    // 读失败：用本地镜像兜底（下面 return local）
  }
  return local
}

/** 决定"要不要自动弹"。只在没看过 / 版本变了时弹，且只弹一次。 */
async function decideAutoTour(): Promise<void> {
  const seen = await resolveTourSeen()
  if (!isAlive()) return
  if (seen === TOUR_VERSION) return
  // 等待期间用户可能已经手动打开（`?tour`），或组件已卸载
  if (tourVisible.value || hasUrlQueryValue(route.query.tour)) return
  if (tourTimer.value) clearTimeout(tourTimer.value)
  tourTimer.value = setTimeout(() => {
    tourTimer.value = null
    tourVisible.value = true
  }, 1000)
}

/** 展示成功/用户关闭时先写本地：这是"这台设备不会再弹"的即时保证 */
function markTourSeenLocal(): void {
  cache.local.set(tourStorageKey.value, TOUR_VERSION)
}

/** 用户主动结束引导时把版本落库（每用户一次，换设备不再重复看） */
function persistTourSeen(): void {
  markTourSeenLocal()
  updateMessagePref({ tourSeenVersion: TOUR_VERSION }).catch(() => {
    // 落库失败不影响本次体验：本地镜像已经写过了
  })
}

/** 引导结束/跳过：摘掉 `?tour` 参数并把版本落库 */
function onTourDone(): void {
  clearTourQuery()
  persistTourSeen()
}

/**
 * 「重看引导」入口：`?tour=<任意非空值>`。
 *
 * 只在 `onMounted` 读一次不够：从帮助中心点按钮是**同一次会话内的路由跳转**，
 * 布局不会重新挂载 ⇒ 必须监听 query 变化，否则按钮点了没有任何反应（假功能）。
 *
 * 值不限定 `'1'`：帮助中心每次用**时间戳**发起，保证"连续点两次"也是两次不同的
 * query —— 相同 fullPath 的 push 会被路由当作重复导航丢掉，第二次点就静默失效。
 */
watch(
  () => route.query.tour,
  (v) => {
    if (hasUrlQueryValue(v)) tourVisible.value = true
  }
)

/**
 * 引导结束/跳过/无法展示后摘掉 `tour` 参数。
 *
 * 参数留在地址栏，用户刷新一下又弹一次；用 replace 不留历史记录
 * （返回键不该回到引导态）。
 */
function clearTourQuery(): void {
  if (!hasUrlQueryValue(route.query.tour)) return
  const rest = { ...route.query }
  delete rest.tour
  router.replace({ path: route.path, query: rest })
}

/**
 * 所有步骤的目标元素都定位不到 ⇒ 引导无法展示。
 *
 * 此时**不写"已看过"标记**（用户什么都没看到，写标记等于把引导永久关掉），
 * 但必须留痕：布局改版改了类名时，现场只有这条日志能指出来。
 */
function onTourUnavailable(missing: string[]): void {
  console.warn('[tour] 引导未展示：以下目标元素在 DOM 中不存在', missing)
  clearTourQuery()
}

onBeforeUnmount(() => {
  fixedHeaderObserver?.disconnect()
  fixedHeaderObserver = null
})

// TierA-2: Favicon 红点 - 监听通知未读数，动态在 favicon 上显示红点
const { updateBadge } = useFaviconBadge()
const notificationStore = useNotificationStore()
watch(
  () => notificationStore.unreadCount,
  (count: number) => {
    updateBadge(count)
  },
  { immediate: true }
)

// TierS-4: 全局水印 - 用户偏好开启时，叠加用户名+日期水印到 app-wrapper
// 关闭时传入空字符串，水印指令会跳过绘制（buildWatermark 内 text 为空时 return）
const watermarkValue = computed(() => {
  if (!settingsStore.userPrefs.watermarkEnabled) return ''
  // 携带日期+时间（精确到秒）：截图溯源时可定位到具体时刻
  return `${userStore.name}\n${new Date().toLocaleString()}`
})

// 启用全局快捷键（Ctrl+K 搜索、Ctrl+Shift+F 全屏、Ctrl+Shift+L 锁屏等）
useGlobalHotkeys()

// TierB-2: 会话超时 - 无操作自动登出（阈值可在偏好设置中调整）
useSessionTimeout()

// 最近访问页面记录
const { recordVisit } = useRecentViews()
watch(
  () => route.fullPath,
  () => {
    if (route.meta && route.meta.title) {
      recordVisit({
        path: route.path,
        fullPath: route.fullPath,
        title: route.meta.title as string,
        icon: route.meta.icon as string | undefined,
        i18nKey: route.meta.i18nKey as string | undefined
      })
    }
  },
  { immediate: false }
)

// 语言切换时同步更新浏览器标签页标题（document.title）
// settingsStore.title 存储的是翻译后的快照，切换语言后需重新翻译当前路由标题
const { locale } = useI18n()
watch(locale, () => {
  if (route.meta && route.meta.title) {
    settingsStore.setTitle(translateTitle(route.meta as { title?: string; i18nKey?: string }))
  }
  // b151：这里原先是 `useDictStore().cleanDict()`（P0-M4 兜底）。
  // 它存在的唯一理由是"缓存里存的是取数那一刻算好的 label"，而那不是一句可以兑现的承诺——
  // 语言中立条目进缓存后（`utils/dict.ts::resolveDictOptions`），切语言只需重新求值：
  // 已挂载页面的下拉与状态标签当场换语言，且不再为每次切换重拉全站字典
  // （出站密度里 `GET /system/dict/data/type/*` 那一族键此前就是被这句话顶上去的）。
})

/**
 * 新手引导的**内容版本**。
 *
 * 只在"用户没看过这个版本"时弹一次：首次登录给新用户讲清界面；以后新增功能 /
 * 挪动入口 / 改了操作流程时把这里 +1，老用户会**再看到一次**（只一次）。
 * 版本号存在每用户的服务端偏好里（`sys_user_pref.extra.tourSeenVersion`），
 * 所以换浏览器、换设备、清缓存都不会重复看。
 */
const TOUR_VERSION = '1'

/** 本地镜像键：按账号分区，写库失败时用它兜底，避免"刚看完又弹一次"；不得跨账号共用 */
const tourStorageKey = computed(() => accountScopedKey(TOUR_LOCAL_STORAGE_BASE, userStore.id))

/** 改造前的取值（只有完成/跳过两种），它们代表"看过当前这版" */
const LEGACY_TOUR_SEEN = ['completed', 'skipped']

const tourVisible = ref(false)
// P3-2：持有 setTimeout 句柄，组件卸载时清理避免内存泄漏与对已卸载组件的写操作
const tourTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const logoutTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const tourSteps = computed<TourStep[]>(() => [
  {
    // 移动端/收起侧边栏时 `Sidebar` 是 `v-if="!sidebar.hide"`，DOM 里根本没有
    // `.sidebar-container` —— 首步会被整段跳过，而它恰恰是最该讲的一步。
    // 逗号选择器取先命中的那个：桌面命侧边栏，移动端命底部 tab 栏。
    selector: '.sidebar-container, .mobile-tabbar',
    title: safeT('layout.tour.sidebarTitle'),
    content: safeT('layout.tour.sidebarContent'),
    placement: 'right'
  },
  {
    selector: '.navbar',
    title: safeT('layout.tour.navbarTitle'),
    content: safeT('layout.tour.navbarContent'),
    placement: 'bottom'
  },
  {
    selector: '.tags-view-container, .tags-view',
    title: safeT('layout.tour.tagsViewTitle'),
    content: safeT('layout.tour.tagsViewContent'),
    placement: 'bottom'
  },
  {
    selector: '.app-main',
    title: safeT('layout.tour.appMainTitle'),
    content: safeT('layout.tour.appMainContent'),
    placement: 'top'
  }
])

onMounted(() => {
  // 初始化系统暗色模式监听（用户偏好设置中开启时生效）
  settingsStore.initSystemDarkWatcher()
  // 新手引导：`?tour=<非空>` 是显式重看，直接开；否则按"这个用户看过哪一版"决定。
  if (hasUrlQueryValue(route.query.tour)) {
    tourVisible.value = true
  } else {
    void decideAutoTour()
  }
  // b321：forceLogout / sessionExpired 事件处理器已迁至 utils/wsSessionEvents（全局
  // 注册一次）——锁屏路由不渲染 layout，挂在组件上的监听会让强退帧在锁屏页失联。
})

onBeforeUnmount(() => {
  // P3-2：清理待执行的 setTimeout，避免对已卸载组件写入或重复跳转
  if (tourTimer.value) {
    clearTimeout(tourTimer.value)
    tourTimer.value = null
  }
  if (logoutTimer.value) {
    clearTimeout(logoutTimer.value)
    logoutTimer.value = null
  }
})

const classObj = computed(() => ({
  hideSidebar: !sidebar.value.opened,
  openSidebar: sidebar.value.opened,
  withoutAnimation: sidebar.value.withoutAnimation,
  mobile: device.value === 'mobile',
  tablet: device.value === 'tablet'
}))

const { width } = useWindowSize()
// S1（UX-RESPONSIVE-PLAN）：三档断点——手机(<768) 抽屉 / 平板(768-991) 折叠图标条 / 桌面(≥992) 常规
// 手机档阈值取单一事实源 `MOBILE_BREAKPOINT`，与 `useMobileTableCards` 的卡片化条件是同一把尺：
// 卡片样式是 `html.mobile-table-cards-on .app-wrapper.mobile` 的 AND，两个阈值各写一份、
// 一旦漂开就长成"管理端把开关打开了而界面毫无变化"的假开关（AGENTS ㉘）。
const MOBILE_MAX_WIDTH = MOBILE_BREAKPOINT
const TABLET_MAX_WIDTH = 992

watch(
  () => device.value,
  () => {
    if (device.value === 'mobile' && sidebar.value.opened) {
      appStore.closeSideBar({ withoutAnimation: false })
    }
  }
)

watchEffect(() => {
  // 注意：直接用 innerWidth 比较（iPad 竖屏 768 必须归 tablet 而非 mobile）
  const w = width.value
  if (w < MOBILE_MAX_WIDTH) {
    appStore.toggleDevice('mobile')
    appStore.closeSideBar({ withoutAnimation: true })
  } else if (w < TABLET_MAX_WIDTH) {
    // 平板档：无条件收起抽屉态（折叠图标条常驻）。用户点汉堡展开后 opened=true
    // 不在本 effect 依赖中，展开态不会被误收。
    appStore.toggleDevice('tablet')
    appStore.closeSideBar({ withoutAnimation: true })
  } else if (device.value !== 'desktop') {
    appStore.toggleDevice('desktop')
  }
})

function handleClickOutside(): void {
  appStore.closeSideBar({ withoutAnimation: false })
}

const settingRef = useTemplateRef('settingRef')
function setLayout() {
  settingRef.value?.openSetting()
}
</script>

<style lang="scss" scoped>
@use '@/assets/styles/mixin.scss' as mix;
@use '@/assets/styles/variables.module.scss' as vars;

/* 无障碍：跳过导航链接（默认隐藏，聚焦时显示） */
.skip-link {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 9999;
  padding: 8px 16px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  text-decoration: none;
  border-radius: 0 0 4px 0;
  font-size: 14px;
  transform: translateY(-100%);
  transition: transform 0.2s ease;

  &:focus {
    transform: translateY(0);
  }
}

.app-wrapper {
  @include mix.clearfix;

  &.mobile.openSidebar {
    position: fixed;
    top: 0;
  }
}

.main-container:has(.fixed-header) {
  /* S6（UX-RESPONSIVE-PLAN）：dvh 随软键盘收缩，回退 100vh 兼容旧内核 */
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.drawer-bg {
  background: var(--el-overlay-color-lighter);
  z-index: 999;
}

.fixed-header {
  position: fixed;
  top: 0;
  right: 0;
  z-index: 9;
  width: calc(100% - #{vars.$base-sidebar-width});
  transition: width 0.28s;
}

.hideSidebar .fixed-header {
  width: calc(100% - 54px);
}

.sidebarHide .fixed-header {
  width: 100%;
}

.mobile .fixed-header {
  width: 100%;
}

/* S3（UX-RESPONSIVE-PLAN）：手机/平板抽屉展开时，顶部导航提层常驻可点
   （修复 U3 实测的「抽屉展开后汉堡按钮被遮罩盖住、无法二次收起」）。
   侧边栏从导航栏下方滑出的 top/height 规则在 sidebar.scss 全局段（scoped
   选择器特异性压不过 `#app .sidebar-container` 的 top:0 定位）。 */
.mobile.openSidebar,
.tablet.openSidebar {
  .fixed-header {
    z-index: 1002;
    width: 100%;
  }
}

/* 平板展开态为 overlay：内容区保持折叠宽度不被挤压 */
.tablet.openSidebar .fixed-header {
  width: calc(100% - 54px);
}
</style>
