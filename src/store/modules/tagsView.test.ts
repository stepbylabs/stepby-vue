import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as Pinia from 'pinia'
import { errorHub } from '@/utils/errorHub'
import { __resetPersistPromptForTest } from '@/utils/persistResult'

// --- mocks for the store's collaborators ---
const hoisted = vi.hoisted(() => {
  const settings = { tagsViewPersist: true }
  const cacheBacking: { value: unknown } = { value: null }
  const cache = {
    local: {
      // 生产形状（㉓）：`setJSON` 返回布尔、不抛——`true` 才等于"落进去了"
      setJSON: vi.fn((_k: string, v: unknown): boolean => {
        cacheBacking.value = v
        return true
      }),
      getJSON: vi.fn(() => cacheBacking.value),
      // b303：与生产 getJSONArray 同语义——数组原样、非数组（含 null）返回 []
      getJSONArray: vi.fn((): unknown[] =>
        Array.isArray(cacheBacking.value) ? (cacheBacking.value as unknown[]) : []
      ),
      remove: vi.fn(() => {
        cacheBacking.value = null
      }),
      set: vi.fn(),
      get: vi.fn()
    },
    session: {
      setJSON: vi.fn(),
      getJSON: vi.fn(),
      remove: vi.fn(),
      set: vi.fn(),
      get: vi.fn()
    }
  }
  return { settings, cache, cacheBacking }
})

vi.mock('@/store/modules/settings', () => ({
  default: () => hoisted.settings
}))
vi.mock('@/plugins/cache', () => ({
  default: hoisted.cache
}))

import useTagsViewStore, { viewKeepAliveName } from './tagsView'
import type { View } from './tagsView'

/**
 * 夹具形状 = 生产形状（AGENTS ㉓）：真实调用点 `TagsView/index.vue:327` 传的是**实时路由**，
 * 它带着 `matched`（父级 Layout 记录 + 叶子页面记录，叶子的 `components.default` 已被
 * Vue Router 换成解析后的 SFC 对象）。keep-alive 的缓存身份只能从这里读出来，
 * 所以夹具必须造出这一层，而不是把名字直接写在 `view.name` 上——
 * 后者正是 b151 那个 bug 的形状（路由名与组件名共用一个字段）。
 */
function makeView(overrides: Partial<View> & { path: string }): View {
  const name = (overrides as { name?: string }).name
  const matched = [
    { components: { default: { name: 'Layout' } } },
    ...(name ? [{ components: { default: { name } } }] : [])
  ]
  return {
    meta: {},
    matched,
    ...overrides
  } as unknown as View
}

