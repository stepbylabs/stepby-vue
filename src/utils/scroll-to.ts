// requestAnimationFrame for Smart Animating http://goo.gl/sx5sts
const requestAnimFrame = (function () {
  return (
    window.requestAnimationFrame ||
    (window as typeof window & { webkitRequestAnimationFrame?: typeof window.requestAnimationFrame })
      .webkitRequestAnimationFrame ||
    (window as typeof window & { mozRequestAnimationFrame?: typeof window.requestAnimationFrame })
      .mozRequestAnimationFrame ||
    function (callback: FrameRequestCallback) {
      window.setTimeout(callback, 1000 / 60)
    }
  )
})()

// P2 修复: 移除 Math 原型污染，改为模块内私有函数
function easeInOutQuad(t: number, b: number, c: number, d: number): number {
  if (d <= 0) return b + c
  t /= d / 2
  if (t < 1) {
    return (c / 2) * t * t + b
  }
  t--
  return (-c / 2) * (t * (t - 2) - 1) + b
}

/**
 * 滚动元素检测在不同浏览器实现中不一致，直接同时滚动 html/body 以保证兼容
 * @param amount
 */
function move(amount: number): void {
  if (document.documentElement) document.documentElement.scrollTop = amount
  if (document.body) document.body.scrollTop = amount
}

function position(): number {
  return document.documentElement?.scrollTop || document.body?.scrollTop || 0
}

/**
 * @param to
 * @param duration 毫秒；省略/非有限值按 500ms，<=0 立即到位
 * @param callback
 */
export function scrollTo(to: number, duration?: number, callback?: () => void): void {
  const start = position()
  const target = Number.isFinite(to) ? to : start
  const change = target - start
  const increment = 20
  const total = typeof duration === 'number' && Number.isFinite(duration) ? duration : 500
  const done = function () {
    if (typeof callback === 'function') callback()
  }
  if (total <= 0) {
    move(target)
    done()
    return
  }
  let currentTime = 0
  const animateScroll = function () {
    // increment the time
    currentTime += increment
    // 进度夹到总时长：最后一帧不得越过终点（duration 非 20 的整数倍时旧实现会少滚/过冲）
    const elapsed = Math.min(currentTime, total)
    // find the value with the quadratic in-out easing function
    const val = easeInOutQuad(elapsed, start, change, total)
    // move the document.body
    move(val)
    // do the animation unless its over
    if (currentTime < total) {
      requestAnimFrame(animateScroll)
    } else {
      // 收尾对齐精确目标，避免小数/时基误差残留
      move(target)
      done()
    }
  }
  animateScroll()
}
