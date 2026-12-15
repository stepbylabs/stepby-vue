/**
 * 缓存页「深链第二跳」的权威通道回归锁（b155）。
 *
 * ## 立的案（两条各自正确的改动叠出来的静默失效）
 * `AppMain` 的组件 key 是 `route.path`（b131：用 fullPath 会让每次搜索整页重建 + 双请求），
 * 而 b151 又接通了 keep-alive 的组件身份 ⇒ **同一个 path 带不同 query 进来时组件不重挂**，
 * 于是「读 URL」这条路径从此只有首屏一次执行：页签里还活着 `/system/post` 时点开
 * `/system/post?postName=总经理`，屏上是上一次的筛选与上一次那一页数据，而 `getList()`
 * 一旦被任何路径调用还会把**旧条件**写回地址栏，把用户刚点开的那条链接覆盖掉。
 * 判据侧同一时刻是空的：全站对深链的断言（F153⑤ / F152 / F51 / F142）全部 `page.goto`
 * **冷加载**，"第二跳"这个形状在浏览器里从未被执行过。
 *
 * ## 本文件钉什么（行为判据，不是文本断言）
 * 三种 URL 变化对应三种**相反**结局，并轨任何一种都会长出新缺陷：
 * - 与自己刚写出去的那一份相同 ⇒ 一次都不动（不记名 ⇒ 每次自写都读成外部深链 ⇒ 重读 + 再取数
 *   = 自我循环，只有请求条数能看见它，故 ② 同时给出"不记名就会循环"的活体对照）；
 * - 带着本页认识的键 ⇒ 以 URL 为**完整描述**重读后取数；
 * - 什么都没带（点页签回来）⇒ **不取数**，只把现状写回地址栏——把这一支并进上一支等于
 *   把 keep-alive 的全部意义抹掉（用户切回自己筛过的那一屏，看到的是被清空的默认列表）。
 *
 * 宿主必须是**真 `<KeepAlive>` + 真分支切换**（与 `useVisiblePolling.test.ts` 同一条纪律）：
 * 手工调 `instance.deactivated` 那种夹具造不出 Vue 的缓存/复用路径，实现写错也照样绿（㉓）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, nextTick, reactive, ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { authorityDecision, urlQuerySignature, useQueryUrlAuthority, type AuthorityAction } from './queryUrlAuthority'
import { buildUrlQuery, readUrlQueryInto } from '@/utils/queryUrl'

describe('urlQuerySignature：键序无关的规范签名', () => {
  it('键序不同 ⇒ 同一签名（写出与解析回来不保证同序）', () => {
    expect(urlQuerySignature({ a: '1', b: '2' })).toBe(urlQuerySignature({ b: '2', a: '1' }))
  })

  it('undefined / null / 空串一律算"没带"，且与空对象同签名', () => {
    const empty = urlQuerySignature({})
    expect(urlQuerySignature({ a: undefined, b: null, c: '' })).toBe(empty)
  })

  it('0 与 false 是"带了"（不得与缺失同形——那是 Number(null)===0 一族）', () => {
    expect(urlQuerySignature({ pageNum: 0 })).not.toBe(urlQuerySignature({}))
    expect(urlQuerySignature({ onlyMine: false })).not.toBe(urlQuerySignature({}))
  })

  it('数组按键名并上逗号（同一路由值只有一种签名）', () => {
    expect(urlQuerySignature({ tag: ['a', 'b'] })).toBe('tag=a,b')
  })

  it('值里含 = 与 & 时两侧仍可比（写出的串由同一个函数归一）', () => {
    const q = { name: 'a=b' }
    expect(urlQuerySignature(q)).toBe(urlQuerySignature({ ...q }))
  })

  it('分隔符不得碰撞：值里的 & / = 不能伪造出另一组键值', () => {
    expect(urlQuerySignature({ name: 'a&b=c' })).not.toBe(urlQuerySignature({ name: 'a', b: 'c' }))
  })

  it('数组元素先编码：元素内的逗号与数组分隔符可区分', () => {
    expect(urlQuerySignature({ tag: ['a,b'] })).not.toBe(urlQuerySignature({ tag: ['a', 'b'] }))
  })

  it('原型键不参与签名（用户可用 URL 注入）', () => {
    const evil = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
    expect(urlQuerySignature(evil)).toBe('')
  })

  it('孤立代理项不得让签名抛错（表单可短暂持有非法 UTF-16）', () => {
    expect(() => urlQuerySignature({ q: '\uD800' })).not.toThrow()
  })
})

describe('authorityDecision：三种 URL 变化、三种相反结局', () => {
  const cases: Array<{
    name: string
    args: { signature: string; seen: string; hasOwnQuery: boolean }
    want: AuthorityAction
  }> = [
    {
      name: '自己刚写出的那一份',
      args: { signature: 'pageNum=1', seen: 'pageNum=1', hasOwnQuery: true },
      want: 'skip'
    },
    {
      name: '外部深链（带本页认识的键）',
      args: { signature: 'postName=总经理', seen: 'pageNum=1', hasOwnQuery: true },
      want: 'apply'
    },
    {
      name: '点页签回来（什么都没带）',
      args: { signature: '', seen: 'postName=经理', hasOwnQuery: false },
      want: 'republish'
    },
    {
      name: '带的键本页不认识（utm 一类）',
      args: { signature: 'utm=x', seen: '', hasOwnQuery: false },
      want: 'republish'
    }
  ]

  cases.forEach((c) => {
    it(`${c.name} ⇒ ${c.want}`, () => {
      expect(authorityDecision(c.args)).toBe(c.want)
    })
  })

  it('三条互斥：同一输入只能有一个结局（相同签名优先于"带了自己的键"）', () => {
    const same = { signature: 'a=1', seen: 'a=1', hasOwnQuery: true }
    expect(authorityDecision(same)).toBe('skip')
    expect(authorityDecision(same)).not.toBe(authorityDecision({ ...same, seen: 'a=2' }))
  })
})

/**
 * 行为夹具：真 KeepAlive + 可重入切换。
 *
 * `markSelfWrite=false` 是**对照支**——生产里 `syncUrlQuery` 必在 `router.replace` 前
 * `markWritten`；把这一步摘掉就是这个缺陷的原始形状（自写被读成外部深链）。
 */
