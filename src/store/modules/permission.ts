import router, { constantRoutes, dynamicRoutes, extraConstantRoutes, Layout } from '@/router'
import { getRouters } from '@/api/router'
import ParentView from '@/components/ParentView/index.vue'
import InnerLink from '@/layout/components/InnerLink/index.vue'
import i18n from '@/i18n'
import { errorHub } from '@/utils/errorHub'
import { ALL_PERMISSION, SUPER_ADMIN_ROLE } from '@/constants/identity'
import type { AppRouteRecord } from '@/types'
import type { RouteRecordRaw } from 'vue-router'

// 权限/角色校验：原先由 @/plugins/auth 提供，因仅本文件使用，已内联以消除冗余插件文件。
// b274（V'-2）：哨兵值收敛到 @/constants/identity（v-hasRole/v-hasPermi/快捷入口共用）。
export { ALL_PERMISSION, SUPER_ADMIN_ROLE } from '@/constants/identity'

/**
 * b124：权限/角色由**调用方注入**，本模块不再 import user store。
 * 原实现 `user.ts -> permission.ts -> user.ts` 是循环依赖（rolldown `checks.circularDependency`
 * 实测点名），ESM live binding 让"谁先初始化"决定拿到的 store 是实例还是 TDZ 空档。
 * 依赖方向改成单向：路由守卫（`src/permission.ts`）本来就有 userStore，取两个字段传进来即可。
 */
export interface RouteAuth {
  permissions: string[]
  roles: string[]
}

/** b616：冷加载建权调用方可传入当前会话仍有效的判据；失效时抛此专用错误由守卫静默取消导航 */
export interface GenerateRoutesOptions {
  isCurrent?: () => boolean
}

export class RouteBootstrapCanceledError extends Error {
  constructor() {
    super('[generateRoutes] route bootstrap canceled')
    this.name = 'RouteBootstrapCanceledError'
  }
}

// 模块级路由代次：resetRoutes（登出/切换账号/失败回滚/新一次 generateRoutes 开头）递增。
// generateRoutes 等待 getRouters 期间若代次变化，说明旧会话已失效或新会话已接管，
// 旧响应不得再写 store / 注册路由，否则会把上一账号菜单带进下一会话。
let routesEpoch = 0

function hasPermiOr(permissions: string[], userPermissions: string[]): boolean {
  return permissions.some((p) => userPermissions.some((up: string) => up === ALL_PERMISSION || up === p))
}

function hasRoleOr(roles: string[], userRoles: string[]): boolean {
  return roles.some((r) => userRoles.some((ur: string) => ur === SUPER_ADMIN_ROLE || ur === r))
}

/**
 * b275 AG-1：递归收集路由树**所有层级**的具名记录（顶层 + children 任意深度）。
 *
 * `router.getRoutes()` 返回的是扁平化的**匹配记录**——嵌套子路由会作为独立记录出现，
 * 其 `name` 是子路由上声明的名字。`extraConstantRoutes` 的 `Index`/`Profile` 正是这种
 * 子路由具名（router/index.ts:146/159），顶层路由无 name。因此守卫只能对"全树所有
 * name"取并集，不能只看顶层；否则扁平记录里的具名子路由会被 `resetRoutes` 误删。
 */
export function collectRouteNames(routes: AppRouteRecord[]): Set<string> {
  const names = new Set<string>()
  const walk = (list: AppRouteRecord[]) => {
    for (const route of list) {
      if (typeof route.name === 'string' && route.name.length > 0) names.add(route.name)
      if (route.children?.length) walk(route.children)
    }
  }
  walk(routes)
  return names
}

// 匹配views里面所有的.vue文件
const modules = import.meta.glob('./../../views/**/*.vue')

