import { describe, expect, it } from 'vitest'
import {
  columnId,
  columnPersistKey,
  mergeColumnWidth,
  migrateWidths,
  pageStorageKey,
  sanitizeColumnWidths,
  siblingKeys,
  tableSubKey
} from './tableColumnPersist'

describe('columnPersistKey（页键生成）', () => {
  it('路由 path 原样作键（与列显隐偏好的手写常量同族形状）', () => {
    expect(columnPersistKey('/system/user')).toBe('/system/user')
    expect(columnPersistKey('/monitor/job/log')).toBe('/monitor/job/log')
  })

  it('空 path / 非字符串一律返回 null（调用方跳过持久化，不抛）', () => {
    expect(columnPersistKey(null)).toBeNull()
    expect(columnPersistKey(undefined)).toBeNull()
    expect(columnPersistKey('')).toBeNull()
    expect(columnPersistKey(42)).toBeNull()
    expect(columnPersistKey({ path: '/x' })).toBeNull()
  })
})

describe('columnId（列标识）', () => {
  it('property 优先于 label', () => {
    expect(columnId('userName', '用户名称')).toBe('userName')
  })

  it('无 property 用 label（操作列/序号列形态）', () => {
    expect(columnId(undefined, '操作')).toBe('操作')
    expect(columnId(null, '操作')).toBe('操作')
  })

  it('两者皆无或全空串返回 null（编程式空列跳过）', () => {
    expect(columnId(undefined, undefined)).toBeNull()
    expect(columnId(null, null)).toBeNull()
    expect(columnId('', '')).toBeNull()
    expect(columnId('', '操作')).toBe('操作')
  })

  it('原型危险键与超长标识不得成为列标识（property 非法时回落合法 label）', () => {
    expect(columnId('__proto__', '操作')).toBe('操作')
    expect(columnId('constructor', undefined)).toBeNull()
    expect(columnId('x'.repeat(129), '操作')).toBe('操作')
    expect(columnId('userName', '用户名称')).toBe('userName')
  })
})

describe('sanitizeColumnWidths（读消毒）', () => {
  it('undefined / 数组 / 非对象按「没存过」处理返回空表', () => {
    expect(sanitizeColumnWidths(undefined)).toEqual({})
    expect(sanitizeColumnWidths(null)).toEqual({})
    expect(sanitizeColumnWidths([1, 2])).toEqual({})
    expect(sanitizeColumnWidths('180')).toEqual({})
  })

  it('值域防御：区间外丢弃、字符串数字合法化、NaN 丢弃', () => {
    expect(sanitizeColumnWidths({ ok: 180, zero: 0, neg: -5, huge: 1e9, str: '120', nan: 'abc' })).toEqual({
      ok: 180,
      str: 120
    })
  })

  it('非 number/数字串不被 Number() 静默强转（b557）', () => {
    expect(
      sanitizeColumnWidths({
        ok: 180,
        boolTrue: true,
        boolFalse: false,
        arr: [100],
        obj: { valueOf: () => 120 },
        blank: '   ',
        empty: ''
      })
    ).toEqual({ ok: 180 })
  })

  it('合法边界 40 / 2000 收，39 / 2001 丢；超长列标识丢弃', () => {
    expect(sanitizeColumnWidths({ lo: 40, hi: 2000, belowLo: 39, aboveHi: 2001 })).toEqual({
      lo: 40,
      hi: 2000
    })
    expect(sanitizeColumnWidths({ ['x'.repeat(129)]: 100, short: 100 })).toEqual({ short: 100 })
  })

  it('原型相关键不得写进结果（否则赋值会改原型而不是落成数据项）', () => {
    const raw = JSON.parse('{"ok":180,"__proto__":200,"constructor":160,"prototype":140}') as Record<string, unknown>
    const out = sanitizeColumnWidths(raw)
    expect(out).toEqual({ ok: 180 })
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  })
})

