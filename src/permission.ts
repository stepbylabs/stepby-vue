import router from './router'
import { errorHub } from '@/utils/errorHub'
import { startProgress, doneProgress } from '@/utils/progress'
import 'nprogress/nprogress.css'
import { getToken } from '@/utils/auth'
import { isHttp, isPathMatch } from '@/utils/validate'
import { isRelogin } from '@/utils/request'
import { resetSessionExpiry } from '@/utils/sessionExpiry'
import useUserStore from '@/store/modules/user'
import useLockStore from '@/store/modules/lock'
import useSettingsStore from '@/store/modules/settings'
import usePermissionStore, { RouteBootstrapCanceledError } from '@/store/modules/permission'
import { getConfigKey } from '@/api/system/config'
import { SIDE_THEME_CONFIG_KEY } from '@/utils/sideTheme'
import i18n from '@/i18n'
import { translateTitle } from '@/composables/useMenuTitle'
import type { AppRouteRecord } from '@/types'
import type { AxiosError } from 'axios'

const t = i18n.global.t

const whiteList = ['/login', '/register', '/oauth-login', '/privacy', '/403', '/500', '/network-error']

const isWhiteList = (path: string): boolean => {
  return whiteList.some((pattern: string) => isPathMatch(pattern, path))
}

/** b616：冷加载 bootstrap 的单飞结果；失败时 redirect 已按原 5 路分类生成，只处理一次副作用 */
type BootstrapOutcome =
  { ok: true } | { ok: false; canceled: true } | { ok: false; canceled?: false; redirect: { path: string } }

// 以 token 标识在途 bootstrap：同一会话的并发导航共享同一套请求与结果；
// 若会话已切换（登出/新登录）则不复用旧请求，新会话可立即启动自己的建权。
let inflightBootstrap: { token: string; promise: Promise<BootstrapOutcome> } | null = null
// 新旧会话 bootstrap 可能在切换窗口短暂并存；isRelogin.show / 到期闸要等最后一套收尾再复位
let activeBootstrapCount = 0

