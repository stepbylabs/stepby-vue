import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { DictRawOption } from '@/types'

import useDictStore from './dict'

/** 缓存条目是**语言中立**的（label 由消费侧按 locale 现算），故夹具不再携带 label */
const raw = (zh: string, value: string, en = ''): DictRawOption => ({ labelZh: zh, labelEn: en, value })

describe('store/modules/dict', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('getDict returns null for empty or null key', () => {
    const store = useDictStore()
    expect(store.getDict('')).toBeNull()
    expect(store.getDict(null as unknown as string)).toBeNull()
  })

  it('getDict returns null when key not found', () => {
    const store = useDictStore()
    expect(store.getDict('missing')).toBeNull()
  })

  it('setDict stores options and getDict retrieves them', () => {
    const store = useDictStore()
    const options = [raw('男', '0')]
    store.setDict('sex', options)
    expect(store.getDict('sex')).toEqual(options)
  })

  it('setDict replaces existing key instead of stacking duplicates', () => {
    const store = useDictStore()
    store.setDict('sex', [raw('Old', '0')])
    store.setDict('sex', [raw('New', '1')])
    expect(store.dict.filter((d: { key: string; value: DictRawOption[] }) => d.key === 'sex')).toHaveLength(1)
    expect(store.getDict('sex')).toEqual([raw('New', '1')])
  })

  it('setDict ignores empty key', () => {
    const store = useDictStore()
    store.setDict('', [raw('X', 'x')])
    expect(store.dict).toHaveLength(0)
  })

  it('removeDict deletes the matching entry and returns true', () => {
    const store = useDictStore()
    store.setDict('status', [raw('On', '1')])
    expect(store.removeDict('status')).toBe(true)
    expect(store.getDict('status')).toBeNull()
  })

  it('removeDict returns false for unknown key', () => {
    const store = useDictStore()
    expect(store.removeDict('nope')).toBe(false)
  })

  it('cleanDict empties the dictionary', () => {
    const store = useDictStore()
    store.setDict('a', [])
    store.setDict('b', [])
    store.cleanDict()
    expect(store.dict).toHaveLength(0)
  })

  // -------------------------------------------------------------------------
  // b151（N-150-A）：失败与"合法为空"必须是两种事实，且各自只有一条归因记录
  // -------------------------------------------------------------------------

  it('合法空字典写入缓存后不得登记失败（空 ≠ 失败，这是本条分岔的另一半）', () => {
    const store = useDictStore()
    store.setDict('sys_empty_by_design', [])
    expect(store.getDict('sys_empty_by_design')).toEqual([])
    expect(store.failed).toHaveLength(0)
    expect(store.hasFailed).toBe(false)
  })

  it('markFailed 点名字典与状态码，hasFailed 随之为真', () => {
    const store = useDictStore()
    store.markFailed('sys_normal_disable', 503)
    expect(store.failed).toEqual([{ key: 'sys_normal_disable', status: 503 }])
    expect(store.hasFailed).toBe(true)
  })

  it('同一字典重复失败只留最近一次的归因（不得堆成 N 条同名提示）', () => {
    const store = useDictStore()
    store.markFailed('sys_oper_type', 500)
    store.markFailed('sys_oper_type', 503)
    expect(store.failed).toEqual([{ key: 'sys_oper_type', status: 503 }])
  })

  it('不同字典各自留一条：一条提示不得替另一个字典背结论', () => {
    const store = useDictStore()
    store.markFailed('a', 500)
    store.markFailed('b', 0)
    expect(store.failed.map((f) => `${f.key}:${f.status}`)).toEqual(['a:500', 'b:0'])
  })

  it('状态码取不到时保持 0，不得回落成某一类失败（unknown 与 500 是两个结论）', () => {
    const store = useDictStore()
    store.markFailed('sys_post', 0)
    store.markFailed('sys_post', Number.NaN)
    expect(store.failed).toEqual([{ key: 'sys_post', status: 0 }])
  })

  it('取数成功必须撤销归因：恢复后提示条自己消失，不需要谁去手动清', () => {
    const store = useDictStore()
    store.markFailed('sys_job_group', 500)
    store.setDict('sys_job_group', [raw('默认组', 'DEFAULT')])
    expect(store.failed).toHaveLength(0)
    expect(store.hasFailed).toBe(false)
  })

  it('缓存作废同时撤销归因（下次取数会重新落，不留一条描述不了任何消费者的提示）', () => {
    const store = useDictStore()
    store.markFailed('sys_yes_no', 500)
    store.setDict('sys_yes_no', [raw('是', 'Y')])
    store.markFailed('sys_yes_no', 500)
    expect(store.failed).toHaveLength(1)
    expect(store.removeDict('sys_yes_no')).toBe(true)
    expect(store.failed).toHaveLength(0)
  })

  it('cleanDict（登出/换号）必须连失败归因一起清：上一个账号的故障不得跟进新会话', () => {
    const store = useDictStore()
    store.setDict('a', [raw('x', '1')])
    store.markFailed('a', 500)
    store.markFailed('b', 502)
    expect(store.hasFailed).toBe(true)
    store.cleanDict()
    expect(store.dict).toHaveLength(0)
    expect(store.failed).toHaveLength(0)
    expect(store.hasFailed).toBe(false)
  })

  it('markFailed/clearFailed 对空键一律不记账（空 dictType 结构上不可能是任何字典的归因）', () => {
    const store = useDictStore()
    store.markFailed('', 500)
    store.markFailed(undefined as unknown as string, 500)
    expect(store.failed).toHaveLength(0)
    store.markFailed('sys_x', 500)
    store.clearFailed('')
    store.clearFailed(undefined as unknown as string)
    expect(store.failed).toHaveLength(1)
  })
})
