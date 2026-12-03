import { createApp, defineAsyncComponent } from 'vue'

// BUILD-002：移除 ElementPlus 全量导入和 app.use(ElementPlus) 注册
// 改由 unplugin-vue-components + ElementPlusResolver 自动按需导入组件和样式
// 仅保留暗色主题变量（按需导入不包含全局主题变量）
import 'element-plus/theme-chalk/dark/css-vars.css'
// BUILD-002 补丁：命令式 API（ElMessage/ElMessageBox/ElNotification/ElLoading）
// 不在模板中使用，unplugin-vue-components 无法自动导入其样式，需手动引入
// 缺失这些 CSS 会导致 ElMessageBox 定位在左上角且背景透明（无居中、无遮罩、无背景色）
import 'element-plus/theme-chalk/el-overlay.css'
import 'element-plus/theme-chalk/el-message-box.css'
import 'element-plus/theme-chalk/el-message.css'
import 'element-plus/theme-chalk/el-notification.css'
import 'element-plus/theme-chalk/el-loading.css'
// BUILD-002：dayjs 国际化（Element Plus 内部依赖 dayjs，需要中文 locale）
import 'dayjs/locale/zh-cn'

// Tailwind CSS 4：先于项目样式加载，确保项目 SCSS 中的样式可覆盖 Tailwind preflight
import '@/assets/styles/tailwind.css'

import '@/assets/styles/index.scss' // global css

import App from './App.vue'
import store from './store'
import router from './router'
import directive from './directive' // directive
import i18n, { ensureInitialLocale } from '@/i18n'

// 注册指令
import plugins from './plugins' // plugins

// svg图标
import 'virtual:svg-icons-register'
import SvgIcon from '@/components/SvgIcon/index.vue'
import elementIcons from '@/components/SvgIcon/svgicon'

import './permission' // permission control
import { registerWsSessionEvents } from '@/utils/wsSessionEvents'

// 动效库：@vueuse/motion 提供 v-motion 指令（声明式入场动画）
import { MotionPlugin } from '@vueuse/motion'
import { templateFormatZonedWallclock, templateParseTime } from '@/utils/templateGlobals'

// 分页组件
import Pagination from '@/components/Pagination/index.vue'
// 自定义表格工具组件
import RightToolbar from '@/components/RightToolbar/index.vue'
// BUILD-005：Editor/FileUpload/ImageUpload/ImagePreview 异步加载，减小主包体积
// 这些组件仅部分页面使用（公告编辑、上传等），无需同步加载
const Editor = defineAsyncComponent(() => import('@/components/Editor/index.vue'))
const FileUpload = defineAsyncComponent(() => import('@/components/FileUpload/index.vue'))
const ImageUpload = defineAsyncComponent(() => import('@/components/ImageUpload/index.vue'))
const ImagePreview = defineAsyncComponent(() => import('@/components/ImagePreview/index.vue'))
// 字典标签组件
import DictTag from '@/components/DictTag/index.vue'
// TierA-4: 空状态 CTA 组件
import EmptyState from '@/components/EmptyState/index.vue'
// 列表空态唯一实现：区分「加载失败 + 重试」与「暂无数据」
import ListEmpty from '@/components/ListEmpty/index.vue'

const app = createApp(App)