const usePermissionStore = defineStore('permission', {
  state: () => ({
    routes: [] as AppRouteRecord[],
    addRoutes: [] as AppRouteRecord[],
    defaultRoutes: [] as AppRouteRecord[],
    topbarRouters: [] as AppRouteRecord[],
    sidebarRouters: [] as AppRouteRecord[],
    // b616：区分"角色已拉回"与"动态路由已注册完成"。守卫此前以 roles.length 判冷加载，
    // getInfo 一返回就为真，而 generateRoutes 仍在校验/注册路由，期间并发导航会绕过建权
    // 直接放行到尚未注册的地址（404）。就绪位只在 guard 完成 router.addRoute 后置 true，
    // resetRoutes（登出/失败回滚）清 false。
    routesReady: false
  }),
  actions: {
    markRoutesReady() {
      this.routesReady = true
    },
    setRoutes(routes: AppRouteRecord[]) {
      this.addRoutes = routes
      this.routes = [...constantRoutes, ...routes] as AppRouteRecord[]
    },
    setDefaultRoutes(routes: AppRouteRecord[]) {
      this.defaultRoutes = [...constantRoutes, ...routes] as AppRouteRecord[]
    },
    setTopbarRoutes(routes: AppRouteRecord[]) {
      this.topbarRouters = routes
    },
    setSidebarRouters(routes: AppRouteRecord[]) {
      this.sidebarRouters = routes
    },
    // 改用 async/await，确保异常能被调用方捕获（P0-45）
    async generateRoutes(auth: RouteAuth, options: GenerateRoutesOptions = {}): Promise<AppRouteRecord[]> {
      try {
        // 先清空旧路由缓存，确保使用最新权限（P0-43）
        this.resetRoutes()
        const epochAtStart = routesEpoch
        // 向后端请求路由数据
        const res = await getRouters()
        // b616：在途期间若发生登出/切号/新一轮建权，旧响应直接丢弃（静默取消，不是故障）。
        if (routesEpoch !== epochAtStart || (options.isCurrent && !options.isCurrent())) {
          throw new RouteBootstrapCanceledError()
        }
        // b274（W-3）：`data` 是 200 分支的必要契约——缺省/非数组时 structuredClone
        // 后续 filter 链 TypeError（守卫兜底落通用 /500，无精确诊断）。fail-fast 报
        // 明确错误，由守卫归一处理。
        if (!Array.isArray(res.data)) {
          throw new Error('[generateRoutes] 响应缺少 data 数组（契约漂移）')
        }
        // 恢复完整菜单（不再裁剪演示模块），便于全功能测试
        // L6 修复: trimmedData 命名误导（实际未做裁剪），重命名为 routeData 更准确
        const routeData = res.data
        // M2: 改用 structuredClone 替代 JSON.parse(JSON.stringify(...))，性能更好且支持更多数据类型
        const sdata = structuredClone(routeData) as AppRouteRecord[]
        const rdata = structuredClone(routeData) as AppRouteRecord[]
        const defaultData = structuredClone(routeData) as AppRouteRecord[]
        const sidebarRoutes = filterAsyncRouter(sdata)
        const rewriteRoutes = filterAsyncRouter(rdata, false, true)
        const defaultRoutes = filterAsyncRouter(defaultData)
        const asyncRoutes = filterDynamicRoutes(dynamicRoutes, auth)
        asyncRoutes.forEach((route) => {
          router.addRoute(route as unknown as RouteRecordRaw)
        })
        // 注册额外的常量路由（/index、/user/profile 等）
        // Vue Router 5.2.0 中常量路由的嵌套子路由不被 matched 匹配，
        // 必须通过 router.addRoute 注册才能让 <router-view> 内的子组件正确渲染
        extraConstantRoutes.forEach((route) => {
          router.addRoute(route as unknown as RouteRecordRaw)
        })
        this.setRoutes(rewriteRoutes)
        this.setSidebarRouters([...constantRoutes, ...sidebarRoutes] as AppRouteRecord[])
        this.setDefaultRoutes(sidebarRoutes)
        this.setTopbarRoutes(defaultRoutes)
        return rewriteRoutes
      } catch (e) {
        // 会话已切换导致的主动取消不当作错误日志刷屏，仍上抛给守卫识别
        if (e instanceof RouteBootstrapCanceledError) throw e
        // §5.35：不吞异常——守卫按 HTTP status 分类跳转（403/500）依赖此处
        // 上抛；吞掉会导致守卫拿到空路由集只能落 404，错误分类失效。
        // request.ts 拦截器已统一弹错误提示，此处抛出不会造成静默。
        if (import.meta.env.DEV) console.error('[generateRoutes]', e)
        throw e
      }
    },
    // 重置路由：移除所有动态添加的路由，只保留常量路由（P0-60）
    // 在登出或权限变更时调用，防止旧权限的路由残留导致权限泄漏
    resetRoutes() {
      // 递增路由代次：让仍在等待 getRouters 的旧 generateRoutes 响应失效（b616）
      routesEpoch += 1
      // b275 AG-1：`Index` / `Profile` 的 name 挂在 extraConstantRoutes 的**子路由**
      // 上（router/index.ts:146/159），顶层路由本身无 name。此前只 map 顶层 name ⇒
      // 集合为空 ⇒ getRouters 抖动失败时 resetRoutes 把这两个具名路由删掉且不再重注册，
      // 首页/个人中心塌成空 Layout（用户不可自修，须整页刷新）。改为递归收集所有层级的
      // name，保证嵌套子路由的具名记录同样受保护。
      const constantRouteNames = collectRouteNames([...constantRoutes, ...extraConstantRoutes])
      router.getRoutes().forEach((route) => {
        if (route.name && typeof route.name === 'string' && !constantRouteNames.has(route.name)) {
          router.removeRoute(route.name)
        }
      })
      // 重置 store 状态
      this.routes = []
      this.addRoutes = []
      this.defaultRoutes = []
      this.topbarRouters = []
      this.sidebarRouters = []
      this.routesReady = false
      // M8 修复: 清空 loadView 缓存，避免多用户切换时使用旧权限加载的组件缓存
      // 场景: 用户A登录加载了 /system/user 组件并缓存，登出后用户B（无该权限）登录，
      // 若不清空缓存，loadView 仍会命中旧组件引用，可能导致权限泄漏或组件状态残留
      loadViewCache.clear()
    }
  }
})

