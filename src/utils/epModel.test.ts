import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref, nextTick, h } from 'vue'
import { ElSwitch, ElRadioGroup, ElRadio, ElTabs, ElTabPane, ElCheckbox, ElCheckboxGroup } from 'element-plus'
import { writeBoolean, writeIf, writeWithin } from '@/utils/epModel'

/**
 * `utils/epModel` 的**受控写回**判据（b176）。
 *
 * 立项理由：把 `v-model` 换成 `:model-value` + 守卫写回之后，注释里那句
 * "受控模式让控件自己弹回原值" 是一个**前提**，而 AGENTS ㊻(c) 明确记过反面事实：
 * EP 的受控控件在 `modelValue` 没变化时**没有 watcher 可跑**，屏幕可能停在用户点的那一项。
 * 前提不成立的"健壮性改进"比缺陷更坏（⑯(c)），所以这里用**真实 EP 组件**（不是 stub）
 * 逐控件实测：越界写回被丢弃之后，DOM 必须回到原值。
 *
 * 三条腿各自独立：模型不动（守卫本身）／DOM 回弹（EP 契约）／合法值照常写入（对照组）。
 * 少了对照组，"这个控件永远点不动"同样能满足前两条。
 */

const mounted: Array<{ unmount: () => void }> = []
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
  vi.restoreAllMocks()
})

function track<T extends { unmount: () => void }>(w: T): T {
  mounted.push(w)
  return w
}

/** el-switch：布尔值域，拒绝一切非 boolean 写回 */
function switchHost(initial: boolean) {
  return defineComponent({
    setup() {
      const on = ref(initial)
      // 刻意拒绝所有写回：模拟"后端枚举扩员 / 值域不同步"时守卫丢弃的那一支
      const write = writeIf(on, (_v): _v is boolean => false)
      return { on, write }
    },
    render() {
      return h(ElSwitch, { modelValue: this.on, 'onUpdate:modelValue': this.write })
    }
  })
}

