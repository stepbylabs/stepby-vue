import { parseDateInput, parseTime } from './stepby'
import i18n from '@/i18n'
import DOMPurify from 'dompurify'

/**
 * 表格时间格式化
 */
export function formatDate(cellValue: string | number | Date | null | undefined): string {
  if (cellValue == null || (typeof cellValue === 'string' && cellValue.trim() === '')) return ''
  // 与 parseTime 共用唯一解析入口（T/Z 按 UTC、小数秒任意位数、10 位秒级时间戳，b507）
  const date = parseDateInput(cellValue)
  // 非法日期/`0000-00-00` 等脏值不得渲染 `NaN-NaN-NaN`；单元格留空由列兜底。
  if (!date) return ''
  const year = date.getFullYear()
  const month = date.getMonth() + 1 < 10 ? '0' + (date.getMonth() + 1) : date.getMonth() + 1
  const day = date.getDate() < 10 ? '0' + date.getDate() : date.getDate()
  const hours = date.getHours() < 10 ? '0' + date.getHours() : date.getHours()
  const minutes = date.getMinutes() < 10 ? '0' + date.getMinutes() : date.getMinutes()
  const seconds = date.getSeconds() < 10 ? '0' + date.getSeconds() : date.getSeconds()
  return year + '-' + month + '-' + day + ' ' + hours + ':' + minutes + ':' + seconds
}

/**
 * @param time
 * @param option
 * @returns {string}
 */
export function formatTime(time: number | string, option?: string): string {
  if (time == null || (typeof time === 'string' && time.trim() === '')) return ''
  // 统一解析入口：ISO T/Z、任意位数小数秒、10 位秒级时间戳、空格分隔本地串同口径（b507）
  const d = parseDateInput(time)
  if (!d) return ''
  const now = Date.now()

  const diff = (now - d.getTime()) / 1000

  if (diff < 30) {
    return i18n.global.t('time.justNow')
  } else if (diff < 3600) {
    // less 1 hour
    return i18n.global.t('time.minutesAgo', { n: Math.ceil(diff / 60) })
  } else if (diff < 3600 * 24) {
    return i18n.global.t('time.hoursAgo', { n: Math.ceil(diff / 3600) })
  } else if (diff < 3600 * 24 * 2) {
    return i18n.global.t('time.dayAgo')
  }
  if (option) {
    return parseTime(time, option) || ''
  } else {
    return i18n.global.t('time.dateTimeFormat', {
      month: d.getMonth() + 1,
      day: d.getDate(),
      hour: d.getHours(),
      minute: d.getMinutes()
    })
  }
}

/**
 * 本地时钟 `HH:mm:ss`（陈旧数据横幅用："当前展示 10:05:12 的数据"）。
 * 刻意不做相对时间（"x 分钟前"）——横幅本身已经说明"刷新失败"，
 * 用户需要的是可对照日志的绝对时刻；取不到时刻一律返回 `—`，不得静默成空串。
 */
export function formatClockTime(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts) || ts <= 0) return '—'
  return parseTime(ts, '{h}:{i}:{s}') || '—'
}

export function makeMap(str: string, expectsLowerCase?: boolean): (val: string) => boolean {
  const map = Object.create(null)
  const list = str.split(',')
  for (let i = 0; i < list.length; i++) {
    map[list[i]] = true
  }
  return expectsLowerCase ? (val: string) => map[val.toLowerCase()] : (val: string) => map[val]
}

export const beautifierConf = {
  html: {
    indent_size: '2',
    indent_char: ' ',
    max_preserve_newlines: '-1',
    preserve_newlines: false,
    keep_array_indentation: false,
    break_chained_methods: false,
    indent_scripts: 'separate',
    brace_style: 'end-expand',
    space_before_conditional: true,
    unescape_strings: false,
    jslint_happy: false,
    end_with_newline: true,
    wrap_line_length: '110',
    indent_inner_html: true,
    comma_first: false,
    e4x: true,
    indent_empty_lines: true
  },
  js: {
    indent_size: '2',
    indent_char: ' ',
    max_preserve_newlines: '-1',
    preserve_newlines: false,
    keep_array_indentation: false,
    break_chained_methods: false,
    indent_scripts: 'normal',
    brace_style: 'end-expand',
    space_before_conditional: true,
    unescape_strings: false,
    jslint_happy: true,
    end_with_newline: true,
    wrap_line_length: '110',
    indent_inner_html: true,
    comma_first: false,
    e4x: true,
    indent_empty_lines: true
  }
}

// 首字母大小
export function titleCase(str: string): string {
  return str.replace(/( |^)[a-z]/g, (L) => L.toUpperCase())
}

export function isNumberStr(str: string): boolean {
  return /^[+-]?(0|([1-9]\d*))(\.\d+)?$/g.test(str)
}

/**
 * `sanitizeHtml` 的配套钩子：给带 `target="_blank"` 的链接补 `rel="noopener noreferrer"`。
 *
 * 为什么必须在这里补：`utils/blankNoopener.guard.test.ts` 只扫 `.vue` 模板里的**字面**
 * `target="_blank"`（它自己的文档注释写明「绑定型与 v-html 内容不参与判定」），而公告正文
 * 这类富文本是**服务端下发、经 `sanitizeHtml` 后直接 `v-html` 渲染**的——`ALLOWED_ATTR`
 * 放行了 `target` 却没放行"配套的 rel 一定存在"。于是管理员在公告编辑器里敲一个
 * `target="_blank"` 链接，就是一枚绕过全部静态守卫的 reverse tabnabbing 面：
 * 新开页可通过 `window.opener` 把原标签页导航到钓鱼页。
 *
 * 钩子注册在模块作用域（DOMPurify 的 hook 是全局单例）：放进 `sanitizeHtml` 函数体内
 * 会随每次调用重复注册同一条钩子，N 次渲染后同一节点被处理 N 遍。
 */
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const el = node as Element
  if (typeof el.getAttribute !== 'function') return
  if (el.tagName !== 'A') return
  if ((el.getAttribute('target') || '').toLowerCase() !== '_blank') return
  const rel = (el.getAttribute('rel') || '').split(/\s+/).filter((token) => token.length > 0)
  for (const required of ['noopener', 'noreferrer']) {
    if (!rel.some((token) => token.toLowerCase() === required)) rel.push(required)
  }
  el.setAttribute('rel', rel.join(' '))
})