// M-12 / R103-FE-MAJ-005：清理"旧代码兼容"的 globalProperties（原 9 个），逐项核查如下：
//   1. useDict           —— 全仓 0 处以全局名调用，调用点均为显式 import 或 unplugin-auto-import
//                          自动导入（vite/plugins/auto-import.ts），属死代码，已移除注册。
//   2. download          —— 同上，调用点统一 `import { download } from '@/utils/request'`，已移除。
//   3. handleTree        —— 调用点统一显式 import，已移除。
//   4. addDateRange      —— 调用点统一显式 import，已移除。
//   5. getConfigKey      —— 调用点统一显式 import，已移除。
//   6. selectDictLabel   —— 显式 import / 自动导入，已移除。
//   7. selectDictLabels  —— 全仓无调用，已移除。
//   8. $t                —— 全仓 0 处模板 `$t()`（组件统一 `const { t } = useI18n()`），已移除。
//   9. parseTime（保留例外）—— 作为模板"时间过滤器"在 28 个 .vue 的模板插值中裸名调用共 31 处
//                          （如 `{{ parseTime(scope.row.createTime) }}`），并承担"默认追加本地时区
//                          偏移后缀（GMT+8）"的展示约定（tz=true，见 stepby.ts）。若改为普通显式
//                          import（tz 默认 false）会丢失时区后缀、改变展示结果；逐文件包装改造成本/
//                          风险过大。按优化项"被大量模板以全局名使用可保留并说明"的例外予以保留。
// 全局时间过滤器：实现见 `utils/templateGlobals.ts`（默认追加浏览器本地时区偏移后缀，如
// "GMT+8"，标注展示时间所属时区，消除跨区域协作/排障的时区歧义；纯日期格式不加后缀）。
// 组件级单测经 `src/test/setup.ts` 复用**同一份**实现，不在测试里重写时区口径。
app.config.globalProperties.parseTime = templateParseTime
// b458：时区感知的墙钟过滤器。后端合法存在"别的时区的墙钟串"（`JobVo.nextValidTime`
// 按 `[scheduler].timezone` 产出），`parseTime` 会把空格串按浏览器本地时区解释 ⇒
// 调度时区与浏览器不同时静默差 8 小时。模板必须能拿到"按时区解释"的那一支。
app.config.globalProperties.formatZonedWallclock = templateFormatZonedWallclock

// 全局组件挂载
app.component('DictTag', DictTag)
app.component('EmptyState', EmptyState)
app.component('ListEmpty', ListEmpty)
app.component('Pagination', Pagination)
app.component('FileUpload', FileUpload)
app.component('ImageUpload', ImageUpload)
app.component('ImagePreview', ImagePreview)
app.component('RightToolbar', RightToolbar)
app.component('Editor', Editor)

// b121：`app.use(router)` 后移到 startApp()——初始导航会触发 permission 守卫里的
// 标题翻译，必须在语言包（已保存 en-US 时按需加载）就绪之后才开始，否则先渲染中文。
app.use(store)
app.use(plugins)
app.use(elementIcons)
app.use(i18n)
// b321：WS 会话生命周期事件（forceLogout/sessionExpired）全局注册一次——
// 处理器原挂 layout，锁屏路由不渲染 layout 导致强退帧在锁屏页失联。
// 依赖 pinia（处理器内 useUserStore），故排在 app.use(store) 之后。
registerWsSessionEvents()
// 动效库：@vueuse/motion 提供 v-motion 指令（声明式入场动画）
app.use(MotionPlugin)
app.component('svg-icon', SvgIcon)

directive(app)

// BUILD-002：移除 app.use(ElementPlus) 全量注册
// locale 和 size 全局配置通过 App.vue 的 <el-config-provider> 设置

// 全局错误处理（P0-68）
// 抽象为 errorReporter.report()，保留 console.error 输出，预留 Sentry 等上报服务接入点
import { errorReporter } from '@/utils/errorReporter'
import { setupFrontendErrorReporter } from '@/utils/frontendErrorReporter'
import { isDialogCancel, isRequestLayerError } from '@/utils/requestError'
import { installImeKeyGuard } from '@/utils/keyboard'
import { purgeLegacySwCaches } from '@/utils/swCache'
import { installCrossTabHandlers } from '@/utils/crossTabHandlers'
import { installNetworkStatus } from '@/composables/useNetworkStatus'

// b122：跨标签页会话/语言同步（storage 事件只在其他标签页触发，天然无回声）
installCrossTabHandlers()
// b122：网络状态监听要在挂载前装好——冷启动就已断网的标签页不会再有 offline 事件
installNetworkStatus()

// b114：输入法组合态的 Enter/Escape 属于输入法（上屏/取消），不是业务提交。
// 在事件到达组件之前统一吞掉——全仓约 50 处列表搜索框的 @keyup.enter 因此不必逐点改造。
installImeKeyGuard()

// b115：回收历史 Service Worker 缓存（`stepby-api` / `stepby-static`）。
// 旧规则把服务端标了 `no-store` 的 API 响应与受鉴权的 `/uploads/**` 预览图写进了磁盘，
// 且全仓没有删除通道 ⇒ 换账号/登出后仍可从缓存读回上一账号的数据。新策略用新缓存名，
// 旧档一个字节都不继承，故启动时无条件删除（删的是旧名，不动 opt-in 档的 `stepby-api-v2`）。
void purgeLegacySwCaches()

app.config.errorHandler = (err: unknown, instance: { $options?: { name?: string } } | null, info: string) => {
  errorReporter.report(err, {
    type: 'Vue ErrorHandler',
    source: 'vue',
    level: 'error',
    component: instance?.$options?.name ?? 'Unknown',
    info
  })
}