function harness(opts: { initialQuery?: Record<string, unknown>; markSelfWrite?: boolean } = {}) {
  const route = reactive({ path: '/system/post', query: { ...opts.initialQuery } as Record<string, unknown> })
  const defaults = { pageNum: 1, pageSize: 10, postName: undefined as string | undefined }
  const target = ref<Record<string, unknown>>({ ...defaults })
  const calls: string[] = []
  const counts = { apply: 0, reload: 0, republish: 0 }
  const markSelfWrite = opts.markSelfWrite !== false

  let markWritten: (q: Record<string, unknown>) => void = () => {}

  /** 生产里 getList() 末尾会 syncUrlQuery：写 URL（并且先记名） */
  function sync(): void {
    const query = buildUrlQuery(target.value, route.query)
    if (markSelfWrite) markWritten(query)
    route.query = query
  }

  const child = defineComponent({
    setup() {
      const handle = useQueryUrlAuthority({
        path: () => route.path,
        urlQuery: () => route.query,
        target: () => target.value,
        applyFromUrl: () => {
          calls.push('apply')
          counts.apply += 1
          target.value = { ...defaults }
          readUrlQueryInto(target.value, route.query)
        },
        reload: () => {
          calls.push('reload')
          counts.reload += 1
          sync()
        },
        republish: () => {
          calls.push('republish')
          counts.republish += 1
          sync()
        }
      })
      markWritten = handle.markWritten
      return { handle }
    },
    template: '<div class="child" />'
  })

  const showChild = ref(true)
  const other = defineComponent({ template: '<div class="other" />' })
  const host = defineComponent({
    components: { child, other },
    setup() {
      return { showChild }
    },
    template: '<KeepAlive><child v-if="showChild" key="child" /><other v-else key="other" /></KeepAlive>'
  })

  /** 外部深链：地址栏由"别人"改掉（不经 markWritten） */
  async function externalDeepLink(query: Record<string, unknown>): Promise<void> {
    route.query = query
    await nextTick()
  }

  async function park(): Promise<void> {
    route.path = '/system/user'
    showChild.value = false
    await nextTick()
  }

  async function revisit(path = '/system/post'): Promise<void> {
    route.path = path
    showChild.value = true
    await nextTick()
  }

  return { route, target, calls, counts, child, host, externalDeepLink, park, revisit, sync }
}

