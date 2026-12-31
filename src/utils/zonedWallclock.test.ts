import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatZonedWallclock, parseTime } from '@/utils/stepby'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

// ============================================================================
// formatZonedWallclock 指定时区墙钟（b458）
//
// 立的案：后端 `JobVo.nextValidTime` 由 `format_tz_wallclock` 按
// `[scheduler].timezone` 产出，形态是 `2026-12-04 03:00:00`（无时区标记）。
// `parseTime` 对空格串走「按浏览器本地时区解释」分支 ⇒ 调度时区与本机不同时
// **静默**偏 8 小时（数字看起来完全正常，只是不对）。
//
// 本函数的契约是「墙钟不换算」：给定 `2026-12-04 03:00:00` + `Asia/Shanghai`，
// 输出就是 `2026-12-04 03:00:00`（用户要看的是"调度时区的几点"，不是换算到本地）。
//
// ## 判据设计说明（重要）
//
// 「忽略 tzName 直接 return parseTime(time)」这一退化**在返回值上不可观测**：
// 契约要求输出恒等于入参墙钟，而 `parseTime` 对空格串也返回同一字面值。
// 因此本文件分两层：
// 1. **行为层**：钉住契约本身（各种时区名/空值/非法名/DST/自定义 pattern 的返回值）；
// 2. **接线层**：钉住调用点真的把 `tzName` 传进来了（否则函数再对也没用）——
//    这才是"退化"的真正观测点：不是函数算错，而是**没人传时区**。
// ============================================================================
describe('formatZonedWallclock 行为', () => {
  it('按指定时区解释墙钟，不受运行环境本地时区影响', () => {
    // 同一个墙钟值，在多个时区名下必须输出「原样的那个墙钟」
    const wall = '2026-12-04 03:00:00'
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone
    for (const tz of ['Asia/Shanghai', 'UTC', 'America/New_York', 'Pacific/Auckland', localTz]) {
      expect(formatZonedWallclock(wall, tz)).toBe(wall)
    }
  })

  it('反向控制组：带时区的绝对时刻走 parseTime（按浏览器本地时区渲染），不受运行环境时区影响', () => {
    // 两者对同一空格串都返回字面值，但**语义不同**：parseTime 认为它是本地时刻，
    // 本函数认为它是 tzName 的墙钟。这条钉住"我们没有偷偷把它改成 parseTime 的别名"
    // 的外部证据：本函数对带 T/Z 的串必须走 parseTime（绝对时刻要换算）。
    const utcInstant = '2026-12-03T19:00:00Z'
    const viaFn = formatZonedWallclock(utcInstant, 'Asia/Shanghai')
    const viaParse = parseTime(utcInstant)
    // 带 T/Z ⇒ 交给 parseTime，两者一致（tzName 不参与绝对时刻的换算）
    expect(viaFn).toBe(viaParse)
    // b694（E1 远端 CI 首跑实证）：原断言硬编码 UTC+8 本地时区的 '2026-12-04'/'03:00:00'，
    // GitHub Actions runner（UTC）下必然红。绝对时刻按 parseTime 口径渲染成**浏览器本地**
    // 分量，期望值必须从同一个 Date 的本地 getter 独立推导（UTC 机器得 12-03 19:00:00，
    // UTC+8 机器得 12-04 03:00:00），既保持"确实按本地时区换算过"的语义又与时区无关。
    const d = new Date(utcInstant)
    const pad = (n: number) => String(n).padStart(2, '0')
    const expectedLocal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    expect(viaFn).toBe(expectedLocal)
    expect(viaFn).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:00:00$/)
  })

  it('DST 边界不 panic 且保持墙钟（America/New_York 3 月第二个周日）', () => {
    // 2026-03-08 是美东 DST 开始日；02:30 是「不存在的墙钟」
    const r = formatZonedWallclock('2026-03-08 02:30:00', 'America/New_York')
    expect(r).toMatch(/^2026-03-0[78] \d{2}:30:00$/)
  })

  it('缺时区名 / 空值 / 非法时区名都不抛错', () => {
    expect(formatZonedWallclock(null, 'UTC')).toBeNull()
    expect(formatZonedWallclock(undefined, 'UTC')).toBeNull()
    expect(formatZonedWallclock('', 'UTC')).toBeNull()
    // 无时区名 ⇒ 退回 parseTime 语义（不显示空白）
    expect(formatZonedWallclock('2026-12-04 03:00:00', null)).toContain('2026-12-04')
    expect(formatZonedWallclock('2026-12-04 03:00:00', '')).toContain('2026-12-04')
    // 非法 IANA 名 ⇒ 回退，不抛
    expect(formatZonedWallclock('2026-12-04 03:00:00', 'Not/AZone')).toContain('2026-12-04')
  })

  it('自定义 pattern 生效', () => {
    expect(formatZonedWallclock('2026-12-04 03:00:00', 'UTC', '{y}-{m}-{d}')).toBe('2026-12-04')
    expect(formatZonedWallclock('2026-12-04 03:00:00', 'UTC', '{h}:{i}')).toBe('03:00')
  })

  it('b531：星期几 {a} 按目标时区墙钟日期计算，不取浏览器本地星期', () => {
    const localDaySpy = vi.spyOn(Date.prototype, 'getDay').mockReturnValue(0)
    try {
      // 2026-12-04 是星期五；目标时区跨日时，本地日期可能是 12-05（星期六）
      expect(formatZonedWallclock('2026-12-04 23:30:00', 'America/Los_Angeles', '{a}')).toBe('五')
      expect(formatZonedWallclock('2026-12-04 00:30:00', 'Asia/Shanghai', '{a}')).toBe('五')
    } finally {
      localDaySpy.mockRestore()
    }
  })

  it('b531：午夜小时按 00 渲染而不是 24', () => {
    expect(formatZonedWallclock('2026-12-04 00:00:00', 'Asia/Shanghai')).toBe('2026-12-04 00:00:00')
  })

  it('空格 + Z 或长小数秒的绝对时刻交给 parseTime，不当墙钟（b507）', () => {
    const spaced = formatZonedWallclock('2026-12-03 19:00:00Z', 'Asia/Shanghai')
    expect(spaced).not.toBeNull()
    expect(spaced).toBe(parseTime('2026-12-03T19:00:00Z'))
    const frac = formatZonedWallclock('2026-12-03T19:00:00.123456Z', 'Asia/Shanghai')
    expect(frac).not.toBeNull()
    expect(frac).toBe(parseTime('2026-12-03T19:00:00.123456Z'))
  })
})

