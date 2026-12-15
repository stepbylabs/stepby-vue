/**
 * 分片上传取消的生命周期收口（b494）。
 *
 * 立的案：`api/upload.ts` 从 b310 起就支持 `signal`，但全仓两个生产消费点
 * （`components/FileUpload`、`views/system/file`）都没有传信号，也没有在页面失活/销毁时
 * abort——`ChunkUploadOptions.signal` 实际是一条永远走不到的分支。用户关弹窗/切路由后，
 * 分片请求仍在后台跑，最后把整文件落盘成无人引用的孤儿；而他们以为已经取消。
 *
 * 把 Set 与两条生命周期钩子放在 composable 里，避免两个消费点各写一份（少写一处就是
 * 一次"看起来支持取消、实际没接线"）。调用方只需：`begin()` 拿 controller 并传
 * `signal`，`finish()` 在 finally 归还；组件销毁/缓存页失活时统一 abort。
 */
import { onBeforeUnmount, onDeactivated } from 'vue'

export interface ChunkUploadAbort {
  /** 开始一次可取消的分片上传；返回的 controller 由调用方持有并传 signal。 */
  begin: () => AbortController
  /** 上传结束（成功/失败/取消）后归还；重复调用安全。 */
  finish: (controller: AbortController) => void
  /** 立即中止全部在飞上传；页面销毁/失活时由生命周期自动调用。 */
  abortAll: () => void
}

export function useChunkUploadAbort(): ChunkUploadAbort {
  const controllers = new Set<AbortController>()

  function finish(controller: AbortController): void {
    controllers.delete(controller)
  }

  function abortAll(): void {
    for (const controller of controllers) controller.abort()
    controllers.clear()
  }

  function begin(): AbortController {
    const controller = new AbortController()
    controllers.add(controller)
    return controller
  }

  // 关页签 / 弹窗 v-if 销毁：必须中止，否则上传链会在组件消失后继续落盘。
  onBeforeUnmount(abortAll)
  // keep-alive 页面离开：deactivated 不会触发 unmount，但"切走"同样应停止在飞上传。
  onDeactivated(abortAll)

  return { begin, finish, abortAll }
}