async function runRouteBootstrap(tokenAtStart: string): Promise<BootstrapOutcome> {
  const userStore = useUserStore()
  const permissionStore = usePermissionStore()
  const isCurrentSession = () => {
    const token = getToken()
    return !!token && token === tokenAtStart
  }
  activeBootstrapCount += 1
  isRelogin.show = true
  try {
    // 拉取user_info信息
    await userStore.getInfo()
    if (!isCurrentSession()) return { ok: false, canceled: true }
    // 批八十六 N-1：`sys.index.sideTheme` 从"参数页可见可编辑的死键"变成真实旋钮——
    // 登录后取一次**当前租户的生效值**作为侧边栏主题缺省。
    // 三条判据都在 store.applyPlatformSideTheme 里（用户选过 / 值域外 / 其余照用），
    // 这里只负责"取一次"与"取不到不得影响导航"：外观参数不得把一次网络抖动
    // 变成进不了系统的理由（fail-safe = 保持出厂缺省）。
    try {
      const res = await getConfigKey(SIDE_THEME_CONFIG_KEY)
      if (!isCurrentSession()) return { ok: false, canceled: true }
      useSettingsStore().applyPlatformSideTheme(res?.data)
    } catch {
      /* 读不到就按本地缺省进入，不重试也不提示 */
    }
    if (!isCurrentSession()) return { ok: false, canceled: true }
    // 根据roles权限生成可访问的路由
    // b124：权限/角色显式传入（permission store 不再反向 import user store —— 原为循环依赖）
    const accessRoutes = await permissionStore.generateRoutes(
      {
        permissions: userStore.permissions,
        roles: userStore.roles
      },
      { isCurrent: isCurrentSession }
    )
    // 生产链路由 generateRoutes 在响应落地前用 isCurrent 兜底；此处再校验一次，
    // 既防未来绕过该选项的调用，也保证测试替身/竞态下旧响应不会把路由带进新会话。
    if (!isCurrentSession()) return { ok: false, canceled: true }
    accessRoutes.forEach((route: AppRouteRecord) => {
      if (!isHttp(route.path)) {
        router.addRoute(route as unknown as Parameters<typeof router.addRoute>[0])
      }
    })
    // b616：必须在动态路由真正 addRoute 完成后才置就绪位；generateRoutes 内部 setRoutes 时
    // 只写了 store 数组，router 里还没有这些记录，提前置位仍会留下 404 窗口。
    permissionStore.markRoutesReady()
    return { ok: true }
  } catch (err) {
    // b616：会话已切换导致的主动取消（或请求出错时 token 已失效/换人）直接静默取消，
    // 不得回滚新会话的 roles/routes，也不得替旧请求执行 logOut 或报错。
    if (err instanceof RouteBootstrapCanceledError || !isCurrentSession()) {
      return { ok: false, canceled: true }
    }
    // P2-34: R18-3.1/3.2/3.3 根据错误类型重定向到对应错误页（保留 401 等鉴权失败的登出逻辑）
    // U6 优化：优先使用 HTTP status 判断，字符串匹配作为兜底（更健壮）
    // U6-IMPACT: 收紧字符串匹配，避免误判包含"网络"的任意错误消息
    // b351：瞬时失败回滚会话门槛建权标记。generateRoutes 进入前 resetRoutes 已拆掉
    // 全部动态路由，而 roles 此刻已被 getInfo 填充——不回滚则后续导航全部走
    // `roles.length === 0` 的假门，SPA 永久失路（只能整页刷新自愈）。
    // 401 分支随即 logOut 无影响；403/500/网络分支保留登录态，回滚让下一次
    // 导航重新走"建权"分支（getRouters 恢复后自愈）。
    userStore.roles = []
    userStore.permissions = []
    // b616：失败回滚同时清掉可能已部分写入的 store 路由与 routesReady，避免残留半套菜单。
    permissionStore.resetRoutes()
    const errorObj = err as AxiosError<{ message?: string }> & { httpStatus?: number }
    // 批八十六：`status` 之外还要读 `httpStatus` 标记——拦截器把 401 重写成 i18n 文案的
    // Error（组件层只认 `err.message`），`error.response` 随之丢失；不带标记时这里恒为
    // undefined，下面那条 401 分支就是死码，令牌失效的冷加载会落到 /500 而不是登录页。
    // 400/403/404/429/503 走的是"原样 reject axios error"通道，`response.status` 仍在。
    const httpStatus = errorObj?.response?.status ?? errorObj?.httpStatus
    const errMsg: string = errorObj?.message || (typeof errorObj === 'string' ? errorObj : '')
    const axiosCode: string = errorObj?.code || ''
    // 网络异常（断网 / 超时无法到达服务器）：
    //   1. 无 response.status（HTTP 请求未到达服务器）
    //   2. axios error.code 为 ERR_NETWORK / ECONNABORTED
    //   3. 或消息匹配原始 axios 消息（跨语言通用）
    const isNetworkError =
      httpStatus === undefined &&
      (axiosCode === 'ERR_NETWORK' ||
        axiosCode === 'ECONNABORTED' ||
        errMsg === 'Network Error' ||
        errMsg.includes('timeout'))
    if (isNetworkError) {
      doneProgress()
      return { ok: false, redirect: { path: '/network-error' } }
    }
    // 403 权限不足：用户已认证但无权限，不登出
    if (httpStatus === 403) {
      doneProgress()
      return { ok: false, redirect: { path: '/403' } }
    }
    // 500/502/503 服务器错误：不登出，便于用户刷新重试
    if (httpStatus === 500 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
      doneProgress()
      return { ok: false, redirect: { path: '/500' } }
    }
    // P1 修复：仅鉴权类错误（401 / token 失效）才强制登出；
    // 其他异常（如后端瞬时故障、前端权限树解析错误）保留登录态，避免把已登录用户踢下线
    if (httpStatus === 401) {
      await userStore.logOut()
      errorHub.report('error', 'other', errMsg || t('common.routeLoadFailed'))
      return { ok: false, redirect: { path: '/' } }
    }
    // 其余未知错误：保留登录态，跳 500 错误页
    if (import.meta.env.DEV) console.error('[permission] route load error:', err)
    doneProgress()
    return { ok: false, redirect: { path: '/500' } }
  } finally {
    activeBootstrapCount = Math.max(0, activeBootstrapCount - 1)
    if (activeBootstrapCount === 0) {
      // P1 修复：无论成功/失败都复位 isRelogin.show，
      // 否则残留 true 会导致 request.ts 中后续所有 401 不再触发"重新登录"对话框
      isRelogin.show = false
      // b101：同一处复位 WS 到期闸——登录是 SPA 跳转（不刷新页面），闸不复位会让
      // 同一标签页的下一次会话到期被静默吞掉（详见 utils/sessionExpiry.ts 模块注释）
      resetSessionExpiry()
    }
  }
}

/**
 * b616：同一会话冷加载期间只允许一套 bootstrap 在跑。
 *
 * 原先以 `roles.length === 0` 触发建权：`getInfo()` 一返回已把 roles 写满，随后
 * `getConfigKey` / `generateRoutes` / `addRoute` 仍要跨多个异步帧，这期间用户或路由
 * 重定向触发的第二次导航会直接跳过分支并 `return true`，落到尚未注册的路径 ⇒ 404；
 * 两个导航同时看到空 roles 时还会并发 getInfo/generateRoutes（后发先回还会互相 resetRoutes）。
 * 这里用模块级单飞 Promise 合流所有等待者，共享同一结果与同一套失败副作用；结束即清空，
 * 失败后下一次导航可正常重试建权。
 */