window.addEventListener(
  'error',
  (event: Event) => {
    // 区分脚本错误（ErrorEvent）和资源加载错误（Event with target）
    // 资源加载错误（img/script/link src/href 加载失败）的 event 是普通 Event，
    // 没有 error/message/filename/lineno 属性，target 是加载失败的元素
    if (event instanceof ErrorEvent) {
      errorReporter.report(event.error || event.message, {
        type: 'Global Error',
        source: 'global',
        level: 'error',
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno
      })
    } else {
      // 资源加载错误：target 是 img/script/link/iframe 等元素
      const target = event.target as HTMLElement | null
      const tagName = target?.tagName
      const src = (target as HTMLImageElement | HTMLScriptElement)?.src || (target as HTMLLinkElement)?.href
      // 静默忽略非关键资源加载失败（避免控制台噪音 + 观测表被刷爆）
      // - favicon.ico：浏览器自动请求，经常 404
      // - /uploads/：用户上传的文件（头像等），加载失败已由组件 onerror 回退到默认图
      // - 站内打包产物（/static/**）：这类是构建产物，缺失=部署问题，但会**每帧**重试
      //   （b448 实测同一条 /static/webp/profile-*.webp 累积 64218 行），故与 uploads 同待
      if (
        src &&
        (/favicon\.ico$/.test(src) ||
          /\/uploads\//.test(src) ||
          /\/static\//.test(src) ||
          /^data:/.test(src) ||
          /^blob:/.test(src))
      ) {
        return
      }
      errorReporter.report(`Resource load failed: ${tagName} ${src || '(unknown)'}`, {
        type: 'Resource Error',
        source: 'resource',
        level: 'warning',
        tagName,
        src
      })
    }
  },
  true
)

window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  // 用户取消确认框：正常分支，连浏览器控制台那条 "Uncaught (in promise)" 也不该出现
  if (isDialogCancel(event.reason)) {
    event.preventDefault()
    return
  }
  // 请求层拒绝（拦截器已向用户提示）：按 warning 记录保留可观测性，
  // 但不冒充 JS 错误——否则前端错误监控里全是 4xx，真问题被淹掉
  if (isRequestLayerError(event.reason)) {
    errorReporter.report(event.reason, {
      type: 'Unhandled Rejection (api)',
      source: 'unhandledrejection',
      level: 'warning'
    })
    return
  }
  errorReporter.report(event.reason, {
    type: 'Unhandled Rejection',
    source: 'unhandledrejection',
    level: 'error'
  })
})

// PWA 支持（P3-23）：注册 Service Worker（生产构建生效；开发模式为 no-op），
// 支持"安装为桌面应用 / 添加到主屏"并开启离线缓存优先。
// b117：更新时机必须经 `installSwUpdate` 收口——裸 `registerSW({ immediate: true })` 在
// autoUpdate 档会于激活新 SW 时**静默整页刷新**（丢未保存输入），且长驻 SPA 不再检查更新。
// 现口径：只置"新版本就绪"信号，由界面给用户可见入口并手动刷新（见 utils/swUpdate.ts）。
import { registerSW } from 'virtual:pwa-register'
import { installSwUpdate } from '@/utils/swUpdate'

// 初始化 WebSocket 通知服务（登录后自动连接）
import useNotificationStore from '@/store/modules/notification'

/**
 * 启动序列（b121）：语言包就绪 → 初始导航 → 挂载 → 挂载后的后台服务。
 *
 * 语言包按需加载（en-US），必须排在 `app.use(router)` 之前：初始导航会触发
 * permission 守卫里的标题翻译，晚于导航就会先按中文渲染一帧。
 */
async function startApp(): Promise<void> {
  await ensureInitialLocale()
  app.use(router)
  app.mount('#app')
  // Tier-S #1：接入前端异常与性能监控持久化上报（在挂载后启动，采集 Vue/全局/资源/拒绝错误 + Web Vitals）
  setupFrontendErrorReporter()
  installSwUpdate(registerSW)
  const notificationStore = useNotificationStore()
  notificationStore.init()
}

void startApp()

// U13 优化：浏览器通知权限改为按需请求
// 不在加载时自动请求权限，避免打扰用户
// 用户首次点击 HeaderNotice 铃铛时由 notification store 按需触发请求
