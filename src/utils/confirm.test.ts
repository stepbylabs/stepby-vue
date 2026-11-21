/**
 * b94：确认框取消不得产生未处理拒绝。
 *
 * 立的案：`const ok = await proxy?.$modal.confirm(...)` 在租户/SCIM 页面上，
 * 用户点"取消"时 Element Plus 抛 `'cancel'`，页面没有 catch ⇒ unhandledrejection
 * 被写进前端错误监控（把真实故障信号埋进噪声）。confirmAction 把取消折叠为 false。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const hoisted = vi.hoisted(() => ({
  confirm: vi.fn()
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    confirm: (...args: unknown[]) => hoisted.confirm(...args)
  }
}))

import { confirmAction } from './confirm'

describe('confirmAction（b94）', () => {
  beforeEach(() => {
    hoisted.confirm.mockReset()
  })

  it('确认返回 true', async () => {
    hoisted.confirm.mockResolvedValueOnce('confirm')
    await expect(confirmAction('继续吗')).resolves.toBe(true)
    expect(hoisted.confirm).toHaveBeenCalledWith('继续吗')
  })

  it('取消/关闭返回 false，且不抛拒绝', async () => {
    hoisted.confirm.mockRejectedValueOnce('cancel')
    await expect(confirmAction('继续吗')).resolves.toBe(false)
    hoisted.confirm.mockRejectedValueOnce('close')
    await expect(confirmAction('继续吗')).resolves.toBe(false)
  })

  it('确认框自身的意外异常同样折叠为 false（不让拒绝逸出）', async () => {
    hoisted.confirm.mockRejectedValueOnce(new Error('dialog broken'))
    await expect(confirmAction('继续吗')).resolves.toBe(false)
  })

  // b238 P2：连点两个"删除/导出"按钮不得叠两个确认框、各发一遍写请求。
  // 闸在 confirmAction 这个唯一出口；这里用可控 deferred 把第一个确认挂起，
  // 在其在途期间再调一次，第二个必须同步折叠为 false 且**不再进 modal.confirm**。
  it('b238 重入闸：第一个确认在途时，第二个并发调用同步折叠为 false 且不开第二个框', async () => {
    let settleFirst: () => void = () => undefined
    const firstDialog = new Promise<void>((resolve) => {
      settleFirst = () => resolve()
    })
    hoisted.confirm.mockImplementationOnce(() => firstDialog)

    const first = confirmAction('第一个')
    // 第一个已置位并进入 modal.confirm（同步执行到 await 之前）
    const second = confirmAction('第二个')
    await expect(second).resolves.toBe(false)
    expect(hoisted.confirm).toHaveBeenCalledTimes(1)
    expect(hoisted.confirm).toHaveBeenCalledWith('第一个')

    // 放行第一个：确认返回 true，且 finally 释放锁
    settleFirst()
    await expect(first).resolves.toBe(true)
  })

  it('b238 重入闸：取消/关闭也必须释放，下一次确认仍能正常打开', async () => {
    hoisted.confirm.mockRejectedValueOnce('cancel')
    await expect(confirmAction('第一次')).resolves.toBe(false)
    hoisted.confirm.mockResolvedValueOnce('confirm')
    await expect(confirmAction('第二次')).resolves.toBe(true)
    expect(hoisted.confirm).toHaveBeenCalledTimes(2)
  })

  it('b238 重入闸：异常路径同样释放，不让一次坏框把后续确认永久挡死', async () => {
    hoisted.confirm.mockRejectedValueOnce(new Error('dialog broken'))
    await expect(confirmAction('坏框')).resolves.toBe(false)
    hoisted.confirm.mockResolvedValueOnce('confirm')
    await expect(confirmAction('恢复后')).resolves.toBe(true)
  })
})