/**
 * 拼接父子路由路径（b554）：与服务端约定一致，子路径以 `/` 开头时视为绝对路径原样保留；
 * 相对路径才拼到父路径后，并收敛父路径尾部斜杠，避免 `/parent//child` 这类双斜杠。
 * `noRedirect` 默认重定向与 `ParentView` 子路由拍平必须共用同一口径，否则绝对子路径
 * 在拍平后会被拼成 `parent//absolute` 直达 404。
 */
export function joinRoutePath(parentPath: string, childPath: string): string {
  if (childPath.startsWith('/')) return childPath
  const parent = parentPath.replace(/\/+$/, '')
  return parent ? `${parent}/${childPath}` : `/${childPath}`
}

// 遍历后台传来的路由字符串，转换为组件对象
function filterAsyncRouter(
  asyncRouterMap: AppRouteRecord[],
  _lastRouter: AppRouteRecord | false = false,
  type = false
): AppRouteRecord[] {
  return asyncRouterMap.filter((route) => {
    if (type && route.children) {
      route.children = filterChildren(route.children)
    }
    if (route.component) {
      // Layout ParentView 组件特殊处理
      if (route.component === 'Layout') {
        route.component = Layout
      } else if (route.component === 'ParentView') {
        route.component = ParentView
      } else if (route.component === 'InnerLink') {
        route.component = InnerLink
      } else if (typeof route.component === 'string') {
        // 只给**字符串**这一支配 `loadView`：`AppRouteRecord.component` 的类型是
        // `string | RouteComponent`，前三条字面量比较并不能把 `string` 收窄掉
        // （字面量不是它的子类型），直接传进去就是 TS2345。
        // 已经是组件对象的条目**原样保留**——它本来就无需解析，
        // 而改造前那条路会走 `loadView(对象)` ⇒ 查不到 ⇒ 落进 404 兜底并误报"组件不存在"。
        const loader = loadView(route.component)
        const keepAliveName = typeof route.name === 'string' && route.name ? route.name : undefined
        // 没有路由名（后端未给 name）就保持原样：宁可这一页不缓存，也不要造一个身份不明的缓存键
        route.component = keepAliveName ? () => withKeepAliveName(loader(), keepAliveName) : loader
      }
    }
    // 处理 noRedirect 标记：stepby 后端对 M 类型目录设置 redirect='noRedirect'，
    // 用于面包屑组件判断"不可点击"。但 Vue Router 会将其当作实际重定向路径，
    // 导致访问父级目录（如 /dashboard）时重定向到 /noRedirect 触发 404。
    // 解决方案：删除 noRedirect，改为重定向到第一个可见子路由，
    // 这样访问父级目录时会自动跳转到子页面，而不是显示空白 Layout。
    // 面包屑组件的"不可点击"通过 index == levelList.length - 1 判断，不依赖 redirect。
    if (route.redirect === 'noRedirect') {
      delete route['redirect']
      // 如果有子路由，设置默认重定向到第一个子路由
      if (route.children && route.children.length > 0) {
        const firstChild = route.children[0]
        route.redirect = joinRoutePath(route.path, firstChild.path)
      }
    }
    // L7 修复: 简化冗余条件判断（原 route.children != null && route.children && route.children.length）
    // route.children 为 truthy 时已隐含 != null，故可省略前两段
    if (route.children && route.children.length) {
      route.children = filterAsyncRouter(route.children, route, type)
    } else {
      delete route['children']
      delete route['redirect']
    }
    return true
  })
}

