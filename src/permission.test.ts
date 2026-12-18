/**
 * 全局导航守卫单测（b72）。
 *
 * `src/permission.ts` 是全站唯一的鉴权入口，此前**零测试**（b71 终值实测）。它承担四类
 * 安全语义，任何一类静默回归都不会报错、只会"看起来能用"：
 * ① 锁屏绕过防线（锁屏时任何 URL 都必须回 /lock，P0-62）；
 * ② 强制改密拦截（标志置位时只放行改密页签）；
 * ③ 未登录重定向的 redirect 参数编码（多参深链不得被拆成 /login 自己的 query）；
 * ④ 冷加载失败的 5 路分类（网络 / 403 / 5xx / 401 登出 / 未知），错一路就是把用户
 *    踢下线或把已登出用户留在假登录态。
 * 本测把四类的**决策表**钉死。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** 守卫入参的最小路由形状：只声明本文件用到的字段（不引 vue-router 类型，避免与 mock 边界打架） */
type RouteLike = {
  path: string
  fullPath: string
  query: Record<string, unknown>
  hash: string
  meta: Record<string, unknown>
  // b247 F-01：守卫重定向可走命名路由 + params（与 user.ts 引导口径一致）。
  // 类型只声明本文件断言所需的最小字段，不引 vue-router 类型以避开 mock 边界。
  name?: string
  params?: Record<string, unknown>
}
/** 动态路由记录的最小形状（permission store 的返回值只需 path 字段即可被断言） */
type RouteRecord = { path: string }
/** 守卫返回值：true=放行 / 字符串=重定向 URL / 对象=重定向目标 / undefined=已处理 */
type GuardResult = string | (Partial<RouteLike> & { replace?: boolean }) | boolean | void
type GuardFn = (to: RouteLike, from: Partial<RouteLike>) => Promise<GuardResult>
/** 冷加载失败时注入的错误形状（对应 AxiosError 的本测所需子集） */
type ErrLike = { response?: { status?: number }; message?: string; code?: string; httpStatus?: number }

const mocks = vi.hoisted(() => {
  const hooks: GuardFn[] = []
  class RouteBootstrapCanceledError extends Error {
    constructor() {
      super('[generateRoutes] route bootstrap canceled')
      this.name = 'RouteBootstrapCanceledError'
    }
  }
  return {
    hooks,
    RouteBootstrapCanceledError,
    router: {
      beforeEach: (fn: GuardFn) => hooks.push(fn),
      afterEach: (_fn: () => void) => undefined,
      addRoute: (_route: RouteRecord) => undefined,
      push: (_p: string | Partial<RouteLike>) => undefined
    },
    getToken: { value: '' as string },
    user: {
      roles: [] as string[],
      mustChangePassword: false,
      getInfo: vi.fn(async () => undefined),
      logOut: vi.fn(async () => undefined)
    },
    lock: { isLock: false },
    settings: { setTitle: vi.fn() },
    permission: {
      routesReady: false,
      generateRoutes: vi.fn(async () => [] as RouteRecord[]),
      markRoutesReady: vi.fn(() => {
        mocks.permission.routesReady = true
      }),
      resetRoutes: vi.fn(() => {
        mocks.permission.routesReady = false
      })
    },
    isRelogin: { show: false },
    errorReport: vi.fn(),
    doneProgress: vi.fn(),
    startProgress: vi.fn()
  }
})