const wrappers: VueWrapper[] = []

function mountHost(host: ReturnType<typeof defineComponent>): VueWrapper {
  const w = mount(host)
  wrappers.push(w)
  return w
}

afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount())
})

describe('useQueryUrlAuthority 的行为（真 KeepAlive）', () => {
  it('① 挂载即 activated：一次都不动（首屏由页面自己取数，不得凭空 +1 枪）', async () => {
    const h = harness({ initialQuery: { pageNum: 1, pageSize: 10 } })
    mountHost(h.host)
    await nextTick()
    expect(h.calls).toEqual([])
  })

  it('② 页面自己写 URL（先记名）⇒ 不重读、不取数、不重发布', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    mountHost(h.host)
    await nextTick()
    h.target.value.postName = '经理'
    h.sync()
    await nextTick()
    expect(h.calls).toEqual([])
  })

  it('②b 对照组：同样一次写 URL，但**不记名** ⇒ 自写被读成外部深链（自我循环的原始形状）', async () => {
    const h = harness({ initialQuery: { pageNum: 1 }, markSelfWrite: false })
    mountHost(h.host)
    await nextTick()
    h.target.value.postName = '经理'
    h.sync()
    await nextTick()
    expect(h.counts.apply, '不记名时 apply 必然被自己触发一次').toBe(1)
    expect(h.counts.reload).toBe(1)
  })

  it('③ 外部深链带着本页认识的键 ⇒ 先以 URL 为完整描述重读、再取数，且不得走发布支', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    mountHost(h.host)
    await nextTick()
    h.target.value.postName = '经理'
    h.target.value.pageNum = 3
    h.sync()
    await nextTick()
    h.calls.length = 0
    await h.externalDeepLink({ pageNum: 1, pageSize: 10, postName: '总经理' })
    expect(h.calls, 'apply 必须排在 reload 之前：先复位再取数').toEqual(['apply', 'reload'])
    expect(h.counts.republish).toBe(0)
    expect(h.target.value).toEqual({ pageNum: 1, pageSize: 10, postName: '总经理' })
  })

  it('③b 上一支必须真的清掉旧条件（只做注入会得到"URL ∪ 上次"的第三种筛选）', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    mountHost(h.host)
    await nextTick()
    h.target.value.postName = '经理'
    h.target.value.pageNum = 7
    h.calls.length = 0
    // 外部链接只带了 postName：pageNum 必须回到页面默认值，而不是停在 7
    await h.externalDeepLink({ postName: '总经理' })
    expect(h.target.value.pageNum, 'URL 没写分页 ⇒ 用默认值，不得沿用上一次的第 7 页').toBe(1)
    expect(h.target.value.postName).toBe('总经理')
  })

  it('④ 点页签回来（URL 什么都没带）⇒ 只把现状写回地址栏，绝不取数、绝不清空筛选', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    mountHost(h.host)
    await nextTick()
    h.target.value.postName = '经理'
    h.sync()
    await nextTick()
    await h.park()
    await h.revisit('/system/post')
    // 回来的那一刻地址栏是"别的页"的（无本页键）⇒ republish
    h.calls.length = 0
    await h.externalDeepLink({})
    expect(h.calls).toEqual(['republish'])
    expect(h.target.value.postName, '切回来不得把用户筛过的条件清掉').toBe('经理')
    expect(h.route.query.postName).toBe('经理')
  })

  it('⑤ 切到别的页（path 不同）⇒ 一次都不动；失活期间外部改了本页 URL ⇒ 回来只判一次', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    mountHost(h.host)
    await nextTick()
    await h.park()
    h.calls.length = 0
    await h.externalDeepLink({ postName: '总经理' })
    expect(h.calls, '人不在这一页时，别的页的 URL 变化与本实例无关').toEqual([])
    await h.revisit('/system/post')
    expect(h.calls, '回来补判一次，且 watcher 与 activated 不得各跑一遍（双请求）').toEqual(['apply', 'reload'])
  })

  it('⑥ 卸载后解绑：地址栏再变也不得驱动任何动作', async () => {
    const h = harness({ initialQuery: { pageNum: 1 } })
    const w = mountHost(h.host)
    await nextTick()
    w.unmount()
    h.calls.length = 0
    await h.externalDeepLink({ postName: '总经理' })
    expect(h.calls).toEqual([])
  })
})
