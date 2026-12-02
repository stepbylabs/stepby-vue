// b449 验证：注册页验证码框是否闪烁（与登录页同族缺陷）
import { chromium } from 'playwright'

const BASE = process.env.E2E_BASE || 'http://localhost:8080'
const b = await chromium.launch({ headless: true })
const ctx = await b.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
await p.addInitScript(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => false })
  window.__cap = []
  const s = () => {
    let vis = false
    for (const it of document.querySelectorAll('.el-form-item')) {
      if (it.querySelector('input[name="captcha"]')) vis = true
    }
    window.__cap.push(vis)
    if (window.__cap.length < 600) setTimeout(s, 10)
  }
  // 必须从脚本注入即开始采样：Vue 挂载可能在 DOMContentLoaded 之前/同时完成，
  // 只从 DOMContentLoaded 起采会漏掉"挂载后的首帧"——那正是闪烁发生的位置。
  s()
})

await p.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' })
await p.waitForTimeout(4000)

const frames = await p.evaluate(() => window.__cap || [])
const shown = frames.filter(Boolean).length
const firstIdx = frames.indexOf(true)
const lastIdx = frames.lastIndexOf(true)
const goneAfter = lastIdx >= 0 && frames.slice(lastIdx + 1).some((v) => !v)

console.log(`注册页采样 ${frames.length} 帧`)
console.log(`渲染过验证码框的帧数: ${shown}`)
if (shown > 0) {
  console.log(`首次出现 @ 第 ${firstIdx} 帧，末次 @ 第 ${lastIdx} 帧`)
  console.log(`出现后又消失（闪烁）: ${goneAfter}`)
  console.log(shown > 0 && goneAfter ? '❌ 确认闪烁' : '⚠️ 出现过（需看是否最终保留）')
} else {
  console.log('✅ 从未渲染')
}
await b.close()
