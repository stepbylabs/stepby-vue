import { parseTime } from './stepby'
import i18n from '@/i18n'
import DOMPurify from 'dompurify'

/**
 * 表格时间格式化
 */
export function formatDate(cellValue: string | number | Date | null | undefined): string {
  if (cellValue == null || (typeof cellValue === 'string' && cellValue.trim() === '')) return ''
  let raw = cellValue
  // 后端 UTC 时间戳（ISO 8601 含 T 且无时区标记）→ 追加 Z 按 UTC 解析为本地展示；
  // 空格分隔本地串（如 2024-01-01 12:30:45）及数字/Date 保持原样按本地解释。
  if (typeof raw === 'string' && raw.includes('T') && !raw.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
    raw = raw + 'Z'
  }
  const date = new Date(raw)
  // 非法日期/`0000-00-00` 等脏值不得渲染 `NaN-NaN-NaN`；单元格留空由列兜底。
  if (Number.isNaN(date.getTime())) return ''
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
  // 统一转换为毫秒数字：
  // - 后端 UTC 时间戳（ISO T 串）按 UTC 解析；
  // - 10 位秒级时间戳 → 毫秒；其余数字直接作为毫秒。
  let ms: number
  if (typeof time === 'string' && time.includes('T')) {
    const s = time.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(time) ? time : time + 'Z'
    ms = new Date(s).getTime()
  } else {
    const num = typeof time === 'string' ? +time : time
    ms = ('' + num).length === 10 ? num * 1000 : num
  }
  // 非有限值/非法日期直接返回空串：旧实现会一路落到 dateTimeFormat，渲染 `NaN`。
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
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
 * @returns 形如 "1.5 MB" / "800 KB" 的字符串；0 → "0 B"；非有限值或负数 → "—"（不可读的坏值
 *   不得伪装成 0 或 NaN，否则监控页把"取不到"显示成"零占用"）
 */
export function formatFileSize(bytes: number | string): string {
  const n = typeof bytes === 'number' ? bytes : Number(bytes)
  if (!Number.isFinite(n)) return '—'
  if (n === 0) return '0 B'
  if (n < 0) return '—'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(n) / Math.log(k)), sizes.length - 1)
  return parseFloat((n / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}
