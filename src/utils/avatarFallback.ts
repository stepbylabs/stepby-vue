/**
 * 头像加载失败回退的**单一事实源**（b448）。
 *
 * ## 立的案（真机取证，2026-12-02）
 *
 * 站内 4 处头像回退各写一份同款实现：
 * `Navbar.vue` / `lock.vue` / `workbench/index.vue` / `system/user/profile/userAvatar.vue`。
 *
 * 四处都是同一个形状：
 *
 * ```ts
 * function onAvatarError(e: Event) {
 *   const img = e.target as HTMLImageElement
 *   if (img.src !== defAva) img.src = defAva   // ← 守卫永真
 * }
 * ```
 *
 * `img.src` 是浏览器解析后的**绝对 URL**（`http://host/static/webp/profile-BqRZkExE.webp`），
 * 而 `defAva` 是 Vite 的模块导入值，生产构建里是**站内绝对路径**
 * （`/static/webp/profile-BqRZkExE.webp`）。两者**永远不相等**，于是"是否已回退过"的判断
 * 恒为真：每次 `error` 都把同一个失效地址重新赋给 `src`，浏览器再发一次请求、再失败、
 * 再触发 `error`——**自激循环**。
 *
 * 实测后果（本机 `sys_frontend_error` 表）：单条 `Resource load failed: IMG
 * /static/webp/profile-BqRZkExE.webp` 累积 **64218 条**，单秒峰值 350 条，
 * 5 分钟窗口内 1.3 万条/分钟。界面上的表现正是用户报的"用户名旁的图片显示不出来
 * 还有警告信息"与"一直循环加载"——错误监控角标被这类自激噪音顶成常亮橙标。
 *
 * ## 判据为什么必须是「值相等」而不是「是否为空」
 *
 * 失效地址与回退地址可能**恰好相同**（用户头像为空 ⇒ 初始 `src` 就是 `defAva`，
 * 此时 `defAva` 自己也取不到）。所以：
 * - 用 `img.src !== defAva` 判"是否已回退"⇒ 永远判不出来（绝对 vs 相对）；
 * - 用 `!img.dataset.fallback` 判"是否已回退过"⇒ 能在**同值**情形下也停下。
 *
 * 因此本模块用**显式标记**（`data-avatar-fallback`）表示"已回退过一次，不再重试"，
 * 并把 src 归一到可比较形态后仍然比较一次——两条判据任一成立即**终止**，
 * 保证结构上不可能再自激（即便将来某处把模块值改成绝对 URL 也一样）。
 *
 * ## 为什么用 `removeAttribute('src')` 作为最终降级
 *
 * 回退图**本身**也加载失败时（离线首屏、CDN 全挂、构建产物缺图），任何"再赋一个地址"
 * 都会重启循环。此时移除 `src` 让 `<img>` 走浏览器的空图分支（配合模板上的
 * 文字/图标占位），是唯一**确定终止**的动作。这比"死循环 + 无限上报"好得多：
 * 用户看到一个空的头像位，而不是一个每秒 350 次的请求风暴。
 */

/** 已回退标记：写在元素 dataset 上，避免"用地址比较地址"的不可靠判据 */
export const AVATAR_FALLBACK_FLAG = 'avatarFallback'

/**
 * 把任意 URL 归一到「同源时可比较」的形态。
 *
 * 只做两件事：剥掉 origin 前缀、剥掉查询串。目的是让
 * `http://host/static/x.webp?t=1` 与 `/static/x.webp` 能被判为同一个资源——
 * 这正是历史上"守卫永真"的那个差异点。
 */
function normalizeUrl(raw: string): string {
  if (!raw) return ''
  let s = raw
  try {
    const u = new URL(raw, typeof location !== 'undefined' ? location.origin : 'http://localhost')
    if (typeof location !== 'undefined' && u.origin === location.origin) {
      s = u.pathname
    } else {
      s = u.href
    }
  } catch {
    /* 非标准 URL（相对路径 / data: / blob:）按原样比较 */
  }
  const q = s.indexOf('?')
  return q === -1 ? s : s.slice(0, q)
}

/**
 * 头像 `error` 事件处理器工厂（**站内唯一实现**）。
 *
 * @param fallback 回退图地址（通常是 `@/assets/images/profile.webp` 的导入值）
 * @returns 可直接绑到模板 `@error` 的处理函数
 *
 * 用法：
 * ```ts
 * import { createAvatarErrorHandler } from '@/utils/avatarFallback'
 * const onAvatarError = createAvatarErrorHandler(defAva)
 * ```
 */
export function createAvatarErrorHandler(fallback: string): (e: Event | { target: EventTarget | null }) => void {
  return (e) => {
    const img = (e as Event)?.target as HTMLImageElement | null
    if (!img || typeof img.getAttribute !== 'function') return

    // ① 已回退过 ⇒ 说明回退图也失败了，立刻终止（移除 src，走空图占位）
    if (img.dataset[AVATAR_FALLBACK_FLAG] === '1') {
      if (img.hasAttribute('src')) img.removeAttribute('src')
      return
    }

    // ② 首次失败：标记 + 赋回退值。标记必须**先**写，否则赋值本身触发的
    //    第二次 error 会在标记落盘前重入（同步抛错路径）。
    img.dataset[AVATAR_FALLBACK_FLAG] = '1'

    // ③ 当前地址与回退地址归一后相同 ⇒ 回退值也取不到，直接终止
    if (normalizeUrl(img.getAttribute('src') || img.src) === normalizeUrl(fallback)) {
      img.removeAttribute('src')
      return
    }

    img.src = fallback
  }
}

/** 仅供测试：重置某元素的回退标记 */
export function __resetAvatarFallback(img: HTMLImageElement): void {
  delete img.dataset[AVATAR_FALLBACK_FLAG]
}
