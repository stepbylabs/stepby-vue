/**
 * b151：字典缓存存**语言中立**条目 ⇒ 切语言只重新求值，不重新出网、不清缓存。
 *
 * 这条文件刻意**不 mock `@/i18n`**，这是它存在的理由：
 * 生产里 `getLanguage()` 读的是 `i18n.global.locale.value` 这枚**响应式源**，
 * 一旦把它 mock 成常量函数，`computed` 就失去依赖 ⇒ "派生读数跟着语言重算"这一支
 * 在判据里结构性消失。本批实测就是这个形状：`utils/dict.test.ts` 的 mock 版本里
 * 切语言后读数仍是旧语言（`expected 'Male' to be '男'`），红的是夹具而不是产品
 * （AGENTS ㉓：夹具的形状必须等于生产码真实产出的形状）。
 *
 * 判据方向三件事同判，缺一都能被"退化成改造前行为"的写法蒙过：
 * ① 同一个 ref 的读数必须跟着换语言（真的重算了）；
 * ② 出网次数必须**一字不变**（否则"免重拉"是假的——改造前正是靠 `layout/index.vue`
 *   在 locale 变化时 `cleanDict()` 把全站字典重拉一遍来换语言）；
 * ③ 缓存条目必须还在（`cleanDict` 那一支不得复活）。
 * 只断①的话，"切语言时偷偷重拉"照样能过，而那恰恰是本次要消除的行为。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { SysDictData } from '@/types'

const h = vi.hoisted(() => ({
  getDicts: vi.fn<(dictType: string) => Promise<{ data?: SysDictData[] }>>()
}))

vi.mock('@/api/system/dict/data', () => ({ getDicts: h.getDicts }))

import { useDict } from './dict'
import { setLanguage, getLanguage } from '@/i18n'
import useDictStore from '@/store/modules/dict'
import { errorHub } from '@/utils/errorHub'

async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('useDict 的语言派生（真 i18n，不 mock）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    h.getDicts.mockReset()
    // errorHub 与 i18n 语言都是模块级单例，不清就会跨用例/跨文件污染（b126/㉕）
    errorHub.clear()
  })

  it('切语言：读数当场换语言、出网次数不变、缓存不被清', async () => {
    h.getDicts.mockImplementation(async () => ({
      data: [{ dictLabel: '男', dictLabelEn: 'Male', dictValue: '0' }]
    }))

    // 前置：先切到英文再取字典，让"取数那一刻的语言"与"后来切换的语言"是两个值
    const opened = await setLanguage('en-US')
    expect(opened.applied, 'en-US 语言包没装载起来 ⇒ 这条判据没有生效路径').toBe(true)
    expect(getLanguage()).toBe('en-US')

    const res = useDict('sys_locale_live')
    await flush()
    expect(res['sys_locale_live'].value[0].label).toBe('Male')
    const requests = h.getDicts.mock.calls.length
    expect(requests, '一次取数应当只出网一次').toBe(1)

    // ① 换语言 ⇒ 同一个 ref 的读数重算
    const back = await setLanguage('zh-CN')
    expect(back.applied).toBe(true)
    expect(res['sys_locale_live'].value[0].label).toBe('男')
    // ② 没有重拉 ③ 缓存还在
    expect(h.getDicts).toHaveBeenCalledTimes(requests)
    expect(useDictStore().getDict('sys_locale_live')).not.toBeNull()

    // 对照组：再切回英文仍然只一次请求 ⇒ 上面两条不是"只算一次就冻住"的假象
    await setLanguage('en-US')
    expect(res['sys_locale_live'].value[0].label).toBe('Male')
    expect(h.getDicts).toHaveBeenCalledTimes(requests)

    // 还原必须判（㊹③：调用了还原函数 ≠ 环境真的回到原样）
    await setLanguage('zh-CN')
    expect(getLanguage()).toBe('zh-CN')
  })

  it('英文标签缺失时回退中文（真 i18n 通道下的同一支，防止只在 mock 里成立）', async () => {
    h.getDicts.mockImplementation(async () => ({
      data: [{ dictLabel: '未知', dictValue: '2' }]
    }))
    await setLanguage('en-US')

    const res = useDict('sys_locale_fallback')
    await flush()
    expect(res['sys_locale_fallback'].value[0].label).toBe('未知')

    await setLanguage('zh-CN')
    expect(res['sys_locale_fallback'].value[0].label).toBe('未知')
    expect(getLanguage()).toBe('zh-CN')
  })
})
