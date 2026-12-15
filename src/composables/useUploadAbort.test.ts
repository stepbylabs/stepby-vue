/**
 * useUploadAbort 生命周期边界（b496）。
 *
 * 关键回归：异步校验（图片 magic bytes / Excel 选文件）可能在组件已卸载或
 * keep-alive 已失活之后才调用 begin。此时 abortAll 已跑过，若 begin 仍把新
 * controller 放进 Set，它永远不会被 abort。本用例锁住 disposed/inactive 两态，
 * 并验证重新激活后 begin 恢复可用（不能一失活就永久拒收）。
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, KeepAlive } from 'vue'
import { useUploadAbort } from './useUploadAbort'

const Host = defineComponent({
  name: 'AbortHost',
  setup() {
    return { uploads: useUploadAbort() }
  },
  render() {
    return h('div')
  }
})

function hostWithKeepAlive(show: boolean) {
  return mount(
    defineComponent({
      components: { Host },
      data: () => ({ show }),
      render() {
        return h(KeepAlive, null, {
          default: () => (this.show ? h(Host) : h('div', { class: 'other' }))
        })
      }
    })
  )
}

describe('useUploadAbort 生命周期（b496）', () => {
  it('卸载后 begin 返回已 abort 的 controller，不能成为新的孤儿', () => {
    const w = mount(Host)
    const first = w.vm.uploads.begin()
    expect(first.signal.aborted).toBe(false)

    w.unmount()
    expect(first.signal.aborted, '卸载必须 abort 已登记请求').toBe(true)

    const late = w.vm.uploads.begin()
    expect(late.signal.aborted, '卸载后才开始的请求必须立即 abort').toBe(true)
  })

  it('keep-alive 失活期间 begin 立即 abort；重新激活后恢复', async () => {
    const w = hostWithKeepAlive(true)
    const host = w.findComponent(Host)
    const first = (host.vm as unknown as { uploads: ReturnType<typeof useUploadAbort> }).uploads.begin()
    expect(first.signal.aborted).toBe(false)

    ;(w.vm as unknown as { show: boolean }).show = false
    await w.vm.$nextTick()
    expect(first.signal.aborted, '失活必须 abort 在飞上传').toBe(true)
    const duringInactive = (host.vm as unknown as { uploads: ReturnType<typeof useUploadAbort> }).uploads.begin()
    expect(duringInactive.signal.aborted, '失活期间的迟到请求必须立即 abort').toBe(true)

    ;(w.vm as unknown as { show: boolean }).show = true
    await w.vm.$nextTick()
    const afterActivate = (host.vm as unknown as { uploads: ReturnType<typeof useUploadAbort> }).uploads.begin()
    expect(afterActivate.signal.aborted, '重新激活后必须恢复正常上传').toBe(false)
    w.unmount()
  })
})
