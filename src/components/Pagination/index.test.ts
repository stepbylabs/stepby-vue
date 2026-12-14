/**
 * Pagination 组件分页出口测试（b303，坐实 b231 挂账"pageSize 双请求"）。
 *
 * el-pagination 改 pageSize 且当前页超界时会连发 size-change + current-change
 * （内部钳页补发）；修复前两个 handler 各自 emit ⇒ 双请求，且 size-change 里读
 * props.page（父渲染未 flush）是旧页码 ⇒ 首个请求参数错位。修复后同渲染周期合并
 * 成一次 emit、参数取最后一次（钳页后的正确值）。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import Pagination from './index.vue'
import { __testables, resetPageSizeClampNoticeForTest } from '@/utils/request'

/** el-pagination 测试桩（带 name 供 findComponent 定位；事件由用例手动 emit） */
const ElPaginationStub = {
  name: 'ElPagination',
  template: '<div class="el-pagination-stub" />',
  emits: ['size-change', 'current-change', 'update:current-page', 'update:page-size']
}

function factory(props: Record<string, unknown>) {
  return mount(Pagination, {
    props: { total: 30, page: 3, limit: 10, autoScroll: false, ...props },
    global: { stubs: { 'el-pagination': ElPaginationStub } }
  })
}

/** 触发一次事件并等合并出口 flush（nextTick 在渲染 flush 后执行） */
async function fire(wrapper: ReturnType<typeof factory>, event: string, arg: number) {
  wrapper.findComponent({ name: 'ElPagination' }).vm.$emit(event, arg)
  await nextTick()
  await nextTick()
}

function emitted(wrapper: ReturnType<typeof factory>) {
  // wrapper.emitted 返回 [ [args], [args], ... ]——拍平成 payload 数组便于断言
  // （泛型不用 <T>：test-utils 的 emitted 泛型语义按"单参数"推断，显式收窄更直白）
  const flat: Array<{ page: number; limit: number }> = []
  for (const args of wrapper.emitted('pagination') ?? []) {
    const payload = (args as Array<{ page: number; limit: number }>)[0]
    if (payload) flat.push(payload)
  }
  return flat
}

describe('Pagination 合并出口（b303）', () => {
  const baseProps = { total: 30, page: 3, limit: 10, autoScroll: false }

  it('size-change 超界 + current-change 连发 ⇒ 只 emit 一次、参数为钳页后的 {1, 50}', async () => {
    const wrapper = factory({ ...baseProps, autoScroll: true })
    // el-pagination 内部连发顺序：先 size-change（此时父渲染尚未 flush），再 current-change(1)
    const el = wrapper.findComponent({ name: 'ElPagination' })
    el.vm.$emit('size-change', 50)
    el.vm.$emit('current-change', 1)
    await nextTick()
    await nextTick()
    const all = emitted(wrapper)
    expect(all.length, '同周期连发必须合并成一次 emit').toBe(1)
    expect(all[0]).toEqual({ page: 1, limit: 50 })
    wrapper.unmount()
  })

  it('size-change 不超界 ⇒ 单次 emit {1, 新limit}（无手动钳页）', async () => {
    const wrapper = factory({ total: 100, page: 1, limit: 10, autoScroll: false })
    await fire(wrapper, 'size-change', 50)
    const all = emitted(wrapper)
    expect(all.length).toBe(1)
    expect(all[0]).toEqual({ page: 1, limit: 50 })
    wrapper.unmount()
  })

  it('正常翻页 ⇒ 单次 emit {新页, 当前limit}，pendingEmit 为 null 读 props', async () => {
    const wrapper = factory({ ...baseProps, autoScroll: false })
    await fire(wrapper, 'current-change', 2)
    const all = emitted(wrapper)
    expect(all.length).toBe(1)
    expect(all[0]).toEqual({ page: 2, limit: 10 })
    wrapper.unmount()
  })

  it('跨事件循环的两次独立翻页 ⇒ 各自 emit（不受合并影响）', async () => {
    const wrapper = factory({ ...baseProps, autoScroll: false })
    await fire(wrapper, 'current-change', 2)
    await fire(wrapper, 'current-change', 3)
    const all = emitted(wrapper)
    expect(all.length, '两个独立事件循环不得被合并吞掉').toBe(2)
    expect(all[0]).toEqual({ page: 2, limit: 10 })
    expect(all[1]).toEqual({ page: 3, limit: 10 })
    wrapper.unmount()
  })

  it('size-change 单发（el-pagination 不补发 current-change 的版本形态）⇒ 仍 emit 一次', async () => {
    const wrapper = factory({ ...baseProps, autoScroll: false })
    await fire(wrapper, 'size-change', 50)
    const all = emitted(wrapper)
    expect(all.length).toBe(1)
    // 钳页后的页码要靠父组件 v-model 生效——单发场景 emit 的是事件参数页语义：page=钳回的 1
    expect(all[0]).toEqual({ page: 1, limit: 50 })
    wrapper.unmount()
  })
})

/**
 * b484：`x-page-size-clamped` 是**全局广播**（没有请求身份），订阅方只能"收缩"、
 * 不能"抬高"，也不能被无关页面的钳制信号改写。
 *
 * 立案形态：`CacheKeys` 的分页器允许 200，另一个 keep-alive 页面是 10；一旦 200 那条
 * 请求被后端钳到 100，修复前 `!==` 会把 10 也改成 100（反向也会把 20 改成 1）。
 */
describe('Pagination 每页条数钳制的作用域（b484）', () => {
  beforeEach(() => {
    // 清掉上一条用例遗留的订阅者（组件卸载会退订，这里兜底防用例顺序影响）
    resetPageSizeClampNoticeForTest()
  })

  it('实际值小于当前值 ⇒ 收缩到实际值（本控件确实落在被钳区间）', async () => {
    const wrapper = factory({ total: 1000, page: 1, limit: 1000 })
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100', 'x-page-size-requested': '1000' }, {})
    await nextTick()
    expect(wrapper.emitted('update:limit')).toEqual([[100]])
    wrapper.unmount()
  })

  it('实际值大于当前值 ⇒ 不得抬高无关页面的分页器（10 不能被 100 改写）', async () => {
    const wrapper = factory({ total: 1000, page: 1, limit: 10 })
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100', 'x-page-size-requested': '1000' }, {})
    await nextTick()
    expect(wrapper.emitted('update:limit')).toBeUndefined()
    wrapper.unmount()
  })

  it('请求值不匹配 ⇒ 即使当前值更大也不得改写（别人的 100 上限不能压本页 200）', async () => {
    const wrapper = factory({ total: 1000, page: 1, limit: 200 })
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100', 'x-page-size-requested': '1000' }, {})
    await nextTick()
    expect(wrapper.emitted('update:limit')).toBeUndefined()
    wrapper.unmount()
  })

  it('缺请求值头 ⇒ 不做修正（无身份信号不得回退成"只收缩"）', async () => {
    const wrapper = factory({ total: 1000, page: 1, limit: 1000 })
    __testables.attachPageSizeClampNotice({ 'x-page-size-clamped': '100' }, {})
    await nextTick()
    expect(wrapper.emitted('update:limit'), '缺请求值头时不得改写控件（b484 归属守卫）').toBeUndefined()
    wrapper.unmount()
  })
})
