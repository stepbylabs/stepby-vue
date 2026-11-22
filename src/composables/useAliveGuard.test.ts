/**
 * useAliveGuard 单元测试（b252 F1）。
 *
 * 钉住单一事实源：setup 期间存活 → true；effect scope 被 stop（等价组件卸载）→ false。
 * 竞态要点：await 之后必须重新判活，不能复用 await 之前的值。
 */
import { effectScope, onScopeDispose } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useAliveGuard } from './useAliveGuard'

describe('useAliveGuard', () => {
  it('L1 scope 存活时判活为 true', () => {
    const scope = effectScope()
    let isAlive: () => boolean = () => false
    scope.run(() => {
      isAlive = useAliveGuard()
    })
    expect(isAlive()).toBe(true)
    scope.stop()
  })

  it('L2 scope stop（组件卸载等价）后判活恒 false', () => {
    const scope = effectScope()
    let isAlive: () => boolean = () => false
    scope.run(() => {
      isAlive = useAliveGuard()
    })
    expect(isAlive()).toBe(true)
    scope.stop()
    expect(isAlive()).toBe(false)
    // 幂等：再次调用仍 false（await 恢复后多次判活安全）
    expect(isAlive()).toBe(false)
  })

  it('L3 竞态复现：await 期间的 stop 能被 await 之后的判活捕获', async () => {
    const scope = effectScope()
    let isAlive: () => boolean = () => false
    scope.run(() => {
      isAlive = useAliveGuard()
    })
    const registered = vi.fn()

    // 模拟 async onMounted：await 期间 scope 被 stop
    const task = (async () => {
      await Promise.resolve() // 等价于 await load()
      if (!isAlive()) return // 守卫：卸载后放弃注册
      registered()
    })()
    scope.stop()
    await task
    expect(registered, '卸载后不得注册副作用').not.toHaveBeenCalled()
  })

  it('L4 对照组：未卸载时 await 后照常注册（守卫不误伤正常路径）', async () => {
    const scope = effectScope()
    let isAlive: () => boolean = () => false
    scope.run(() => {
      isAlive = useAliveGuard()
    })
    const registered = vi.fn()
    const task = (async () => {
      await Promise.resolve()
      if (!isAlive()) return
      registered()
    })()
    await task
    expect(registered, '组件仍存活时必须正常注册').toHaveBeenCalledOnce()
    scope.stop()
  })

  it('L5 onScopeDispose 与 useAliveGuard 同序触发（清理与判活一致）', () => {
    const scope = effectScope()
    const order: string[] = []
    scope.run(() => {
      const isAlive = useAliveGuard()
      onScopeDispose(() => order.push(isAlive() ? 'alive' : 'dead'))
    })
    scope.stop()
    // useAliveGuard 先注册 onScopeDispose，故它先置 false；后注册者观察到 dead
    expect(order).toEqual(['dead'])
  })
})
