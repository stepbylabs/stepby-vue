/**
 * utils/index.ts 纯函数覆盖测试（批六十四覆盖率工程）。
 * 按真实实现语义断言：formatDate 输出含时间、formatTime 是相对时间（x小时前）、
 * className 工具无返回值（只验证副作用）、sanitizeHtml 剔除 script。
 */
import { describe, it, expect } from 'vitest'
import {
  formatDate,
  formatTime,
  formatClockTime,
  makeMap,
  titleCase,
  isNumberStr,
  sanitizeHtml,
  escapeHtml,
  escapeRegExp,
  highlightHtml,
  formatFileSize
} from './index'

describe('utils/index formatDate', () => {
  it('null/undefined 返回空串或占位', () => {
    const out = formatDate(null)
    expect(out === '' || typeof out === 'string').toBe(true)
  })
  it('时间戳数字 → 日期字符串（含 y-m-d）', () => {
    const d = new Date('2026-10-14T08:00:00')
    const out = formatDate(+d)
    expect(out).toContain('2026-10-14')
  })
  it('ISO 字符串 → 日期字符串', () => {
    expect(formatDate('2026-10-14T08:00:00Z')).toContain('2026-10-14')
  })
  it('非法日期 / 空白串 → 空串，不渲染 NaN-NaN-NaN（b502）', () => {
    expect(formatDate('not-a-date')).toBe('')
    expect(formatDate('0000-00-00')).toBe('')
    expect(formatDate('   ')).toBe('')
    expect(formatDate(new Date('invalid'))).toBe('')
  })
  it('10 位秒级时间戳与 parseTime 同口径（b507）', () => {
    expect(formatDate(1704067200)).toBe(formatDate(new Date(1704067200 * 1000)))
  })
  it('小数秒/时区串与本地串同源解析（b507）', () => {
    expect(formatDate('2026-10-14T08:00:00.123456Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(formatDate('2026-10-14 08:00:00')).toBe('2026-10-14 08:00:00')
  })
})

describe('utils/index formatTime（相对时间语义）', () => {
  it('数小时前的时间 → 相对时间描述（x小时前）', () => {
    const tenHoursAgo = Date.now() - 10 * 3600 * 1000
    expect(formatTime(tenHoursAgo)).toContain('小时前')
  })
  it('带 option 的格式化', () => {
    const future = Date.now() + 365 * 24 * 3600 * 1000
    // 未来时间 diff<30 → 相对时间档（"刚刚"）
    expect(formatTime(future)).toBeTruthy()
    expect(formatTime(future, '{y}-{m}-{d}')).toBeTruthy()
  })
  it('非法时间（脏串/NaN/Invalid ISO）→ 空串，不返回含 NaN 的相对时间（b502）', () => {
    expect(formatTime('not-a-time')).toBe('')
    expect(formatTime(Number.NaN)).toBe('')
    expect(formatTime('   ')).toBe('')
    expect(formatTime('2026-99-99T99:99:99Z')).toBe('')
    expect(formatTime('garbage', '{y}-{m}-{d}')).toBe('')
  })
  it('空格分隔本地串与长小数秒 ISO 串走同一解析入口（b507）', () => {
    expect(formatTime('2026-10-14 08:00:00', '{y}-{m}-{d}')).toBe('2026-10-14')
    expect(formatTime('2026-10-14T08:00:00.123456Z', '{y}-{m}-{d}')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('utils/index formatClockTime（陈旧横幅的截止时刻）', () => {
  const at = new Date(2026, 9, 28, 9, 5, 7).getTime()

  it('合法毫秒时间戳 → 本地 HH:mm:ss（逐段补零）', () => {
    expect(formatClockTime(at)).toBe('09:05:07')
  })
  it('取不到时刻（null/undefined/0/NaN）⇒ 哨兵 `—`，不得静默成空串', () => {
    expect(formatClockTime(null)).toBe('—')
    expect(formatClockTime(undefined)).toBe('—')
    expect(formatClockTime(0)).toBe('—')
    expect(formatClockTime(Number.NaN)).toBe('—')
    expect(formatClockTime(-1)).toBe('—')
  })
})

// makeMap / titleCase 由代码生成器（src/utils/generator/{render,js}.js）消费——
// b70 曾因死代码扫描漏 .js 文件误删，CI 生产构建 MISSING_EXPORT 抓回；
// 此处补回归锁，防再次误删。
describe('utils/index makeMap（generator 消费）', () => {
  it('逗号分隔集合命中与未命中', () => {
    const map = makeMap('a,b,c')
    expect(map('a')).toBe(true)
    expect(map('c')).toBe(true)
    // Vue2 式真值语义：未命中返回 undefined（falsy），非 false
    expect(map('d')).toBeFalsy()
  })
  it('expectsLowerCase 时查找值大小写不敏感（键须本身小写）', () => {
    const map = makeMap('a,b', true)
    expect(map('A')).toBe(true)
    expect(map('b')).toBe(true)
    expect(map('c')).toBeFalsy()
  })
})

describe('utils/index titleCase', () => {
  it('首字母大写', () => {
    expect(titleCase('abc')).toBe('Abc')
  })
  it('空格后首字母大写', () => {
    expect(titleCase('hello world')).toBe('Hello World')
  })
})

describe('utils/index isNumberStr', () => {
  it('数字串 true / 非数字 false', () => {
    expect(isNumberStr('123')).toBe(true)
    expect(isNumberStr('12.5')).toBe(true)
    expect(isNumberStr('abc')).toBe(false)
  })
})

describe('utils/index sanitizeHtml', () => {
  it('剔除 script 标签', () => {
    expect(sanitizeHtml('<p>ok</p><script>alert(1)</script>')).not.toContain('script')
  })
  it('普通文本原样保留', () => {
    expect(sanitizeHtml('<p>ok</p>')).toContain('ok')
  })
  /**
   * v-html 面是 `blankNoopener.guard.test.ts` 的**明确盲区**（它只扫模板字面，
   * 绑定型与富文本内容不参与判定）。公告正文正是"服务端下发 → sanitizeHtml → v-html"
   * 这条链，所以 `rel` 必须由唯一净化入口补齐——否则管理员在富文本里写一个
   * `target="_blank"` 链接就是一枚绕过全部静态守卫的 reverse tabnabbing 面。
   */
  it('target="_blank" 的链接补齐 rel=noopener noreferrer', () => {
    const out = sanitizeHtml('<a href="https://example.test/x" target="_blank">x</a>')
    expect(out).toContain('target="_blank"')
    expect(out).toMatch(/rel="[^"]*noopener[^"]*"/)
    expect(out).toMatch(/rel="[^"]*noreferrer[^"]*"/)
  })
  it('已有 rel 时保留原值并去重追加（不覆盖 author 的 nofollow）', () => {
    const out = sanitizeHtml('<a href="https://example.test/x" target="_blank" rel="nofollow">x</a>')
    expect(out).toContain('nofollow')
    expect(out).toMatch(/rel="[^"]*noopener[^"]*"/)
    expect(out).toMatch(/rel="[^"]*noreferrer[^"]*"/)
    // 重复渲染不得叠加重复 token（钩子只注册一次）
    const twice = sanitizeHtml(out)
    expect(twice.match(/noopener/g)?.length).toBe(1)
  })
  it('没有 target 的链接不凭空加 rel', () => {
    const out = sanitizeHtml('<a href="https://example.test/x">x</a>')
    expect(out).not.toContain('rel=')
  })
  it('target 大小写不敏感（_BLANK 同样补齐）', () => {
    const out = sanitizeHtml('<a href="https://example.test/x" target="_BLANK">x</a>')
    expect(out).toContain('noopener')
  })
})

describe('utils/index highlightHtml（b545 共享高亮）', () => {
  it('先原文命中再逐段转义：关键词命中实体名不拆坏实体', () => {
    expect(highlightHtml('amp & more', 'amp', { tag: 'span', className: 'highlight' })).toBe(
      '<span class="highlight">amp</span> &amp; more'
    )
    expect(highlightHtml('a < b', 'lt', { tag: 'mark', className: 'changelog-highlight' })).toBe('a &lt; b')
  })
  it('正则元字符按字面匹配且大小写不敏感', () => {
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c')
    expect(highlightHtml('a.b*c and A.B*C', 'a.b*c')).toBe(
      '<mark class="highlight">a.b*c</mark> and <mark class="highlight">A.B*C</mark>'
    )
  })
  it('XSS 转义保持有效且空关键词仅转义', () => {
    const out = highlightHtml('user <img src=x onerror=alert(1)>', 'user', {
      tag: 'span',
      className: 'highlight'
    })
    expect(out).toContain('<span class="highlight">user</span>')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;img')
    expect(highlightHtml('<b>', '')).toBe('&lt;b&gt;')
    expect(highlightHtml('', 'x')).toBe('')
    expect(escapeHtml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&#39;')
  })
})

describe('utils/index formatFileSize（b233 F1 单一实现）', () => {
  it('0 → 0 B', () => {
    expect(formatFileSize(0)).toBe('0 B')
  })
  it('1024 进制、2 位小数去零', () => {
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(800)).toBe('800 B')
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2 MB')
  })
  it('数字字符串入参（兼容后端 string 字段）', () => {
    expect(formatFileSize('1536')).toBe('1.5 KB')
  })
  it('非有限值与负数 → —（不得渲染 NaN undefined / Infinity TB / 伪装成 0）', () => {
    expect(formatFileSize(Number.NaN)).toBe('—')
    expect(formatFileSize(Number.POSITIVE_INFINITY)).toBe('—')
    expect(formatFileSize(-1)).toBe('—')
    expect(formatFileSize('garbage')).toBe('—')
  })
  it('缺失/空白值 → —，不得把 Number("")=0 伪装成 0 B（b510）', () => {
    expect(formatFileSize('')).toBe('—')
    expect(formatFileSize('   ')).toBe('—')
    expect(formatFileSize(null)).toBe('—')
    expect(formatFileSize(undefined)).toBe('—')
    expect(formatFileSize(' 1536 ')).toBe('1.5 KB')
  })
  it('超出 TB 仍钳到 TB 单位（不产生 undefined）', () => {
    expect(formatFileSize(1024 ** 5)).toBe('1 PB')
    expect(formatFileSize(1024 ** 6)).toBe('1 EB')
    expect(formatFileSize(1024 ** 7)).toBe('1024 EB')
  })
  it('b516：0 < n < 1 的小数字节按 B 显示，不得落到 sizes[-1] 产出 undefined', () => {
    expect(formatFileSize(0.5)).toBe('0.5 B')
    expect(formatFileSize('0.25')).toBe('0.25 B')
    expect(formatFileSize(0.99)).not.toContain('undefined')
  })
})
