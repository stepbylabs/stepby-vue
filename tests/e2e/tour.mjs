/**
 * 新手引导（Tour）的 e2e 验证 —— 唯一实现。
 *
 * ## 这个模块要做什么
 * 引导是**功能**，不是障碍：它必须自动弹（首次）、能逐步前进后退、能完成/跳过，
 * 完成后写标记、下次不再弹。所以 e2e 里对它的处理是**走一遍并断言**，
 * 走完自然就关掉了（顺带让后面的用例不被遮罩吃点击）。
 *
 * ## 两条历史坑（都在这里被钉住）
 * 1. **"看一眼不在就走"是空转**：引导在布局 `onMounted` 之后 **1000ms** 才挂载，
 *    而各脚本原本只等 300~600ms ⇒ 必然超时、什么都没做，引导在测试中途弹上来吃点击
 *    （`RUN-RECIPE §3.60.1` 记过它吞掉 8 条用例；`action-inventory` 也留着
 *    "+0.6s 调用、+1.6s 才挂载"的注解）。这里等 `TOUR_MOUNT_DELAY_MS + 1.6s`。
 * 2. **"没弹"不能一律当成通过**：可能是"已看过"（正确），也可能是"该弹却没弹"（坏了）。
 *    判据：没弹时必须能在 `localStorage` 里看到标记，否则报问题。
 *
 * 返回 `problems`（字符串数组），调用方决定是否 fail —— 但默认 `failFast: true`，
 * 因为"引导坏了"是真缺陷，不该被静默吞掉。
 */

/** 引导"已看过"标记基名（与 `layout/index.vue` 的 `TOUR_LOCAL_STORAGE_BASE` 同源）。
 *  b620 起应用按账号作用域存键（`stepby-layout-tour:<userId>`），旧的无分区键应用不再读取；
 *  e2e 另有脚本预置旧键表达"跳过引导"的意图，所以两族都认（见 readMarker）。 */
export const TOUR_MARKER_KEY = 'stepby-layout-tour'

/** b668：同一 page 上已从服务端读到"已看过"的版本缓存。
 *  此前 `ensureTourWalked` 每次都无条件 fetch `/system/profile/pref`——它被 `safeGoto`
 *  和 `realClick`（每次点击前收遮罩）高频调用，一轮全量能打出数百次只读请求，
 *  把出网密度棘轮冲成"退步"（实际是测试夹具噪声）。本地有标记或本轮已读到服务端版本时
 *  不再重复请求；`resetTourMarker` 会清掉该缓存以便重新验证"未看过/该弹"。 */
const serverSeenCache = new WeakMap()

/** 引导挂载延时（与布局里的 `setTimeout(…, 1000)` 同源；改一处必须改两处）。 */
export const TOUR_MOUNT_DELAY_MS = 1000

const NEXT_RE = /下一步|Next/
const PREV_RE = /上一步|Back|Prev/
const FINISH_RE = /完成|知道了|Finish|Done/
const SKIP_RE = /跳过|Skip/

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * 等元素可见（带超时），返回布尔。
 *
 * ⚠ **不要用 `locator.isVisible({ timeout })`**：`isVisible` 是**立即返回**的，那个
 * `timeout` 选项会被忽略。引导的气泡要等 `updateTargetRect` 的 300ms 滚动预算之后才从
 * `display:none` 变出来，用 `isVisible` 判会稳定地读到 false —— 真机第一版就是这么误报
 * "第 1 步找不到「下一步」"的（而 DOM 里按钮明明在）。
 * 需要等待就必须 `waitFor({ state: 'visible' })`。
 */
async function visibleWithin(locator, ms) {
  return locator
    .waitFor({ state: 'visible', timeout: ms })
    .then(() => true)
    .catch(() => false)
}

async function readMarker(page) {
  try {
    return await page.evaluate((base) => {
      try {
        // b668：应用 b620 后真实键是 `base:<userId>`（按账号隔离），旧的无分区键不再被应用读取，
        // 但仍可能由脚本/旧会话预置；两族任一有值都表示"该上下文已表达看过引导"。
        const ls = window.localStorage
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i)
          if (k === base || (k && k.startsWith(`${base}:`))) {
            const v = ls.getItem(k)
            if (v) return v
          }
        }
        return null
      } catch {
        return null
      }
    }, TOUR_MARKER_KEY)
  } catch {
    return null
  }
}

