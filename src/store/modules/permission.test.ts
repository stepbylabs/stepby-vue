import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as Pinia from 'pinia'

const h = vi.hoisted(() => {
  const Layout = { name: 'Layout' }
  const ParentView = { name: 'ParentView' }
  const InnerLink = { name: 'InnerLink' }

  // b275 AG-1：改用与真实 router/index.ts 一致的形状——constantRoutes 顶层无 name，
  // extraConstantRoutes 的 `Index` 挂在 children 子路由上。旧 mock 把 name 放顶层，
  // 使 resetRoutes 的"顶层 name 集合"假绿；真实形状下那个实现会误删 Index。
  const constantRoutes = [{ path: '/login' }, { path: '' }]
  const extraConstantRoutes = [
    { path: '/index', children: [{ path: '', name: 'Index' }] },
    { path: '/user/profile/:activeTab?', children: [{ path: '', name: 'Profile' }] }
  ]
  const dynamicRoutes: Record<string, unknown>[] = []

  const router = {
    addRoute: vi.fn(),
    removeRoute: vi.fn(),
    // 真实 router.getRoutes() 是扁平记录：嵌套子路由（Index/Profile）作为独立具名记录出现
    getRoutes: vi.fn(() => [
      { name: 'Index' },
      { name: 'Profile' },
      { name: 'DynamicOne' },
      { name: 'DynamicTwo' },
      { path: '/no-name' }
    ])
  }

  const getRouters = vi.fn()
  const i18n = { global: { t: (k: string) => `T:${k}` } }
  const errorHub = { report: vi.fn() }

  return {
    Layout,
    ParentView,
    InnerLink,
    constantRoutes,
    extraConstantRoutes,
    dynamicRoutes,
    router,
    getRouters,
    i18n,
    errorHub
  }
})

vi.mock('@/router', () => ({
  default: h.router,
  constantRoutes: h.constantRoutes,
  extraConstantRoutes: h.extraConstantRoutes,
  dynamicRoutes: h.dynamicRoutes,
  Layout: () => Promise.resolve(h.Layout)
}))
vi.mock('@/api/router', () => ({ getRouters: h.getRouters }))
vi.mock('@/components/ParentView/index.vue', () => ({ default: h.ParentView }))
vi.mock('@/layout/components/InnerLink/index.vue', () => ({ default: h.InnerLink }))
vi.mock('@/i18n', () => ({ default: h.i18n }))
vi.mock('@/utils/errorHub', () => ({ errorHub: h.errorHub }))
vi.mock('element-plus', () => ({ default: {}, ElMessage: { warning: vi.fn() } }))

import usePermissionStore, {
  collectRouteNames,
  filterDynamicRoutes,
  joinRoutePath,
  loadView,
  RouteBootstrapCanceledError,
  withKeepAliveName
} from './permission'
import type { AppRouteRecord } from '@/types'