function filterChildren(childrenMap: AppRouteRecord[], lastRouter: AppRouteRecord | false = false): AppRouteRecord[] {
  let children: AppRouteRecord[] = []
  childrenMap.forEach((el) => {
    if (lastRouter) {
      el.path = joinRoutePath(lastRouter.path, el.path)
    }
    if (el.children && el.children.length && el.component === 'ParentView') {
      children = children.concat(filterChildren(el.children, el))
    } else {
      children.push(el)
    }
  })
  return children
}

// 动态路由遍历，验证是否具备权限
export function filterDynamicRoutes(routes: AppRouteRecord[], auth: RouteAuth): AppRouteRecord[] {
  const res: AppRouteRecord[] = []
  routes.forEach((route) => {
    if (route.permissions) {
      if (hasPermiOr(route.permissions, auth.permissions)) {
        res.push(route)
      }
    } else if (route.roles) {
      if (hasRoleOr(route.roles, auth.roles)) {
        res.push(route)
      }
    }
  })
  return res
}

// P1 修复: loadView 缓存，避免每次添加路由都遍历所有 views 模块（性能优化）
const loadViewCache = new Map<string, () => Promise<unknown>>()

/**
 * 给**没有自己名字的页面组件**补一个缓存身份（b151）。
 *
 * `<keep-alive :include>` 比的是**组件自己的 `name`**，不是路由名。本仓 134 个视图里只有 80 个
 * 写了 `<script setup name="…">`，而运行库里 61 个菜单页中有 **13 个一个名字都没有**
 * （`tool/build`、`system/tenant`、`report/view`… 见台账 b151 §5）——按名字过滤对它们无从谈起。
 * 这里在模块解析完成时就地补 `name = route.name`（路由名由后端 `getRouters` 给，按 path 派生、全局唯一），
 * 于是"有没有缓存身份"这件事不再依赖"当初建页的人记没记得写 name"——新增页面自动有，
 * 而不是给每个新页面留一条只有踩过才知道的坑。
 *
 * 只在 `!comp.name` 时写：**已有名字的组件一个字都不动**（`User`/`Dict` 这些是既有约定，
 * 且模板里可能按该名递归引用）。`__name`（vite 按**文件名**注入，本仓全是 `index`）保持原样。
 */
export function withKeepAliveName(modPromise: Promise<unknown>, keepAliveName: string): Promise<unknown> {
  return modPromise.then((mod) => {
    const comp = (mod as { default?: Record<string, unknown> } | undefined)?.default as { name?: unknown } | undefined
    if (comp && typeof comp === 'object' && typeof comp.name !== 'string') {
      comp.name = keepAliveName
    }
    return mod
  })
}

export const loadView = (view: string): (() => Promise<unknown>) => {
  // 命中缓存直接返回
  const cached = loadViewCache.get(view)
  if (cached) return cached

  let res: (() => Promise<unknown>) | null = null
  for (const path in modules) {
    const dir = path.split('views/')[1].split('.vue')[0]
    if (dir === view) {
      res = () => modules[path]()
      break
    }
  }
  // 防御性兜底：找不到对应组件时返回 404 组件，避免 route.component=undefined
  // 导致 router.addRoute 抛错，进而引发 Vue Router 启动失败（VUE_ROUTER_R0011）
  // 触发场景：后端菜单配置的 component 路径在前端不存在（如已删除的旧组件）
  if (!res) {
    if (import.meta.env.DEV) console.warn(`[loadView] Component not found: ${view}, fallback to 404 page`)
    // U12 优化：用户可见提示，避免用户无感知 404
    import('element-plus')
      .then(() => {
        errorHub.report('warning', 'other', i18n.global.t('menu.componentNotFound', { view }))
      })
      .catch(() => {})
    res = () => import('@/views/error/404.vue')
  }
  loadViewCache.set(view, res)
  return res
}

export default usePermissionStore
