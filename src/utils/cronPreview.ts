/**
 * 受限 Cron 表达式解析与未来触发时间预览（零依赖，仅用标准 Date）
 * Copyright (c) 2026 Stepby
 *
 * 供定时任务新增/编辑弹窗的"未来 5 次触发时间"预览使用。
 * 后端实际调度使用 croner（见 stepby-axum Cargo.toml），本实现为其辅助提示，
 * 存在以下已知局限（误差可接受，解析失败时前端明确提示"无法解析"）：
 *
 * 1. 仅支持 6 字段（秒 分 时 日 月 周）+ 可选第 7 位年字段；
 *    支持 `*` `,` `-` `/` 数字与 `?`（`?` 只允许出现在日/周字段，等价 `*`），不支持
 *    L W # 与星期英文名；
 * 2. 与后端 `common::cron_compat` 归一 + croner `dom_and_dow(true)` 同口径：日与周
 *    都显式指定时取 AND（不是 Quartz 的 OR）；
 * 3. 含 `?` 的 Quartz 表达式把周字段数字 1..=7（1=周日…7=周六）平移为 croner
 *    0..=6；不含 `?` 的 croner 表达式保持 0..=6、7 视为周日不变——与后端调度器
 *    解析同一表达式后的真实触发日必须一致（b528：此前预览未平移，周日任务预览成周一）；
 * 4. `n/step` 解释为"从 n 开始按步长到上限"（如 分 `5/10` = 5,15,25...59）。
 */

/** 单个字段的解析结果 */
interface CronField {
  /** 升序去重后的取值集合 */
  values: number[]
  /** 是否显式指定（非 `*`/`?`） */
  restricted: boolean
}

/**
 * 与后端 `cron_compat::convert_quartz_dow_numbers` 同算法：把 Quartz 周字段数字
 * 1..=7 平移为 croner 0..=6，`#` 后的序数与 `/` 后的步长不平移。
 */
function convertQuartzDowNumbers(field: string): string {
  let out = ''
  let i = 0
  while (i < field.length) {
    const ch = field[i]
    if (ch >= '0' && ch <= '9') {
      const start = i
      while (i < field.length && field[i] >= '0' && field[i] <= '9') i++
      const token = field.slice(start, i)
      const prev = start > 0 ? field[start - 1] : ''
      const valuePosition = start === 0 || (prev !== '#' && prev !== '/')
      const n = Number(token)
      if (valuePosition && n >= 1 && n <= 7) {
        out += String(n - 1)
      } else {
        out += token
      }
    } else {
      out += ch
      i += 1
    }
  }
  return out
}

/** 生成年区间 [min, max] 的完整取值 */
function fullRange(min: number, max: number): number[] {
  const arr: number[] = []
  for (let v = min; v <= max; v++) arr.push(v)
  return arr
}

/**
 * 解析单个 cron 字段为取值集合
 *
 * @param expr 字段原文（已按空白切分）
 * @param min 合法最小值
 * @param max 合法最大值
 * @param normalize 可选的取值归一化（如周字段 7→0）
 * @returns 解析失败返回 null
 */
function parseField(expr: string, min: number, max: number, normalize?: (n: number) => number): CronField | null {
  const trimmed = expr.trim()
  if (!trimmed) return null
  const isWildcard = trimmed === '*' || trimmed === '?'
  if (isWildcard) {
    return { values: fullRange(min, max), restricted: false }
  }
  const values = new Set<number>()
  for (const part of trimmed.split(',')) {
    const seg = part.trim()
    if (!seg) return null
    let body = seg
    let step = 1
    const slashIdx = seg.indexOf('/')
    if (slashIdx >= 0) {
      body = seg.slice(0, slashIdx)
      const stepStr = seg.slice(slashIdx + 1)
      if (!/^\d+$/.test(stepStr)) return null
      step = Number(stepStr)
      // croner 用 u16 解析步长：0、溢出 65535 或非安全整数都会被后端拒绝。
      if (!Number.isSafeInteger(step) || step < 1 || step > 65535) return null
    }
    let start = min
    let end = max
    // body 为空只可能是 `/5` 这类缺起点的形态：croner 的 handle_stepping 会按
    // 单值分支 parse::<u16>() 空串失败并拒绝，预览不得把它当 `*/5` 静默宽恕。
    if (body !== '*') {
      const dashIdx = body.indexOf('-')
      if (dashIdx >= 0) {
        const a = body.slice(0, dashIdx)
        const b = body.slice(dashIdx + 1)
        if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) return null
        start = Number(a)
        end = Number(b)
      } else {
        if (!/^\d+$/.test(body)) return null
        start = Number(body)
        // "n/step"：从 n 开始按步长到上限；单独数字则取单值
        end = slashIdx >= 0 ? max : start
      }
    }
    if (start < min || end > max || start > end) return null
    for (let v = start; v <= end; v += step) {
      values.add(normalize ? normalize(v) : v)
    }
  }
  if (values.size === 0) return null
  return { values: [...values].sort((a, b) => a - b), restricted: true }
}

/** 单次预览返回上限：防止外部传入极大 count 时在 5 年窗口内枚举数百万个触发点 */
const MAX_PREVIEW_COUNT = 100

