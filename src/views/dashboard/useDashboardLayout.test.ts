/**
 * 仪表盘布局持久化的结局（b126 ⑤ + b90②）。
 *
 * 立案的形状：`persist()` 把 `cache.local.setJSON` 的返回值丢在地上，而页面在
 * `reset()` 之后无条件说"重置成功"——存储写不进去时（隐私模式 / 配额满），
 * 用户拖出来的布局下次回到默认，却听到一句成功。
 *
 * 夹具形状 = 生产形状（㉓）：故障注入打在 `window.localStorage.setItem` 上，
 * 让真实通道自己降级成 `false`；不把 `setJSON` 伪造成会抛。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { errorHub } from '@/utils/errorHub'
import { __resetPersistPromptForTest } from '@/utils/persistResult'
import { defaultLayout, type LayoutItem } from './dashboardLayout'
import { clearDashboardLayout, useDashboardLayout } from './useDashboardLayout'

const REAL_LOCAL = window.localStorage

function makeLocalWriteThrow(): void {
  const real = window.localStorage
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      }
    },
    configurable: true,
    writable: true
  })
}

describe('views/dashboard/useDashboardLayout · 落库结局', () => {
  beforeEach(() => {
    localStorage.clear()
    __resetPersistPromptForTest()
    errorHub.clear()
    errorHub.setToastHandler(() => {})
  })

  afterEach(() => {
    errorHub.setToastHandler(null)
    errorHub.clear()
    Object.defineProperty(window, 'localStorage', { value: REAL_LOCAL, configurable: true, writable: true })
  })

  it('写成功：布局真的落盘，reset() 返回 true，且不说任何话', async () => {
    const { layout, toggleVisible, reset } = useDashboardLayout()
    toggleVisible('stats')
    await nextTick()
    expect(
      JSON.parse(localStorage.getItem('dashboard-layout')!).find((i: { id: string }) => i.id === 'stats').visible
    ).toBe(false)

    layout.value[0].visible = false
    await nextTick()
    expect(reset()).toBe(true)
    expect(errorHub.issues).toEqual([])
    // 重置后的内存态就是默认布局。回调形参必须显式标注：这一行在 vue-tsc 下报
    // `TS7006: Parameter 'i' implicitly has an 'any' type`（而 `defaultLayout().map((i) => …)`
    // 同文件不报），写法取本模块生产码 `find((i: LayoutItem) => …)` 的同一纪律。
    expect(layout.value.map((i: LayoutItem) => i.visible)).toEqual(defaultLayout().map((i) => i.visible))
  })

  it('会话边界清除：clearDashboardLayout 删掉全局单键，新实例读回默认布局（b332）', async () => {
    const first = useDashboardLayout()
    first.toggleVisible('stats')
    await nextTick()
    expect(localStorage.getItem('dashboard-layout')).not.toBeNull()

    clearDashboardLayout()
    expect(localStorage.getItem('dashboard-layout')).toBeNull()

    const second = useDashboardLayout()
    expect(second.layout.value.map((i: LayoutItem) => i.visible)).toEqual(defaultLayout().map((i) => i.visible))
  })

  it('写失败：reset() 必须返回 false（页面据此收回"重置成功"那句），并给出可见解释', () => {
    const { layout, reset } = useDashboardLayout()
    makeLocalWriteThrow()
    expect(reset()).toBe(false)
    expect(layout.value.length).toBeGreaterThan(0)
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].level).toBe('warning')
  })

  it('写失败只说一次：拖拽触发的连续落库不产生第二句（防 Toast 风暴）', async () => {
    const { toggleVisible } = useDashboardLayout()
    makeLocalWriteThrow()
    toggleVisible('stats')
    await nextTick()
    toggleVisible('quickEntry')
    await nextTick()
    toggleVisible('loginTrend')
    await nextTick()
    expect(errorHub.issues).toHaveLength(1)
    expect(errorHub.issues[0].count).toBe(1)
  })
})
