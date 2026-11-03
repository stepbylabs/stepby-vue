import { reactive, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useSortArrow } from '@/composables/useSortArrow'
import { type SortEffect } from '@/utils/sortDirection'

/**
 * 箭头必须跟着"页面真正下发的排序"走。绑静态常量时，表格重挂载后箭头显示的是常量方向，
 * 而数据是上一次点击的方向 —— 界面在说谎（b140 真机实测 `aria-sort="descending"` 配
 * `isAsc=ascending`）。这一族判据钉的就是"派生"而不是"常量"。
 *
 * "没有排序"在这一族里由 `undefined` 表达（不是 `{}`）：这个值直接绑给 `:default-sort`，
 * 而 EP 的 `Sort` 两个键都必填 —— 判据的形状必须等于消费方真实要求的形状（前言 ㉓）。
 */
describe('useSortArrow：箭头由真正下发的排序参数派生', () => {
  it('① 有排序参数时直接派生（两种风格都认）', () => {
    const q = ref({ orderByColumn: 'loginTime', isAsc: 'ascending' })
    expect(useSortArrow(q).value).toEqual({ prop: 'loginTime', order: 'ascending' })
    const s = ref({ orderByColumn: 'operTime', isAsc: 'desc' })
    expect(useSortArrow(s).value).toEqual({ prop: 'operTime', order: 'descending' })
  })

  it('② 参数变化必须跟着变（翻页保留 / URL 恢复 / 点击后回灌）', () => {
    const q = ref<{ orderByColumn?: string; isAsc?: string }>({})
    const arrow = useSortArrow(q)
    expect(arrow.value, '没有排序请求时不得凭空造出方向').toBeUndefined()
    q.value = { orderByColumn: 'createTime', isAsc: 'descending' }
    expect(arrow.value).toEqual({ prop: 'createTime', order: 'descending' })
    q.value = {}
    expect(arrow.value, '清空参数后箭头必须一起清空').toBeUndefined()
  })

  it('③ 只有列名没有方向（或反之）不算方向 —— 半截事实不得画成箭头', () => {
    expect(useSortArrow(ref({ orderByColumn: 'loginTime', isAsc: undefined })).value).toBeUndefined()
    expect(useSortArrow(ref({ orderByColumn: undefined, isAsc: 'asc' })).value).toBeUndefined()
  })

  it('④ fallback 取函数：页面默认常量被 resetQuery 改写后必须跟着生效', () => {
    const q = ref<{ orderByColumn?: string; isAsc?: string }>({})
    // 夹具形状 = 页面默认常量的声明形状：`order` 是那两个字面量之一，不是任意 string。
    // 写成裸 `ref({...})` 会被 TS 推成 `order: string` ⇒ 既进不了 `:default-sort`，
    // 也会把 `order: 'desc'` 这类真缺陷放行（EP 只认全拼，短写在它那里画不出箭头）。
    const pageDefault = ref<SortEffect>({ prop: 'loginTime', order: 'descending' })
    const arrow = useSortArrow(q, () => pageDefault.value)
    expect(arrow.value, '无请求时回退页面默认').toEqual({ prop: 'loginTime', order: 'descending' })
    // 传值（一次性快照）就是这个断言的对照组：改写常量后箭头仍停在旧值
    pageDefault.value = { prop: 'createTime', order: 'ascending' }
    expect(arrow.value).toEqual({ prop: 'createTime', order: 'ascending' })
    q.value = { orderByColumn: 'loginTime', isAsc: 'asc' }
    expect(arrow.value, '有真正下发的排序时，页面默认必须让位').toEqual({ prop: 'loginTime', order: 'ascending' })
  })

  it('⑤ 接 reactive 对象（个人中心面板的写法）', () => {
    const q = reactive({ orderByColumn: 'loginTime', isAsc: 'desc' })
    const arrow = useSortArrow(q)
    expect(arrow.value).toEqual({ prop: 'loginTime', order: 'descending' })
    q.isAsc = 'asc'
    expect(arrow.value).toEqual({ prop: 'loginTime', order: 'ascending' })
  })

  it('⑥ 参数值不是字符串一律按「无方向」（数组形状是 URL 重复键真实可达的）', () => {
    // `?isAsc=asc&isAsc=desc` 时 vue-router 给的是 `string[]`，而 `restoreQueryFromUrl` 最后一句
    // `target[k] = v`（useCrudTable.ts:412）原样写进查询对象 ⇒ 读侧的 `unknown` 不是假设。
    // 读侧类型因此声明成 `SortQuerySource`（两个键 `unknown`）：这条守卫在类型上看得出来是必需的，
    // 而不是「看起来多余、下次重构被删掉」。
    expect(useSortArrow(ref({ orderByColumn: ['loginTime', 'x'], isAsc: ['asc', 'desc'] })).value).toBeUndefined()
    expect(useSortArrow(ref({ orderByColumn: 12, isAsc: true })).value).toBeUndefined()
    // 写侧会置空的两种（null / undefined）也在同一支守卫里
    expect(useSortArrow(ref({ orderByColumn: null, isAsc: undefined })).value).toBeUndefined()
  })

  it('⑦ 派生值必须能直接绑给 :default-sort（EP 要 prop 与 order 同时在场）', () => {
    // 这一条把"消费方的要求"签进判据：把 `SortEffect` 改回可选键，`undefined` 之外的分支
    // 就通不过这个赋值检查（b151 #22 的成因正是 15 个页面把箭头绑进 :default-sort 时报错）。
    const assignable = (v: SortEffect | undefined): { prop: string; order: 'ascending' | 'descending' } | undefined => v
    expect(assignable(useSortArrow(ref({ orderByColumn: 'a', isAsc: 'asc' })).value)).toEqual({
      prop: 'a',
      order: 'ascending'
    })
  })
})
