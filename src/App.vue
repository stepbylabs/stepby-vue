<template>
  <!-- BUILD-002：通过 el-config-provider 设置全局 locale 和 size，替代 app.use(ElementPlus, {...}) -->
  <!--
    UX：对话框不得因误点遮罩丢失表单输入——这件事**不能**在 config-provider 上设。
    EP 的 `DialogConfigContext` 只有 `alignCenter / draggable / overflow / transition` 四个键
    （node_modules/element-plus/es/components/dialog/src/dialog.d.ts:168-173），
    原先这里写的 `:dialog="{ closeOnClickModal: false }"` 被 TS 判为未知属性：属性不存在 ⇒
    运行时被静默丢弃，是一句"界面以为有、实际没有"的假功能（b151 由恢复的 vue 类型面抓出）。
    真正的防护是**每个含表单的对话框绑 `:before-close`**（×/遮罩/Esc 三条通道都汇入它，
    只封 closeOnClickModal 也只封了一条），由 `src/utils/dialogCloseSemantics.guard.test.ts` 逐块判。
  -->
  <el-config-provider :locale="epLocale" :size="size">
    <router-view />
    <!-- ROUNDS61-100 #7 / R10-SEC-005：Cookie 同意 Banner，全局显示 -->
    <CookieConsent />
    <!-- b117：Service Worker 新版本提示（只在后台发版后出现，用户点了才刷新） -->
    <SwUpdateNotice />
    <!-- b122：全局网络状态（离线常驻 / 恢复短暂确认），App 级保证登录页也能看到 -->
    <NetworkStatusBanner />
    <!-- b151：字典加载失败的全局出口（N-150-A）——把"因为失败而空"与"本来就没有项"分开说 -->
    <DictFailureNotice />
    <!-- b255：WS 自动重连耗尽后的手动恢复入口（App 级，避免通知静默失效而用户无感知） -->
    <WsReconnectNotice />
  </el-config-provider>
</template>

<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import enUs from 'element-plus/es/locale/lang/en'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useWindowSize } from '@vueuse/core'
import useSettingsStore from '@/store/modules/settings'
import useAppStore from '@/store/modules/app'
import { resolveElementSize } from '@/utils/elementSize'
import { handleThemeStyle } from '@/utils/theme'
// D8（UX-RESPONSIVE-PLAN）：移动端表格卡片模式运行时增强（开关默认关=横滚）
import { useMobileTableCards } from '@/composables/useMobileTableCards'
import { errorReporter } from '@/utils/errorReporter'
// Cookie 同意组件需全局展示，显式引入以保证类型与可见性
import CookieConsent from '@/components/CookieConsent/index.vue'
// b117：SW 新版本提示（App 级，登录页与业务页都要能看到）
import SwUpdateNotice from '@/components/SwUpdateNotice/index.vue'
// b122：网络状态横幅（App 级，登录页也要能看到"已断网"，不能只在登录后的布局里）
import NetworkStatusBanner from '@/components/NetworkStatusBanner/index.vue'
// b151：字典加载失败的全局出口（App 级：30 个消费页各自都没有失败态，逐页补就是 30 份实现）
import DictFailureNotice from '@/components/DictFailureNotice/index.vue'
// b255：WS 重连耗尽恢复入口（App 级：登录后的布局外也要能看到连接中断）
import WsReconnectNotice from '@/components/WsReconnectNotice/index.vue'

const router = useRouter()
const settingsStore = useSettingsStore()
const { locale } = useI18n()

// Element Plus locale 跟随 i18n 语言切换（ElPagination/ElDatePicker 等组件文案本地化）
const epLocale = computed(() => (locale.value === 'en-US' ? enUs : zhCn))

// 全局尺寸：large / default / small（与原 app.use(ElementPlus, { size }) 等效）
// b113：此前读的是 `Cookies.get('size')`——**非响应式**，store 里的尺寸一次都没被消费，
// 所以 SizeSelect 只能 `location.reload()` 让新 cookie 生效（整页重载 = 丢状态 + 重跑认证链）。
// 现以 store 为单一事实源：偏好变化即时生效，未设置时按视口兜底（手机 large）——
// 这两条规则与 SizeSelect 的勾选态共用同一个纯函数 resolveElementSize。
const appStore = useAppStore()
const { width: winWidth } = useWindowSize()
const size = computed(() => resolveElementSize(appStore.size, winWidth.value < 768))

// TierS-3: 表格密度 - 与全局 size 解耦，仅影响 el-table 单元格内边距
// 通过 documentElement class 控制，避免影响其他 EP 组件
watch(
  () => settingsStore.userPrefs.tableDensity,
  (density: string) => {
    const html = document.documentElement
    html.classList.remove('table-density-comfortable', 'table-density-compact', 'table-density-default')
    html.classList.add(`table-density-${density}`)
  },
  { immediate: true }
)

onMounted(() => {
  nextTick(() => {
    // 初始化主题样式
    handleThemeStyle(settingsStore.theme)
  })
  // D8：移动端表格卡片模式（随 userPrefs.mobileTableCards + 手机视口自动启停）
  useMobileTableCards()
})

// P2-34: R18-3.2 全局错误边界 - 捕获后代组件未处理错误，记录并跳转 500 页面
// 返回 false 阻止错误继续向上冒泡；避免在错误页本身触发时无限跳转
// router.push 添加 .catch 避免重复路由抛 NavigationDuplicated
// 批六十四：**必须上报**——此前仅在 DEV 打 console，生产构建下返回 false 会**吞掉**错误，
// 既不进 `app.config.errorHandler`（被 return false 截断）也无任何落库痕迹，导致
// "页面崩到 /500 但零诊断信号"（F136 实测：点刷新崩 500，前后端日志与前端异常表全空）。
onErrorCaptured((err: unknown, _instance: unknown, info: string) => {
  if (import.meta.env.DEV) console.error('[App ErrorCaptured]', err, info)
  errorReporter.report(err, { type: 'AppErrorBoundary', info })
  if (router.currentRoute.value.path !== '/500') {
    router.push('/500').catch(() => {})
  }
  return false
})
</script>
