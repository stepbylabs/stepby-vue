/**
 * 上传请求取消的生命周期收口（b494 分片，b495 单请求，b496 五条上传链）。
 *
 * 立的案：`api/upload.ts` 从 b310 起就支持 `signal`，但全仓两个生产消费点
 * （`components/FileUpload`、`views/system/file`）都没有传信号，也没有在页面失活/销毁时
 * abort——`ChunkUploadOptions.signal` 实际是一条永远走不到的分支。用户关弹窗/切路由后，
 * 分片请求仍在后台跑，最后把整文件落盘成无人引用的孤儿；而他们以为已经取消。
 *
 * b495：文件页 ≤8MB 的单请求上传同样会在切页后继续跑（Element Plus 的 `http-request`
 * 没有生命周期取消），所以这个取消域覆盖两条上传链，而不是只服务分片。
 *
 * b496：`uploadViaRequest` 的四个消费点、头像直传与 Markdown 批量插图全部接入；
 * 同时补上“异步校验在卸载后才 begin”的迟到窗口（disposed/inactive）。
 *
 * 把 Set 与两条生命周期钩子放在 composable 里，避免多个消费点各写一份（少写一处就是
 * 一次"看起来支持取消、实际没接线"）。调用方只需：`begin()` 拿 controller 并传
 * `signal`，`finish()` 在 finally 归还；组件销毁/缓存页失活时统一 abort。
 */
import { onActivated, onBeforeUnmount, onDeactivated } from 'vue'

export interface UploadAbort {
  /** 开始一次可取消的上传；返回的 controller 由调用方持有并传 signal。 */
  begin: () => AbortController
  /** 上传结束（成功/失败/取消）后归还；重复调用安全。 */
  finish: (controller: AbortController) => void
  /** 立即中止全部在飞上传；页面销毁/失活时由生命周期自动调用。 */
  abortAll: () => void
}

export function useUploadAbort(): UploadAbort {
  const controllers = new Set<AbortController>()
  // b496：异步校验（图片 magic bytes、Excel 选文件）可能在组件卸载/失活之后才走到
  // begin；此时 abortAll 已经跑过，新 controller 若照常入 Set 就永远没人 abort。
  // disposed 永久拒收新请求；inactive 在 keep-alive 失活期间拒收，重新激活后恢复。
  let disposed = false
  let inactive = false

  function finish(controller: AbortController): void {
    controllers.delete(controller)
  }

  function abortAll(): void {
    for (const controller of controllers) controller.abort()
    controllers.clear()
  }

  function begin(): AbortController {
    const controller = new AbortController()
    if (disposed || inactive) {
      controller.abort()
      return controller
    }
    controllers.add(controller)
    return controller
  }

  // 关页签 / 弹窗 v-if 销毁：必须中止，否则上传链会在组件消失后继续落盘。
  onBeforeUnmount(() => {
    disposed = true
    abortAll()
  })
  // keep-alive 页面离开：deactivated 不会触发 unmount，但"切走"同样应停止在飞上传。
  onDeactivated(() => {
    inactive = true
    abortAll()
  })
  onActivated(() => {
    inactive = false
  })

  return { begin, finish, abortAll }
}