/**
 * 过滤 HTML，使用 DOMPurify 移除危险标签和属性，阻止 javascript:/data: 等 XSS 攻击
 * 用于 v-html 渲染服务端返回的富文本内容
 */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'em',
      'u',
      's',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ul',
      'ol',
      'li',
      'a',
      'img',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'blockquote',
      'pre',
      'code',
      'span',
      'div',
      'hr'
    ],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'target', 'rel'],
    FORBID_ATTR: ['style'],
    ALLOW_DATA_ATTR: false
  })
}

/**
 * 转义正则元字符，供按字面关键词搜索/高亮使用。
 */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface HighlightHtmlOptions {
  /** 包裹标签，仅允许 mark/span（默认 mark） */
  tag?: 'mark' | 'span'
  /** 包裹标签 class（默认 highlight） */
  className?: string
}

/**
 * 在**原始文本**上按字面关键词做大小写不敏感高亮，再逐段 HTML 转义。
 *
 * 为什么不能先 `escapeHtml(text)` 再对转义结果跑正则（b545）：
 * 原文里的 `&`、`<`、`>` 会变成 `&amp;`/`&lt;`/`&gt;` 等实体；关键词恰好是
 * `amp`/`lt`/`gt`/`quot` 或 `#39` 时会命中实体内部字符，把实体切成
 * `&<mark>amp</mark>;`，浏览器最终把 `&amp;` 原样显示出来——未命中的字符被
 * 高亮且原文显示损坏。更稳妥的单一实现是先定位原文命中区间，再对普通段与
 * 命中段分别 `escapeHtml`，既保持 XSS 防护，也彻底避免拆实体。
 */
export function highlightHtml(text: unknown, keyword: unknown, options: HighlightHtmlOptions = {}): string {
  const raw = text === null || text === undefined ? '' : String(text)
  const kw = keyword === null || keyword === undefined ? '' : String(keyword).trim()
  const tag = options.tag === 'span' ? 'span' : 'mark'
  const className = escapeHtml(options.className ?? 'highlight')
  if (!kw) return escapeHtml(raw)

  const re = new RegExp(escapeRegExp(kw), 'gi')
  let out = ''
  let last = 0
  for (const match of raw.matchAll(re)) {
    const index = match.index ?? 0
    if (index > last) out += escapeHtml(raw.slice(last, index))
    out += `<${tag} class="${className}">${escapeHtml(match[0])}</${tag}>`
    last = index + match[0].length
  }
  if (last === 0) return escapeHtml(raw)
  if (last < raw.length) out += escapeHtml(raw.slice(last))
  return out
}

/**
 * P3-1：统一转义 HTML 特殊字符，避免注入到 innerHTML 时破坏布局或触发 XSS
 * 转义字符：& < > " '
 * 入参接受 unknown，null/undefined 返回空字符串（兼容审计大屏与 changelog 两种调用约定）
 */
export function escapeHtml(s: unknown): string {
  if (s === null || s === undefined) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 格式化字节数为人类可读字符串——**全项目唯一实现**（b233 F1）。
 *
 * 此前 6 处各写一份（utils 的 formatFileSize + CacheStats/health/observability 的 formatBytes
 * + ip-location 的 formatSize + http-debugger 内联），口径互不相同：小数位 0/1/2 三种、
 * 单位表止于 GB 或 TB 不一、非有限值与负数分别渲染成 "NaN undefined" / "Infinity TB" /
 * "0 B" / "-"。同一业务概念不该有六种显示。
 *
 * @param bytes 字节数（number 或后端传来的数字字符串，兼容 observability 的 string 入参）
 * @returns 形如 "1.5 MB" / "800 KB" 的字符串；0 → "0 B"；空串/null/undefined/非有限值或负数 → "—"
 *   （不可读的坏值不得伪装成 0 或 NaN，否则监控页把"取不到"显示成"零占用"）
 */
export function formatFileSize(bytes: number | string | null | undefined): string {
  let n: number
  if (typeof bytes === 'number') {
    n = bytes
  } else if (typeof bytes === 'string') {
    // 空串/纯空白是「没取到值」，不是 0 字节：Number('') === 0 会把监控页的缺失读数
    // 伪装成「0 B」（b510）。显式回落哨兵，与 NaN/负数同档。
    if (bytes.trim() === '') return '—'
    n = Number(bytes)
  } else {
    return '—'
  }
  if (!Number.isFinite(n)) return '—'
  if (n === 0) return '0 B'
  if (n < 0) return '—'
  const k = 1024
  // b540：单位表覆盖到 EB，与后端 disk_space::human_bytes 同口径；u64 级容量
  // 不再被压成 1024 TB / 数百万 TB 这类难读数值。
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  // b516：0 < n < 1 时 log(n)/log(1024) 为负，旧实现 floor 得 -1 ⇒ sizes[-1] undefined。
  // 单位下标必须不小于 0（小于 1 字节仍按 B 显示）。
  const i = Math.min(Math.max(0, Math.floor(Math.log(n) / Math.log(k))), sizes.length - 1)
  return parseFloat((n / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}
