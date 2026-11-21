/**
 * ContextMenu / TagsView 右键菜单键盘可达性回归（b232）。
 *
 * b89 给每个 menuitem 补了 tabindex=0 + 回车激活，但留下两个断点：
 *  ① 菜单打开后焦点仍停在原 tag，键盘用户要连按 Tab 穿过整条 tag 栏才够得着菜单项；
 *  ② 菜单内按 Esc 不关闭（父级 handleKeyDown 的 Esc 只处理全屏），焦点也被 v-show 隐藏丢回 body。
 * 本测试钉住"打开即聚焦首项"这一半（ContextMenu 可独立挂载）；Esc 关闭 + 焦点归还由父级
 * TagsView 的静态守卫 contextMenuEsc.guard.test.ts 钉住（父组件依赖大量 store/router，
 * 完整挂载成本高且易碎，改以源码形状 + 已验证的 closeMenu 行为语义取证）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ContextMenu from './ContextMenu.vue'
import type { View } from '@/store/modules/tagsView'

// safeT 依赖全局 i18n；这里只关心菜单项的 DOM/焦点行为，桩成回显 key 即可
vi.mock('@/utils/safeI18n', () => ({
  safeT: (key: string) => key
}))

const tag = { path: '/dashboard', name: 'Dashboard', meta: {} } as View

function factory(visible: boolean) {
  return mount(ContextMenu, {
    props: {
      visible,
      left: 10,
      top: 20,
      selectedTag: tag,
      isAffixFn: () => false,
      isFirstFn: () => true,
      isLastFn: () => true
    },
    attachTo: document.body
  })
}

describe('layout/TagsView/ContextMenu 键盘可达性', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('visible 由 false 变 true 后焦点进入第一个 menuitem', async () => {
    const w = factory(false)
    expect(w.find('[role="menuitem"]').exists()).toBe(true)
    const w2 = await w.setProps({ visible: true })
    void w2
    await nextTick()
    await nextTick()
    const first = w.findAll('[role="menuitem"]')[0].element as HTMLElement
    expect(document.activeElement, '焦点应落到首个菜单项').toBe(first)
    w.unmount()
  })

  it('保持隐藏时不抢焦点', async () => {
    const w = factory(false)
    await nextTick()
    // 隐藏态 v-show => display:none，菜单项不可聚焦；activeElement 不应是被隐藏的菜单项
    const first = w.findAll('[role="menuitem"]')[0].element as HTMLElement
    expect(document.activeElement).not.toBe(first)
    w.unmount()
  })
})
