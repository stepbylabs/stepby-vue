import modal from '@/plugins/modal'

/**
 * 确认框的布尔化出口。
 *
 * Element Plus 的 `confirm` 在用户取消/关闭时返回 **rejected** Promise；
 * 在 `async` 事件处理器里直接 `await` 会逸出成 `unhandledrejection`，被全局
 * errorReporter 写进前端错误监控（b94 实测租户/SCIM 等页面如此）。本函数把
 * "取消"折叠成 `false`，调用方只需判断布尔值，不必为取消写 catch。
 *
 * 真正的接口失败仍由各自调用点的 try/catch 处理（拦截器负责提示）。
 *
 * b238 P2：**同步重入闸**放在这个唯一出口，而不是散落到各调用点。
 * `confirmActionGate.guard.test.ts` 的采集面只认 `ElMessageBox.confirm` / `modal.confirm`
 * 字面调用 + `@/api/*` 导入绑定，因此「`confirmAction()` 包装器 + 裸 `request()`」这一族
 * （ai/panel.removeHistory、dataRule.removeRule、tenant / scimGroup / tenantNav /
 * TenantDomainPanel 的删除 / 恢复 / 导出 / 设主）整族从那把尺的面上隐身：连点会在同一
 * tick 叠两个确认框，各自确认后写两遍。这些站点的按钮又没有 `:loading` / `disabled`，
 * 没有第二道闸。把它们逐个补 `useRowActionGuard` 要改 8 个文件、还会立刻被同一盲区
 * 漏掉下一处；真正的单一事实源是**这里**——确认框一旦在途，后续并发调用同步折叠成
 * `false`（= 调用方收起的"取消"），既不多弹框也不多写。finally 保证拒绝 / 关闭后
 * 锁必释放。
 *
 * 语义与 `useRowActionGuard` 的"在途互斥"一致，但粒度是"全局一次只有一个确认框"，
 * 与模态确认框的物理语义吻合——用户同一时刻本就无法回答两个叠在一起的框。
 */
let confirmInFlight = false

export async function confirmAction(content: string): Promise<boolean> {
  // 同步早退：置位在第一个 await 之前，同一 tick 的连点只会让第一个进入 modal.confirm
  if (confirmInFlight) return false
  confirmInFlight = true
  try {
    await modal.confirm(content)
    return true
  } catch {
    return false
  } finally {
    // 取消 / 关闭 / 异常三条路径都释放，否则一次取消会把后续所有确认永久挡死
    confirmInFlight = false
  }
}
