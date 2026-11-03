/**
 * 字典缓存**作废之后**的自愈回归锁（b151）。
 *
 * ## 立的案
 *
 * b151 把 `useDict` 的读数改成派生（`computed` 读缓存 + 当前语言），于是「切语言」不再需要
 * 重拉、也不再需要清缓存。但**取数**仍然只在 setup 里发生一次：`ensureDictLoaded(dictType)`
 * 是 `useDict` 调用点上的一个副作用，不是响应式依赖。而缓存条目会被三类入口作废：
 *
 * - `store.cleanDict()` —— 登出（会话边界，整页重载，无害）、`views/system/dict/index.vue`
 *   的新增/修改/删除与「刷新缓存」（**站内动作，页面不重载**）；
 * - `store.removeDict(dictType)` —— `views/system/dict/data.vue` 的字典数据增/改/删（3 处）。
 *
 * 作废之后，`store.getDict(key)` 变回 `null` ⇒ 派生读数变 `[]`，而**没有任何来路会再取一次**。
 * 本仓页面在 `<keep-alive :include="tagsViewStore.cachedViews">` 里（`layout/components/AppMain.vue`），
 * 页签不关实例就不销毁 ⇒ 用户看到的是"我刷新了字典缓存，另一个页签里的下拉从此空着"，
 * 且失败条也不在（因为根本没有失败的请求，只有"没人再发请求"）。这与 b151 消除的那一条同源：
 * **修一处不是修一类**——清缓存这个入口本来就有五条。
 *
 * ## 本文件钉什么（每条各挡一种坏法）
 *
 * ① 作废整站缓存 ⇒ 该 key 必须被重新取回，读数恢复（改造前：请求数不变、读数永久空）；
 * ② 只作废一个 key ⇒ **只有那个 key** 重取，另一个 key 不得多出请求
 *    （防止把自愈写成"清一条重拉全站"，那是给 request-storm 添新密度键）；
 * ③ 重取失败 ⇒ 只补这一轮（请求数恰 +1）并落失败归因，**不得变成轮询**
 *    （`watch` 判的是"值变了"，失败后值仍是 `null` ⇒ 不再触发；写成"读数为空就重拉"就是每 0 tick 一发）；
 * ④ 卸载组件后作废 ⇒ 不得再出网（监听必须随组件作用域释放，否则每个访问过的页面都留一条活监听）；
 * ⑤ 合法空字典（200 + `data: []`）⇒ 作废后重取**一次**即止，且不得进失败账
 *    （"没读到"与"读到了但是空"是两种事实，①③⑤三条共用这一条边界）。
 *
 * ③⑤ 共同构成对照：只有①②的话，"每次读到空就再发一次"也算修好了。
 *
 * ## 为什么必须 mount 真组件
 *
 * 自愈靠 `watch`，而 `watch` 只在**有作用域**时才注册（生产里 `useDict` 全部在 `setup` 内调用）。
 * 直接在测试里裸调 `useDict()` 没有作用域 ⇒ 监听不会挂上，判据会稳定地"测不到这件事"。
 * 因此这里用 `@vue/test-utils` 挂一个只调用 `useDict` 的宿主组件：夹具的形状 = 生产的形状（AGENTS ㉓）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { SysDictData } from '@/types'

const h = vi.hoisted(() => ({
  getDicts: vi.fn<(dictType: string) => Promise<{ data?: SysDictData[] }>>()
}))

vi.mock('@/api/system/dict/data', () => ({ getDicts: h.getDicts }))

import { useDict } from './dict'
import useDictStore from '@/store/modules/dict'
import { errorHub } from '@/utils/errorHub'

const KEY_A = 'sys_invalidate_a'
const KEY_B = 'sys_invalidate_b'

function rows(label: string): SysDictData[] {
  return [
    { dictLabel: `${label}-男`, dictLabelEn: `${label}-Male`, dictValue: '0' },
    { dictLabel: `${label}-女`, dictLabelEn: `${label}-Female`, dictValue: '1' }
  ]
}

/** 只负责调用 `useDict` 的宿主：把组合子放进真实组件作用域（不带任何模板逻辑，避免掺进无关判据） */
const Host = defineComponent({
  name: 'DictInvalidateHost',
  setup() {
    const dict = useDict(KEY_A, KEY_B)
    return { dict }
  },
  template: '<div />'
})

/** 取某个 key 的真实出网次数（按实参过滤，不按总次数——②判的正是"谁多打了"） */
function hitsFor(key: string): number {
  return h.getDicts.mock.calls.filter((c) => c[0] === key).length
}

