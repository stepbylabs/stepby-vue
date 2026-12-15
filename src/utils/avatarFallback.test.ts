/**
 * `utils/avatarFallback` 单测（b448）。
 *
 * 立的核心是"**必须能停**"：旧实现的 `if (img.src !== defAva)` 守卫永真，导致
 * 同一失效地址被无限重设（真机实测单条错误 64218 行）。因此本测试的重点不是
 * "回退到默认图"，而是**第二次失败之后一定不再改 src**。
 */
import { describe, expect, it, vi } from 'vitest'
import { AVATAR_FALLBACK_FLAG, createAvatarErrorHandler, __resetAvatarFallback } from '@/utils/avatarFallback'

/** 构造一个可观测 `src` 赋值次数的假 img */
function makeImg(initialSrc: string) {
  const attrs: Record<string, string> = { src: initialSrc }
  const dataset: Record<string, string> = {}
  const assignments: string[] = []
  const img = {
    dataset,
    get src() {
      return attrs.src
    },
    set src(v: string) {
      assignments.push(v)
      attrs.src = v
    },
    getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k: string) => k in attrs,
    removeAttribute: (k: string) => {
      delete attrs[k]
    }
  }
  return { img: img as unknown as HTMLImageElement, assignments, attrs, dataset }
}

describe('createAvatarErrorHandler', () => {
  it('首次失败把 src 换成回退图（正常回退路径）', () => {
    const { img, assignments } = makeImg('/static/user-avatar.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    expect(assignments).toEqual(['/static/profile.webp'])
    expect(img.dataset[AVATAR_FALLBACK_FLAG]).toBe('1')
  })

  it('回退图也失败时摘除 src，且不再重设（核心：必须能停）', () => {
    const { img, assignments, attrs } = makeImg('/static/user-avatar.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')

    handler({ target: img }) // 第一次：换成回退图
    expect(assignments).toEqual(['/static/profile.webp'])

    handler({ target: img }) // 第二次：回退图也失败
    expect(assignments, '第二次不得再赋 src（否则自激循环）').toEqual(['/static/profile.webp'])
    expect(attrs.src, '应摘除 src 走空图占位').toBeUndefined()

    handler({ target: img }) // 第三次：仍然不能重新赋值
    expect(assignments).toHaveLength(1)
  })

  it('守卫不依赖"绝对 URL vs 相对路径"的比较（旧实现缺陷的回归锁）', () => {
    // 模拟真实浏览器：img.src 返回**同源**绝对 URL，而回退值是站内路径。
    // 旧实现 `img.src !== defAva` 在这里恒为真 ⇒ 每次 error 都重设 ⇒ 自激循环。
    const abs = new URL('/static/profile.webp', location.origin).href
    const { img, assignments } = makeImg(abs)
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    // 归一后两者相同 ⇒ 直接终止，不应赋值（避免"设成同一个失效地址"的空转）
    expect(assignments).toEqual([])
    expect(img.hasAttribute('src')).toBe(false)
  })

  it('不同 origin 的资源不判为同一个（归一不得过度合并）', () => {
    // 跨域回退图（CDN）与站内路径是**不同资源**，必须照常赋值
    const { img, assignments } = makeImg('https://cdn.example.com/a.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    expect(assignments).toEqual(['/static/profile.webp'])
  })

  it('初始 src 已等于回退值时直接终止', () => {
    const { img, assignments } = makeImg('/static/profile.webp')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    expect(assignments).toEqual([])
  })

  it('查询串不影响"同一资源"的判定', () => {
    const { img, assignments } = makeImg('/static/profile.webp?t=123')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    expect(assignments, '带 query 的同资源应判为相等并终止').toEqual([])
  })

  it('target 缺失或不是元素时安全返回（不抛）', () => {
    const handler = createAvatarErrorHandler('/static/profile.webp')
    expect(() => handler({ target: null })).not.toThrow()
    expect(() => handler({ target: {} as EventTarget })).not.toThrow()
  })

  it('__resetAvatarFallback 可让元素重新参与回退（测试辅助）', () => {
    const { img, assignments } = makeImg('/static/a.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: img })
    handler({ target: img })
    expect(assignments).toHaveLength(1)
    __resetAvatarFallback(img)
    handler({ target: img })
    expect(assignments).toHaveLength(2)
  })

  it('同一 handler 处理多个元素时状态互不污染', () => {
    const a = makeImg('/static/a.png')
    const b = makeImg('/static/b.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')
    handler({ target: a.img })
    handler({ target: b.img })
    expect(a.assignments).toHaveLength(1)
    expect(b.assignments).toHaveLength(1)
  })

  it('上一轮回退终止后换成新头像地址，仍可获得一轮新的回退（b513）', () => {
    const { img, assignments, attrs } = makeImg('/static/old-broken.png')
    const handler = createAvatarErrorHandler('/static/profile.webp')

    handler({ target: img }) // 旧地址失败 → 赋回退图
    handler({ target: img }) // 回退图失败 → 摘除 src 终止
    expect(attrs.src).toBeUndefined()

    // 用户换了新头像地址：新地址加载失败时不得直接沿用旧终态变空图
    img.src = '/static/new-avatar.png'
    assignments.length = 0
    handler({ target: img })
    expect(assignments, '新地址失败应重新回退一次').toEqual(['/static/profile.webp'])
    expect(attrs.src).toBe('/static/profile.webp')

    // 新地址对应的回退图也失败 → 再次摘除并停止，不得自激
    handler({ target: img })
    expect(assignments).toHaveLength(1)
    expect(attrs.src).toBeUndefined()
  })
})

describe('avatarFallback 与错误上报的协作', () => {
  it('不再出现"每次 error 都重设同一地址"的形态', async () => {
    const { createAvatarErrorHandler: make } = await import('@/utils/avatarFallback')
    const { img, assignments } = makeImg('/x.png')
    const h = make('/fallback.webp')
    // 连续 50 次 error（模拟浏览器反复重试）
    for (let i = 0; i < 50; i++) h({ target: img })
    expect(assignments.length, '50 次 error 最多只应发生 1 次赋值').toBe(1)
    vi.restoreAllMocks()
  })
})