/**
 * 计算表达式未来的触发时间
 *
 * @param expression 6 字段（秒 分 时 日 月 周）cron 表达式，可选第 7 位年
 * @param count 最多返回的触发次数（默认 5；非正数/非有限数返回空数组，上限 100）
 * @param from 起始时刻（默认当前时间，返回的触发时间严格晚于该时刻）
 * @returns 表达式或起始时刻非法返回 null；表达式合法但区间内无触发返回空数组
 */
export function nextFireTimes(expression: string, count = 5, from: Date = new Date()): Date[] | null {
  if (typeof expression !== 'string') return null
  if (!(from instanceof Date) || Number.isNaN(from.getTime())) return null
  const parts = expression.trim().split(/\s+/)
  if (parts.length < 6 || parts.length > 7) return null

  // `?` 只允许整字段出现在日/周两处（与后端 normalize_quartz_cron 同口径）；
  // 其余位置或 `1,?` 这类形态后端 croner 会拒绝，预览也不得静默宽恕。
  for (let i = 0; i < parts.length; i++) {
    if (i === 3 || i === 5) {
      if (parts[i].includes('?') && parts[i] !== '?') return null
    } else if (parts[i].includes('?')) {
      return null
    }
  }
  const quartzDow = parts[3] === '?' || parts[5] === '?'
  const domField = parts[3] === '?' ? '*' : parts[3]
  const dowFieldRaw = parts[5] === '?' ? '*' : parts[5]
  const dowField = quartzDow ? convertQuartzDowNumbers(dowFieldRaw) : dowFieldRaw

  const second = parseField(parts[0], 0, 59)
  const minute = parseField(parts[1], 0, 59)
  const hour = parseField(parts[2], 0, 23)
  const day = parseField(domField, 1, 31)
  const month = parseField(parts[4], 1, 12)
  // Quartz 周字段平移后上限为 6；croner 语义保留 0..=7 并把 7 归一为周日。
  const week = parseField(dowField, 0, quartzDow ? 6 : 7, quartzDow ? undefined : (n) => (n === 7 ? 0 : n))
  if (!second || !minute || !hour || !day || !month || !week) return null

  // 可选年字段：`*` 视为不限；解析失败或超出合理区间则整体无效
  let years: number[] | null = null
  if (parts.length === 7 && parts[6] !== '*') {
    const yearField = parseField(parts[6], 1970, 2999)
    if (!yearField) return null
    years = yearField.values
  }

  // 非正数/NaN/Infinity 不能进入循环：NaN 会让 `result.length >= count` 永不成立，
  // 从而把 5 年内所有匹配点全部 push 进数组。小数向下取整，超大值钳到预览上限。
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) return []
  const limit = Math.min(Math.floor(count), MAX_PREVIEW_COUNT)

  const start = new Date(from.getTime())
  start.setMilliseconds(0)
  const startYear = start.getFullYear()
  // 预览窗口：未来 5 年（覆盖常见的"2 月 30 日"类永不触发的表达式的判定）。
  // b540：显式年份字段可能落在 5 年之外（如 2032），只搜 5 年会误报「无触发」；
  // 将窗口延伸到最近一个不早于起始年的显式年份，配合下方整年跳过保持低成本。
  const nextSelectedYear = years?.find((y) => y >= startYear)
  const endYear = Math.max(startYear + 5, nextSelectedYear === undefined ? startYear + 5 : nextSelectedYear + 1)

  const result: Date[] = []
  const cursor = new Date(startYear, start.getMonth(), start.getDate())
  for (let d = new Date(cursor); d.getFullYear() < endYear;) {
    const y = d.getFullYear()
    if (years && !years.includes(y)) {
      // 整年跳过：显式年份可能在很远的未来，不能按天空转数百年
      d = new Date(y + 1, 0, 1)
      continue
    }
    const mo = d.getMonth() + 1
    const dayNum = d.getDate()
    const dow = d.getDay()

    if (!month.values.includes(mo)) {
      d.setDate(d.getDate() + 1)
      continue
    }
    // 日/周简化处理（见文件头说明 2）：各自显式指定时分别参与匹配
    if (day.restricted && !day.values.includes(dayNum)) {
      d.setDate(d.getDate() + 1)
      continue
    }
    if (week.restricted && !week.values.includes(dow)) {
      d.setDate(d.getDate() + 1)
      continue
    }
    // 排除不合法日期（如非闰年的 2 月 29 日会被 Date 滚动到 3 月）
    if (new Date(y, mo - 1, dayNum).getDate() !== dayNum) {
      d.setDate(d.getDate() + 1)
      continue
    }

    // 首日跳过 start 之前的时刻，避免全量扫描当天 86400 个组合
    const sameDay = y === startYear && mo === start.getMonth() + 1 && dayNum === start.getDate()
    for (const h of hour.values) {
      if (sameDay && h < start.getHours()) continue
      for (const mi of minute.values) {
        if (sameDay && h === start.getHours() && mi < start.getMinutes()) continue
        for (const s of second.values) {
          if (sameDay && h === start.getHours() && mi === start.getMinutes() && s <= start.getSeconds()) {
            continue
          }
          result.push(new Date(y, mo - 1, dayNum, h, mi, s))
          if (result.length >= limit) return result
        }
      }
    }
    d.setDate(d.getDate() + 1)
  }
  return result
}