async function settle(times = 4): Promise<void> {
  for (let i = 0; i < times; i++) {
    await flushPromises()
    await nextTick()
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  h.getDicts.mockReset()
  h.getDicts.mockImplementation(async (key: string) => ({ data: rows(key) }))
  // errorHub 是模块级单例：不清会让上一条用例的失败归因流进下一条（b126/㉕）
  errorHub.clear()
})

describe('字典缓存作废后的自愈', () => {
  it('① 整站作废：被作废的 key 必须重新取回，读数不得永久为空', async () => {
    const wrapper = mount(Host)
    await settle()
    expect(hitsFor(KEY_A), '挂载时应当取一次').toBe(1)
    expect(wrapper.vm.dict[KEY_A].value.map((o) => o.label)).toEqual([`${KEY_A}-男`, `${KEY_A}-女`])

    const before = hitsFor(KEY_A)
    useDictStore().cleanDict()
    await settle()

    expect(hitsFor(KEY_A), '作废后必须补一轮取数').toBe(before + 1)
    expect(
      wrapper.vm.dict[KEY_A].value.map((o) => o.label),
      '读数必须自己长回来'
    ).toEqual([`${KEY_A}-男`, `${KEY_A}-女`])
    wrapper.unmount()
  })

  it('② 只作废一个 key：另一个 key 不得跟着重拉（自愈不得写成全站重取）', async () => {
    const wrapper = mount(Host)
    await settle()
    const a = hitsFor(KEY_A)
    const b = hitsFor(KEY_B)
    expect(a, '两个 key 各取一次').toBe(1)
    expect(b).toBe(1)

    useDictStore().removeDict(KEY_B)
    await settle()

    expect(hitsFor(KEY_B), '被作废的那一条必须重取').toBe(b + 1)
    expect(hitsFor(KEY_A), '没被作废的 key 不得被顺带重拉').toBe(a)
    expect(wrapper.vm.dict[KEY_A].value.length, '未作废的读数必须一直是满的').toBe(2)
    wrapper.unmount()
  })

  it('③ 重取失败：只补这一轮（不得轮询），并落可归因的失败记录', async () => {
    const wrapper = mount(Host)
    await settle()
    expect(hitsFor(KEY_A)).toBe(1)

    const store = useDictStore()
    h.getDicts.mockRejectedValueOnce({ response: { status: 502 } })
    store.cleanDict()
    await settle()
    // 再给两轮时间：若实现写成"读数为空就再发一次"，这里就会 > 2
    await settle(6)

    expect(hitsFor(KEY_A), '一次作废只补一轮；持续为空不得变成轮询').toBe(2)
    const failed = store.failed.filter((item) => item.key === KEY_A)
    expect(failed.length, '失败必须进归因账（界面据此才说得出"没加载出来"）').toBe(1)
    expect(failed[0]!.status, '状态码必须由 httpStatusOf 取到，不得冒充 0').toBe(502)
    expect(store.getDict(KEY_A), '失败不得写进缓存（空数组是"合法为空"的形状）').toBeNull()
    wrapper.unmount()
  })

  it('④ 卸载之后作废：不得再出网（监听随组件作用域释放）', async () => {
    const wrapper = mount(Host)
    await settle()
    const before = hitsFor(KEY_A)
    wrapper.unmount()

    useDictStore().cleanDict()
    await settle(6)

    expect(hitsFor(KEY_A), '页面已经关了还继续取数 = 每个访问过的页面留下一条活监听').toBe(before)
  })

  it('⑤ 合法空字典：作废后重取一次即止，且不得被记成失败', async () => {
    h.getDicts.mockImplementation(async () => ({ data: [] }))
    const wrapper = mount(Host)
    await settle()
    expect(hitsFor(KEY_A), '空字典同样是一次真实取数').toBe(1)
    expect(wrapper.vm.dict[KEY_A].value, '空字典的读数是空数组').toEqual([])

    const store = useDictStore()
    expect(store.getDict(KEY_A), '"读到了但是空"必须留下缓存条目（与"没读到"的 null 分开）').toEqual([])
    expect(store.failed.length, '合法空字典不得进失败账').toBe(0)

    store.cleanDict()
    await settle(6)

    expect(hitsFor(KEY_A), '一次作废只补一轮，空结果不得触发重试风暴').toBe(2)
    expect(store.failed.length, '补回来的仍是空 ⇒ 仍然不得记失败').toBe(0)
    wrapper.unmount()
  })
})
