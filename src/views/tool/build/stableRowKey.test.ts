/**
 * 稳定行键的可证伪回归锁（b189）。
 *
 * 真缺陷形状：`:key`/`item-key` 绑定到就地编辑字段（pattern / label），每敲一键 key 变、
 * Vue 重建 DOM 失焦，两个空值行还撞重复 key。本测试锁住"按对象身份发号"的行为不变量：
 * ① 同对象字段变了键不变；② 不同对象字段相同键不同；③ 不往对象写属性（不污染序列化）。
 */
import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stableRowKey } from './stableRowKey'

const HERE = dirname(fileURLToPath(import.meta.url))

describe('stableRowKey：就地编辑字段不得充当行键', () => {
  it('同一对象反复调用恒得同一个键——键不随字段编辑而变（失焦根因）', () => {
    const row = { pattern: '', message: '' }
    const first = stableRowKey(row)
    expect(stableRowKey(row)).toBe(first)
    // 逐字符改写被当成 key 的字段，键必须纹丝不动（旧 :key=item.pattern 每键都变 ⇒ 红）
    for (const p of ['a', 'ab', 'abc']) {
      row.pattern = p
      expect(stableRowKey(row)).toBe(first)
    }
  })

  it('字段值完全相同的两个不同对象拿到不同键——消除 Duplicate keys', () => {
    const a = { label: '', value: '' }
    const b = { label: '', value: '' }
    expect(a).not.toBe(b)
    expect(stableRowKey(a)).not.toBe(stableRowKey(b))
    // 即便 label 后来被改成相同文本，键仍各自独立
    a.label = '同一名称'
    b.label = '同一名称'
    expect(stableRowKey(a)).not.toBe(stableRowKey(b))
  })

  it('不在行对象上写任何属性——不进 JSON.stringify（生成代码/存档零漂移）', () => {
    const row: Record<string, unknown> = { pattern: 'x', message: 'y' }
    const before = JSON.stringify(row)
    const beforeKeys = Object.keys(row)
    stableRowKey(row)
    expect(JSON.stringify(row)).toBe(before)
    expect(Object.keys(row)).toEqual(beforeKeys)
  })

  it('响应式代理下仍稳定：同一行的代理身份不变，编辑字段不改键', () => {
    // RightPanel 的 activeData 是 reactive，模板里的 item/element 都是代理。
    // Vue 对同一原始对象恒返回同一代理（WeakMap 缓存），故按代理发号仍稳定。
    const state = reactive({ regList: [{ pattern: '', message: '' }], options: [{ label: '' }] })
    const rowKey = stableRowKey(state.regList[0])
    state.regList[0].pattern = 'a'
    expect(stableRowKey(state.regList[0])).toBe(rowKey)
    expect(stableRowKey(state.options[0])).not.toBe(rowKey)
  })

  it('的行为与字段内容无关：不同形状的对象都只认引用', () => {
    // regList / options 的元素在类型上恒为对象（BuildNodeRegItem / TreeNodeData），
    // 故这里只喂对象——WeakMap 拒绝原始值是它的契约，不是本工具的缺陷。
    const rows: object[] = [{}, {}, [], { label: '', value: '' }]
    const keys = rows.map(stableRowKey)
    expect(new Set(keys).size).toBe(rows.length)
    rows.forEach((r, i) => expect(stableRowKey(r)).toBe(keys[i]))
  })
})

describe('接线反查：RightPanel 两个就地编辑列表必须用稳定行键', () => {
  const src = readFileSync(resolve(HERE, 'RightPanel.vue'), 'utf8')

  it('正则校验列表的 key 来自 stableRowKey，不再是就地编辑的 pattern', () => {
    const block = src.slice(src.indexOf('activeData.regList'), src.indexOf('activeData.regList') + 400)
    expect(block, 'regList v-for 必须用 :key="stableRowKey(item)"').toContain(':key="stableRowKey(item)"')
    expect(block, '不得再用 :key="item.pattern"（就地编辑字段当键 ⇒ 逐字符失焦）').not.toContain(':key="item.pattern"')
  })

  it('选项列表的 item-key 与 key 都来自 stableRowKey，不再是 label', () => {
    const block = src.slice(
      src.indexOf('<draggable v-bind="optionSortable"'),
      src.indexOf('<draggable v-bind="optionSortable"') + 400
    )
    expect(block, 'draggable 必须 :item-key="stableRowKey"').toContain(':item-key="stableRowKey"')
    expect(block, '选项行必须 :key="stableRowKey(element)"').toContain(':key="stableRowKey(element)"')
    expect(block, '不得再用 item-key="label"').not.toContain('item-key="label"')
  })

  it('变异反证：把键改回字段形态必须被本判据抓住（承诺面不是画出来的）', () => {
    const brokenReg = src.replace(':key="stableRowKey(item)"', ':key="item.pattern"')
    const brokenBlock = brokenReg.slice(
      brokenReg.indexOf('activeData.regList'),
      brokenReg.indexOf('activeData.regList') + 400
    )
    expect(brokenBlock).toContain(':key="item.pattern"') // 变异体确实含坏形状
    expect(src, '真源码不得含坏形状').not.toContain(':key="item.pattern"')
  })
})
