/**
 * components/HeaderSearch 覆盖测试（批六十七覆盖率工程）。
 *
 * 覆盖真实行为：generateRoutes 递归生成（含 title 数组层级累积、hidden/http 过滤、path 规范化）/
 * querySearch 合并策略（path 子串匹配 + Fuse 模糊匹配去重）/ 空查询回落全量池 /
 * 数据级搜索防抖（250ms）+ 最小关键词长度守卫 + 过期响应丢弃 / searchData 三级接口
 * 聚合与 allSettled 隔离（单接口失败不影响其他组）/ 行字段兜底（?? ''）/ 键盘导航
 * （↑↓ 循环钳制、Enter 选中）/ highlightText XSS 转义与关键字高亮 /
 * activeStyle 命中态样式 / locale 与 routes 变化重建索引。
 *
 * 仅 mock 重依赖（Fuse / store / i18n / router / 三个 api 模块）——组件自身逻辑全真实执行。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const hoisted = vi.hoisted(() => ({
  // 由 mock 工厂注入的"写 defaultRoutes"setter（内部持有**真 Vue ref**，computed 才有响应性）
  setDefaultRoutes: null as ((v: unknown[]) => void) | null,
  theme: 'light',
  locale: 'zh-CN',
  push: vi.fn(),
  // 数据级搜索三个接口
  listUser: vi.fn((_args?: { userName?: string }) => Promise.resolve({ rows: [] as unknown[] })),
  listRole: vi.fn(() => Promise.resolve({ rows: [] as unknown[] })),
  listType: vi.fn(() => Promise.resolve({ rows: [] as unknown[] })),
  fuseSearch: [] as unknown[]
}))

vi.mock('fuse.js', () => ({
  default: class {
    constructor(public list: unknown[]) {}
    search(q: string) {
      // 简化：返回与标题任一匹配的项（真实模糊匹配由库负责）
      const k = q.toLowerCase()
      return this.list
        .filter((it: unknown) => {
          const title = (it as { title?: unknown }).title
          return Array.isArray(title) && title.some((t) => String(t).toLowerCase().includes(k))
        })
        .slice(0, hoisted.fuseSearch.length || undefined)
        .map((item: unknown) => ({ item }))
    }
  }
}))

vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    get theme() {
      return hoisted.theme
    }
  })
}))

// defaultRoutes 必须是**真 Vue ref**：否则组件里 `computed(() => store.defaultRoutes)`
// 不会因测试改写而重算（plain object 不触发依赖收集）。
vi.mock('@/store/modules/permission', async () => {
  const { ref } = await import('vue')
  const routesRef = ref<unknown[]>([])
  hoisted.setDefaultRoutes = (v: unknown[]) => {
    routesRef.value = v
  }
  return {
    default: () => ({
      get defaultRoutes() {
        return routesRef.value
      }
    })
  }
})

// ⚠ 原先这里 mock 的是 `@/router`，而组件用的是 **auto-import 的 `useRouter`**
// （实测 `auto-imports.d.ts:80`：`const useRouter: typeof import('vue-router').useRouter`）
// ⇒ 那条 mock **从未生效**，文件里所有 `hoisted.push` 断言都跑在一条不存在的通道上
// （b89 项 17 取证时撞见：新增"内部路径必须走 router.push"这条正控，立刻发现 push 一个都没收到）。
// 改 mock 'vue-router' 之后，负控（不得出网）与正控（必须出 router.push）两侧才第一次真的受约束。
vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return { ...actual, useRouter: () => ({ push: hoisted.push }) }
})

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    // HeaderSearch 的 locale computed 依赖 i18n.global.locale.value ⇒ 保持可控
    useI18n: () => ({ t: (k: string) => k })
  }
})

vi.mock('@/api/system/user', () => ({
  listUser: (...a: unknown[]) => hoisted.listUser(...(a as [])),
  default: { listUser: (...a: unknown[]) => hoisted.listUser(...(a as [])) }
}))
vi.mock('@/api/system/role', () => ({
  listRole: (...a: unknown[]) => hoisted.listRole(...(a as [])),
  default: { listRole: (...a: unknown[]) => hoisted.listRole(...(a as [])) }
}))
// HeaderSearch 实际导入路径（实测：dict 走 /type 子模块）
vi.mock('@/api/system/dict/type', () => ({
  listType: (...a: unknown[]) => hoisted.listType(...(a as [])),
  default: { listType: (...a: unknown[]) => hoisted.listType(...(a as [])) }
}))

import HeaderSearch from './index.vue'

// b670：本文件多条用例在真实定时器下调用 querySearch，会排入 250ms 数据搜索定时器；
// 此前工厂只 mount 不 unmount，旧实例定时器跨用例触发（如把 '/system' 打进后续用例的
// listUser 断言）。统一记录 wrapper 并在 afterEach 最前面 unmount，触发组件
// onBeforeUnmount → cancelPendingDataSearch，保证定时器不会泄漏到别的用例。
const mountedWrappers: Array<{ unmount: () => void }> = []

function factory() {
  const wrapper = mount(HeaderSearch, {
    global: {
      stubs: {
        'el-dialog': { name: 'ElDialogStub', template: '<div class="dlg"><slot /></div>' },
        'el-select': { name: 'ElSelectStub', template: '<div><slot /></div>' },
        // el-input 桩：转发 v-model 与 input 事件（模板 @input="querySearch" 依赖它）
        'el-input': {
          name: 'ElInputStub',
          props: ['modelValue'],
          emits: ['update:modelValue', 'input'],
          methods: { focus() {}, blur() {} },
          template:
            '<input class="inp" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value); $emit(\'input\', $event.target.value)" />'
        },
        'el-option': { name: 'ElOptionStub', props: ['value', 'label'], template: '<div><slot /></div>' },
        transition: false,
        'transition-group': { template: '<div><slot /></div>' }
      }
    }
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

/** 通过 el-input 的 v-model emit 写 search（真实交互路径，而非直接改内部 ref） */
function setSearch(vm: ReturnType<typeof factory>, val: string): void {
  vm.findComponent({ name: 'ElInputStub' }).vm.$emit('update:modelValue', val)
}