describe('epModel：越界写回被丢弃后，控件必须回到原值（真实 EP，非 stub）', () => {
  it('el-switch：拒绝写回 ⇒ 模型不动，且 aria-checked 回到原值', async () => {
    const w = track(mount(switchHost(false), { attachTo: document.body }))
    const input = w.find('input')
    expect(input.attributes('aria-checked')).toBe('false')

    await input.trigger('click')
    await nextTick()
    await nextTick()

    expect((w.vm as unknown as { on: boolean }).on).toBe(false)
    // 这一条才是承重的：屏幕上的开关不得停在"开"
    expect(w.find('input').attributes('aria-checked')).toBe('false')
  })

  it('el-switch 对照组：接受写回 ⇒ 模型与 DOM 一起变（证明前一条不是"永远点不动"）', async () => {
    const host = defineComponent({
      setup() {
        const on = ref(false)
        return { on, write: writeBoolean(on) }
      },
      render() {
        return h(ElSwitch, { modelValue: this.on, 'onUpdate:modelValue': this.write })
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    await w.find('input').trigger('click')
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { on: boolean }).on).toBe(true)
    expect(w.find('input').attributes('aria-checked')).toBe('true')
  })

  it('el-radio-group：拒绝写回 ⇒ 模型不动，且原选项仍是选中项', async () => {
    const host = defineComponent({
      setup() {
        const status = ref<'0' | '1'>('0')
        const write = writeIf(status, (_v): _v is '0' | '1' => false)
        return { status, write }
      },
      render() {
        return h(ElRadioGroup, { modelValue: this.status, 'onUpdate:modelValue': this.write }, () => [
          h(ElRadio, { value: '0' }, () => '停用'),
          h(ElRadio, { value: '1' }, () => '正常')
        ])
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    const inputs = w.findAll('input[type="radio"]')
    expect((inputs[0].element as HTMLInputElement).checked).toBe(true)

    await inputs[1].trigger('change')
    await nextTick()
    await nextTick()

    expect((w.vm as unknown as { status: string }).status).toBe('0')
    const after = w.findAll('input[type="radio"]')
    expect((after[0].element as HTMLInputElement).checked).toBe(true)
    expect((after[1].element as HTMLInputElement).checked).toBe(false)
  })

  it('el-radio-group 对照组：接受写回 ⇒ 选中项真的换过去', async () => {
    const host = defineComponent({
      setup() {
        const status = ref<'0' | '1'>('0')
        return { status, write: writeWithin(status, ['0', '1'] as const) }
      },
      render() {
        return h(ElRadioGroup, { modelValue: this.status, 'onUpdate:modelValue': this.write }, () => [
          h(ElRadio, { value: '0' }, () => '停用'),
          h(ElRadio, { value: '1' }, () => '正常')
        ])
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    await w.findAll('input[type="radio"]')[1].trigger('change')
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { status: string }).status).toBe('1')
    expect((w.findAll('input[type="radio"]')[1].element as HTMLInputElement).checked).toBe(true)
  })

  it('el-radio-group 走 @change（本仓多数站点的写法）：拒绝写回同样必须回弹', async () => {
    const host = defineComponent({
      setup() {
        const status = ref<'0' | '1'>('0')
        return { status, onChange: (_v: unknown) => void 0 }
      },
      render() {
        return h(ElRadioGroup, { modelValue: this.status, onChange: this.onChange }, () => [
          h(ElRadio, { value: '0' }, () => '停用'),
          h(ElRadio, { value: '1' }, () => '正常')
        ])
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    await w.findAll('input[type="radio"]')[1].trigger('change')
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { status: string }).status).toBe('0')
    const after = w.findAll('input[type="radio"]')
    expect((after[0].element as HTMLInputElement).checked).toBe(true)
    expect((after[1].element as HTMLInputElement).checked).toBe(false)
  })

  /**
   * 负结论二（实测）：**独立 `el-checkbox`（不在 group 内）也不回弹**。
   *
   * 与 group 内的 checkbox 相反（下一条用例证明 group 内会回弹）。因此独立 checkbox 的
   * `@change` / `@update:model-value` 处理器**必须是全量写回**（`$event === true` 这类 coerce），
   * 不得是"只接受某些值"的守卫——否则屏幕停在勾选态而模型没变。
   *
   * 本仓当前 9 处独立 checkbox 逐条读过，全部是 coerce 或取反（`toggleCheckAll` 忽略 emit 值），
   * 所以今天没有活缺陷；本用例钉住的是**前提**，防止下一个人给它加守卫。
   */
  it('el-checkbox（独立）：拒绝写回 ⇒ 模型不动但勾选态**不回弹**（所以处理器必须全量写回）', async () => {
    const host = defineComponent({
      setup() {
        const on = ref(false)
        return { on, onChange: (_v: unknown) => void 0 }
      },
      render() {
        return h(ElCheckbox, { modelValue: this.on, onChange: this.onChange }, () => '展开/折叠')
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    const input = w.find('input[type="checkbox"]')
    expect((input.element as HTMLInputElement).checked).toBe(false)
    // 必须真的把 checked 置真再发 change：EP 的 v-model 读 event.target.checked，
    // 只 trigger('change') 会让它读到 false ⇒ "模型没变"变成空跑（对照组抓出来的）。
    await input.setValue(true)
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { on: boolean }).on).toBe(false)
    // 脱节：模型 false，屏幕仍勾选
    expect((w.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('el-checkbox 对照组：全量写回（coerce）下模型与勾选态一致', async () => {
    const host = defineComponent({
      setup() {
        const on = ref(false)
        return { on, write: writeBoolean(on) }
      },
      render() {
        return h(ElCheckbox, { modelValue: this.on, 'onUpdate:modelValue': this.write }, () => '展开/折叠')
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    await w.find('input[type="checkbox"]').setValue(true)
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { on: boolean }).on).toBe(true)
    expect((w.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('el-checkbox-group：拒绝写回 ⇒ 模型不动且勾选集合回到原样', async () => {
    const host = defineComponent({
      setup() {
        const picked = ref<string[]>(['a'])
        return { picked, write: (_v: unknown) => void 0 }
      },
      render() {
        return h(ElCheckboxGroup, { modelValue: this.picked, 'onUpdate:modelValue': this.write }, () => [
          h(ElCheckbox, { value: 'a' }, () => 'A'),
          h(ElCheckbox, { value: 'b' }, () => 'B')
        ])
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    const boxes = w.findAll('input[type="checkbox"]')
    expect((boxes[0].element as HTMLInputElement).checked).toBe(true)
    await boxes[1].setValue(true)
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { picked: string[] }).picked).toEqual(['a'])
    const after = w.findAll('input[type="checkbox"]')
    expect((after[0].element as HTMLInputElement).checked).toBe(true)
    expect((after[1].element as HTMLInputElement).checked).toBe(false)
  })

  /**
   * 负结论（实测钉住，不是推断）：**el-tabs 不适用守卫写回**。
   *
   * 它自持内部 `currentName`，点击后先改自己再 emit；父层丢弃写回时 `modelValue` 没变化
   * ⇒ 没有 watcher 可跑 ⇒ 页签与 pane 都停在用户点的那一项，而模型还是旧值。
   * 本用例断言的正是这个**事实**：哪天 EP 改成完全受控，这条会红，那时才允许重新讨论。
   *
   * 因此 `el-tabs` 一律 `v-model` + `TabPaneName`（值域由模板静态 `name` 封闭），
   * 由 `epModelTabs.guard.test.ts` 常驻禁止 `:model-value` 写法。
   */
  it('el-tabs：拒绝写回 ⇒ 模型不动，但页签**不会**回弹（所以禁止对 tabs 用守卫写回）', async () => {
    const host = defineComponent({
      setup() {
        const tab = ref<'a' | 'b'>('a')
        const write = writeIf(tab, (_v): _v is 'a' | 'b' => false)
        return { tab, write }
      },
      render() {
        return h(ElTabs, { modelValue: this.tab, 'onUpdate:modelValue': this.write }, () => [
          h(ElTabPane, { label: 'A', name: 'a' }, () => 'pane-a'),
          h(ElTabPane, { label: 'B', name: 'b' }, () => 'pane-b')
        ])
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    expect(w.findAll('.el-tabs__item')[0].classes()).toContain('is-active')

    await w.findAll('.el-tabs__item')[1].trigger('click')
    await nextTick()
    await nextTick()

    const vm = w.vm as unknown as { tab: string }
    expect(vm.tab).toBe('a')
    const after = w.findAll('.el-tabs__item')
    // 脱节：模型说 a，屏幕说 b
    expect(after[0].classes()).not.toContain('is-active')
    expect(after[1].classes()).toContain('is-active')
  })

  it('el-tabs：v-model（正确写法）下模型与页签始终一致，含值域外 pane 的自我纠正', async () => {
    const host = defineComponent({
      setup() {
        // 复刻 /monitor/online 无权限档：只渲染 name="empty" 一个 pane
        const tab = ref<string>('empty')
        return { tab }
      },
      render() {
        return h(
          ElTabs,
          { modelValue: this.tab, 'onUpdate:modelValue': (v: unknown) => (this.tab = v as string) },
          () => [h(ElTabPane, { label: '提示', name: 'empty' }, () => 'no-perm')]
        )
      }
    })
    const w = track(mount(host, { attachTo: document.body }))
    await nextTick()
    await w.find('.el-tabs__item').trigger('click')
    await nextTick()
    await nextTick()
    expect((w.vm as unknown as { tab: string }).tab).toBe('empty')
    expect(w.find('.el-tabs__item').classes()).toContain('is-active')
  })
})

describe('epModel：守卫本身的值域语义', () => {
  it('writeWithin 只接受列出的值，越界一律丢弃且留痕', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const days = ref<7 | 30>(7)
    const write = writeWithin(days, [7, 30] as const)
    write(30)
    expect(days.value).toBe(30)
    write(90)
    expect(days.value).toBe(30)
    write('30')
    expect(days.value).toBe(30)
    expect(warn).toHaveBeenCalled()
  })

  it('writeBoolean 拒绝字符串 "true"（后端字符串布尔不得静默变成真）', () => {
    const on = ref(false)
    const write = writeBoolean(on)
    write('true')
    expect(on.value).toBe(false)
    write(true)
    expect(on.value).toBe(true)
  })
})