vi.mock('./router', () => ({ default: mocks.router }))
vi.mock('@/utils/auth', () => ({ getToken: () => mocks.getToken.value }))
vi.mock('@/utils/validate', () => ({
  isHttp: (p: string) => /^https?:\/\//.test(p),
  // 与生产 isPathMatch 的**测试所需子集**等价：精确相等（白名单里没有通配项）
  isPathMatch: (pattern: string, path: string) => pattern === path
}))
vi.mock('@/utils/request', () => ({ isRelogin: mocks.isRelogin }))
vi.mock('@/utils/errorHub', () => ({ errorHub: { report: mocks.errorReport } }))
vi.mock('@/utils/progress', () => ({ startProgress: mocks.startProgress, doneProgress: mocks.doneProgress }))
vi.mock('@/store/modules/user', () => ({ default: () => mocks.user }))
vi.mock('@/store/modules/lock', () => ({ default: () => mocks.lock }))
vi.mock('@/store/modules/settings', () => ({ default: () => mocks.settings }))
vi.mock('@/store/modules/permission', () => ({
  default: () => mocks.permission,
  RouteBootstrapCanceledError: mocks.RouteBootstrapCanceledError
}))
vi.mock('@/i18n', () => ({ default: { global: { t: (k: string) => k } } }))
vi.mock('@/composables/useMenuTitle', () => ({
  translateTitle: (m: { title?: string; i18nKey?: string }) => m.title ?? ''
}))

const to = (path: string, extra: Partial<RouteLike> = {}): RouteLike => ({
  path,
  fullPath: path,
  query: {},
  hash: '',
  meta: {},
  ...extra
})

let guardFn: GuardFn | null = null

/** 守卫只在模块首次求值时注册一次（`import` 被缓存），故取回后复用 */
async function guard() {
  if (!guardFn) {
    await import('./permission')
    expect(mocks.hooks.length, 'beforeEach 必须恰好注册一次').toBe(1)
    guardFn = mocks.hooks[0]
  }
  return guardFn
}

beforeEach(() => {
  mocks.getToken.value = ''
  mocks.user.roles = []
  mocks.user.mustChangePassword = false
  mocks.user.getInfo.mockClear()
  mocks.user.logOut.mockClear()
  mocks.lock.isLock = false
  mocks.permission.routesReady = false
  mocks.permission.generateRoutes.mockClear()
  mocks.permission.generateRoutes.mockResolvedValue([])
  mocks.permission.markRoutesReady.mockClear()
  mocks.permission.resetRoutes.mockClear()
  mocks.isRelogin.show = true
  mocks.errorReport.mockClear()
})

describe('① 锁屏绕过防线（P0-62）', () => {
  it('锁屏时任何非 /lock 路径（含免登录白名单 /register）一律回 /lock', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.lock.isLock = true
    const g = await guard()
    for (const path of ['/register', '/privacy', '/system/user', '/oauth-login']) {
      await expect(g(to(path), {})).resolves.toEqual({ path: '/lock' })
    }
  })

  it('锁屏中访问 /lock 本身放行（否则会自死循环）', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.permission.routesReady = true
    mocks.lock.isLock = true
    const g = await guard()
    await expect(g(to('/lock'), {})).resolves.toBe(true)
  })

  it('未锁屏访问 /lock 回首页', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    const g = await guard()
    await expect(g(to('/lock'), {})).resolves.toEqual({ path: '/' })
  })
})