describe('mergeColumnWidth（合并纯函数）', () => {
  it('在既有表上合并新列，保留其它列', () => {
    expect(mergeColumnWidth({ userName: 180 }, '操作', 120)).toEqual({ userName: 180, 操作: 120 })
  })

  it('undefined 既有表从空开始', () => {
    expect(mergeColumnWidth(undefined, 'userName', 180)).toEqual({ userName: 180 })
  })

  it('区间外的宽度不写入（返回的表不含）', () => {
    expect(mergeColumnWidth({ userName: 180 }, 'weird', -20)).toEqual({ userName: 180 })
  })

  it('同一列重复合并覆盖旧值；不改动传入对象（纯函数）', () => {
    const base = { userName: 180 }
    const once = mergeColumnWidth(base, 'userName', 220)
    expect(once).toEqual({ userName: 220 })
    expect(base).toEqual({ userName: 180 })
    expect(mergeColumnWidth(once, 'userName', 240)).toEqual({ userName: 240 })
  })

  it('空/超长/原型危险列标识拒绝合并（不得改原型或污染键表）', () => {
    const base = { userName: 180 }
    expect(mergeColumnWidth(base, '', 120)).toEqual({ userName: 180 })
    expect(mergeColumnWidth(base, 'x'.repeat(129), 120)).toEqual({ userName: 180 })
    const unsafe = mergeColumnWidth(base, '__proto__', 120) as Record<string, unknown>
    expect(unsafe).toEqual({ userName: 180 })
    expect(Object.getPrototypeOf(unsafe)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('tableSubKey（b443：单页多表格的子键）', () => {
  it('单列表/空列返回空串 ⇒ 键形态与 b391 完全一致（既有存档无缝继续可用）', () => {
    expect(tableSubKey([])).toBe('')
    expect(tableSubKey(['title'])).toBe('')
    expect(tableSubKey([null])).toBe('')
  })

  it('多列表给出稳定的非空签名', () => {
    const k = tableSubKey(['title', 'applicantName', 'nodeName'])
    expect(k.length).toBeGreaterThan(0)
    // 稳定性：同一列集合每次都得到同一签名（跨会话、跨挂载、跨用户都必须一致）
    expect(tableSubKey(['title', 'applicantName', 'nodeName'])).toBe(k)
  })

  it('列顺序不影响签名（EP 列顺序可能随 v-if 变动，但「是哪张表」不变）', () => {
    expect(tableSubKey(['a', 'b', 'c'])).toBe(tableSubKey(['c', 'a', 'b']))
    expect(tableSubKey(['b', 'c', 'a'])).toBe(tableSubKey(['a', 'b', 'c']))
  })

  it('system/flow 的 4 张真实表签名互不相同（本案的靶心）', () => {
    // 实测列集合（views/system/flow/index.vue，b443 采集）
    const pending = tableSubKey(['title', 'applicantName', 'nodeName'])
    const mine = tableSubKey(['title', 'days', 'currentRound'])
    const done = tableSubKey(['bizId', 'roundNo', 'comment', 'actedAt'])
    const all = tableSubKey(['title', 'applicantName', 'days', 'currentRound'])
    const keys = [pending, mine, done, all]
    expect(new Set(keys).size, `4 张表必须拿到 4 个不同子键，实际 ${keys.join('/')}`).toBe(4)
  })

  it('tool/recording 的 3 张含 seq+method 的表签名互不相同', () => {
    // 表2/表4/表5 都含 seq+method，靠其余列区分
    const steps = tableSubKey(['seq', 'method', 'path'])
    const runs = tableSubKey(['seq', 'method', 'url'])
    const logs = tableSubKey(['seq', 'method', 'path', 'status'])
    expect(new Set([steps, runs, logs]).size).toBe(3)
  })

  it('重复列名去重（同一列集合写成重复不影响签名）', () => {
    expect(tableSubKey(['a', 'a', 'b'])).toBe(tableSubKey(['a', 'b']))
  })

  it('null 项被忽略（无 property 且无 label 的列不参与签名）', () => {
    expect(tableSubKey(['a', 'b', null])).toBe(tableSubKey(['a', 'b']))
  })
})

describe('pageStorageKey（b443：页键 + 子键）', () => {
  it('无签名时与原形态一字节不差（b391 既有存档不迁移、用户已拖的宽度不丢）', () => {
    expect(pageStorageKey('/system/user', '')).toBe('/system/user')
    expect(pageStorageKey('/monitor/job/log', '')).toBe('/monitor/job/log')
  })

  it('有签名时拼成 path#sig', () => {
    expect(pageStorageKey('/system/flow', 'abc')).toBe('/system/flow#abc')
  })

  it('签名里不出现路径分隔符混淆（子键是 base36，不含 /）', () => {
    const key = pageStorageKey('/system/flow', tableSubKey(['title', 'days', 'currentRound']))
    expect(key.startsWith('/system/flow#')).toBe(true)
    expect(key.slice('/system/flow#'.length)).toMatch(/^[0-9a-z]+$/)
  })
})

describe('siblingKeys（b443：只在本页候选键里迁移，绝不跨页）', () => {
  it('命中本页裸键与全部 path#… 子键', () => {
    const all = ['/system/flow', '/system/flow#a', '/system/flow#b', '/system/other', '/system/flowx']
    expect(siblingKeys(all, '/system/flow').sort()).toEqual(['/system/flow', '/system/flow#a', '/system/flow#b'].sort())
  })

  it('前缀相近的其它页不得被吃进来（/system/flowx 不是本页）', () => {
    expect(siblingKeys(['/system/flowx', '/system/flowx#a'], '/system/flow')).toEqual([])
  })

  it('无候选时返回空数组（首访页面，无迁移可做）', () => {
    expect(siblingKeys([], '/system/user')).toEqual([])
  })
})

describe('migrateWidths（b443：键漂移时把宽度搬过来）', () => {
  it('目标键为空、源键有值 ⇒ 搬过来并要求删源键', () => {
    expect(migrateWidths({ title: 300 }, undefined)).toEqual({ widths: { title: 300 }, deleteFrom: true })
    expect(migrateWidths({ title: 300 }, {})).toEqual({ widths: { title: 300 }, deleteFrom: true })
  })

  it('目标键已有值 ⇒ 不动（用新键的），也不删源键之外的东西', () => {
    expect(migrateWidths({ title: 300 }, { title: 180 })).toEqual({
      widths: { title: 180 },
      deleteFrom: false
    })
  })

  it('源键为空/缺失 ⇒ 无迁移（不删键、不写空对象）', () => {
    expect(migrateWidths(undefined, { a: 1 })).toEqual({ widths: { a: 1 }, deleteFrom: false })
    expect(migrateWidths({}, { a: 1 })).toEqual({ widths: { a: 1 }, deleteFrom: false })
    expect(migrateWidths({}, undefined)).toEqual({ widths: undefined, deleteFrom: false })
  })

  it('返回的是新对象，不改动传入的源（纯函数，调用方拿去写 store）', () => {
    const from = { title: 300 }
    const r = migrateWidths(from, undefined)
    expect(r.widths).not.toBe(from)
    expect(from).toEqual({ title: 300 })
  })
})
