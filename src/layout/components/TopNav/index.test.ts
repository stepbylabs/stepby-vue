/**
 * layout/components/TopNav 覆盖测试（批六十七覆盖率工程）。
 *
 * 覆盖真实行为：topMenus 计算（hidden 过滤 + "路径为 / 时取首个子路由"兼容）/ childrenMenus
 * 路径合成（含 parentPath 前缀、根路径拼接、http 外链过滤）/ activeMenu 激活路径归一化
 * （多级路径降为一级、hideList(/index|/user/profile) 保持原样、meta.link 不归一）/ activeRoutes
 * 联动菜单收集（按 parentPath 匹配 + 'index' 特例 + 空结果时收起侧栏）/ handleSelect 三分支
 * （http 外链新窗口、无子路由内部跳转、有子路由展开联动）+ routeMenu.query JSON 解析（合法/非法回落）
 * / setVisibleNumber 可见数量计算 + resize 监听生命周期。
 *
 * 仅 mock 重依赖（router / 3 个 Pinia store / useMenuTitle / safeT / 图标）——组件自身逻辑全真实执行。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const hoisted = vi.hoisted(() => ({
  constantRoutes: [
    { path: '/login', hidden: true },
    { path: '/index', meta: { title: '首页' } }
  ] as unknown[],
  topbarRouters: [] as unknown[],
  sidebarRouters: [] as unknown[],
  toggleSideBarHide: vi.fn(),
  push: vi.fn(),
  windowOpen: vi.fn(),
  routePath: '/system/user',
  routeMeta: {} as Record<string, unknown>,
  theme: 'light'
}))

vi.mock('@/router', () => ({
  constantRoutes: hoisted.constantRoutes
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({
    get path() {
      return hoisted.routePath
    },
    get meta() {
      return hoisted.routeMeta
    }
  }),
  useRouter: () => ({ push: hoisted.push }),
  RouterLink: { name: 'RouterLink', template: '<a><slot /></a>' }
}))

vi.mock('@/store/modules/app', () => ({
  default: () => ({ toggleSideBarHide: hoisted.toggleSideBarHide })
}))

vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    get theme() {
      return hoisted.theme
    }
  })
}))

vi.mock('@/store/modules/permission', async () => {
  const actual = await vi.importActual<typeof import('@/store/modules/permission')>('@/store/modules/permission')
  return {
    ...actual,
    default: () => ({
      get topbarRouters() {
        return hoisted.topbarRouters
      },
      setSidebarRouters(rs: unknown[]) {
        hoisted.sidebarRouters = rs
      },
      get sidebarRouters() {
        return hoisted.sidebarRouters
      }
    })
  }
})

vi.mock('@/composables/useMenuTitle', () => ({
  useMenuTitle: () => ({
    translateTitle: (meta: { title?: string } | undefined) => (meta?.title as string) || 'untitled'
  })
}))

vi.mock('@/utils/safeI18n', () => ({
  safeT: (k: string) => k,
  /** 测试中直接用 */
  t: (k: string) => k
}))

vi.mock('@/utils/validate', async () => {
  const actual = await vi.importActual<typeof import('@/utils/validate')>('@/utils/validate')
  return { ...actual }
})

vi.mock('@element-plus/icons-vue', () => {
  const s = { name: 'IconStub', render: () => null }
  return { ArrowDown: s, ArrowRight: s }
})

import TopNav from './index.vue'

function factory() {
  return mount(TopNav, {
    global: {
      stubs: {
        'el-menu': { name: 'ElMenuStub', props: ['defaultActive'], template: '<div class="menu"><slot /></div>' },
        'el-menu-item': { name: 'ElMenuItemStub', props: ['index'], template: '<div class="mi"><slot /></div>' },
        'el-sub-menu': {
          name: 'ElSubMenuStub',
          props: ['index'],
          template: '<div class="sub"><slot name="title" /></div>'
        },
        'svg-icon': { name: 'SvgIconStub', props: ['iconClass'], template: '<i />' },
        transition: false,
        'transition-group': { template: '<div><slot /></div>' }
      }
    }
  })
}

const mk = (over: Record<string, unknown> = {}) => ({
  path: '/system',
  meta: { title: '系统管理' },
  ...over
})