describe('② 强制改密拦截', () => {
  it('标志置位且用户信息已加载：非资料页一律转命名路由 Profile + params.activeTab=resetPwd', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.user.mustChangePassword = true
    const g = await guard()
    // b247 F-01：必须是 params（路径段 /user/profile/:activeTab?），不能是 query——
    // 资料页只读 route.params.activeTab，query 会让它回落到「基本信息」页。
    await expect(g(to('/system/user'), {})).resolves.toEqual({
      name: 'Profile',
      params: { activeTab: 'resetPwd' }
    })
  })

  it('资料页裸路径 /user/profile 放行', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.user.mustChangePassword = true
    mocks.permission.routesReady = true
    const g = await guard()
    await expect(g(to('/user/profile'), {})).resolves.toBe(true)
    expect(mocks.user.getInfo).not.toHaveBeenCalled()
  })

  it('资料页改密路径 /user/profile/resetPwd 放行（params 目标二次进入守卫不成死循环）', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.user.mustChangePassword = true
    mocks.permission.routesReady = true
    const g = await guard()
    await expect(g(to('/user/profile/resetPwd'), {})).resolves.toBe(true)
    expect(mocks.user.getInfo).not.toHaveBeenCalled()
  })

  it('b343：兄弟页签不再放行——强改用户访问 pat/passkeys 一律转回改密页（白名单精确化）', async () => {
    // 旧判据 startsWith('/user/profile/') 把兄弟页签一并放行：守卫宣称"仅允许改密页签"
    // 名存实亡，强改用户地址栏直改即可进入（后端 pwd_gate 拦 API 但页面照常渲染 = 假入口）。
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    mocks.user.mustChangePassword = true
    const g = await guard()
    for (const tab of ['passkeys', 'pat', 'oauth', 'pref', 'totp', 'userinfo']) {
      await expect(g(to(`/user/profile/${tab}`), {})).resolves.toEqual(
        expect.objectContaining({ name: 'Profile', params: { activeTab: 'resetPwd' } })
      )
    }
  })

  it('冷加载（roles 尚空）不得误拦——先取用户信息再判定', async () => {
    mocks.getToken.value = 't'
    mocks.user.mustChangePassword = true
    const g = await guard()
    const res = await g(to('/system/user'), {})
    expect(res).toEqual({ path: '/system/user', query: {}, hash: '', replace: true })
    expect(mocks.user.getInfo).toHaveBeenCalled()
  })
})

describe('③ 未登录重定向', () => {
  it('白名单直进', async () => {
    const g = await guard()
    for (const path of ['/login', '/register', '/privacy', '/403', '/500', '/network-error']) {
      await expect(g(to(path), {})).resolves.toBe(true)
    }
  })

  it('非白名单 ⇒ /login?redirect=…，且多参深链整体编码不丢参', async () => {
    const g = await guard()
    const res = await g({ ...to('/system/user'), fullPath: '/system/user?deptId=3&pageSize=50' }, {})
    expect(res).toBe(`/login?redirect=${encodeURIComponent('/system/user?deptId=3&pageSize=50')}`)
    // 反证：若不整体编码，`&pageSize=50` 会变成 /login 自己的顶层参数（历史缺陷形态）。
    // 整体编码后整串只剩一层 query，故**不允许出现裸 &**（split 结果必须为 1 段）。
    expect(String(res).split('&').length, 'redirect 内的 & 必须被转义，不能出现裸 &').toBe(1)
    // 正向可逆性：解码后深链参数完整回来（丢参即回归）
    expect(new URLSearchParams(String(res).slice('/login?'.length)).get('redirect')).toBe(
      '/system/user?deptId=3&pageSize=50'
    )
  })
})

