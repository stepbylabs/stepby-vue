/**
 * `<dict-tag>` 的空选项面回归锁（b151）。
 *
 * ## 立的案
 *
 * `unmatchArray` 原先第一条就是
 * `if (value … || !Array.isArray(options) || options.length === 0) return []`，
 * 于是**选项为空**（字典没加载出来 / 字典类型合法但零条目）时整格渲染成空白——
 * 与"这一行本来就没有值"逐像素同形（AGENTS ㊷① 那一族在**单元格面**上的复发：
 * 同一族此前已在列表页（b90①）、看板卡片（b109）、全局横幅（b116）各露一次）。
 *
 * 更刺的是它与本批另一处改动相互放大：字典取数失败时 `useDict` 的读数是 `[]`
 * （失败不写缓存，这是 b151 立的规矩），于是**失败在表格里的样子就是空白单元格**，
 * 只有页面顶部那条全局提示说了实话——逐行看的人读到的仍是"没值"。
 *
 * ## 本文件钉什么
 *
 * ① 选项为空 + 行里有值 ⇒ 必须回落显示原值（改造前：空白）；
 * ② `options` 整个缺失（`null`）⇒ 同样回落（"没加载出来"与"没传进来"都不该骗人）；
 * ③ 正常匹配 ⇒ 照旧显示字典标签，**不得**被改成"永远显示原值"（对照组，方向相反）；
 * ④ 显式 `showValue=false` ⇒ 静默（调用方要的就是"不说原值"，这条边界不得被顺手抹掉）；
 * ⑤ 行里本来没值（`''`/`null`/`undefined`）⇒ 仍然什么都不显示
 *    （否则①会把"真的没有值"也渲染成一个字符，把同族缺陷翻转一遍而非消除）。
 *
 * 只测组件自身逻辑，不 mock 任何依赖（它本来也没有依赖）。
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'

import DictTag from './index.vue'

const OPTIONS = [
  { label: '正常', value: '0', elTagType: 'success' },
  { label: '停用', value: '1', elTagType: 'danger' }
]

function render(props: Record<string, unknown>): string {
  const wrapper = mount(DictTag, { props })
  const text = (wrapper.text() || '').replace(/\s+/g, ' ').trim()
  wrapper.unmount()
  return text
}

describe('dict-tag 的"失败/空字典"与"没有值"必须可区分', () => {
  it('① 空选项 + 行里有值：必须回落显示原值，不得渲染成空白格', () => {
    expect(render({ options: [], value: '0' })).toBe('0')
  })

  it('② options 整个缺失（未加载/未传）：同样回落原值', () => {
    expect(render({ options: null, value: '1' })).toBe('1')
    expect(render({ value: '1' })).toBe('1')
  })

  it('③ 正常匹配仍显示字典标签（不得把回落做成"永远显示原值"）', () => {
    expect(render({ options: OPTIONS, value: '0' })).toBe('正常')
    expect(render({ options: OPTIONS, value: '1' })).toBe('停用')
  })

  it('④ 显式 showValue=false 时空选项保持静默（调用方的边界不得被抹掉）', () => {
    expect(render({ options: [], value: '0', showValue: false })).toBe('')
  })

  it('⑤ 行里本来没值 ⇒ 仍然什么都不显示（回落不是"逢空格造一个字符"）', () => {
    expect(render({ options: [], value: '' })).toBe('')
    expect(render({ options: [], value: undefined })).toBe('')
    expect(render({ options: OPTIONS, value: '' })).toBe('')
  })

  it('⑥ 多值串在空选项下逐值回落（分隔符语义与匹配路径一致）', () => {
    expect(render({ options: [], value: '0,1' })).toBe('0 1')
    expect(render({ options: OPTIONS, value: '0,1' })).toBe('正常 停用')
  })
})