/** 清掉"已看过"标记（想强制验证引导弹出时用；调用后需要 reload 才会重新挂载）。 */
export async function resetTourMarker(page) {
  serverSeenCache.delete(page)
  await page
    .evaluate((base) => {
      try {
        const ls = window.localStorage
        const doomed = []
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i)
          if (k === base || (k && k.startsWith(`${base}:`))) doomed.push(k)
        }
        doomed.forEach((k) => ls.removeItem(k))
      } catch {
        /* 隐私模式：忽略 */
      }
    }, TOUR_MARKER_KEY)
    .catch(() => {})
}

/**
 * 读服务端那份"已看过哪个版本"（`sys_user_pref.extra.tourSeenVersion`）。
 *
 * 换浏览器/清缓存后本地镜像是空的，但服务端仍记着 —— 这时"引导没弹"是**正确**行为，
 * 不能被判成"该弹却没弹"。读失败（离线/接口变了）返回 null，交回本地镜像判断。
 */
export async function readServerTourVersion(page) {
  try {
    return await page.evaluate(async () => {
      try {
        // 令牌存在 cookie `Admin-Token` 里，但接口要的是 `Authorization: Bearer` 头
        // （`utils/auth.ts` + 请求拦截器）。只带 cookie 会 401，于是这里永远读到 null
        // ——真机第一版就是这么把"已经落库"误判成"没落库"的。
        const m = document.cookie.match(/(?:^|;\s*)Admin-Token=([^;]+)/)
        const tok = m ? decodeURIComponent(m[1]) : ''
        const r = await fetch('/system/profile/pref', {
          method: 'GET',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            ...(tok ? { Authorization: `Bearer ${tok}` } : {})
          }
        })
        if (!r.ok) return null
        const j = await r.json()
        return j?.data?.tourSeenVersion ?? null
      } catch {
        return null
      }
    })
  } catch {
    return null
  }
}

/**
 * 轮询等服务端那份版本落库。
 *
 * 落库是**用户点完成之后的异步写**（`updateMessagePref`），点完立刻读必然读到旧值。
 * 这里的等待是**条件等待**（读到就返回），不是固定 sleep；超时才判问题 ——
 * 这份记录不落库的后果是"换设备又弹一遍"，属于真缺陷，不该当噪音放过。
 */
async function waitServerVersion(page, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const v = await readServerTourVersion(page)
    if (v) return v
    if (Date.now() >= deadline) return null
    await sleep(150)
  }
}

/** 读出 `1 / 4` 里的 (当前, 总数)。读不到返回 null。 */
function parseCounter(text) {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text || '')
  return m ? { current: Number(m[1]), total: Number(m[2]) } : null
}

/**
 * 走完引导并断言它是好的。返回
 * `{ shown, tested, steps, marker, problems, mode }`。
 *
 * @param {import('playwright').Page} page
 * @param {{ waitMs?: number, failFast?: boolean, skipOk?: boolean }} [opts]
 */
