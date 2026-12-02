// b448 最终真机复核：五处修复逐项验收（5173 与 8080 双通道）
import { chromium } from 'playwright'

const BASES = (process.env.E2E_BASES || 'http://localhost:5173,http://localhost:8080').split(',')
const b = await chromium.launch({ headless: true })

const results = []
const pass = (name, detail) => results.push({ ok: true, name, detail })
const fail = (name, detail) => results.push({ ok: false, name, detail })

async function loginWith(p) {
  await p.goto(`${p.__base}/login`, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(1500)
  await p.locator('input[placeholder="账号"], input[name="username"]').first().fill('admin')
  await p.locator('input[type="password"]').first().fill('admin123')
  await p.keyboard.press('Enter')
  await p.waitForTimeout(5000)
}

for (const base of BASES) {
  console.log(`\n${'='.repeat(60)}\n通道：${base}\n${'='.repeat(60)}`)

  // ---------- 1) 验证码不闪烁 + 无 Cookie 弹窗 ----------
  {
    const ctx = await b.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
    const p = await ctx.newPage()
    p.__base = base
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false })
      window.__cap = []
      const s = () => {
        let vis = false
        for (const it of document.querySelectorAll('.login-form .el-form-item')) {
          if (it.querySelector('input[name="captcha"]')) vis = true
        }
        window.__cap.push(vis)
        if (window.__cap.length < 300) setTimeout(s, 40)
      }
      document.addEventListener('DOMContentLoaded', () => setTimeout(s, 0))
    })
    await p.goto(`${base}/login`, { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(4000)

    const frames = await p.evaluate(() => window.__cap || [])
    const shown = frames.filter(Boolean).length
    if (shown === 0) pass(`[${base}] 验证码框不闪烁`, `采样 ${frames.length} 帧，0 帧渲染验证码框`)
    else fail(`[${base}] 验证码框不闪烁`, `${shown}/${frames.length} 帧渲染了验证码框（应 0）`)

    const cookieVisible = await p
      .locator('.cookie-consent')
      .isVisible()
      .catch(() => false)
    if (!cookieVisible) pass(`[${base}] 登录前不弹 Cookie`, 'banner 未出现')
    else fail(`[${base}] 登录前不弹 Cookie`, 'banner 可见')
    await ctx.close()
  }

  // ---------- 2) 顶栏不裁切 + 头像正常 ----------
  {
    for (const w of [1440, 1100, 900, 800, 480]) {
      const ctx = await b.newContext({ locale: 'zh-CN', viewport: { width: w, height: 800 } })
      const p = await ctx.newPage()
      p.__base = base
      await loginWith(p)
      const d = await p.evaluate(() => {
        const nav = document.querySelector('.navbar')
        const rm = document.querySelector('.right-menu')
        const nick = document.querySelector('.user-nickname')
        const avatar = document.querySelector('.user-avatar')
        const navR = nav?.getBoundingClientRect()
        const lastR = rm?.lastElementChild?.getBoundingClientRect()
        return {
          overflow: nav ? nav.scrollWidth > nav.clientWidth + 1 : null,
          clipped: navR && lastR ? lastR.right > navR.right + 1 : null,
          nickVisible: nick ? nick.getBoundingClientRect().width > 0 : false,
          avatarOk: avatar ? avatar.complete && avatar.naturalWidth > 0 : false,
          avatarAlt: avatar ? avatar.getAttribute('alt') : null,
          badge: document.querySelector('.error-monitor-badge')?.textContent?.trim() ?? null
        }
      })
      if (!d.overflow && !d.clipped && d.nickVisible) {
        pass(`[${base}] 顶栏 w=${w}`, `无溢出/未裁切/昵称可见`)
      } else {
        fail(`[${base}] 顶栏 w=${w}`, JSON.stringify(d))
      }
      if (d.avatarOk) pass(`[${base}] 头像 w=${w}`, `已加载，alt="${d.avatarAlt}"`)
      else fail(`[${base}] 头像 w=${w}`, JSON.stringify(d))
      if (d.badge === null) pass(`[${base}] 错误角标 w=${w}`, '无角标')
      else fail(`[${base}] 错误角标 w=${w}`, `角标=${d.badge}`)
      await ctx.close()
    }
  }

  // ---------- 3) 头像 404 不再自激 ----------
  {
    const ctx = await b.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
    const p = await ctx.newPage()
    p.__base = base
    let reqs = 0
    p.on('request', (r) => {
      if (r.url().includes('not-exist-avatar')) reqs++
    })
    await loginWith(p)
    await p.evaluate(() => {
      const img = document.querySelector('.user-avatar')
      if (img) img.src = '/static/not-exist-avatar-b448.webp'
    })
    await p.waitForTimeout(7000)
    const st = await p.evaluate(() => {
      const img = document.querySelector('.user-avatar')
      return { fb: img?.dataset?.avatarFallback, hasSrc: img?.hasAttribute('src') }
    })
    if (reqs <= 2) pass(`[${base}] 头像 404 不自激`, `7s 内仅 ${reqs} 次请求（旧实现会数百次）`)
    else fail(`[${base}] 头像 404 不自激`, `7s 内 ${reqs} 次请求`)
    if (st.fb === '1') pass(`[${base}] 头像回退标记`, `data-avatar-fallback=${st.fb}`)
    else fail(`[${base}] 头像回退标记`, JSON.stringify(st))
    await ctx.close()
  }
}

await b.close()

console.log(`\n${'='.repeat(60)}\n验收结果\n${'='.repeat(60)}`)
for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.name} — ${r.detail}`)
const bad = results.filter((r) => !r.ok)
console.log(`\n合计 ${results.length} 项：通过 ${results.length - bad.length} / 失败 ${bad.length}`)
process.exit(bad.length ? 1 : 0)