describe('store/modules/tagsView', () => {
  beforeEach(() => {
    hoisted.settings.tagsViewPersist = true
    hoisted.cache.local.setJSON.mockClear().mockImplementation((): boolean => true)
    hoisted.cache.local.getJSON.mockClear()
    hoisted.cache.local.remove.mockClear()
    hoisted.cacheBacking.value = null
    __resetPersistPromptForTest()
    errorHub.clear()
    errorHub.setToastHandler(() => {})
    Pinia.setActivePinia(Pinia.createPinia())
  })

  afterEach(() => {
    errorHub.setToastHandler(null)
    errorHub.clear()
  })

  it('addView pushes a visited view (deduped by path) and caches it', () => {
    const store = useTagsViewStore()
    const v = makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } })
    store.addView(v)
    expect(store.visitedViews).toHaveLength(1)
    expect(store.visitedViews[0].title).toBe('Alpha')
    expect(store.cachedViews).toEqual(['A'])

    // same path -> deduped
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } }))
    expect(store.visitedViews).toHaveLength(1)
  })

  it('addVisitedView uses "no-name" title fallback and persists via cache', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/x', name: 'X', fullPath: '/x' }))
    expect(store.visitedViews[0].title).toBe('no-name')
    expect(hoisted.cache.local.setJSON).toHaveBeenCalledWith('tags-view-visited', expect.any(Array))
  })

  it('same path with different query produces ONE tag and keeps the latest fullPath (b131)', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/q', fullPath: '/q?pageNum=1&pageSize=10', meta: {} }))
    store.addVisitedView(makeView({ path: '/q', fullPath: '/q?pageNum=1&pageSize=10&postCode=a', meta: {} }))
    expect(store.visitedViews).toHaveLength(1)
    // 点标签回到该页最后一次的状态
    expect(store.visitedViews[0].fullPath).toBe('/q?pageNum=1&pageSize=10&postCode=a')
    // 不同 path 才是不同标签
    store.addVisitedView(makeView({ path: '/q2', fullPath: '/q2', meta: {} }))
    expect(store.visitedViews).toHaveLength(2)
  })

  it('circular / non-serialisable query never participates in identity (cannot throw)', () => {
    const store = useTagsViewStore()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => store.addVisitedView(makeView({ path: '/c', query: circular as never, meta: {} }))).not.toThrow()
    expect(store.visitedViews).toHaveLength(1)
    expect(() => store.addVisitedView(makeView({ path: '/c', query: circular as never, meta: {} }))).not.toThrow()
    expect(store.visitedViews).toHaveLength(1)
  })

  it('addCachedView skips unnamed, dedupes and honours noCache', () => {
    const store = useTagsViewStore()
    store.addCachedView(makeView({ path: '/n', fullPath: '/n' })) // no name -> skipped
    expect(store.cachedViews).toEqual([])
    store.addCachedView(makeView({ path: '/y', name: 'Y', fullPath: '/y', meta: { noCache: true } }))
    expect(store.cachedViews).toEqual([])
    store.addCachedView(makeView({ path: '/z', name: 'Z', fullPath: '/z' }))
    store.addCachedView(makeView({ path: '/z2', name: 'Z', fullPath: '/z2' }))
    expect(store.cachedViews).toEqual(['Z'])
  })

  it('addIframeView dedupes by key and sets title fallback', () => {
    const store = useTagsViewStore()
    store.addIframeView(makeView({ path: '/iframe', fullPath: '/iframe', meta: { link: 'http://x' } }))
    expect(store.iframeViews).toHaveLength(1)
    expect(store.iframeViews[0].title).toBe('no-name')
    store.addIframeView(makeView({ path: '/iframe', fullPath: '/iframe', meta: { title: 'I', link: 'http://x' } }))
    expect(store.iframeViews).toHaveLength(1)
  })

  it('addAffixView unshifts to the front and dedupes', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/b', name: 'B', fullPath: '/b' }))
    store.addAffixView(
      makeView({ path: '/home', name: 'Home', fullPath: '/home', meta: { affix: true, title: 'Home' } })
    )
    expect(store.visitedViews[0].path).toBe('/home')
    store.addAffixView(makeView({ path: '/home', fullPath: '/home', meta: {} }))
    expect(store.visitedViews).toHaveLength(2)
  })

  it('delView removes visited + cached and returns copies', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a' }))
    store.addView(makeView({ path: '/b', name: 'B', fullPath: '/b' }))
    const res = store.delView(makeView({ path: '/a', name: 'A', fullPath: '/a' }))
    expect(res.visitedViews.map((v: View) => v.path)).toEqual(['/b'])
    expect(res.cachedViews).toEqual(['B'])
    // returned arrays are copies, mutating them does not affect state
    res.visitedViews.push(makeView({ path: '/ghost' }))
    expect(store.visitedViews).toHaveLength(1)
  })

  it('delVisitedView also drops matching iframe views', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/i', name: 'I', fullPath: '/i', meta: { link: 'l' } }))
    store.addIframeView(makeView({ path: '/i', fullPath: '/i', meta: { link: 'l' } }))
    const remaining = store.delVisitedView(makeView({ path: '/i', fullPath: '/i' }))
    expect(remaining).toHaveLength(0)
    expect(store.iframeViews).toHaveLength(0)
  })

  it('delCachedView keeps cache while another visited view shares the name', () => {
    const store = useTagsViewStore()
    // 两个不同 path 的入口共享同一组件名（多菜单指向同一组件）
    const v1 = makeView({ path: '/c/one', name: 'C', fullPath: '/c/one' })
    const v2 = makeView({ path: '/c/two', name: 'C', fullPath: '/c/two' })
    store.addVisitedView(v1)
    store.addVisitedView(v2)
    store.addCachedView(v1)
    expect(store.cachedViews).toEqual(['C'])
    // delView removes visited first, then cached: sibling still uses the name -> kept
    store.delView(v1)
    expect(store.cachedViews).toEqual(['C'])
    // after the last sibling is gone, the cache entry is dropped
    store.delView(v2)
    expect(store.cachedViews).toEqual([])
  })

  it('delIframeView filters by key', () => {
    const store = useTagsViewStore()
    store.addIframeView(makeView({ path: '/f1', fullPath: '/f1', meta: { link: 'a' } }))
    store.addIframeView(makeView({ path: '/f2', fullPath: '/f2', meta: { link: 'b' } }))
    const res = store.delIframeView(makeView({ path: '/f1', fullPath: '/f1' }))
    expect(res.map((v: View) => v.path)).toEqual(['/f2'])
  })

  it('delOthersViews keeps current view and affix tags, prunes caches', () => {
    const store = useTagsViewStore()
    const home = makeView({ path: '/home', name: 'Home', fullPath: '/home', meta: { affix: true } })
    const cur = makeView({ path: '/cur', name: 'Cur', fullPath: '/cur' })
    store.addView(home)
    store.addView(cur)
    store.addView(makeView({ path: '/gone', name: 'Gone', fullPath: '/gone' }))
    const res = store.delOthersViews(cur)
    expect(res.visitedViews.map((v: View) => v.path).sort()).toEqual(['/cur', '/home'])
    expect(res.cachedViews.sort()).toEqual(['Cur', 'Home'])
  })

  it('delAllViews keeps only affix tags and clears cache entry', () => {
    const store = useTagsViewStore()
    const home = makeView({ path: '/home', name: 'Home', fullPath: '/home', meta: { affix: true } })
    store.addView(home)
    store.addView(makeView({ path: '/tmp', name: 'Tmp', fullPath: '/tmp' }))
    store.addIframeView(makeView({ path: '/web', fullPath: '/web', meta: { link: 'l' } }))
    const res = store.delAllViews()
    expect(res.visitedViews.map((v: View) => v.path)).toEqual(['/home'])
    expect(res.cachedViews).toEqual(['Home'])
    expect(store.iframeViews).toEqual([])
    expect(hoisted.cache.local.remove).toHaveBeenCalledWith('tags-view-visited')
  })

  it('updateVisitedView merges new fields into the matching view and persists it', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/u', name: 'U', fullPath: '/u?pageNum=1', meta: { title: 'Old' } }))
    store.addIframeView(makeView({ path: '/u', fullPath: '/u', meta: { title: 'Old', link: 'http://x' } }))
    hoisted.cache.local.setJSON.mockClear()
    store.updateVisitedView(
      makeView({ path: '/u', name: 'U', fullPath: '/u?pageNum=2&keyword=a', meta: { title: 'New' } })
    )
    expect(store.visitedViews[0].meta.title).toBe('New')
    expect(store.visitedViews[0].fullPath).toBe('/u?pageNum=2&keyword=a')
    expect(store.iframeViews[0].meta.title).toBe('New')
    expect(hoisted.cache.local.setJSON).toHaveBeenCalledWith(
      'tags-view-visited',
      expect.arrayContaining([
        expect.objectContaining({
          path: '/u',
          fullPath: '/u?pageNum=2&keyword=a',
          meta: expect.objectContaining({ title: 'New' })
        })
      ])
    )
    // non-matching key -> no change, no throw
    store.updateVisitedView(makeView({ path: '/other', fullPath: '/other' }))
    expect(store.visitedViews).toHaveLength(1)
  })

  it('delRightTags removes right-side views, keeps affix, prunes cache/iframe', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a' }))
    const anchor = makeView({ path: '/b', name: 'B', fullPath: '/b' })
    store.addView(anchor)
    store.addView(makeView({ path: '/c', name: 'C', fullPath: '/c', meta: { link: 'l' } }))
    store.addView(makeView({ path: '/lock', name: 'Lock', fullPath: '/lock', meta: { affix: true } }))
    store.addIframeView(makeView({ path: '/c', fullPath: '/c', meta: { link: 'l' } }))
    const res = store.delRightTags(anchor)
    expect(res.map((v: View) => v.path)).toEqual(['/a', '/b', '/lock'])
    expect(store.cachedViews).toContain('A')
    expect(store.cachedViews).not.toContain('C')
    expect(store.iframeViews).toHaveLength(0)
  })

  it('delLeftTags removes left-side views but keeps affix and current', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/lock', name: 'Lock', fullPath: '/lock', meta: { affix: true } }))
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a' }))
    const anchor = makeView({ path: '/b', name: 'B', fullPath: '/b' })
    store.addView(anchor)
    const res = store.delLeftTags(anchor)
    expect(res.map((v: View) => v.path)).toEqual(['/lock', '/b'])
    expect(store.cachedViews).not.toContain('A')
  })

  it('delRightTags/delLeftTags return current list when view not found', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a' }))
    expect(store.delRightTags(makeView({ path: '/zzz', fullPath: '/zzz' }))).toHaveLength(1)
    expect(store.delLeftTags(makeView({ path: '/zzz', fullPath: '/zzz' }))).toHaveLength(1)
  })

  it('loadPersistedViews restores views from cache', () => {
    hoisted.cacheBacking.value = [
      makeView({ path: '/p1', name: 'P1', fullPath: '/p1', meta: { title: 'P1' } }),
      makeView({ path: '/p2', name: 'P2', fullPath: '/p2', meta: { title: 'P2' } })
    ]
    const store = useTagsViewStore()
    store.loadPersistedViews()
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/p1', '/p2'])
  })

  it('loadPersistedViews collapses legacy duplicates written by the old fullPath identity (b131)', () => {
    hoisted.cacheBacking.value = [
      makeView({ path: '/p', name: 'P', fullPath: '/p?pageNum=1&pageSize=10', meta: { title: 'P' } }),
      makeView({ path: '/p', name: 'P', fullPath: '/p?pageNum=1&pageSize=10&postCode=a', meta: { title: 'P' } }),
      makeView({ path: '/p', name: 'P', fullPath: '/p?pageNum=2&pageSize=10', meta: { title: 'P' } })
    ]
    const store = useTagsViewStore()
    store.loadPersistedViews()
    expect(store.visitedViews).toHaveLength(1)
    // 恢复后的唯一标签跟随最后一次保存的状态
    expect(store.visitedViews[0].fullPath).toBe('/p?pageNum=2&pageSize=10')
  })

  it('loadPersistedViews drops element-level dirty values before they reach visitedViews (b502)', () => {
    hoisted.cacheBacking.value = [null, 42, 'oops', { path: '  /ok  ', meta: null } as unknown as View, { path: '/ok' }]
    const store = useTagsViewStore()
    expect(() => store.loadPersistedViews()).not.toThrow()
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/ok'])
    expect(store.visitedViews[0].meta).toEqual({})
    expect(store.visitedViews[0].title).toBe('no-name')
  })

  it('persistence is skipped when tagsViewPersist is disabled', () => {
    hoisted.settings.tagsViewPersist = false
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/np', name: 'NP', fullPath: '/np' }))
    expect(hoisted.cache.local.setJSON).not.toHaveBeenCalled()
  })

  it('sortViews moves tags and guards invalid/affix cases', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/1', name: 'T1', fullPath: '/1' }))
    store.addView(makeView({ path: '/2', name: 'T2', fullPath: '/2' }))
    store.addView(makeView({ path: '/3', name: 'T3', fullPath: '/3' }))
    // from === to -> no-op
    store.sortViews(0, 0)
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/1', '/2', '/3'])
    // out of bounds -> no-op
    store.sortViews(0, 99)
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/1', '/2', '/3'])
    // valid move
    store.sortViews(0, 2)
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/2', '/3', '/1'])
    // affix source blocked
    store.addAffixView(makeView({ path: '/0', name: 'T0', fullPath: '/0', meta: { affix: true } }))
    // affix tag is now at index 0; moving it away must be blocked
    expect(store.visitedViews[0].path).toBe('/0')
    store.sortViews(0, 1)
    expect(store.visitedViews[0].path).toBe('/0')
    // move target to affix blocked
    const before = store.visitedViews.map((v: View) => v.path)
    store.sortViews(1, 0)
    expect(store.visitedViews.map((v: View) => v.path)).toEqual(before)
  })

  // ---------------------------------------------------------------------------
  // b126 ⑤：标签页持久化的结局必须被消费——整排标签在下次访问消失是用户能感觉到的损失
  // ---------------------------------------------------------------------------

  it('持久化写失败（配额满/隐私模式）：标签当场仍在，但必须说一句且只说一句', () => {
    const store = useTagsViewStore()
    hoisted.cache.local.setJSON.mockReturnValue(false)
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } }))
    store.addView(makeView({ path: '/b', name: 'B', fullPath: '/b', meta: { title: 'Beta' } }))

    expect(store.visitedViews.map((v: View) => v.path)).toEqual(['/a', '/b'])
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].level).toBe('warning')
    expect(errorHub.issues[0].count).toBe(1)
  })

  it('持久化写成功：照旧静默（不因为"加了保险"就多话）', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } }))
    expect(hoisted.cache.local.setJSON).toHaveBeenCalled()
    expect(errorHub.issues).toEqual([])
  })

  it('关闭标签写失败同样要说出来（否则"下次还在"的承诺静默破裂）', () => {
    const store = useTagsViewStore()
    const v = makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } })
    store.addView(v)
    hoisted.cache.local.setJSON.mockReturnValue(false)
    store.delView(v)
    expect(store.visitedViews).toEqual([])
    expect(errorHub.issues).toHaveLength(1)
  })

  it('未开启持久化（tagsViewPersist=false）：既不写也不提示（没有承诺就没有失败）', () => {
    hoisted.settings.tagsViewPersist = false
    hoisted.cache.local.setJSON.mockReturnValue(false)
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/a', name: 'A', fullPath: '/a', meta: { title: 'Alpha' } }))
    expect(hoisted.cache.local.setJSON).not.toHaveBeenCalled()
    expect(errorHub.issues).toEqual([])
  })
})