describe('store/modules/permission', () => {
  beforeEach(() => {
    Pinia.setActivePinia(Pinia.createPinia())
    h.router.addRoute.mockClear()
    h.router.removeRoute.mockClear()
    h.getRouters.mockReset()
    h.dynamicRoutes.length = 0
  })

  describe('simple setters', () => {
    it('setRoutes stores addRoutes and prepends constant routes', () => {
      const store = usePermissionStore()
      const routes = [{ path: '/dyn' }] as never
      store.setRoutes(routes)
      expect(store.addRoutes).toEqual(routes)
      expect(store.routes.slice(0, 2)).toEqual(h.constantRoutes)
      expect(store.routes[2]).toEqual({ path: '/dyn' })
    })
    it('setDefaultRoutes / setTopbarRoutes / setSidebarRouters assign state', () => {
      const store = usePermissionStore()
      store.setDefaultRoutes([{ path: '/x' }] as never)
      expect(store.defaultRoutes).toEqual([...h.constantRoutes, { path: '/x' }])
      store.setTopbarRoutes([{ path: '/top' }] as never)
      expect(store.topbarRouters).toEqual([{ path: '/top' }])
      store.setSidebarRouters([{ path: '/side' }] as never)
      expect(store.sidebarRouters).toEqual([{ path: '/side' }])
    })
  })

  describe('filterDynamicRoutes', () => {
    it('includes routes whose permission matches', () => {
      const out = filterDynamicRoutes(
        [
          { path: '/a', permissions: ['system:user:edit'] },
          { path: '/b', permissions: ['system:user:delete'] }
        ] as never,
        { permissions: ['system:user:edit'], roles: [] }
      )
      expect(out.map((r) => r.path)).toEqual(['/a'])
    })
    it('super-permission "*" grants every permission route', () => {
      const out = filterDynamicRoutes([{ path: '/a', permissions: ['whatever:x:y'] }] as never, {
        permissions: ['*:*:*'],
        roles: []
      })
      expect(out).toHaveLength(1)
    })
    it('includes role routes for admin / matching role and drops others', () => {
      const out = filterDynamicRoutes(
        [
          { path: '/admin', roles: ['admin'] },
          { path: '/common', roles: ['common'] },
          { path: '/other', roles: ['nobody'] },
          { path: '/plain' }
        ] as never,
        { permissions: [], roles: ['common'] }
      )
      expect(out.map((r) => r.path)).toEqual(['/common'])
    })
    it('no permission check needed when admin role present', () => {
      const out = filterDynamicRoutes([{ path: '/r', roles: ['anything'] }] as never, {
        permissions: [],
        roles: ['admin']
      })
      expect(out).toHaveLength(1)
    })
  })

  describe('loadView', () => {
    it('returns a cached loader and falls back to 404 for unknown components', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const loader = loadView('this/view/does/not/exist')
      expect(typeof loader).toBe('function')
      // cached: second call returns the same reference
      expect(loadView('this/view/does/not/exist')).toBe(loader)
      // the fallback import triggers errorHub.report asynchronously
      await Promise.resolve()
      await Promise.resolve()
      expect(warnSpy).toHaveBeenCalled()
      warnSpy.mockRestore()
    })
  })

  describe('resetRoutes', () => {
    it('markRoutesReady 置就绪位，resetRoutes 清回未就绪（b616）', () => {
      const store = usePermissionStore()
      expect(store.routesReady).toBe(false)
      store.markRoutesReady()
      expect(store.routesReady).toBe(true)
      store.resetRoutes()
      expect(store.routesReady).toBe(false)
    })

    it('removes non-constant named routes and clears state + calls loadView cache reset', () => {
      const store = usePermissionStore()
      store.setRoutes([{ path: '/x' }] as never)
      store.markRoutesReady()
      store.resetRoutes()
      expect(store.routesReady).toBe(false)
      // dynamic names removed, constant names kept
      expect(h.router.removeRoute).toHaveBeenCalledWith('DynamicOne')
      expect(h.router.removeRoute).toHaveBeenCalledWith('DynamicTwo')
      // b275 AG-1：Index/Profile 是嵌套子路由的 name（真实形状），必须被保留。
      // 旧实现只 map 顶层 name ⇒ 集合空 ⇒ 这两条被误删；此断言在旧实现下必红。
      expect(h.router.removeRoute).not.toHaveBeenCalledWith('Index')
      expect(h.router.removeRoute).not.toHaveBeenCalledWith('Profile')
      expect(store.routes).toEqual([])
      expect(store.sidebarRouters).toEqual([])
      expect(store.topbarRouters).toEqual([])
    })
  })

  describe('collectRouteNames（b275 AG-1）', () => {
    it('递归收集顶层与任意深度子路由的 name（嵌套具名不可漏）', () => {
      const names = collectRouteNames([
        { path: '/a' },
        { path: '/index', children: [{ path: '', name: 'Index' }] },
        {
          path: '/deep',
          name: 'Deep',
          children: [{ path: 'x', name: 'X', children: [{ path: 'y', name: 'YY' }] }]
        }
      ] as never)
      expect([...names].sort()).toEqual(['Deep', 'Index', 'X', 'YY'])
    })

    it('忽略空 name / symbol name，且无 name 的路由不产生条目', () => {
      const names = collectRouteNames([
        { path: '/a', name: '' },
        { path: '/b' },
        { path: '/c', children: [{ path: '', name: '' }] }
      ] as never)
      expect(names.size).toBe(0)
    })
  })

  describe('generateRoutes', () => {
    it('builds sidebar/rewrite/default routes, registers dynamic + extra routes', async () => {
      h.dynamicRoutes.push({ path: '/dyn-user', permissions: ['system:user:edit'] } as never)
      h.getRouters.mockResolvedValue({
        data: [
          {
            path: '/system',
            component: 'Layout',
            redirect: 'noRedirect',
            meta: { title: 'System' },
            children: [
              { path: 'user', component: 'system/user/index', name: 'User', meta: { title: 'User' } },
              {
                path: 'nested',
                component: 'ParentView',
                children: [{ path: 'deep', component: 'monitor/x/index', name: 'Deep', meta: { title: 'Deep' } }]
              }
            ]
          },
          { path: '/link', component: 'InnerLink', meta: { title: 'Link' } },
          { path: '/about', component: 'About', redirect: '/home', children: [] }
        ]
      })
      const store = usePermissionStore()
      const rewrite = await store.generateRoutes({ permissions: ['system:user:edit'], roles: [] })

      expect(Array.isArray(rewrite)).toBe(true)
      // extra constant routes registered at least once
      expect(h.router.addRoute).toHaveBeenCalled()
      // routes prepended with constants
      expect(store.routes.slice(0, 2)).toEqual(h.constantRoutes)
      expect(store.sidebarRouters.slice(0, 2)).toEqual(h.constantRoutes)

      // b123：Layout 是**异步 loader**（布局树不进首屏）。这里按真实契约断言
      // "loader 解析出来的组件名是 Layout"，而不是断言一个静态对象——后者会让
      // "有人把 Layout 改回静态导入"在单测里照样绿（契约方向写反了）。
      const sysRoute = store.sidebarRouters.find((r: AppRouteRecord) => r.path === '/system') as Record<string, unknown>
      const rawComponent = sysRoute.component as unknown
      const resolved =
        typeof rawComponent === 'function' ? await (rawComponent as () => Promise<{ name?: string }>)() : rawComponent
      expect((resolved as { name?: string } | null)?.name).toBe('Layout')
      // noRedirect replaced by redirect to first visible child (/system/user)
      expect(sysRoute.redirect).toBe('/system/user')

      // '/about' had empty children -> children + redirect stripped by filterAsyncRouter
      const about = store.sidebarRouters.find((r: AppRouteRecord) => r.path === '/about') as Record<string, unknown>
      expect(about.children).toBeUndefined()
      expect(about.redirect).toBeUndefined()

      // dynamic route with permission got registered via addRoute
      const addedPaths = h.router.addRoute.mock.calls.map((c) => (c[0] as { path?: string }).path)
      expect(addedPaths).toContain('/dyn-user')
      expect(addedPaths).toContain('/index')
    })

    it('resolves component strings to loader functions in rewrite routes', async () => {
      h.getRouters.mockResolvedValue({
        data: [{ path: '/page', component: 'some/real/view', name: 'Page', meta: {} }]
      })
      const store = usePermissionStore()
      const rewrite = await store.generateRoutes({ permissions: [], roles: [] })
      // 不断言"找到了"就直接读字段，等于让 `find` 返回 undefined 时也照样判过（`page!.component`
      // 那类断言只是把空指针推迟到运行时）。先判在，再判它的形状。
      const page = rewrite.find((r: AppRouteRecord) => r.path === '/page')
      expect(page, 'rewrite 结果里没有 /page 这一条').toBeDefined()
      expect(typeof page!.component, 'component 字符串必须被换成懒加载函数').toBe('function')
    })

    it('re-throws when getRouters rejects (guard classifies by status, §5.35)', async () => {
      h.getRouters.mockRejectedValue(new Error('boom'))
      const store = usePermissionStore()
      await expect(store.generateRoutes({ permissions: [], roles: [] })).rejects.toThrow('boom')
    })

    it('b616：等待 getRouters 期间发生 resetRoutes（登出/切号）⇒ 旧响应取消，不写 store/不注册路由', async () => {
      let resolveRouters!: (value: { data: unknown[] }) => void
      h.getRouters.mockReturnValueOnce(
        new Promise<{ data: unknown[] }>((resolve) => {
          resolveRouters = resolve
        })
      )
      const store = usePermissionStore()
      const pending = store.generateRoutes({ permissions: [], roles: [] })
      await Promise.resolve()
      // 模拟会话边界 clearLocalSession 触发的路由复位（代次递增）
      store.resetRoutes()
      resolveRouters({ data: [{ path: '/stale', component: 'Layout', children: [] }] })
      await expect(pending).rejects.toBeInstanceOf(RouteBootstrapCanceledError)
      expect(store.routes).toEqual([])
      expect(store.routesReady).toBe(false)
      expect(h.router.addRoute).not.toHaveBeenCalled()
    })

    it('b616：isCurrent 在响应落地前变 false ⇒ 同样取消，不注册任何路由', async () => {
      h.getRouters.mockResolvedValue({ data: [{ path: '/stale', component: 'Layout', children: [] }] })
      const store = usePermissionStore()
      await expect(
        store.generateRoutes({ permissions: [], roles: [] }, { isCurrent: () => false })
      ).rejects.toBeInstanceOf(RouteBootstrapCanceledError)
      expect(store.routes).toEqual([])
      expect(h.router.addRoute).not.toHaveBeenCalled()
    })

    it('handles an empty menu payload (no-permission branch)', async () => {
      h.getRouters.mockResolvedValue({ data: [] })
      const store = usePermissionStore()
      const rewrite = await store.generateRoutes({ permissions: [], roles: [] })
      expect(rewrite).toEqual([])
      // only the constant routes remain in sidebar/routes
      expect(store.sidebarRouters).toEqual(h.constantRoutes)
      expect(store.routes).toEqual(h.constantRoutes)
    })

    it('ParentView 拍平保留绝对子路径且收敛父子斜杠（b554）', async () => {
      expect(joinRoutePath('/system/', 'user')).toBe('/system/user')
      expect(joinRoutePath('/', 'dashboard')).toBe('/dashboard')
      expect(joinRoutePath('/system', '/monitor/online')).toBe('/monitor/online')
      expect(joinRoutePath('', 'bare')).toBe('/bare')

      h.getRouters.mockResolvedValue({
        data: [
          {
            path: '/system/',
            component: 'Layout',
            redirect: 'noRedirect',
            meta: { title: 'System' },
            children: [
              {
                path: 'nested',
                component: 'ParentView',
                children: [
                  { path: '/absolute/child', component: 'some/real/view', name: 'AbsChild', meta: {} },
                  { path: 'relative', component: 'some/real/view', name: 'RelChild', meta: {} }
                ]
              }
            ]
          }
        ]
      })
      const store = usePermissionStore()
      const rewrite = await store.generateRoutes({ permissions: [], roles: [] })
      const system = rewrite.find((r) => r.path === '/system/')
      expect(system, 'rewrite 结果里应有 /system/').toBeDefined()
      expect(system!.children?.map((c) => c.path)).toEqual(['/absolute/child', 'nested/relative'])
    })
  })
})