export async function ensureTourWalked(page, opts = {}) {
  const { waitMs = TOUR_MOUNT_DELAY_MS + 1600, failFast = true } = opts
  const problems = []
  const report = (extra) => {
    const out = { shown: false, tested: false, steps: 0, marker: null, problems, mode: 'none', ...extra }
    if (failFast && problems.length) {
      throw new Error(`[tour] 新手引导验证失败：\n- ${problems.join('\n- ')}`)
    }
    return out
  }

  const mask = page.locator('.stepby-tour-mask').first()
  const shown = await mask
    .waitFor({ state: 'visible', timeout: waitMs })
    .then(() => true)
    .catch(() => false)

  if (!shown) {
    // 没弹：只允许"已看过"这一种解释，否则就是"该弹却没弹"。
    // "已看过"现在有两个落点：本地镜像 + 每用户服务端记录（换浏览器后本地是空的，
    // 只有服务端那份能解释"为什么不弹"）。
    const marker = await readMarker(page)
    // b668：本地镜像已表达"看过"时不必再问服务端；否则同一 page 只向服务端核对一次
    // （否则每个 realClick 前的收引导都会打一条 GET /system/profile/pref）。
    let serverVersion = null
    if (!marker) {
      if (serverSeenCache.has(page)) {
        serverVersion = serverSeenCache.get(page)
      } else {
        serverVersion = await readServerTourVersion(page)
        if (serverVersion) serverSeenCache.set(page, serverVersion)
      }
    }
    if (!marker && !serverVersion) {
      problems.push(
        `引导未在 ${waitMs}ms 内出现，且本地/服务端都没有"已看过"记录` +
          ' —— 首次访问必须自动弹出（可能与挂载延时不同源，或 watch/条件被改坏）'
      )
    }
    return report({
      marker,
      serverVersion,
      mode: marker || serverVersion ? 'already-seen' : 'absent'
    })
  }

  const counterEl = page.locator('.stepby-tour-counter').first()
  const titleEl = page.locator('.stepby-tour-title').first()

  const first = parseCounter(await counterEl.textContent().catch(() => ''))
  if (!first || first.total < 2) {
    problems.push(`步骤计数读不出来或步数不合理：${JSON.stringify(await counterEl.textContent().catch(() => ''))}`)
    return report({ shown: true, mode: 'broken-counter' })
  }
  if (first.current !== 1) problems.push(`打开时应停在第 1 步，实际 ${first.current}/${first.total}`)

  // 逐步骤前进；记录每步标题，标题必须各不相同（全一样说明步骤没真的切换）
  const titles = []
  const t0 = (await titleEl.textContent().catch(() => '')) || ''
  titles.push(t0.trim())
  let steps = 1

  for (let i = 1; i < first.total; i++) {
    const next = page.getByRole('button', { name: NEXT_RE }).first()
    if (!(await visibleWithin(next, 1500))) {
      problems.push(`第 ${i} 步找不到「下一步」按钮`)
      break
    }
    await next.click({ timeout: 2000 }).catch(() => {})
    await sleep(150)
    const c = parseCounter(await counterEl.textContent().catch(() => ''))
    if (!c || c.current !== i + 1) {
      problems.push(`点「下一步」后应到第 ${i + 1} 步，实际 ${c ? `${c.current}/${c.total}` : '读不到'}`)
      break
    }
    titles.push(((await titleEl.textContent().catch(() => '')) || '').trim())
    steps++
  }

  // 最后一步必须出现「完成」（而不是还在「下一步」）
  const finish = page.getByRole('button', { name: FINISH_RE }).first()
  if (!(await visibleWithin(finish, 1500))) {
    problems.push('最后一步没有「完成」按钮')
  }

  // 后退一次再前进：验证「上一步」不是死按钮
  if (steps === first.total && first.total >= 2) {
    const prev = page.getByRole('button', { name: PREV_RE }).first()
    if (await visibleWithin(prev, 800)) {
      await prev.click({ timeout: 2000 }).catch(() => {})
      await sleep(150)
      const c = parseCounter(await counterEl.textContent().catch(() => ''))
      if (!c || c.current !== first.total - 1) {
        problems.push(`点「上一步」后应到第 ${first.total - 1} 步，实际 ${c ? c.current : '读不到'}`)
      }
      const next = page.getByRole('button', { name: NEXT_RE }).first()
      await next.click({ timeout: 2000 }).catch(() => {})
      await sleep(150)
    } else {
      problems.push('步骤 >1 时找不到「上一步」按钮')
    }
  }

  const distinct = new Set(titles.filter(Boolean)).size
  if (distinct !== titles.length) {
    problems.push(`各步骤标题没有区分（共 ${titles.length} 步，只有 ${distinct} 个不同标题）：${titles.join(' | ')}`)
  }

  // 完成：必须关掉浮层并写标记
  await finish.click({ timeout: 2000 }).catch(() => {})
  await sleep(200)
  const gone = await mask
    .waitFor({ state: 'hidden', timeout: 2000 })
    .then(() => true)
    .catch(() => false)
  if (!gone) {
    problems.push('点「完成」后遮罩仍在（引导没关掉，后续点击会被吃掉）')
    // 兜底清理，避免一条失败把后面所有用例都判红
    await page
      .evaluate(() => {
        document.querySelectorAll('.tour-wrapper, .stepby-tour-mask').forEach((el) => el.remove())
      })
      .catch(() => {})
  }

  const marker = await readMarker(page)
  if (!marker) {
    problems.push('点「完成」后没有写入"已看过"标记 —— 下次登录还会再弹一次')
  }

  const serverVersion = await waitServerVersion(page)
  if (!serverVersion) {
    problems.push(
      '点「完成」后服务端没有记录引导版本（`sys_user_pref.extra.tourSeenVersion`）' + ' —— 换浏览器/换设备会再弹一次'
    )
  }
  return report({
    shown: true,
    tested: true,
    steps,
    marker,
    serverVersion,
    mode: 'walked'
  })
}

/**
 * 兼容旧调用点：只要"确保引导不再挡路"。
 *
 * 语义与 [`ensureTourWalked`] 相同（它本来就会走完并关掉），独立导出是为了让
 * "我只是想让开"的调用点表达意图，而不是各自抄一份 300ms 超时的空转实现。
 */
export async function dismissTour(page, opts = {}) {
  return ensureTourWalked(page, opts)
}
