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
 * 最近一次触发回退/终止的归一地址（b513）。
 *
 * 仅凭布尔标记无法区分「回退图再次失败」与「元素后来换成了新的头像地址」：
 * 旧实现把标记永久粘在元素上，用户上传新头像后若新地址偶发加载失败，
 * 会直接摘掉 src 变空图，而不是再走一次回退。记录触发地址后，
 * 非空的新地址可获得一轮新的回退机会，同时同一地址反复 error 仍立即终止。
 */
export const AVATAR_FAILED_SRC_FLAG = 'avatarFallbackSrc'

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
  const fallbackUrl = normalizeUrl(fallback)
  return (e) => {
    const img = (e as Event)?.target as HTMLImageElement | null
    if (!img || typeof img.getAttribute !== 'function') return

    const current = normalizeUrl(img.getAttribute('src') || img.src || '')

    if (img.dataset[AVATAR_FALLBACK_FLAG] === '1') {
      // ① src 已被摘除（终态）⇒ 不再参与任何回退，保持确定停止
      if (!img.hasAttribute('src')) return
      // ② 同一地址再次 error ⇒ 立刻终止（回退图失败/重入自激的兜底）
      const failedSrc = img.dataset[AVATAR_FAILED_SRC_FLAG] ?? ''
      if (current === failedSrc) {
        img.removeAttribute('src')
        return
      }
      // ③ 上一轮结束后元素换成了新的非空地址（如用户上传新头像）且该地址首次失败：
      //    允许为新地址重新走一轮回退，不能沿用旧标记直接摘空（b513）。
    }

    // 首次失败：标记 + 触发地址必须**先**写，否则赋值本身触发的第二次 error
    // 会在标记落盘前重入（同步抛错路径）。
    img.dataset[AVATAR_FALLBACK_FLAG] = '1'
    img.dataset[AVATAR_FAILED_SRC_FLAG] = current

    // 当前地址与回退地址归一后相同 ⇒ 回退值也取不到，直接终止
    if (current === fallbackUrl) {
      img.removeAttribute('src')
      return
    }

    img.src = fallback
  }
}

/** 仅供测试：重置某元素的回退标记 */
export function __resetAvatarFallback(img: HTMLImageElement): void {
  delete img.dataset[AVATAR_FALLBACK_FLAG]
  delete img.dataset[AVATAR_FAILED_SRC_FLAG]
}
