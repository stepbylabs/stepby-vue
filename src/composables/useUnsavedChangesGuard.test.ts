/**
 * 未保存内容保护（b113）：路由离开与刷新/关标签两条通道。
 *
 * 判据形状说明：
 * - 路由离开必须**真的接到 router 的 leave guard 上**（只做 `addEventListener` 或只写 if 判断
 *   都拦不住 SPA 内跳转），所以这里用真 router（memory history）+ `RouterView` 挂载，
 *   断言"脏 ⇒ 导航被中止、确认后放行；干净 ⇒ 不弹框直接走"；
 * - beforeunload 必须**脏了才** `preventDefault`，"永远阻止"与"永远不阻止"在只看
 *   "有没有监听器"时同形，所以两个方向都断言；
 * - 卸载后不得再拦（关页签、缓存被回收都走这一条）；
 * - **缓存页失活后仍然要拦**（b154）：KeepAlive 保住了草稿，刷新会真的丢东西。
 *   这一条是"负结论的载体"——它挡的不是产品缺陷，而是下一个把摘监听"顺手"做到
 *   `onDeactivated` 上的改动（那时未保存草稿会无声消失，且没有任何判据会红）。
 */
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { defineComponent, h, KeepAlive, onActivated, onBeforeUnmount, onDeactivated, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

const confirmAction = vi.hoisted(() => vi.fn(async (_msg: string) => true))
vi.mock('@/utils/confirm', () => ({ confirmAction }))

const dirty = ref(false)
const message = () => '当前大屏有未保存的改动，离开页面后将丢失。确定离开吗？'

const Page = defineComponent({
  name: 'GuardPage',
  setup() {
    useUnsavedChangesGuard(() => dirty.value, message)
    return () => h('div', { class: 'page' }, 'page')
  }
})

const Other = defineComponent({ name: 'OtherPage', setup: () => () => h('div', { class: 'other' }, 'other') })

function makeRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Page },
      { path: '/other', component: Other }
    ]
  })
}

const mounted: Array<{ unmount: () => void }> = []

async function mountAt(router: Router) {
  const App = defineComponent({ setup: () => () => h(RouterView) })
  await router.push('/')
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [router] } })
  mounted.push(wrapper)
  return wrapper
}

function fireBeforeUnload(): Event {
  const ev = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(ev)
  return ev
}