/** generateRoutes 的输出项（与组件内 SearchItem 对齐，仅取测试关注的字段） */
interface GeneratedItem {
  path: string
  title: string[]
  icon: string
  query?: string
}

function api(vm: ReturnType<typeof factory>) {
  return vm.vm as unknown as {
    generateRoutes: (routes: unknown[], basePath?: string, prefixTitle?: string[]) => GeneratedItem[]
    querySearch: (q: string) => void
    close: () => void
    searchData: (k: string) => Promise<GeneratedItem[]>
    highlightText: (t: string) => string
    activeStyle: (i: number) => Record<string, string>
    navigateResult: (d: 'up' | 'down') => void
    selectActiveResult: () => void
    change: (val: { path: string; query?: string }) => void
    searchPool: GeneratedItem[]
    options: GeneratedItem[]
    activeIndex: number
    search: string
    activeId?: string
    listboxId: string
    optionId: (i: number) => string
  }
}

const R = (over: Record<string, unknown> = {}) => ({
  path: '/system',
  meta: { title: '系统', icon: 'system' },
  ...over
})

describe('components/HeaderSearch', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    hoisted.setDefaultRoutes?.([])
    hoisted.theme = 'light'
    hoisted.fuseSearch = []
    hoisted.push.mockClear()
    hoisted.listUser.mockReset()
    hoisted.listRole.mockReset()
    hoisted.listType.mockReset()
    hoisted.listUser.mockImplementation(() => Promise.resolve({ rows: [] }))
    hoisted.listRole.mockImplementation(() => Promise.resolve({ rows: [] }))
    hoisted.listType.mockImplementation(() => Promise.resolve({ rows: [] }))
  })

  afterEach(() => {
    // b670：先卸载并触发 onBeforeUnmount → cancelPendingDataSearch，再清定时器。
    // 真实定时器不受 vi.clearAllTimers() 管理，且旧实例会把回调打进下一条用例的 mock。
    for (const wrapper of mountedWrappers.splice(0)) wrapper.unmount()
    // 清理本用例残留的假定时器：否则未触发的防抖在下一用例推进时间时触发，
    // 会把上一用例的查询词打进下一用例（全量并行时实测串台）。
    vi.clearAllTimers()
    vi.useRealTimers()
    // 每条用例里的 `vi.spyOn(window, 'open')` 由这里统一收尾：断言失败时用例尾句
    // `mockRestore()` **跑不到**，下一个 `vi.spyOn` 会拿回**同一枚带着历史调用的 spy**
    // ⇒ 一条真失败级联成三条红，"红在哪条"就丢了（变异证伪实测：把 `-1` 兜底摘掉，
    // 本该只红 `//host` 那一条，实际三条同红——后两条是级联，不是它们自己的判据坏了）。
    vi.restoreAllMocks()
  })

  it('generateRoutes：hidden 被过滤；http 外链保留原始路径（可跳转）', async () => {
    const vm = factory()
    await nextTick()
    const out: GeneratedItem[] = api(vm).generateRoutes([
      R({ path: '/system' }),
      R({ path: '/hidden', hidden: true }),
      R({ path: 'https://ext.com', meta: { title: '外链' } })
    ])
    const paths = out.map((o) => o.path)
    expect(paths).toContain('/system')
    // http 外链不进 getNormalPath 拼接，保留原始绝对路径
    expect(paths).toContain('https://ext.com')
    // hidden 被 continue 跳过
    expect(paths).not.toContain('/hidden')
    expect(out.length).toBe(2)
  })

  it('generateRoutes：path 规范化 + title 数组按层级累积', async () => {
    const vm = factory()
    await nextTick()
    const out: GeneratedItem[] = api(vm).generateRoutes([
      R({
        path: '/system',
        children: [
          { path: '/user', meta: { title: '用户' } },
          { path: 'role', meta: { title: '角色' } }
        ]
      })
    ])
    // 子路径与 basePath 拼接（getNormalPath），不论是否带前导斜杠
    const paths = out.map((o) => o.path)
    expect(paths).toContain('/system')
    expect(paths).toContain('/system/user')
    expect(paths).toContain('/system/role')
    // 层级累积：子项 title 前缀为父级 ['系统']
    const userItem = out.find((o) => o.path === '/system/user')
    expect(userItem).toBeDefined()
    expect(userItem?.title).toEqual(['系统', '用户'])
  })

  it('generateRoutes：叶子无 children 时不再递归', async () => {
    const vm = factory()
    await nextTick()
    const out: GeneratedItem[] = api(vm).generateRoutes([
      R({ path: '/a', children: [{ path: '/b', meta: { title: 'B' } }] })
    ])
    expect(out.length).toBe(2)
    expect(out[0].path).toBe('/a')
    expect(out[1].path).toBe('/a/b')
  })

  it('generateRoutes：redirect=noRedirect 的项不进结果', async () => {
    const vm = factory()
    await nextTick()
    const out: GeneratedItem[] = api(vm).generateRoutes([
      R({ path: '/root', redirect: 'noRedirect' }),
      R({ path: '/keep' })
    ])
    const paths = out.map((o) => o.path)
    expect(paths).not.toContain('/root')
    expect(paths).toContain('/keep')
  })

  it('generateRoutes：r.query 透传到结果项', async () => {
    const vm = factory()
    await nextTick()
    const out: GeneratedItem[] = api(vm).generateRoutes([R({ path: '/q', query: '{"a":1}' })])
    expect(out[0].query).toBe('{"a":1}')
  })

  it('querySearch：空查询回落为全量搜索池', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/system' }), R({ path: '/monitor', meta: { title: '监控' } })])
    const vm = factory()
    await nextTick()
    await flushPromises()
    api(vm).querySearch('')
    await nextTick()
    expect(api(vm).options.length).toBeGreaterThanOrEqual(2)
    expect(api(vm).activeIndex).toBe(-1)
  })

  it('querySearch：path 子串命中 + Fuse 模糊去重合并', async () => {
    hoisted.setDefaultRoutes?.([
      R({ path: '/system', children: [{ path: '/user', meta: { title: '用户管理' } }] }),
      R({ path: '/monitor', meta: { title: '监控中心' } })
    ])
    const vm = factory()
    await nextTick()
    await flushPromises()
    api(vm).querySearch('/system')
    await nextTick()
    const paths = api(vm).options.map((o) => o.path)
    expect(paths).toContain('/system')
    // Fuse 命中 "用户管理"（标题含 system 的匹配不命中，但 path 命中 /system 已并入）
    expect(paths.filter((p: string) => p === '/system').length).toBe(1)
  })

  it('querySearch：短于 DATA_SEARCH_MIN_LEN 不打数据接口', async () => {
    vi.useFakeTimers()
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).querySearch('a')
    vi.advanceTimersByTime(400)
    await nextTick()
    expect(hoisted.listUser).not.toHaveBeenCalled()
    expect(hoisted.listRole).not.toHaveBeenCalled()
    expect(hoisted.listType).not.toHaveBeenCalled()
  })

  it('querySearch：≥2 字符停手 250ms 后触发数据搜索', async () => {
    vi.useFakeTimers()
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).querySearch('adm')
    vi.advanceTimersByTime(249)
    expect(hoisted.listUser).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2)
    await vi.waitFor(() => {
      expect(hoisted.listUser).toHaveBeenCalledTimes(1)
      expect(hoisted.listRole).toHaveBeenCalledTimes(1)
      expect(hoisted.listType).toHaveBeenCalledTimes(1)
    })
  })

  it('searchData：三组结果按 user/role/dict 分组并带 query 筛选条件', async () => {
    hoisted.listUser.mockImplementation(() =>
      Promise.resolve({ rows: [{ userName: 'admin', nickName: '管理员', phonenumber: '138' }] })
    )
    hoisted.listRole.mockImplementation(() => Promise.resolve({ rows: [{ roleName: '超管', roleKey: 'admin' }] }))
    hoisted.listType.mockImplementation(() =>
      Promise.resolve({ rows: [{ dictName: '性别', dictType: 'sys_user_sex' }] })
    )
    const vm = factory()
    await nextTick()
    const res = (await api(vm).searchData('a')) as Array<{
      path: string
      group?: string
      subtitle?: string
      query?: string
      title: string[]
    }>
    expect(res.length).toBe(3)
    const byPath = Object.fromEntries(res.map((r) => [r.group, r]))
    expect(byPath.user.path).toBe('/system/user')
    expect(byPath.user.subtitle).toBe('138')
    expect(byPath.user.query).toBe(JSON.stringify({ userName: 'admin' }))
    expect(byPath.role.path).toBe('/system/role')
    expect(byPath.role.query).toBe(JSON.stringify({ roleName: '超管' }))
    expect(byPath.dict.path).toBe('/system/dict')
    expect(byPath.dict.query).toBe(JSON.stringify({ dictName: '性别' }))
  })

  // b191 P2-1 证伪：数据项 path 固定，若 :key 仍绑 path 则同组多条必然撞键
  // （Vue "Duplicate keys detected" + TransitionGroup DOM 复用错乱 ⇒ 点击行带错 query）。
  // 修正后每条数据项带 group:index 唯一 key；菜单项无 key（模板回落 path）。
  it('searchData：同组多条数据项各自带唯一 key，不依赖固定 path（b191 撞键证伪）', async () => {
    hoisted.listUser.mockImplementation(() =>
      Promise.resolve({
        rows: [
          { userName: 'u1', nickName: '用户一' },
          { userName: 'u2', nickName: '用户二' },
          { userName: 'u3', nickName: '用户三' }
        ]
      })
    )
    hoisted.listRole.mockImplementation(() =>
      Promise.resolve({
        rows: [
          { roleName: 'r1', roleKey: 'rk1' },
          { roleName: 'r2', roleKey: 'rk2' }
        ]
      })
    )
    const vm = factory()
    await nextTick()
    const res = (await api(vm).searchData('u')) as Array<{
      path: string
      key?: string
      group?: string
    }>
    // 五条数据项的 path 仅两种（撞键根因），但 key 必须五条各不相同
    expect(res.length).toBe(5)
    const keys = res.map((r) => r.key)
    expect(keys.every((k) => typeof k === 'string' && k.length > 0)).toBe(true)
    expect(new Set(keys).size).toBe(5)
    expect(keys).toContain('user:0')
    expect(keys).toContain('user:2')
    expect(keys).toContain('role:1')
    // 菜单项（searchPool）不应带 key —— 模板对它们回落到 path
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    await nextTick()
    await flushPromises()
    const menuItem = api(vm).searchPool[0] as { key?: string }
    expect(menuItem.key).toBeUndefined()
  })

  it('searchData：单组接口失败不影响其他组（allSettled 隔离）', async () => {
    hoisted.listUser.mockImplementation(() => Promise.reject(new Error('boom')))
    hoisted.listRole.mockImplementation(() => Promise.resolve({ rows: [{ roleName: 'R', roleKey: 'r' }] }))
    const vm = factory()
    await nextTick()
    const res = (await api(vm).searchData('a')) as Array<{ group?: string }>
    expect(res.length).toBe(1)
    expect(res[0].group).toBe('role')
  })

  it('searchData：rows 为 null/字段缺失时 ??? 兜底不抛', async () => {
    // 喂畸形响应（rows=null / 缺 rows / 字段为 null）——刻意用 never 绕过 mock 的强类型，
    // 以验证组件运行时的 ?? '' 兜底
    const malformed = (v: unknown) => (() => Promise.resolve(v)) as never
    hoisted.listUser.mockImplementation(malformed({ rows: [{ userName: null, nickName: null }] }))
    hoisted.listRole.mockImplementation(malformed({ rows: null }))
    hoisted.listType.mockImplementation(malformed({}))
    const vm = factory()
    await nextTick()
    const res = (await api(vm).searchData('a')) as Array<{ title: string[] }>
    expect(res.length).toBe(1)
    expect(res[0].title[0]).toBe('')
  })

  it('键盘导航：↓/↑ 循环钳制', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' }), R({ path: '/b' }), R({ path: '/c' })])
    const vm = factory()
    await nextTick()
    await flushPromises()
    api(vm).querySearch('')
    await nextTick()
    const opts = api(vm).options.length
    expect(opts).toBeGreaterThanOrEqual(3)
    api(vm).navigateResult('down')
    expect(api(vm).activeIndex).toBe(0)
    api(vm).navigateResult('down')
    expect(api(vm).activeIndex).toBe(1)
    api(vm).navigateResult('down')
    expect(api(vm).activeIndex).toBe(2)
    api(vm).navigateResult('down')
    expect(api(vm).activeIndex).toBe(0) // 循环回卷
    api(vm).navigateResult('up')
    expect(api(vm).activeIndex).toBe(2) // 反向循环
  })

  it('selectActiveResult：activeIndex<0 或空结果时不动作', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' })])
    const vm = factory()
    await nextTick()
    await flushPromises()
    api(vm).querySearch('')
    await nextTick()
    expect(() => api(vm).selectActiveResult()).not.toThrow()
    expect(hoisted.push).not.toHaveBeenCalled()
  })

  it('highlightText：XSS 转义 + 关键字高亮', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' })])
    const vm = factory()
    await nextTick()
    setSearch(vm, 'use')
    await nextTick()
    const html = api(vm).highlightText('user 管理 <img src=x onerror=alert(1)>')
    expect(html).toContain('<span class="highlight">')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
  })

  it('highlightText：空文本返回空串；无关键词时仅转义', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' })])
    const vm = factory()
    await nextTick()
    setSearch(vm, '')
    await nextTick()
    expect(api(vm).highlightText('')).toBe('')
    expect(api(vm).highlightText('<b>')).toBe('&lt;b&gt;')
  })

  it('highlightText：关键词命中 HTML 实体名时不得拆坏实体（b545）', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' })])
    const vm = factory()
    await nextTick()
    setSearch(vm, 'amp')
    await nextTick()
    const html = api(vm).highlightText('amp & more')
    expect(html).toBe('<span class="highlight">amp</span> &amp; more')
    expect(html).not.toContain('&<span')
  })

  it('activeStyle：命中索引返回主题背景色，否则空对象', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' })])
    hoisted.theme = '#409EFF'
    const vm = factory()
    await nextTick()
    api(vm).navigateResult('down')
    expect(api(vm).activeIndex).toBe(0) // options 空 ⇒ -1 >= -1 成立 ⇒ 0
    expect(api(vm).activeStyle(0)).toEqual({
      'background-color': '#409EFF',
      color: 'var(--el-color-white)'
    })
    expect(api(vm).activeStyle(1)).toEqual({})
  })

  it('onMounted 由 routes 生成 searchPool；routes 变化时重建', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    await flushPromises()
    expect(api(vm).searchPool.length).toBeGreaterThanOrEqual(1)
    const before = api(vm).searchPool.length
    expect(before).toBeGreaterThanOrEqual(1)
    // 追加一条路由 ⇒ watch(routes) 应重建 searchPool（真 Vue ref 驱动 computed）
    hoisted.setDefaultRoutes?.([R({ path: '/system' }), R({ path: '/monitor', meta: { title: '监控' } })])
    await nextTick()
    await flushPromises()
    expect(api(vm).searchPool.length).toBeGreaterThan(before)
  })

  it('短词（<最小长度）不走数据搜索，仅菜单匹配', async () => {
    vi.useFakeTimers()
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).querySearch('s')
    vi.advanceTimersByTime(1000)
    await Promise.resolve()
    expect(hoisted.listUser).not.toHaveBeenCalled()
    expect(api(vm).options.length).toBeGreaterThanOrEqual(1)
  })

  // b617：关闭面板时必须撤销未触发防抖并作废在飞数据搜索——旧实现只在 onBeforeUnmount
  // 清理，close() 后 timer 仍发请求、在飞响应仍向隐藏面板的 options 追加旧查询结果，
  // 快速重开或删词时污染结果列表。
  it('b617：close 取消未触发防抖，关闭后在飞旧响应不得回填 options', async () => {
    vi.useFakeTimers()
    hoisted.listRole.mockImplementation(() => Promise.resolve({ rows: [] }))
    hoisted.listType.mockImplementation(() => Promise.resolve({ rows: [] }))
    let resolveUser!: (v: { rows: unknown[] }) => void
    hoisted.listUser.mockImplementation(
      () =>
        new Promise<{ rows: unknown[] }>((resolve) => {
          resolveUser = resolve
        })
    )
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    // 1) 防抖窗口内关闭 ⇒ 到点不得发请求
    api(vm).querySearch('adm')
    api(vm).close()
    await vi.advanceTimersByTimeAsync(400)
    expect(hoisted.listUser).not.toHaveBeenCalled()
    // 2) 请求已在飞时关闭 ⇒ 回包必须被票据丢弃，不得向已重置的 options 追加旧结果
    api(vm).querySearch('adm')
    await vi.advanceTimersByTimeAsync(260)
    expect(hoisted.listUser).toHaveBeenCalledTimes(1)
    api(vm).close()
    resolveUser({ rows: [{ userName: 'stale', nickName: '旧结果' }] })
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    const leftovers = (api(vm).options as Array<{ group?: string }>).filter((o) => o.group === 'user')
    expect(leftovers.length).toBe(0)
  })

  // b191 P2-2 证伪："在途旧请求 → 清空 → 重输相同词 → 旧请求返回"时，文本相等判废
  // （search.value === query）必然失效，同批结果被追加两次。票据机制下旧票据已被 invalidate，
  // 旧结果丢弃，只落地一次。变异证伪：把 isCurrent 换回文本相等，本测试会因重复追加变红。
  it('querySearch：删空后重输相同词，旧在途响应不得重复追加（b191 票据证伪）', async () => {
    vi.useFakeTimers()
    // listRole/listType 立即返回空，只有 listUser 用可控 deferred 卡住 searchData 的完成时机
    hoisted.listRole.mockImplementation(() => Promise.resolve({ rows: [] }))
    hoisted.listType.mockImplementation(() => Promise.resolve({ rows: [] }))
    type UserRows = { rows: unknown[] }
    // b447：`pending` 从「位置数组」改成「按 query 分组」。
    //
    // 原实现用 `pending[0]` / `pending[1]` 按**调用次序**取在途请求。全量并行下
    // 假定时器与微任务交错，`listUser` 的实际调用次序 may 与"第几次 querySearch"
    // 不对应（偶发 3 次调用、或首次回调晚于断言），于是一条**结果面**断言
    // （`freshHits.length === 1`）会拿到 `+0` 而红 —— 但推进结束后它无法自证
    // 「红的到底是产品丢了结果，还是用例取错了 promise」。
    //
    // 改为按关键字分组：`listUser` 的入参 `userName` 就是 query，正是"哪一次搜索"
    // 的语义键（与 b446 的教训同源：**别拿分配次序当语义键**）。这样无论调度怎么交错，
    // 拿到的一定是"那次 querySearch 真正发出的请求"。
    const pending = new Map<string, Array<{ resolve: (v: UserRows) => void }>>()
    const pendOf = (q: string) => pending.get(q) ?? []
    hoisted.listUser.mockImplementation((args?: { userName?: string }) => {
      const q = String(args?.userName ?? '')
      return new Promise<UserRows>((resolve) => {
        const list = pending.get(q) ?? []
        list.push({ resolve })
        pending.set(q, list)
      })
    })
    hoisted.setDefaultRoutes?.([])
    const vm = factory()
    await nextTick()
    await flushPromises()

    // 第一次输入 "ab" → 触发 searchData（第 1 个在途请求）
    // 用 setSearch 同步 search.value，模拟真实输入（文本判废路径据此判断，必须与实际一致）
    setSearch(vm, 'ab')
    api(vm).querySearch('ab')
    // b304 → b434 → b435：这条断言连续三轮在**全量并行**下偶发 `pending=2`
    // （单文件 34 用例连跑 8 轮 0 复现；b434 换成 `advanceTimersByTimeAsync` 后仍是）。
    // 结论：**在途请求数**是"是否重复发请求"的**调度代理指标**，它依赖定时器回调与微任务
    // 交错的时刻，而不是产品契约本身。所以这里只钉"防抖确实触发了一次"（≥1），
    // 精确性交给下面**结果面**的断言（旧票据结果 0 条、新票据结果恰好 1 条）——
    // 那两条才是"用户会不会看到重复项"的真正判据，且不依赖调度运气。
    await vi.advanceTimersByTimeAsync(260)
    await flushPromises()
    expect(pendOf('ab').length).toBeGreaterThanOrEqual(1)

    // 删空 → 重输 "ab" → 触发第 2 个在途请求；旧票据在两次 querySearch 中已失效
    // 但此时 search.value 回到 "ab"，正是文本判废（search.value === query）失效的场景
    setSearch(vm, '')
    api(vm).querySearch('')
    setSearch(vm, 'ab')
    api(vm).querySearch('ab')
    await vi.advanceTimersByTimeAsync(260)
    await flushPromises()
    expect(pendOf('ab').length).toBeGreaterThanOrEqual(2)

    // 旧请求（该关键字的第一条）先返回：票据已失效，不得落地
    pendOf('ab')[0].resolve({ rows: [{ userName: 'stale' }] })
    await vi.waitFor(() => expect(vm.vm).toBeDefined())
    await flushPromises()
    const optsAfterStale = (api(vm).options as Array<{ query?: string }>).filter(
      (o) => o.query && o.query.includes('stale')
    )
    expect(optsAfterStale.length).toBe(0)

    // 新请求（该关键字的最后一条）返回：票据有效，落地一次
    pendOf('ab')[pendOf('ab').length - 1].resolve({ rows: [{ userName: 'fresh' }] })
    await flushPromises()
    const freshHits = (api(vm).options as Array<{ query?: string }>).filter((o) => o.query && o.query.includes('fresh'))
    expect(freshHits.length).toBe(1)
  })

  // ---- b89 项 17：外链两支的**真实点击通道**（走模板 @click，不直接调内部函数）----
  // 立案：`change` 旧写法无条件 `p.slice(p.indexOf('http'))`，用意是剥掉"http 在串中间"时的
  // 前缀；但 isHttp 认三支，其中协议相对 `//host` 一支里根本没有 "http" ⇒ indexOf 返回 -1
  // ⇒ slice(-1) 取到**最后一个字符**，window.open 打开的是一个单字符串（用户看到"点了没反应/
  // 开了个错页"）。两支各一条：坏的必须被抓，好的不得被顺手改坏。
  it('change：协议相对 //host 整串交给新标签页（含 http 开头主机名，b545 回归）', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    hoisted.setDefaultRoutes?.([R({ path: '//httpbin.org/docs' })])
    const vm = factory()
    await nextTick()
    api(vm).options = [{ path: '//httpbin.org/docs', title: ['外部文档'], icon: 'search' }]
    await nextTick()
    await vm.find('.search-item').trigger('click')
    expect(open).toHaveBeenCalledTimes(1)
    // 旧实现按 p.indexOf('http') 截断，会变成 'httpbin.org/docs'（丢掉 // 被当站内相对路径）
    expect(open.mock.calls[0][0]).toBe('//httpbin.org/docs')
    // rel=noopener 是安全属性，必须与外链同标签存在（b89 前端浏览器面规范第 2 条）
    expect(String(open.mock.calls[0][2])).toContain('noopener')
    open.mockRestore()
  })

  it('change：大写协议 HTTP:// 整串打开（isHttp 大小写不敏感）', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).options = [{ path: 'HTTP://internal.example/x', title: ['大写外链'], icon: 'search' }]
    await nextTick()
    await vm.find('.search-item').trigger('click')
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0][0]).toBe('HTTP://internal.example/x')
    open.mockRestore()
  })

  it('change：站内路径中出现 http 片段仍走内部路由，不得出网（isHttp 锚定对照）', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).options = [{ path: '/proxy/http://internal.example/x', title: ['代理外链'], icon: 'search' }]
    await nextTick()
    await vm.find('.search-item').trigger('click')
    expect(open).not.toHaveBeenCalled()
    expect(hoisted.push).toHaveBeenCalledWith('/proxy/http://internal.example/x')
    open.mockRestore()
  })

  it('change：内部路径不得出网（走 router.push，不碰 window.open）', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    hoisted.setDefaultRoutes?.([R({ path: '/system' })])
    const vm = factory()
    await nextTick()
    api(vm).options = [{ path: '/system/user', title: ['用户'], icon: 'user' }]
    await nextTick()
    await vm.find('.search-item').trigger('click')
    expect(open).not.toHaveBeenCalled()
    expect(hoisted.push).toHaveBeenCalled()
    open.mockRestore()
  })

  // b304：菜单 query 判据收敛到 utils/menuQuery 单源后，change 的 query 分支
  // 对"合法 JSON 但非 plain object"同样回落裸 push（不再把标量/数组喂给 vue-router）。
  it.each(['5', '[1,2]', 'null'])('change：query 非对象 JSON（%s）→ 裸 push 不带 query', (bad) => {
    hoisted.push.mockClear()
    api(factory()).change({ path: '/system/user', query: bad })
    // 裸 push 分支传的是字符串 path（与组件实现 router.push(p) 一致）
    expect(hoisted.push).toHaveBeenCalledWith('/system/user')
  })
})