describe('④ 冷加载失败的 5 路分类', () => {
  const cases: Array<[string, ErrLike, Record<string, unknown> | true, boolean]> = [
    ['网络异常', Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }), { path: '/network-error' }, false],
    [
      '超时',
      Object.assign(new Error('timeout of 0ms exceeded'), { code: 'ECONNABORTED' }),
      { path: '/network-error' },
      false
    ],
    ['403 不登出', { response: { status: 403 }, message: 'forbidden' }, { path: '/403' }, false],
    ['500 不登出', { response: { status: 500 }, message: 'boom' }, { path: '/500' }, false],
    ['502/503/504 同样不登出', { response: { status: 502 }, message: 'gw' }, { path: '/500' }, false],
    ['401 必须登出', { response: { status: 401 }, message: 'expired' }, { path: '/' }, true],
    // b86：这一行才是**拦截器真实产出的形状**——401 通道把响应重写成 i18n 译文的裸 Error，
    // `response` 整条丢失，只留 `httpStatus` 标记（见 `request.sessionExpired.test.ts` ①）。
    // 上一行用的是"生产码从不产出"的形状，所以它绿着、真链路却落 /500（AGENTS 前言 ⑬）。
    [
      '401（真实产出形状：只有 httpStatus、无 response）必须登出',
      { message: '登录状态已过期', httpStatus: 401 },
      { path: '/' },
      true
    ],
    ['未知错误保留登录态跳 500', { message: 'weird' }, { path: '/500' }, false]
  ]

  it.each(cases)('%s', async (_label, err, expected, shouldLogout) => {
    mocks.getToken.value = 't'
    mocks.user.getInfo.mockRejectedValueOnce(err)
    const g = await guard()
    await expect(g(to('/system/user'), {})).resolves.toEqual(expected)
    if (shouldLogout) expect(mocks.user.logOut).toHaveBeenCalledTimes(1)
    else expect(mocks.user.logOut).not.toHaveBeenCalled()
    // finally 复位：残留 true 会让后续 401 不再弹"重新登录"框（历史缺陷）
    expect(mocks.isRelogin.show, 'isRelogin.show 必须在 finally 复位').toBe(false)
  })

  it('成功冷加载：动态路由逐条 addRoute，http 外链不注册', async () => {
    mocks.getToken.value = 't'
    mocks.permission.generateRoutes.mockResolvedValueOnce([
      { path: '/system/user' },
      { path: 'https://example.com/ext' }
    ])
    const addRoute = vi.spyOn(mocks.router, 'addRoute')
    const g = await guard()
    await g(to('/system/user?tab=2', { query: { tab: '2' } }), {})
    expect(addRoute).toHaveBeenCalledTimes(1)
    addRoute.mockRestore()
  })

  it('登录态访问 /login ⇒ 直接回首页，不再拉取用户信息', async () => {
    mocks.getToken.value = 't'
    mocks.user.roles = ['admin']
    const g = await guard()
    await expect(g(to('/login'), {})).resolves.toEqual({ path: '/' })
    expect(mocks.user.getInfo).not.toHaveBeenCalled()
  })
})