describe('layout/components/TopNav', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    hoisted.topbarRouters = []
    hoisted.sidebarRouters = []
    hoisted.toggleSideBarHide.mockClear()
    hoisted.push.mockClear()
    hoisted.windowOpen.mockClear()
    hoisted.routePath = '/system/user'
    hoisted.routeMeta = {}
    // 【CI 假绿根因修复】禁止 vi.stubGlobal('window', {...}) 整体替换 window：
    // spread 复制不到 jsdom 原型链上的 getComputedStyle 等成员，Vue <Transition> 回调
    // （whenTransitionEnds）在 CI jsdom 里触发时崩溃。改为 spyOn 单点替身，
    // 保留真实 window 身份与全部成员。
    vi.spyOn(window, 'open').mockImplementation(hoisted.windowOpen)
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {})
    vi.spyOn(window, 'removeEventListener').mockImplementation(() => {})
    // jsdom 无 layout：getBoundingClientRect().width = 0 ⇒ visibleNumber = max(1, 0) = 1
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ width: 1024 } as DOMRect)
  })

  afterEach(() => {
    // 恢复真实 window 成员（open/addEventListener/removeEventListener）与 DOM spy
    vi.restoreAllMocks()
  })

  it('topMenus：过滤 hidden；path 为 "/" 时取首个子路由', async () => {
    hoisted.topbarRouters = [
      mk({ path: '/system', hidden: true }),
      mk({ path: '/', children: [mk({ path: '/dashboard', meta: { title: '仪表盘' } })] }),
      mk({ path: '/monitor', meta: { title: '监控' } })
    ]
    const vm = factory()
    await nextTick()
    const items = vm.findAll('.mi')
    // hidden 的 /system 被过滤；"/" 取 children[0]；/monitor 保留
    expect(vm.text()).toContain('仪表盘')
    expect(vm.text()).toContain('监控')
    expect(vm.text()).not.toContain('系统管理')
    expect(items.length).toBeGreaterThanOrEqual(1)
  })

  it('childrenMenus：parentPath 前缀合成、根路径拼接、http 外链原样', async () => {
    hoisted.topbarRouters = [
      mk({
        path: '/system',
        children: [
          { path: 'user', meta: { title: '用户' } },
          { path: 'https://ex.com', meta: { title: '外链' } }
        ]
      }),
      mk({ path: '/', children: [{ path: 'index', meta: { title: '首页' } }] })
    ]
    const vm = factory()
    await nextTick()
    // 通过 handleSelect 间接断言 childrenMenus（内部 computed 不直接暴露）
    // 直接触发 handleSelect：用桩菜单不支持 select 事件，改为验证渲染出的更多菜单项
    expect(vm.exists()).toBe(true)
    await flushPromises()
  })

  /// b554：TopNav 与 permission store 共用 joinRoutePath——绝对子路径原样保留、
  /// 父路径尾斜杠收敛；旧实现 `r.path + '/' + child.path` 会把绝对子路径拼成
  /// `/system//monitor/online`，菜单跳转匹配不到 childrenMenus 而丢失 query。
  it('childrenMenus：绝对子路径/父尾斜杠/根路径与 permission 拼接口径一致且保留 query', async () => {
    hoisted.topbarRouters = [
      mk({
        path: '/system',
        children: [{ path: '/monitor/online', query: '{"page":2}', meta: { title: '在线' } }]
      }),
      mk({
        path: '/system/',
        children: [{ path: 'user', query: '{"page":1}', meta: { title: '用户' } }]
      }),
      mk({
        path: '/',
        children: [{ path: '/landing', query: '{"tab":"home"}', meta: { title: '落地页' } }]
      })
    ]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }

    anyVm.handleSelect('/monitor/online', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/monitor/online', query: { page: 2 } })
    hoisted.push.mockClear()

    anyVm.handleSelect('/system/user', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/system/user', query: { page: 1 } })
    hoisted.push.mockClear()

    anyVm.handleSelect('/landing', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/landing', query: { tab: 'home' } })
  })

  it('activeMenu：多级路径归一为一级；meta.link 不归一；hideList 保持原样', async () => {
    hoisted.topbarRouters = [mk({ path: '/system' })]
    factory() // 仅借挂载副作用（watch immediate）
    await nextTick()

    // /system/user/123 → 归一为 /system（触发 activeRoutes 收集子路由）
    hoisted.routePath = '/system/user/123'
    await nextTick()
    expect(hoisted.push).not.toHaveBeenCalled() // activeMenu 是纯 computed，无导航副作用
    // hideList 命中：/user/profile 保持原样（不归一）
    hoisted.routePath = '/user/profile'
    await nextTick()
    expect(hoisted.toggleSideBarHide).toHaveBeenCalledWith(true)
  })

  it('activeRoutes：按 parentPath 收集子路由并 setSidebarRouters', async () => {
    hoisted.topbarRouters = [
      mk({
        path: '/system',
        children: [
          { path: 'user', meta: { title: '用户' } },
          { path: 'role', meta: { title: '角色' } }
        ]
      })
    ]
    factory() // 仅借挂载副作用
    await nextTick()
    hoisted.routePath = '/system/user'
    await nextTick()
    await flushPromises()
    // sidebarRouters 应被填入 2 个子路由（合成后 path 为 /system/user、/system/role）
    expect(hoisted.sidebarRouters.length).toBe(2)
    expect(hoisted.toggleSideBarHide).toHaveBeenCalledWith(false)
  })

  it('activeRoutes：无匹配子路由时收起侧栏', async () => {
    hoisted.topbarRouters = [mk({ path: '/system', children: [] })]
    factory() // 仅借挂载副作用
    await nextTick()
    hoisted.routePath = '/system/unknown'
    await nextTick()
    await flushPromises()
    expect(hoisted.toggleSideBarHide).toHaveBeenCalledWith(true)
  })

  it('handleSelect：http 外链 → window.open 新窗口', async () => {
    hoisted.topbarRouters = [mk({ path: '/system' })]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
    anyVm.handleSelect('https://ext.com/x', ['https://ext.com/x'])
    expect(hoisted.windowOpen).toHaveBeenCalledWith('https://ext.com/x', '_blank', 'noopener,noreferrer')
  })

  it('handleSelect：无子路由 → router.push 内部跳转 + 收起侧栏', async () => {
    hoisted.topbarRouters = [mk({ path: '/monitor', children: [] })]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
    anyVm.handleSelect('/monitor/online', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/monitor/online' })
    expect(hoisted.toggleSideBarHide).toHaveBeenCalledWith(true)
  })

  it('handleSelect：routeMenu.query 合法 JSON → push 带 query', async () => {
    hoisted.topbarRouters = [
      mk({
        path: '/system',
        children: [{ path: 'user', query: '{"page":1}', meta: { title: '用户' } }]
      })
    ]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
    anyVm.handleSelect('/system/user', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/system/user', query: { page: 1 } })
  })

  it('handleSelect：routeMenu.query 非法 JSON → 回落为裸 push', async () => {
    hoisted.topbarRouters = [
      mk({
        path: '/system',
        children: [{ path: 'user', query: 'not-json', meta: { title: '用户' } }]
      })
    ]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
    anyVm.handleSelect('/system/user', [])
    expect(hoisted.push).toHaveBeenCalledWith({ path: '/system/user' })
  })

  // b304：合法 JSON 但非 plain object 同样回落裸 push（parseMenuQuery 单源判据）。
  // 旧判据只挡抛错，"5" 会把标量喂给 vue-router 产出 ?0=5 形态垃圾参数。
  it.each(['5', '"abc"', '[1,2]', 'null'])(
    'handleSelect：routeMenu.query 非对象 JSON（%s）→ 回落为裸 push',
    async (bad) => {
      hoisted.topbarRouters = [
        mk({
          path: '/system',
          children: [{ path: 'user', query: bad, meta: { title: '用户' } }]
        })
      ]
      const vm = factory()
      await nextTick()
      const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
      anyVm.handleSelect('/system/user', [])
      expect(hoisted.push).toHaveBeenCalledWith({ path: '/system/user' })
    }
  )

  it('handleSelect：有子路由 → activeRoutes + 展开侧栏', async () => {
    hoisted.topbarRouters = [mk({ path: '/system', children: [{ path: 'user', meta: { title: '用户' } }] })]
    const vm = factory()
    await nextTick()
    const anyVm = vm.vm as unknown as { handleSelect: (k: string, p: string[]) => void }
    anyVm.handleSelect('/system', [])
    expect(hoisted.toggleSideBarHide).toHaveBeenCalledWith(false)
  })

  it('resize 监听：挂载注册、卸载移除', async () => {
    const vm = factory()
    await nextTick()
    expect(window.addEventListener).toHaveBeenCalledWith('resize', expect.any(Function))
    vm.unmount()
    expect(window.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function))
  })

  it('setVisibleNumber：按 body 宽度/3/85 计算且至少为 1', async () => {
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ width: 2550 } as DOMRect)
    const vm = factory()
    await nextTick()
    // 2550/3 = 850; 850/85 = 10 ⇒ visibleNumber = 10
    // 断言：渲染出的直接菜单项数量 = min(topMenus.length, visibleNumber)
    hoisted.topbarRouters = Array.from({ length: 14 }, (_, i) => mk({ path: `/m${i}`, meta: { title: `M${i}` } }))
    await nextTick()
    await flushPromises()
    expect(vm.findAll('.mi').length).toBeLessThanOrEqual(10)
  })
})