/**
 * b151：keep-alive 的缓存身份必须来自**组件自己的 name**，不是路由名。
 *
 * 立项证据（盘上，不是推断）：b151 的一次性真机探针在 :8080 上读到（取证件不入库，读数记于台账 b151 §1）
 * `cachedViews = ["system-user","system-dict"]`（路由名，kebab），而
 * `route.matched.at(-1).components.default.name = "User"`（SFC 名，PascalCase）；
 * user → dict → user 的 SPA 往返后，页面根节点上先前挂的 expando 读不到 ⇒ 实例被重建。
 * 也就是说 `AppMain.vue` 那句 `<keep-alive :include="cachedViews">` 从来一个都没命中过，
 * 菜单上那个「是否缓存」开关（运行库 61 个菜单页 `is_cache` 实测全为 0=要缓存）其实什么都没决定。
 */
describe('store/modules/tagsView — keep-alive 缓存身份（b151）', () => {
  beforeEach(() => {
    Pinia.setActivePinia(Pinia.createPinia())
  })

  it('viewKeepAliveName 取路由叶子的组件名，并跳过 Layout / ParentView', () => {
    const leaf = makeView({ path: '/system/user', name: 'User', fullPath: '/system/user' })
    expect(viewKeepAliveName(leaf)).toBe('User')
    expect(viewKeepAliveName(makeView({ path: '/p', name: 'ParentView', fullPath: '/p' }))).toBe(undefined)
    // 只有 Layout 一条记录（父级目录路由）⇒ 没有页面身份，不得把壳层名当缓存键
    expect(viewKeepAliveName(makeView({ path: '/only', fullPath: '/only' }))).toBe(undefined)
    expect(viewKeepAliveName(undefined)).toBe(undefined)
  })

  it('登记进 cachedViews 的是组件名，**路由名不得在册**（这条就是原 bug）', () => {
    const store = useTagsViewStore()
    // 真实形状：route.name 是 kebab（后端 getRouters 按 path 派生），组件名是 PascalCase
    const view = {
      path: '/system/user',
      name: 'system-user',
      fullPath: '/system/user',
      meta: {},
      matched: [{ components: { default: { name: 'Layout' } } }, { components: { default: { name: 'User' } } }]
    } as unknown as View
    store.addView(view)
    expect(store.cachedViews).toEqual(['User'])
    expect(store.cachedViews).not.toContain('system-user')
    expect(store.visitedViews[0].keepAliveName).toBe('User')
  })

  it('组件名取不到时**不登记**，也不得回落到路由名（回落等于把 bug 写回去）', () => {
    const store = useTagsViewStore()
    const view = {
      path: '/system/orphan',
      name: 'system-orphan',
      fullPath: '/system/orphan',
      meta: {},
      matched: [{ components: { default: { name: 'Layout' } } }]
    } as unknown as View
    store.addView(view)
    expect(store.cachedViews).toEqual([])
  })

  it('noCache 的页不得进缓存名单（开关这次真的有效）', () => {
    const store = useTagsViewStore()
    store.addView(makeView({ path: '/nc', name: 'Nc', fullPath: '/nc', meta: { noCache: true } }))
    expect(store.cachedViews).toEqual([])
    store.addView(makeView({ path: '/c', name: 'C', fullPath: '/c', meta: {} }))
    expect(store.cachedViews).toEqual(['C'])
  })

  it('关标签必须回收缓存：解析身份排在删 visitedViews **之前**（顺序锁）', () => {
    const store = useTagsViewStore()
    const v = makeView({ path: '/a', name: 'A', fullPath: '/a' })
    store.addView(v)
    expect(store.cachedViews).toEqual(['A'])
    // 传入的是"只剩 path"的普通对象（生产里从持久化恢复或从右键菜单来就是这个形状）：
    // 若解析排在 delVisitedView 之后，同 path 的条目已经没了 ⇒ 键找不回，缓存永久残留。
    store.delView({ path: '/a', fullPath: '/a', meta: {} } as View)
    expect(store.cachedViews).toEqual([])
  })

  it('持久化后的条目再点一次：同 path 更新而不新增，且身份不丢', () => {
    const store = useTagsViewStore()
    store.addVisitedView(makeView({ path: '/r', name: 'R', fullPath: '/r' }))
    store.addCachedView(makeView({ path: '/r', name: 'R', fullPath: '/r' }))
    // 从 localStorage 恢复回来的对象没有 matched，只有登记的 keepAliveName
    const restored = { path: '/r', fullPath: '/r', meta: {}, keepAliveName: 'R' } as View
    expect(viewKeepAliveName(restored)).toBe('R')
    store.delView(restored)
    expect(store.cachedViews).toEqual([])
    expect(store.visitedViews).toEqual([])
  })
})