/**
 * b191 P2-1 静态形状锁：模板 :key 必须绑定 item.key（数据项唯一键），不得退回裸 item.path。
 * 上面那条行为测试只验数据项带 key 字段——若有人把模板改回 :key="item.path"，行为测试仍绿，
 * 故此锁直接钉模板。真实树 + 合成正反两面（bad 形状必抓、good 形状不误报）。
 */
describe('HeaderSearch :key 形状锁（b191 撞键回归）', () => {
  // vitest 在 jsdom 环境下 import.meta.url 非 file scheme，用 cwd（=仓库 stepby-vue）拼路径
  const src = readFileSync(resolve(process.cwd(), 'src/components/HeaderSearch/index.vue'), 'utf-8')

  /** 输入模板源码，返回是否残留裸 `item.path` 作 key（缺陷形状） */
  function hasBarePathKey(text: string): boolean {
    return /:key\s*=\s*["']item\.path["']/.test(text)
  }
  /** 是否绑定了回退键 item.key ?? item.path（正确形状） */
  function hasFallbackKey(text: string): boolean {
    return /:key\s*=\s*["']item\.key\s*\?\?\s*item\.path["']/.test(text)
  }

  it('真实树：模板绑定 item.key 回退键，无裸 item.path 键', () => {
    expect(hasFallbackKey(src)).toBe(true)
    expect(hasBarePathKey(src)).toBe(false)
  })

  it('合成反例：退回 :key="item.path" 必须被抓', () => {
    const bad = `<div v-for="i in options" :key="item.path" />`
    expect(hasBarePathKey(bad)).toBe(true)
    expect(hasFallbackKey(bad)).toBe(false)
  })

  it('合成正控：正确回退形状不得误报', () => {
    const good = `<div v-for="i in options" :key="item.key ?? item.path" />`
    expect(hasBarePathKey(good)).toBe(false)
    expect(hasFallbackKey(good)).toBe(true)
  })
})

/**
 * b202 P1 回归锁：HeaderSearch 的 combobox/listbox ARIA 模式。
 * 立项事实：结果项有 role=button+tabindex 可 Tab 访问，但 ↑↓+Enter 这条键盘主路径
 * 只改 activeIndex 与视觉高亮，input 无 role=combobox / aria-activedescendant，
 * 读屏用户按方向键听不到当前高亮项（与 b201 CommandPalette 同族缺口）。
 *
 * 两层锁：① 行为——activeId 随方向键指向存在的 option id，无高亮时为 undefined；
 *        ② 形状——模板 combobox/listbox/option 全套属性必须接线（行为测试之外，
 *           防止有人把模板 role 删掉但保留 computed 导致恒绿）。
 */
describe('HeaderSearch combobox ARIA（b202）', () => {
  it('activeId 随方向键派生指向存在的 option id，无高亮/越界为 undefined', async () => {
    hoisted.setDefaultRoutes?.([R({ path: '/a' }), R({ path: '/b' })])
    const vm = factory()
    await nextTick()
    await flushPromises()
    const a = api(vm)
    a.querySearch('')
    await nextTick()
    expect(a.options.length).toBeGreaterThanOrEqual(2)
    // 初始无高亮 ⇒ 无 aria-activedescendant（不得指向不存在节点）
    expect(a.activeId).toBeUndefined()
    a.navigateResult('down')
    await nextTick()
    expect(a.activeId).toBe(a.optionId(0))
    a.navigateResult('down')
    await nextTick()
    expect(a.activeId).toBe(a.optionId(1))
    // 越界：activeIndex 设为超大值 ⇒ undefined（读屏不得播报不存在的 id）
    a.activeIndex = 999
    await nextTick()
    expect(a.activeId).toBeUndefined()
    // 无结果时即使 activeIndex=0 也不得指向 option
    a.activeIndex = 0
    a.options = []
    await nextTick()
    expect(a.activeId).toBeUndefined()
  })

  const src = readFileSync(resolve(process.cwd(), 'src/components/HeaderSearch/index.vue'), 'utf-8')

  it('模板接线 combobox / listbox / option / aria-activedescendant 全套', () => {
    // input 侧：combobox 属性经 comboboxAttrs 对象透传（el-input props 白名单不含 aria-*）
    expect(src).toContain('v-bind="comboboxAttrs"')
    expect(src).toContain("role: 'combobox'")
    expect(src).toContain("'aria-expanded':")
    expect(src).toContain("'aria-controls': listboxId")
    expect(src).toContain("'aria-autocomplete': 'list'")
    expect(src).toContain("'aria-activedescendant': activeId.value")
    // 结果列表侧
    expect(src).toContain('role="listbox"')
    expect(src).toContain('role="option"')
    expect(src).toContain(':id="optionId(index)"')
    expect(src).toContain(':aria-selected="index === activeIndex"')
  })

  it('合成反例：缺 aria-activedescendant 的形状必须被抓（证伪锁本身有效）', () => {
    const bad = src.replace("'aria-activedescendant': activeId.value", '')
    expect(bad).not.toContain("'aria-activedescendant': activeId.value")
    expect(src).toContain("'aria-activedescendant': activeId.value")
  })
})