// ---------------------------------------------------------------- 接线层判据
//
// 「函数对但没人传时区」与「函数错」在界面上同形（都是偏 8 小时），
// 所以必须锁**调用点**：任何渲染 `nextValidTime` 的地方都得把 `schedulerTimezone`
// 一起传进去。这条锁比行为断言更能挡住"以后有人写回 parseTime"。
describe('formatZonedWallclock 接线', () => {
  const WALLCLOCK_FIELDS = ['nextValidTime', 'next_valid_time']

  function collectVue(dir: string, out: string[] = []): string[] {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) collectVue(full, out)
      else if (ent.name.endsWith('.vue')) out.push(full)
    }
    return out
  }

  it('渲染 nextValidTime 的模板必须走 formatZonedWallclock 且传入时区名', () => {
    const files = collectVue(path.join(SRC, 'views'))
    expect(files.length).toBeGreaterThan(100)
    const bad: string[] = []
    let sites = 0
    for (const f of files) {
      const code = fs.readFileSync(f, 'utf8')
      // 模板区
      const tplStart = code.search(/<template[^>]*>/)
      const tplEnd = code.lastIndexOf('</template>')
      if (tplStart < 0 || tplEnd <= tplStart) continue
      const tpl = code.slice(tplStart, tplEnd)
      for (const field of WALLCLOCK_FIELDS) {
        // 每个 `xxx.nextValidTime` 出现处
        const re = new RegExp(`[A-Za-z0-9_$.]+\\.${field}\\b`, 'g')
        let m: RegExpExecArray | null
        while ((m = re.exec(tpl))) {
          const line = code.slice(0, tplStart + m.index).split('\n').length
          // 取该行上下文（模板里普遍一行一个属性）
          const lineStart = tpl.lastIndexOf('\n', m.index) + 1
          const lineEnd = tpl.indexOf('\n', m.index)
          const lineText = tpl.slice(lineStart, lineEnd < 0 ? tpl.length : lineEnd)
          const near = tpl.slice(Math.max(0, m.index - 200), m.index + 300)
          sites += 1
          if (/formatZonedWallclock\s*\(/.test(near)) {
            // 必须同时传时区名：formatZonedWallclock(x, y) 两个实参
            const call = /formatZonedWallclock\s*\(([^)]*)\)/.exec(near)
            if (call && call[1].split(',').length < 2) {
              bad.push(`${path.relative(SRC, f)}:${line} formatZonedWallclock 只传了 1 个实参（缺时区名）`)
            }
          } else if (/parseTime\s*\(/.test(lineText)) {
            bad.push(`${path.relative(SRC, f)}:${line} nextValidTime 用 parseTime 渲染（应按调度时区解释）`)
          }
        }
      }
    }
    // 采集面自检：真机至少有 1 处（job/detail.vue）
    expect(sites, '采集面塌了：全仓没扫到任何 nextValidTime 渲染点').toBeGreaterThanOrEqual(1)
    expect(bad, `墙钟字段渲染接线错误：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证：parseTime 渲染判红、带时区名放行', () => {
    // 用与 truth 相同形状的合成模板验证判据有牙
    const check = (tpl: string): boolean => {
      const near = tpl
      if (/formatZonedWallclock\s*\(/.test(near)) {
        const call = /formatZonedWallclock\s*\(([^)]*)\)/.exec(near)
        return !call || call[1].split(',').length >= 2
      }
      return !/parseTime\s*\(/.test(tpl)
    }
    expect(check('{{ parseTime(jobForm.nextValidTime) }}')).toBe(false)
    expect(check('{{ formatZonedWallclock(jobForm.nextValidTime) }}')).toBe(false)
    expect(check('{{ formatZonedWallclock(jobForm.nextValidTime, jobForm.schedulerTimezone) }}')).toBe(true)
  })
})
