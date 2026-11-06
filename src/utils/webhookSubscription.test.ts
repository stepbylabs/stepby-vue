/**
 * WebHook 订阅配置三态解析与保存意图判定（b157 项 6）。
 *
 * 立的案：改造前视图把「库里存的值读不出来」折成空数组，而空数组在本页面**有语义**
 * （= 订阅全部），`submitForm` 又无条件把它写回去 ⇒ 一次「只想改回调 URL」的保存，
 * 把后端 fail-closed「一条都不派发」静默扩成「所有目录事件都往这个地址推」。
 *
 * 这组用例判的是**结局**而不是文案，四件事各挡一种退化：
 *  ① 三态分家：`NULL`/空白、合法集合、读不出来 —— 不得有两档被折叠成同一档；
 *  ② 与后端同一把尺：`[1,2]`、`{...}`、`[]`、`[""]` 在后端各是什么结局，这里就得是什么档；
 *  ③ 决策表逐行判，并留一条**对照组**（不脏 + 空选 ⇒ 照旧发 `[]`）——
 *     否则"脏时永不发送"与"永远不发送"在这一栏同形（本表 ⑭ 的那条纪律）；
 *  ④ 每次解析返回独立数组：共享的脏事实被就地改写后，会污染**下一条**记录的判定。
 */
import { describe, expect, it } from 'vitest'
import { decideSubscribedPayload, parseSubscribedEvents } from '@/utils/webhookSubscription'

describe('parseSubscribedEvents：三态各归其位', () => {
  it('NULL / undefined / 空串 / 全空白 = 订阅全部，且不算读不出来', () => {
    for (const raw of [null, undefined, '', '   ', '\n\t ']) {
      expect(parseSubscribedEvents(raw), `raw=${JSON.stringify(raw)}`).toEqual({ values: [], dirty: false })
    }
  })

  it('合法字符串数组原样取出（dirty=false）', () => {
    expect(parseSubscribedEvents('["user.created","login.success"]')).toEqual({
      values: ['user.created', 'login.success'],
      dirty: false
    })
  })

  it('逐项去首尾空白、丢弃空项（与后端 eq_ignore_ascii_case + trim 的口径一致）', () => {
    expect(parseSubscribedEvents(' [ " user.created " , "" , "  " , "login.success" ] ')).toEqual({
      values: ['user.created', 'login.success'],
      dirty: false
    })
  })

  it('后端某些形态直传数组时按同一把尺校验', () => {
    expect(parseSubscribedEvents([' a ', 'b'])).toEqual({ values: ['a', 'b'], dirty: false })
  })

  it('非字符串元素不是合法订阅集合：后端按 Vec<String> 反序列化会直接 Err', () => {
    // 后端对 `[1,2]` 的结果是「不派发任何事件」，前端若宽容地转成字符串就会显示成「订阅了 1、2」
    expect(parseSubscribedEvents('[1,2]').dirty).toBe(true)
    expect(parseSubscribedEvents('[{"k":1}]').dirty).toBe(true)
    expect(parseSubscribedEvents('[1,2]').values).toEqual([])
  })

  it('解析成功但不是数组 ⇒ 读不出来（不得当成"空订阅"再写成"订阅全部"）', () => {
    for (const raw of ['{"a":1}', '"user.created"', '123', 'true', 'null_like']) {
      expect(parseSubscribedEvents(raw), `raw=${raw}`).toEqual({ values: [], dirty: true })
    }
  })

  it('非字符串非标量（数字/布尔/对象）一律按读不出来处理，不抛错', () => {
    expect(parseSubscribedEvents(42)).toEqual({ values: [], dirty: true })
    expect(parseSubscribedEvents(true)).toEqual({ values: [], dirty: true })
    expect(parseSubscribedEvents({ a: 1 })).toEqual({ values: [], dirty: true })
  })

  it('空集合是第三档而不是「订阅全部」：后端对 [] 的 .any() 恒 false ⇒ 一条都不派发', () => {
    // `[]`、`[""]`、`["  "]` 在后端都**解析成功**，但没有任何元素能命中事件键。
    // 页面的语义模型里没有「订阅零个事件」这一档，显示成「订阅全部」就是替用户撒谎 ⇒ 向报错倾斜。
    for (const raw of ['[]', '[""]', '["  "]', []]) {
      expect(parseSubscribedEvents(raw), `raw=${JSON.stringify(raw)}`).toEqual({ values: [], dirty: true })
    }
  })

  it('脏事实每次返回独立数组：上一条被就地改写不得污染下一条', () => {
    const first = parseSubscribedEvents('not-json')
    const second = parseSubscribedEvents('also-not-json')
    expect(first.values).not.toBe(second.values)
    // 模拟消费点把它交给下拉框后发生的就地写入
    first.values.push('user.created')
    expect(parseSubscribedEvents('yet-again').values).toEqual([])
    expect(second.values).toEqual([])
  })

  it('合法档同样返回新数组：多次解析的健康值不得共享同一个引用', () => {
    const a = parseSubscribedEvents('["user.created"]')
    const b = parseSubscribedEvents('["user.created"]')
    expect(a.values).toEqual(b.values)
    expect(a.values).not.toBe(b.values)
  })
})

describe('decideSubscribedPayload：决策表逐行判', () => {
  it('不脏 ⇒ 发选中的内容（含空数组 = 用户明说订阅全部，语义与改造前一致）', () => {
    expect(
      decideSubscribedPayload({
        dirty: false,
        selected: ['user.created'],
        confirmedAll: false
      })
    ).toEqual(['user.created'])
    // 对照组：这一条是"不脏时照常发送"的唯一证据。摘掉 `if (!f.dirty)` 那一支，
    // 上面两条都会变成 'keep'，而页面照样能保存 —— 所以必须两条一起判。
    expect(decideSubscribedPayload({ dirty: false, selected: [], confirmedAll: false })).toEqual([])
    expect(decideSubscribedPayload({ dirty: false, selected: [], confirmedAll: true })).toEqual([])
  })

  it('脏 + 选中非空 ⇒ 发选中的内容（这次保存把脏数据修成明确订阅）', () => {
    expect(
      decideSubscribedPayload({
        dirty: true,
        selected: ['login.success'],
        confirmedAll: false
      })
    ).toEqual(['login.success'])
    // 显式勾选只在「没有表达任何新订阅意图」时才起作用，不得盖过用户真实选中项
    expect(
      decideSubscribedPayload({
        dirty: true,
        selected: ['login.success'],
        confirmedAll: true
      })
    ).toEqual(['login.success'])
  })

  it('脏 + 空选 + 未显式确认 ⇒ keep（不发送这一列，后端保持现值）', () => {
    expect(decideSubscribedPayload({ dirty: true, selected: [], confirmedAll: false })).toBe('keep')
  })

  it('脏 + 空选 + 显式确认 ⇒ 发 [] 改为订阅全部（能力保留，由用户发起）', () => {
    expect(decideSubscribedPayload({ dirty: true, selected: [], confirmedAll: true })).toEqual([])
  })

  it('默认档取 keep 而不是 []：两者差别是「一条都不发」与「全部都发」', () => {
    // 这条把「方向」钉住：脏 + 空选时，任何把 keep 换成 [] 的改动都扩大出站面。
    const keep = decideSubscribedPayload({ dirty: true, selected: [], confirmedAll: false })
    expect(keep).not.toEqual([])
  })
})
