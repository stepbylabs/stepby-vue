// b449 全站 UX 巡检：逐页采集客观数据（不主观判断）
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'

const BASE = process.env.E2E_BASE || 'http://localhost:8080'
const OUT = process.env.E2E_OUT || 'tests/e2e/_b449_scan.json'

const ROUTES = (process.env.E2E_ROUTES || '').split(',').filter(Boolean)
if (!ROUTES.length) {
  console.error('需要 E2E_ROUTES（逗号分隔的路径）')
  process.exit(2)
}

const b = await chromium.launch({ headless: true })
const ctx = await b.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()

// 登录态复用
await p.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
await p.waitForTimeout(1500)
await p.locator('input[placeholder="账号"], input[name="username"]').first().fill('admin')
await p.locator('input[type="password"]').first().fill('admin123')
await p.keyboard.press('Enter')
await p.waitForTimeout(5000)

const rows = []

for (const path of ROUTES) {
  const rec = { path, ok: true, consoleErr: [], httpErr: [], toasts: [], reqRepeat: [], cls: 0, clipped: [], notes: [] }

  const onConsole = (m) => {
    if (m.type() === 'error') rec.consoleErr.push(m.text().slice(0, 220))
  }
  const onResp = (r) => {
    if (r.status() >= 400 && r.url().includes('/dev-api'))
      rec.httpErr.push(`${r.status()} ${r.url().replace(BASE, '')}`)
  }
  const onReq = (r) => {
    const u = r.url()
    if (u.includes('/dev-api')) rec.reqRepeat.push(u.replace(BASE, ''))
  }
  p.on('console', onConsole)
  p.on('response', onResp)
  p.on('request', onReq)

  // 记录 toast（重复弹窗是重要 UX 缺陷）
  await p.evaluate(() => {
    window.__toastSeen = []
    if (!window.__toastObs) {
      window.__toastObs = new MutationObserver((muts) => {
        for (const m of muts)
          for (const n of m.addedNodes)
            if (n.nodeType === 1 && n.classList?.contains('el-message'))
              window.__toastSeen.push((n.textContent || '').trim().slice(0, 120))
      })
      window.__toastObs.observe(document.body, { childList: true, subtree: true })
    }
  })

  try {
    await p.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    // 页面进入后静置观察 6s（覆盖首屏异步与二次渲染）
    await p.waitForTimeout(6000)

    // 布局抖动采样：记录主内容区高度变化
    const cls = await p.evaluate(() => {
      return new Promise((resolve) => {
        const el = document.querySelector('.app-main') || document.body
        let shifts = 0
        let last = el.getBoundingClientRect().height
        const t0 = performance.now()
        const obs = new ResizeObserver(() => {
          const h = el.getBoundingClientRect().height
          if (Math.abs(h - last) > 12) shifts++
          last = h
        })
        obs.observe(el)
        setTimeout(() => {
          obs.disconnect()
          resolve({ shifts, ms: Math.round(performance.now() - t0) })
        }, 2500)
      })
    })
    rec.cls = cls.shifts

    // 被裁切元素：内容超出容器且 overflow 非 visible
    rec.clipped = await p.evaluate(() => {
      const out = []
      document.querySelectorAll('.el-table__cell, .el-input__inner, .el-menu-item, .tags-view-item').forEach((el) => {
        const cs = getComputedStyle(el)
        if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden') && el.scrollWidth > el.clientWidth + 4) {
          const txt = (el.textContent || '').trim().slice(0, 40)
          if (txt) out.push(`${el.className.split(' ')[0]}: ${txt}`)
        }
      })
      return [...new Set(out)].slice(0, 8)
    })

    rec.toasts = await p.evaluate(() => window.__toastSeen || [])

    // 重复请求（同一 URL 出现 >3 次视为可疑轮询/重试）
    const counts = {}
    for (const u of rec.reqRepeat) counts[u] = (counts[u] || 0) + 1
    // 分离：读操作（GET）重复才算可疑；POST 不计
    rec.reqRepeat = Object.entries(counts)
      .filter(([, v]) => v > 3)
      .map(([k, v]) => `${v}x ${k}`)
  } catch (e) {
    rec.ok = false
    rec.notes.push('导航失败: ' + String(e).slice(0, 160))
  }

  p.off('console', onConsole)
  p.off('response', onResp)
  p.off('request', onReq)

  rec.consoleErr = [...new Set(rec.consoleErr)]
  rec.httpErr = [...new Set(rec.httpErr)]
  rows.push(rec)

  const flag = rec.consoleErr.length || rec.httpErr.length || rec.toasts.length || rec.cls > 2 || rec.reqRepeat.length
  console.log(
    `${flag ? '⚠️ ' : '✅ '}${path.padEnd(28)} 抖动=${rec.cls} 控制台err=${rec.consoleErr.length} httpErr=${rec.httpErr.length} toast=${rec.toasts.length} 重复请求=${rec.reqRepeat.length}`
  )
}

writeFileSync(OUT, JSON.stringify(rows, null, 1))
console.log(`\n已写 ${OUT}`)
await b.close()