function ensureRouteBootstrap(): Promise<BootstrapOutcome> {
  const token = getToken() ?? ''
  let entry = inflightBootstrap
  if (entry && entry.token !== token) {
    // 旧会话请求可能仍在网络层返回，不让它的结果污染新会话（旧调用方会收到 canceled）
    inflightBootstrap = null
    entry = null
  }
  if (!entry) {
    const promise = runRouteBootstrap(token).finally(() => {
      if (inflightBootstrap?.promise === promise) inflightBootstrap = null
    })
    entry = { token, promise }
    inflightBootstrap = entry
  }
  return entry.promise
}

router.beforeEach(async (to, _from) => {
  startProgress()
  if (getToken()) {
    if (to.meta.title) {
      // 优先使用 i18nKey 翻译标题，回退到 meta.title 原文
      useSettingsStore().setTitle(translateTitle(to.meta as { title?: string; i18nKey?: string }))
    }
    const isLock = useLockStore().isLock
    // 锁屏检查必须在白名单检查之前，防止锁屏后通过 /register 等 URL 绕过（P0-62）
    if (isLock && to.path !== '/lock') {
      doneProgress()
      return { path: '/lock' }
    }
    if (!isLock && to.path === '/lock') {
      doneProgress()
      return { path: '/' }
    }
    if (to.path === '/login') {
      doneProgress()
      return { path: '/' }
    }
    if (isWhiteList(to.path)) {
      return true
    }
    // B4 强制改密拦截：标志置位时仅放行个人资料页（改密页签）。
    // 改密成功 → 旧 token 失效（pwd_ver）→ 强制重登 → getInfo 标志已清 → 自然放行。
    // 仅在用户信息已加载（roles 非空）时判定，避免冷加载 getInfo 前误拦。
    const userStore = useUserStore()
    if (userStore.roles.length > 0 && userStore.mustChangePassword) {
      const profilePath = '/user/profile'
      // b247 F-01：强制改密重定向必须与 user.ts 三处引导、路由定义
      // `/user/profile/:activeTab?`、以及资料页 `route.params.activeTab` 的读取口径一致——
      // 三者都走 params（路径段）。原实现用 `query: { activeTab }` 生成 `/user/profile?activeTab=resetPwd`，
      // 该 URL 无路径段 ⇒ profile 页 `route.params.activeTab` 为 undefined ⇒ 回落「基本信息」页，
      // 被强改用户看不到改密表单（后端 pwd_gate 又拦住其它业务，用户被卡住）。
      // b343：白名单精确到改密页签——旧判据 `startsWith('/user/profile/')` 把
      // pat/oauth/pref/totp/userinfo 等兄弟页签一并放行（守卫注释宣称"仅允许改密页签"
      // 名存实亡，强改用户地址栏直改即可进入，后端 pwd_gate 拦 API 但页面照常渲染 =
      // 假入口）。精确匹配两路径同样无死循环：重定向目标 `/user/profile/resetPwd`
      // 二次进入守卫时全等命中。
      const isProfilePath = to.path === profilePath || to.path === `${profilePath}/resetPwd`
      if (!isProfilePath) {
        doneProgress()
        return { name: 'Profile', params: { activeTab: 'resetPwd' } }
      }
    }
    if (!usePermissionStore().routesReady) {
      const outcome = await ensureRouteBootstrap()
      if (!outcome.ok) {
        if ('canceled' in outcome) return false
        return outcome.redirect
      }
      // 重新导航到目标路由，确保动态路由已注册
      // 注意：在 Vue Router 5 中不能整对象展开 `to`（会丢失 fullPath 导致初始导航崩溃），
      // 也不能把 to.fullPath 直接塞进 `path`——对象形式的 `path` 不解析内嵌 query/hash，
      // 会把 ?a=b 当作 path 的一部分而丢弃查询参数。故显式分离 path/query/hash 重导航，
      // 保证冷加载受保护路由（如 /sso-consent?clientId=…）的查询参数在二次导航后仍然保留。
      return { path: to.path, query: to.query, hash: to.hash, replace: true }
    }
    return true
  } else {
    // 没有token
    if (isWhiteList(to.path)) {
      // 在免登录白名单，直接进入
      return true
    }
    doneProgress()
    // redirect 必须整体 encodeURIComponent：to.fullPath 含 `?a=1&b=2` 时若不转义，
    // `&b=2` 会被解析成 /login 自身的顶层 query，登录回跳后目标只剩 `?a=1` → 多参深链丢参。
    return `/login?redirect=${encodeURIComponent(to.fullPath)}` // 否则全部重定向到登录页
  }
})

router.afterEach(() => {
  doneProgress()
})