describe('⑤ 冷加载路由未就绪期间的并发导航（b616）', () => {
  it('getInfo 已填 roles 但路由尚未 addRoute 时，后发导航等待同一 bootstrap 而非提前放行', async () => {
    mocks.getToken.value = 't'
    let releaseRoutes!: (routes: RouteRecord[]) => void
    mocks.permission.generateRoutes.mockReturnValueOnce(
      new Promise<RouteRecord[]>((resolve) => {
        releaseRoutes = resolve
      })
    )
    const g = await guard()
    const pA = g(to('/system/user'), {})
    await vi.waitFor(() => expect(mocks.permission.generateRoutes).toHaveBeenCalledTimes(1))
    // 模拟真实时序：getInfo 已把角色填满，但 getRouters/addRoute 还没完成
    mocks.user.roles = ['admin']
    const infoCalls = mocks.user.getInfo.mock.calls.length
    const pB = g(to('/system/role'), {})
    let settledB = false
    void pB.then(() => {
      settledB = true
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(settledB, '路由未注册时后发导航必须等待 bootstrap').toBe(false)
    expect(mocks.user.getInfo.mock.calls.length, '不得再起第二套 getInfo').toBe(infoCalls)
    expect(mocks.permission.generateRoutes).toHaveBeenCalledTimes(1)

    releaseRoutes([{ path: '/system/user' }])
    await expect(pA).resolves.toEqual({ path: '/system/user', query: {}, hash: '', replace: true })
    await expect(pB).resolves.toEqual({ path: '/system/role', query: {}, hash: '', replace: true })
    expect(mocks.permission.markRoutesReady).toHaveBeenCalledTimes(1)
    expect(mocks.permission.routesReady).toBe(true)
  })

  it('并发导航共享失败结果：401 只登出/提示一次，每个导航都拿到重定向', async () => {
    mocks.getToken.value = 't'
    let rejectInfo!: (err: unknown) => void
    mocks.user.getInfo.mockImplementationOnce(
      () =>
        new Promise<undefined>((_resolve, reject) => {
          rejectInfo = reject
        })
    )
    const g = await guard()
    const pA = g(to('/system/user'), {})
    await vi.waitFor(() => expect(mocks.user.getInfo).toHaveBeenCalledTimes(1))
    const pB = g(to('/system/role'), {})
    rejectInfo({ response: { status: 401 }, message: 'expired' })
    await expect(pA).resolves.toEqual({ path: '/' })
    await expect(pB).resolves.toEqual({ path: '/' })
    expect(mocks.user.logOut).toHaveBeenCalledTimes(1)
    expect(mocks.errorReport).toHaveBeenCalledTimes(1)
    expect(mocks.permission.resetRoutes).toHaveBeenCalledTimes(1)
    expect(mocks.isRelogin.show).toBe(false)
  })

  it('单飞 Promise 结束后清空：失败后的下一次导航可重新建权', async () => {
    mocks.getToken.value = 't'
    mocks.user.getInfo
      .mockRejectedValueOnce({ response: { status: 500 }, message: 'boom' })
      .mockResolvedValueOnce(undefined)
    const g = await guard()
    await expect(g(to('/system/user'), {})).resolves.toEqual({ path: '/500' })
    expect(mocks.permission.routesReady).toBe(false)
    await expect(g(to('/system/user'), {})).resolves.toEqual({
      path: '/system/user',
      query: {},
      hash: '',
      replace: true
    })
    expect(mocks.user.getInfo).toHaveBeenCalledTimes(2)
    expect(mocks.permission.markRoutesReady).toHaveBeenCalledTimes(1)
  })

  it('bootstrap 在途令牌被清（跨标签登出/本地登出）：旧导航取消且不置就绪位、不重复登出', async () => {
    mocks.getToken.value = 't'
    let releaseRoutes!: (routes: RouteRecord[]) => void
    mocks.permission.generateRoutes.mockReturnValueOnce(
      new Promise<RouteRecord[]>((resolve) => {
        releaseRoutes = resolve
      })
    )
    const g = await guard()
    const pending = g(to('/system/user'), {})
    await vi.waitFor(() => expect(mocks.permission.generateRoutes).toHaveBeenCalledTimes(1))
    // 模拟 clearLocalSession：先 resetRoutes 清路由，再删 token
    mocks.permission.resetRoutes()
    mocks.getToken.value = ''
    releaseRoutes([{ path: '/system/user' }])

    await expect(pending).resolves.toBe(false)
    expect(mocks.permission.markRoutesReady).not.toHaveBeenCalled()
    expect(mocks.user.logOut).not.toHaveBeenCalled()
    expect(mocks.errorReport).not.toHaveBeenCalled()
    expect(mocks.permission.routesReady).toBe(false)
  })

  it('bootstrap 在途切换新令牌：旧导航取消，新会话独立建权且不被旧响应污染', async () => {
    mocks.getToken.value = 'token-A'
    let releaseOld!: (routes: RouteRecord[]) => void
    mocks.permission.generateRoutes
      .mockReturnValueOnce(
        new Promise<RouteRecord[]>((resolve) => {
          releaseOld = resolve
        })
      )
      .mockResolvedValueOnce([])
    const g = await guard()
    const oldNav = g(to('/system/user'), {})
    await vi.waitFor(() => expect(mocks.permission.generateRoutes).toHaveBeenCalledTimes(1))

    mocks.getToken.value = 'token-B'
    await expect(g(to('/index'), {})).resolves.toEqual({
      path: '/index',
      query: {},
      hash: '',
      replace: true
    })
    expect(mocks.permission.generateRoutes).toHaveBeenCalledTimes(2)
    expect(mocks.permission.markRoutesReady).toHaveBeenCalledTimes(1)
    expect(mocks.permission.routesReady).toBe(true)

    releaseOld([{ path: '/system/user' }])
    await expect(oldNav).resolves.toBe(false)
    expect(mocks.permission.markRoutesReady).toHaveBeenCalledTimes(1)
    expect(mocks.permission.routesReady).toBe(true)
    expect(mocks.errorReport).not.toHaveBeenCalled()
  })
})