describe('未保存内容保护（b113）', () => {
  beforeEach(() => {
    dirty.value = false
    confirmAction.mockClear()
    confirmAction.mockResolvedValue(true)
  })

  afterEach(() => {
    // 未卸载的组件会把 beforeunload 监听留在 window 上，跨用例互相干扰（b113 实测）
    mounted.splice(0).forEach((w) => w.unmount())
    dirty.value = false
  })

  it('脏了才拦：路由离开必须弹确认，取消则导航被中止', async () => {
    const router = makeRouter()
    await mountAt(router)
    dirty.value = true
    confirmAction.mockResolvedValueOnce(false)

    const failure = await router.push('/other')
    expect(confirmAction).toHaveBeenCalledWith(message())
    expect(failure, '取消必须中止导航').toBeTruthy()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('确认后放行：导航真的到达目标页', async () => {
    const router = makeRouter()
    await mountAt(router)
    dirty.value = true

    await router.push('/other')
    expect(confirmAction).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/other')
  })

  it('干净时不打扰：不弹确认、照常导航', async () => {
    const router = makeRouter()
    await mountAt(router)

    await router.push('/other')
    expect(confirmAction).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/other')
  })

  it('beforeunload：脏了必须阻止关闭，干净时不得阻止', async () => {
    const router = makeRouter()
    await mountAt(router)

    const clean = fireBeforeUnload()
    expect(clean.defaultPrevented, '没有改动时不得阻止刷新').toBe(false)

    dirty.value = true
    const dirtyEv = fireBeforeUnload()
    expect(dirtyEv.defaultPrevented, '有未保存改动时必须阻止刷新').toBe(true)
  })

  it('卸载后不再拦：刷新与导航都回到无守卫状态', async () => {
    const router = makeRouter()
    const wrapper = await mountAt(router)
    dirty.value = true
    wrapper.unmount()

    const ev = fireBeforeUnload()
    expect(ev.defaultPrevented, '卸载后不得再监听 beforeunload').toBe(false)
    await router.push('/other')
    expect(confirmAction, '卸载后 leave guard 必须已被摘除').not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/other')
  })
})

/**
 * b154 的负结论：报表/流程设计器菜单在运行库里是 `is_cache='0'`＝**缓存**（取证：
 * `sys_menu` 菜单 4140 `flow/designer/index`、`/system/report/*` 设计器同为 0），
 * 所以 b113 那句"离开设计器后每次刷新都还会弹"已经不是缺陷的论据——缓存的语义就是
 * "草稿还在内存里"，刷新确实会丢。于是这一组用例签住的是**不许改成"失活即摘监听"**：
 * 那样用户在别的页刷新时，设计器的未保存改动会无声消失，而且没有任何判据会红。
 *
 * 宿主必须是真 `<KeepAlive>` + 真 router：手工调 `instance.deactivated` 造不出
 * 缓存/复用路径，也造不出 leave guard 的注册次数（㉓）。
 */
describe('缓存页的未保存保护（b154）', () => {
  const wrappers: Array<{ unmount: () => void }> = []
  // "组件是否真的被缓存"不能靠 findComponent 判：KeepAlive 的失活页是**从 DOM 上摘下来**的，
  // 实例活着但树里看不见。所以用实例级计数作证（setup 只跑一次 = 没被销毁重建）。
  const counts = { setup: 0, activated: 0, deactivated: 0, unmounted: 0 }

  const CachedPage = defineComponent({
    name: 'GuardPage',
    setup() {
      counts.setup += 1
      useUnsavedChangesGuard(() => dirty.value, message)
      onActivated(() => {
        counts.activated += 1
      })
      onDeactivated(() => {
        counts.deactivated += 1
      })
      onBeforeUnmount(() => {
        counts.unmounted += 1
      })
      return () => h('div', { class: 'page' }, 'cached page')
    }
  })

  const PlainOther = defineComponent({
    name: 'PlainOther',
    setup: () => () => h('div', { class: 'other' }, 'other')
  })

  function makeCachedRouter(): Router {
    return createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: CachedPage },
        { path: '/other', component: PlainOther }
      ]
    })
  }

  async function mountCached() {
    for (const k of Object.keys(counts) as Array<keyof typeof counts>) counts[k] = 0
    const router = makeCachedRouter()
    await router.push('/')
    await router.isReady()
    const App = defineComponent({
      components: { RouterView, KeepAlive },
      template:
        '<RouterView v-slot="{ Component }"><KeepAlive include="GuardPage"><component :is="Component" /></KeepAlive></RouterView>'
    })
    const wrapper = mount(App, { global: { plugins: [router] } })
    wrappers.push(wrapper)
    return { router, wrapper }
  }

  beforeEach(() => {
    dirty.value = false
    confirmAction.mockClear()
    confirmAction.mockResolvedValue(true)
  })

  afterEach(() => {
    wrappers.splice(0).forEach((w) => w.unmount())
    dirty.value = false
    confirmAction.mockClear()
  })

  it('切走之后仍然拦刷新（草稿在缓存里活着）；保存干净后立刻不拦', async () => {
    const { router } = await mountCached()
    expect(counts.setup, '进页面时挂载一次').toBe(1)
    dirty.value = true

    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/other')
    expect(counts.deactivated, '离开必须走失活通道').toBe(1)
    expect(counts.unmounted, 'is_cache=0 的页面离开时不得被销毁（销毁=草稿没了）').toBe(0)

    const ev = fireBeforeUnload()
    expect(ev.defaultPrevented, '缓存页的未保存改动照样会被刷新丢掉，这一枪该打').toBe(true)

    // 对照组：读的是活值，不是"拦一切"——保存之后不得再弹
    dirty.value = false
    expect(fireBeforeUnload().defaultPrevented, '干净之后不得再阻止刷新').toBe(false)
  })

  it('来回两次进出：leave guard 不得重复注册（每次离开只弹一次）', async () => {
    const { router } = await mountCached()
    dirty.value = true

    await router.push('/other')
    await router.push('/')
    expect(counts.setup, '回到缓存页必须复用实例，不重新 setup（重新注册守卫正是这一族要防的）').toBe(1)
    // 首次挂载也会走 activated ⇒ 一次"离开又回来"总共两次，不是三次
    expect(counts.activated, 'activated 次数 = 首挂载 + 一次回来').toBe(2)
    dirty.value = true
    await router.push('/other')

    expect(confirmAction, '第二次离开仍必须弹，但不得弹两次（重复注册=用户要点两下取消）').toHaveBeenCalledTimes(2)
  })

  it('回到缓存页时未保存状态仍在（守卫读的是同一份内存）', async () => {
    const { router } = await mountCached()
    dirty.value = true
    await router.push('/other')
    confirmAction.mockClear()

    await router.push('/')
    expect(counts.setup, '必须复用被缓存的那一份状态（重新 setup 就是重新取数、草稿早没了）').toBe(1)
    expect(counts.activated, '首挂载 1 次 + 回来 1 次').toBe(2)
    // 屏上还是那一份草稿 ⇒ 此刻刷新仍要拦（isDirty 活值由同一个 ref 驱动）
    dirty.value = true
    expect(fireBeforeUnload().defaultPrevented).toBe(true)

    await router.push('/other')
    expect(confirmAction, '回来之后再离开只弹一次').toHaveBeenCalledTimes(1)
  })

  it('关页签（真卸载）之后不再拦：缓存与销毁是两条相反的通道', async () => {
    const { router } = await mountCached()
    dirty.value = true
    await router.push('/other')
    expect(fireBeforeUnload().defaultPrevented).toBe(true)

    // 卸载缓存页走的是"从 KeepAlive 名单里去掉"这条路：这里直接把宿主拆掉，
    // 与线上 delView → 实例销毁 是同一条通道。
    confirmAction.mockClear()
    wrappers.splice(0).forEach((w) => w.unmount())
    expect(counts.unmounted, '卸载通道必须真的走到 onBeforeUnmount').toBe(1)
    expect(fireBeforeUnload().defaultPrevented, '页面真没了就不该再拦刷新').toBe(false)
    await router.push('/')
    expect(confirmAction, '卸载后 leave guard 必须已被摘除').not.toHaveBeenCalled()
  })
})
