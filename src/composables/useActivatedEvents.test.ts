/**
 * KeepAlive 感知的事件订阅（b154）
 *
 * 判据形状说明：
 * - 宿主必须是**真 `<KeepAlive>` + 真分支切换**：`onActivated`/`onDeactivated` 只在缓存子树里
 *   触发，手工调实例上的钩子造不出 Vue 的缓存/复用路径（㉓）；
 * - "失活期间不重取"与"回来必须补一轮"是**同一件事的两个方向**，只断前者时"永远不干活"
 *   也能全绿（⑭：闸门生效与按钮失灵同形），所以每一支都必须配方向相反的对照组；
 * - 同键多次只补一轮、不同键各补一轮、补完不重复注册，这三件事各自挡一种退化：
 *   合并（AGENTS：复用可合并、事件必须补一轮）、漏键、以及在一次激活里把刚记上的键
 *   再消费一遍；
 * - 非缓存组件不触发那两个钩子 ⇒ `inTree` 取默认值 true 时包装层必须完全透明，
 *   这一条由「不套 KeepAlive」的对照组证（默认值取 false 会让全站 WS 订阅静默失效）。
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { defineComponent, nextTick, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import { useActivatedEvents } from './useActivatedEvents'

type Handlers = Record<string, () => void | Promise<void>>

/**
 * 真 `<KeepAlive>` 宿主：`cached` 为 false 时子组件**不在缓存子树里**（对照组用）。
 * 返回的 `bound` 是"注册到事件总线上那只函数"，测试直接按名字调用它。
 */
function harness(handlers: Handlers, cached: boolean) {
  const child = defineComponent({
    name: 'child',
    setup() {
      const { guard } = useActivatedEvents()
      const bound: Record<string, () => void> = {}
      for (const [key, run] of Object.entries(handlers)) bound[key] = guard(key, run)
      return { bound }
    },
    template: '<div class="child" />'
  })
  const other = defineComponent({ name: 'other', template: '<div class="other" />' })
  const showChild = ref(true)
  const inner = cached
    ? '<KeepAlive><child v-if="showChild" key="child" /><other v-else key="other" /></KeepAlive>'
    : '<child v-if="showChild" key="child" /><other v-else key="other" />'
  const host = defineComponent({
    components: { child, other },
    setup: () => ({ showChild }),
    template: `<div>${inner}</div>`
  })
  return { host, child, showChild }
}

/** 取缓存子组件上那批"已接线"的处理器（切走/切回后仍是同一个实例，句柄不换）。 */
function boundOf(w: ReturnType<typeof mount>, child: ReturnType<typeof defineComponent>) {
  return w.findComponent(child).vm as unknown as { bound: Record<string, () => void> }
}

const mounted: Array<{ unmount: () => void }> = []

function mountHost(host: ReturnType<typeof defineComponent>) {
  const w = mount(host)
  mounted.push(w)
  return w
}

async function settle(showChild: Ref<boolean>, value: boolean): Promise<void> {
  showChild.value = value
  await nextTick()
}

/**
 * 让 `fire()` 那条链上的 microtask 全部落地。
 *
 * 断言与 **还原 spy** 都必须排在它之后：还原之后再落地的那一条会打到真 console 上，
 * vitest 把它记在本用款的 stderr 里——"实现吞了异常并留痕"这件事就同时变成了噪声源（b111 ②
 * "验证失败态会留下副作用，断言必须自己清场"的同一课在证据通道上）。
 */
async function flushErrors(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  // 未卸载的宿主会把钩子留在下一轮用例的同一个组件定义上（跨用例互相干扰，b113 实测同族）
  mounted.splice(0).forEach((w) => w.unmount())
})

