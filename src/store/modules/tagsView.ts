import cache from '@/plugins/cache'
import { reportPersistWrite } from '@/utils/persistResult'
import useSettingsStore from '@/store/modules/settings'
import type { LocationQueryRaw } from 'vue-router'

/**
 * 已打开标签的存储键（b150：唯一出口，别处不得再写字面量）。
 *
 * 「恢复默认」时设置抽屉也要删这个键 —— 写字面量等于给同一个键两条来路，
 * 改名时其中一条会静默失效（用户以为标签清空了，实际下次访问又回来）。
 */
export const TAGS_VIEW_PERSIST_KEY = 'tags-view-visited'

function isPersistEnabled() {
  return useSettingsStore().tagsViewPersist
}

/**
 * 标签页身份键：**只看 path，不看 query**（b131）。
 *
 * 判据是"这是哪一页"而不是"这一页当前是什么筛选状态"：
 * - 列表页的筛选条件会经 `useCrudTable.syncUrlQuery` 写回 URL，若把 query 算进身份，
 *   每搜一次就多一个同名标签（真机实测：初始 2 个、每搜一次 +1），且 keep-alive 会
 *   按"每个筛选组合一个实例"膨胀；
 * - 路由参数（`/system/dict/data/:dictId` 这类）在 **path 里**，身份语义不受影响；
 * - 菜单 query 配置在本仓为空（`sys_menu.query` 非空行 = 0），不依赖 query 区分菜单。
 *
 * 标签自身仍保留最新的 `fullPath/query`（见 `addVisitedView` 的更新分支），
 * 点击标签＝回到该页最后一次的状态。
 */
function viewKey(view: View): string {
  if (!view) return ''
  return view.path || ''
}