/**
 * b151：给「没有自己名字的页面组件」补 keep-alive 缓存身份。
 *
 * 运行库实测 61 个菜单页里有 **13 个** SFC 没写 `<script setup name="…">`
 * （`tool/build`、`system/tenant`、`report/view`、`tool/recording`…）——即使把
 * `cachedViews` 的口径改对（组件名而不是路由名），这 13 页仍然匹配不上 include。
 * 这里在模块解析完成时补名，让"有没有缓存身份"不再依赖"当初建页的人记没记得写 name"。
 */
describe('store/modules/permission — withKeepAliveName（b151）', () => {
  it('无名组件补路由名，__name（文件名 index）原样保留', async () => {
    // `name?: string` 是**被测行为本身**（补名前后这个键从缺到有），夹具的类型必须容得下它；
    // `withKeepAliveName` 的返回类型是 `Promise<unknown>`（它不改变模块形状），读 `.default`
    // 前必须先收窄——裸读会把 TS2571 留在类型面上（棘轮按文件只许降，本批第一次就红在这里）。
    const comp: { __name: string; render(): void; name?: string } = { __name: 'index', render() {} }
    const out = (await withKeepAliveName(Promise.resolve({ default: comp }), 'tool-build')) as {
      default?: typeof comp
    }
    expect(out.default).toBe(comp)
    expect(comp.name).toBe('tool-build')
    expect(comp.__name).toBe('index')
  })

  it('已有名字的组件一个字都不动（User/Dict 是既有约定，模板可能按该名递归引用）', async () => {
    const comp = { name: 'User' }
    await withKeepAliveName(Promise.resolve({ default: comp }), 'system-user')
    expect(comp.name).toBe('User')
  })

  it('模块没有 default / default 不是对象时不得抛（解析失败不该把导航带崩）', async () => {
    await expect(withKeepAliveName(Promise.resolve(undefined), 'x')).resolves.toBeUndefined()
    await expect(withKeepAliveName(Promise.resolve({}), 'x')).resolves.toEqual({})
    await expect(withKeepAliveName(Promise.resolve({ default: 42 }), 'x')).resolves.toEqual({ default: 42 })
  })
})