describe('useActivatedEvents × KeepAlive（b154）', () => {
  it('在屏上立刻处理：一次都不少（不排队、不等回来）', async () => {
    const onTodo = vi.fn()
    const h = harness({ flowTodo: onTodo }, true)
    const w = mountHost(h.host)

    boundOf(w, h.child).bound.flowTodo()
    expect(onTodo, '在屏上时必须同步进入原逻辑').toHaveBeenCalledTimes(1)

    boundOf(w, h.child).bound.flowTodo()
    expect(onTodo).toHaveBeenCalledTimes(2)
  })

  it('失活期间到达不重取（没有观众），回到屏上补一轮', async () => {
    const onTodo = vi.fn()
    const h = harness({ flowTodo: onTodo }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.flowTodo()
    expect(onTodo, '人不在这一页时不得发起取数').not.toHaveBeenCalled()

    await settle(h.showChild, true)
    expect(onTodo, '回到这一页必须补一轮（否则红点永久落后）').toHaveBeenCalledTimes(1)
  })

  it('同键多次只补一轮；不同键各补一轮', async () => {
    const onTodo = vi.fn()
    const onFinished = vi.fn()
    const h = harness({ flowTodo: onTodo, flowFinished: onFinished }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.flowTodo()
    bound.flowTodo()
    bound.flowTodo()
    bound.flowFinished()
    expect(onTodo).not.toHaveBeenCalled()

    await settle(h.showChild, true)
    expect(onTodo, '重取一次就能拿到全部事实：同键多次属"可合并"那一侧').toHaveBeenCalledTimes(1)
    expect(onFinished, '不同键是不同事件，必须各补一轮').toHaveBeenCalledTimes(1)
  })

  it('补完即清账：第二次回来没有新帧就一枪都不补', async () => {
    const onTodo = vi.fn()
    const h = harness({ flowTodo: onTodo }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.flowTodo()
    await settle(h.showChild, true)
    expect(onTodo).toHaveBeenCalledTimes(1)

    // 再走一轮"切走但没有新帧"：pending 若没清，这里会再补一次（每次进出多打一次列表请求）
    await settle(h.showChild, false)
    await settle(h.showChild, true)
    expect(onTodo, '已消费的键不得在后续激活里重复回放').toHaveBeenCalledTimes(1)
  })

  it('回来后新到的帧立刻处理（inTree 必须复位，否则一离开就永久变成"记账"）', async () => {
    const onTodo = vi.fn()
    const h = harness({ flowTodo: onTodo }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.flowTodo()
    await settle(h.showChild, true)
    expect(onTodo).toHaveBeenCalledTimes(1)

    bound.flowTodo()
    expect(onTodo, '回到屏上之后必须恢复"立刻处理"').toHaveBeenCalledTimes(2)
  })

  it('补的那一轮读的是回来这一刻的状态（屏上必须是当前问题的那批数据）', async () => {
    // 真实形状：flow 页的处理器按 activeTab 分流。失活期间 tab 被切走（例如页签恢复、
    // 或另一路代码写入），回来补的那一轮应当按**新** tab 取数，而不是按帧到达时的旧 tab。
    const tab = ref('todo')
    const seen: string[] = []
    // 语句体而非表达式体：`guard` 的契约是 `void | Promise<void>`，`seen.push(..)` 返回 number
    // 会被判成类型错误（vuetsc 棘轮本轮实测抓到）。真实处理器（flow 页 `loadTodo()`）本就不返回值。
    const h = harness(
      {
        flowTodo: () => {
          seen.push(tab.value)
        }
      },
      true
    )
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.flowTodo()
    tab.value = 'done'
    await settle(h.showChild, true)
    expect(seen, '回放是"再跑一次那段逻辑"，不是"把当时的结论补写回来"').toEqual(['done'])
  })

  it('处理器同步抛错不得逸出（帧由事件总线派发，一条炸不能带崩整条总线）', async () => {
    // 这一条上线第一次真跑就红了：`Promise.resolve(run())` 里 run() 在 Promise 之外被调用，
    // 同步异常直接回到调用栈（㉖：判据的价值由变异/真跑给，不由作者自述给）。
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const good = vi.fn()
    const h = harness(
      {
        bad: () => {
          throw new Error('boom')
        },
        good
      },
      true
    )
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    expect(() => bound.bad(), '抛错必须吞在包装层里').not.toThrow()
    await flushErrors()
    if (import.meta.env.DEV) expect(errorSpy).toHaveBeenCalled()

    bound.good()
    expect(good, '一条处理器坏了不得影响另一条').toHaveBeenCalledTimes(1)
    errorSpy.mockRestore()
  })

  it('处理器返回的拒绝不得逸出，也不得变成 unhandled rejection', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const h = harness({ bad: () => Promise.reject(new Error('异步失败')) }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    expect(() => bound.bad()).not.toThrow()
    await flushErrors()
    // 若实现少那句 .catch，这里留下的是一条未处理拒绝（vitest 会把它报成本用例的失败）
    if (import.meta.env.DEV) expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('失活期间的异步拒绝同样被吞：回来补的那一轮不得把拒绝抛给渲染', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const h = harness({ bad: () => Promise.reject(new Error('失活期失败')) }, true)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    await settle(h.showChild, false)
    bound.bad()
    // 补的那一轮由 onActivated 驱动：拒绝逸出会让这一次渲染抛错，本用例因此直接红
    await settle(h.showChild, true)
    await flushErrors()
    if (import.meta.env.DEV) expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('同一键注册两个处理器 ⇒ 构造时响亮失败（补采只会回放最后一个）', () => {
    const dup = defineComponent({
      setup() {
        const { guard } = useActivatedEvents()
        guard('same', () => {})
        guard('same', () => {})
        return {}
      },
      template: '<div />'
    })
    expect(() => mount(dup)).toThrow(/same/)
  })

  it('对照组：不在缓存子树里的组件完全透明（默认 inTree=true 是承重的）', async () => {
    const onTodo = vi.fn()
    const h = harness({ flowTodo: onTodo }, false)
    const w = mountHost(h.host)
    const { bound } = boundOf(w, h.child)

    bound.flowTodo()
    expect(onTodo, '没有 activated 可依赖的组件必须照旧立刻处理').toHaveBeenCalledTimes(1)

    // 非缓存组件切走＝真卸载：钩子不会把它标成"不在树里"，所以包装层行为一字不变
    await settle(h.showChild, false)
    bound.flowTodo()
    expect(onTodo, '默认值取 false 会让全站非缓存页的 WS 订阅静默失效').toHaveBeenCalledTimes(2)
  })
})