function saveVisitedViews(views: View[]) {
  if (!isPersistEnabled()) return
  const toSave = views
    .filter((v: View) => !(v.meta && v.meta.affix))
    .map((v: View) => ({
      path: v.path,
      fullPath: v.fullPath,
      name: v.name,
      keepAliveName: v.keepAliveName,
      title: v.title,
      query: v.query,
      meta: v.meta
    }))
  // 写不进去时标签页本身还在（当场生效的界面态），但"下次打开还在"这个承诺已经破了：
  // 整排标签在下次访问静默消失。结局必须消费并说那一句，不许当什么都没发生（b126 ⑤）。
  reportPersistWrite(TAGS_VIEW_PERSIST_KEY, cache.local.setJSON(TAGS_VIEW_PERSIST_KEY, toSave))
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 元素级归一：标签缓存同样可能被写成 `[null]`，不能让脏元素进 `visitedViews` 崩模板（b502） */
function normalizeView(value: unknown): View | null {
  if (!isPlainRecord(value)) return null
  const path = typeof value.path === 'string' ? value.path.trim() : ''
  if (!path) return null
  const meta = isPlainRecord(value.meta) ? value.meta : {}
  const view: Record<string, unknown> = { ...value, path, meta }
  for (const key of ['name', 'fullPath', 'title', 'keepAliveName']) {
    if (typeof view[key] !== 'string') delete view[key]
  }
  if (view.query !== undefined && !isPlainRecord(view.query)) delete view.query
  return view as unknown as View
}

function loadVisitedViews(): View[] {
  // b303：getJSONArray 校验数组形状（对象形状不再穿透到 .filter()/.some() 崩溃）
  const raw = cache.local.getJSONArray(TAGS_VIEW_PERSIST_KEY)
  const views: View[] = []
  for (const value of raw) {
    const view = normalizeView(value)
    if (!view) continue
    // b131：同一 path 的历史重复项**必须保留顺序**交给 `addVisitedView` 折叠，
    // 后者会用最后一条更新 fullPath；在这里提前去重会留下最早的状态。
    views.push(view)
  }
  return views
}

function clearVisitedViews() {
  cache.local.remove(TAGS_VIEW_PERSIST_KEY)
}

interface ViewMeta {
  title?: string
  noCache?: boolean
  affix?: boolean
  link?: string
  [key: string]: unknown
}

export interface View {
  path: string
  name?: string
  meta: ViewMeta
  fullPath?: string
  title?: string
  query?: LocationQueryRaw
  /** 本视图在 `<keep-alive>` 里的缓存身份（= 组件自己的 name），见 `viewKeepAliveName` */
  keepAliveName?: string
  [key: string]: unknown
}

/**
 * iframe 视图：`meta.link` 就是它存在的理由（`AppMain` 只在 `route.meta.link` 为真时入栈）。
 *
 * 单独立一个类型而不是把 `ViewMeta.link` 改成必填：普通页面视图本来就没有外链，
 * 让 `link` 必填等于逼所有视图捏造一个空串（b176）。
 */
export type IframeView = View & { meta: ViewMeta & { link: string } }

/** 运行时收窄：外链缺失/空串的条目不该被渲染成 `src=""` 的空 iframe */
export function isIframeView(view: View): view is IframeView {
  return typeof view.meta?.link === 'string' && view.meta.link.length > 0
}

/** 父级容器组件名：它们不是"页面"，把它们的名字当缓存键会让整棵子树共用一个实例 */
const SHELL_COMPONENT_NAMES = new Set(['Layout', 'ParentView'])
/**
 * 视图的 keep-alive 身份 = **路由叶子组件自己的 `name`**，不是 `route.name`（b151）。
 *
 * 立项是盘上取证：`user → dict → user` 的 SPA 往返后，页面根节点上先前挂的 expando 读不到了
 * （b151 的一次性真机探针，读数记于台账 b151 §1），而 `cachedViews` 里明明有 `["system-user","system-dict"]`
 * ⇒ `:include` 里放的是**路由名**（kebab），组件名是 **PascalCase**（`User`/`Dict`），两者从不同源
 * ⇒ include 永不命中 ⇒ 全站 61 个菜单页（`is_cache` 实测全为 0=要缓存）的 keep-alive 是**假功能**：
 * 每次切页签整页重建，滚动/筛选/在途状态全丢，且菜单上那个「是否缓存」开关其实什么都没决定。
 *
 * 名字从**已解析的路由记录**里读（Vue Router 会把懒加载组件解析结果放回 `components.default`），
 * 所以这里取到的就是 keep-alive 自己比对的那个值——同一个事实源，不是一处约定第二处复刻。
 * 读不到就返回 `undefined`（这一页不缓存），不得回落到路由名——那正是把 bug 重新写回去。
 */
export function viewKeepAliveName(view: View | undefined): string | undefined {
  if (!view) return undefined
  const stored = view.keepAliveName
  if (typeof stored === 'string' && stored) return stored
  const matched = (
    view as unknown as { matched?: Array<{ components?: Record<string, unknown>; component?: unknown }> }
  ).matched
  if (!Array.isArray(matched) || matched.length === 0) return undefined
  for (let i = matched.length - 1; i >= 0; i--) {
    const rec = matched[i]
    const comp = (rec?.components?.default ?? rec?.component) as { name?: unknown } | undefined
    const name = comp && typeof comp.name === 'string' ? comp.name : undefined
    if (name && !SHELL_COMPONENT_NAMES.has(name)) return name
  }
  return undefined
}

const useTagsViewStore = defineStore('tags-view', {
  state: () => ({
    visitedViews: [] as View[],
    cachedViews: [] as string[],
    iframeViews: [] as View[]
  }),

  actions: {
    addView(view: View) {
      this.addVisitedView(view)
      this.addCachedView(view)
    },
    addIframeView(view: View) {
      if (this.iframeViews.some((v: View) => viewKey(v) === viewKey(view))) return
      this.iframeViews.push(
        Object.assign({}, view, {
          title: view.meta?.title || 'no-name'
        })
      )
    },

    addVisitedView(view: View) {
      // 缓存身份在**进入时**就解析并写进条目：之后所有回收路径（关标签/关其他/全部关/左右批关）
      // 都读这一个值。放在这里而不是各自现算，是因为那些入口拿到的常常是持久化回来的普通对象
      // （`matched` 已经没了），现算会得到 undefined ⇒ 缓存条目留在 cachedViews 里永不回收。
      const keepAliveName = viewKeepAliveName(view)
      // 同路径只保留一个标签：已存在时把 fullPath/query 更新为**最新状态**
      // （点标签回到的是该页最后一次的筛选，而不是首次进入时的），不再新增条目。
      const existing = this.visitedViews.find((v: View) => viewKey(v) === viewKey(view))
      if (existing) {
        if (view.fullPath) existing.fullPath = view.fullPath
        existing.query = view.query
        if (view.meta?.title) existing.title = view.meta.title as string
        if (keepAliveName) existing.keepAliveName = keepAliveName
        saveVisitedViews(this.visitedViews)
        return
      }
      this.visitedViews.push(
        Object.assign({}, view, {
          title: view.meta?.title || 'no-name',
          keepAliveName: keepAliveName ?? (view as View).keepAliveName
        })
      )
      saveVisitedViews(this.visitedViews)
    },

    addAffixView(view: View) {
      if (this.visitedViews.some((v: View) => viewKey(v) === viewKey(view))) return
      this.visitedViews.unshift(
        Object.assign({}, view, {
          title: view.meta.title || 'no-name'
        })
      )
    },

    addCachedView(view: View) {
      const keepAliveName = viewKeepAliveName(view)
      // 取不到组件名 ⇒ 不登记缓存（这一页就是不进 keep-alive）。
      // 不得回落到 `view.name`（路由名）：include 比的是组件名，登记一个匹配不上的键
      // 等于把"缓存实际不生效"重新写回去，而且这次连 cachedViews 里都看着"有登记"。
      if (!keepAliveName) return
      if (view.meta?.noCache) return
      if (this.cachedViews.includes(keepAliveName)) return
      this.cachedViews.push(keepAliveName)
    },

    delView(view: View): { visitedViews: View[]; cachedViews: string[] } {
      // 必须在删除 visitedViews **之前**解析缓存身份：`delCachedView` 靠条目上登记的
      // keepAliveName 找回那个键，而条目此时已经没了 ⇒ 晚一步就永远找不回（缓存实例留在内存里，
      // 且 include 名单与标签集合从此不同步）。
      const keepAliveName = this.resolveCachedName(view)
      this.delVisitedView(view)
      this.delCachedView(view, keepAliveName)
      return {
        visitedViews: [...this.visitedViews],
        cachedViews: [...this.cachedViews]
      }
    },

    delVisitedView(view: View) {
      const key = viewKey(view)
      for (const [i, v] of this.visitedViews.entries()) {
        if (viewKey(v) === key) {
          this.visitedViews.splice(i, 1)
          break
        }
      }
      this.iframeViews = this.iframeViews.filter((item: View) => viewKey(item) !== key)
      saveVisitedViews(this.visitedViews)
      return [...this.visitedViews]
    },

    delIframeView(view: View) {
      const key = viewKey(view)
      this.iframeViews = this.iframeViews.filter((item: View) => viewKey(item) !== key)
      return [...this.iframeViews]
    },

    /**
     * 解析某视图的缓存键：先看入参自带的（实时路由 / 已登记过的条目），再看同 path 的在册条目。
     * 两处都取不到就返回 undefined ⇒ 不动 cachedViews（宁可留一份缓存，也不要删错别人的缓存）。
     */
    resolveCachedName(view: View): string | undefined {
      const direct = viewKeepAliveName(view)
      if (direct) return direct
      const key = viewKey(view)
      return this.visitedViews.find((v: View) => viewKey(v) === key)?.keepAliveName
    },

    delCachedView(view: View, resolvedName?: string) {
      // 仅当没有其他已访问视图共享同一个组件名时才移除缓存，避免影响其他标签页（P0-77）
      const keepAliveName = resolvedName ?? this.resolveCachedName(view)
      if (keepAliveName) {
        const stillUsed = this.visitedViews.some(
          (v: View) => v.keepAliveName === keepAliveName && viewKey(v) !== viewKey(view)
        )
        if (!stillUsed) {
          const index = this.cachedViews.indexOf(keepAliveName)
          if (index > -1) this.cachedViews.splice(index, 1)
        }
      }
      return [...this.cachedViews]
    },

    delOthersViews(view: View) {
      this.delOthersVisitedViews(view)
      this.delOthersCachedViews(view)
      return {
        visitedViews: [...this.visitedViews],
        cachedViews: [...this.cachedViews]
      }
    },

    delOthersVisitedViews(view: View) {
      const key = viewKey(view)
      this.visitedViews = this.visitedViews.filter((v: View) => {
        return v.meta?.affix || viewKey(v) === key
      })
      this.iframeViews = this.iframeViews.filter((item: View) => viewKey(item) === key)
      saveVisitedViews(this.visitedViews)
      return [...this.visitedViews]
    },

    delOthersCachedViews(_view: View) {
      // 仅保留当前视图以及其他仍存在的访问视图所共享的缓存键（P0-77）
      const usedNames = new Set<string>()
      this.visitedViews.forEach((v: View) => {
        if (v.keepAliveName) usedNames.add(v.keepAliveName)
      })
      this.cachedViews = this.cachedViews.filter((name: string) => usedNames.has(name))
      return [...this.cachedViews]
    },

    delAllViews(view?: View) {
      this.delAllVisitedViews(view)
      this.delAllCachedViews(view)
      return {
        visitedViews: [...this.visitedViews],
        cachedViews: [...this.cachedViews]
      }
    },

    delAllVisitedViews(_view?: View) {
      const affixTags = this.visitedViews.filter((tag: View) => tag.meta?.affix)
      this.visitedViews = affixTags
      this.iframeViews = []
      clearVisitedViews()
      return [...this.visitedViews]
    },

    delAllCachedViews(_view?: View) {
      // 保留仍存在的访问视图（affix 标签）所对应的缓存键，避免清空后丢失缓存（P0-77）
      const usedNames = new Set<string>()
      this.visitedViews.forEach((v: View) => {
        if (v.keepAliveName) usedNames.add(v.keepAliveName)
      })
      this.cachedViews = this.cachedViews.filter((name: string) => usedNames.has(name))
      return [...this.cachedViews]
    },

    updateVisitedView(view: View) {
      const key = viewKey(view)
      for (let i = 0; i < this.visitedViews.length; i++) {
        if (viewKey(this.visitedViews[i]) === key) {
          Object.assign(this.visitedViews[i], view)
          // 持久化条目必须同步（b552）：此前只改内存态，刷新/重启后恢复的是旧 fullPath/query/meta
          saveVisitedViews(this.visitedViews)
          break
        }
      }
      const iframe = this.iframeViews.find((item: View) => viewKey(item) === key)
      if (iframe) {
        Object.assign(iframe, view)
      }
    },

    delRightTags(view: View) {
      const key = viewKey(view)
      const index = this.visitedViews.findIndex((v: View) => viewKey(v) === key)
      if (index === -1) {
        return [...this.visitedViews]
      }
      this.visitedViews = this.visitedViews.filter((item: View, idx: number) => {
        if (idx <= index || (item.meta && item.meta.affix)) {
          return true
        }
        if (item.keepAliveName) {
          // 仅当左侧没有其他同缓存键的视图时才移除缓存（P0-77）
          const stillUsedLeft = this.visitedViews.some(
            (it: View, i: number) => i <= index && it.keepAliveName === item.keepAliveName
          )
          if (!stillUsedLeft) {
            const i = this.cachedViews.indexOf(item.keepAliveName)
            if (i > -1) {
              this.cachedViews.splice(i, 1)
            }
          }
        }
        if (item.meta?.link) {
          const fi = this.iframeViews.findIndex((v: View) => viewKey(v) === viewKey(item))
          // P1 修复：findIndex 未命中时 fi=-1，splice(-1,1) 会误删数组最后一个元素
          if (fi >= 0) {
            this.iframeViews.splice(fi, 1)
          }
        }
        return false
      })
      saveVisitedViews(this.visitedViews)
      return [...this.visitedViews]
    },

    delLeftTags(view: View) {
      const key = viewKey(view)
      const index = this.visitedViews.findIndex((v: View) => viewKey(v) === key)
      if (index === -1) {
        return [...this.visitedViews]
      }
      this.visitedViews = this.visitedViews.filter((item: View, idx: number) => {
        if (idx >= index || (item.meta && item.meta.affix)) {
          return true
        }
        if (item.keepAliveName) {
          // 仅当右侧没有其他同缓存键的视图时才移除缓存（P0-77）
          const stillUsedRight = this.visitedViews.some(
            (it: View, i: number) => i >= index && it.keepAliveName === item.keepAliveName
          )
          if (!stillUsedRight) {
            const i = this.cachedViews.indexOf(item.keepAliveName)
            if (i > -1) {
              this.cachedViews.splice(i, 1)
            }
          }
        }
        if (item.meta?.link) {
          const fi = this.iframeViews.findIndex((v: View) => viewKey(v) === viewKey(item))
          // P1 修复：findIndex 未命中时 fi=-1，splice(-1,1) 会误删数组最后一个元素
          if (fi >= 0) {
            this.iframeViews.splice(fi, 1)
          }
        }
        return false
      })
      saveVisitedViews(this.visitedViews)
      return [...this.visitedViews]
    },
    // 恢复持久化的 tags
    loadPersistedViews() {
      const views = loadVisitedViews()
      views.forEach((view: View) => {
        this.addVisitedView(view)
      })
    },

    /**
     * 拖拽排序：将 from 索引的标签移动到 to 索引位置
     * affix 标签固定在开头，不参与排序
     */
    sortViews(from: number, to: number) {
      if (from === to) return
      if (from < 0 || to < 0 || from >= this.visitedViews.length || to >= this.visitedViews.length) return
      // 阻止对 affix 标签的拖拽
      if (this.visitedViews[from]?.meta?.affix) return
      if (this.visitedViews[to]?.meta?.affix) return
      const [moved] = this.visitedViews.splice(from, 1)
      this.visitedViews.splice(to, 0, moved)
      saveVisitedViews(this.visitedViews)
    }
  }
})

export default useTagsViewStore
