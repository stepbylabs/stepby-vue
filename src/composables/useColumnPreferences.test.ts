import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// mock settings store：userPrefs.tableColumns 为可控对象，updateUserPrefs 记录调用
// ---------------------------------------------------------------------------
const state = vi.hoisted(() => ({
  prefs: {} as Record<string, unknown>,
  writes: [] as Array<Record<string, unknown>>
}))

vi.mock('@/store/modules/settings', () => ({
  default: () => ({
    get userPrefs() {
      return state.prefs
    },
    updateUserPrefs: (patch: Record<string, unknown>) => state.writes.push(patch)
  })
}))

import { useColumnPreferences } from './useColumnPreferences'

beforeEach(() => {
  state.prefs = {}
  state.writes = []
})

// b355：applyTo/watchColumns 死代码已移除（历史形状缺"至少保留一列"守卫，
// 存档 key 失效时会把整表列隐藏为空）。生产统一走
// `useTableColumns({ getSaved: prefs.saved, save: prefs.save })` 注入式路径，
// 可见列集合的解析/脏 key 交集/保底全显由 useTableColumns 单点完成
//（其守卫由 utils/userPrefs 的用例覆盖）。本文件只保留仍存活的注入面契约。
describe('composables/useColumnPreferences（注入式消费面）', () => {
  it('saved 返回本页已保存的可见列（未保存过为 undefined）', () => {
    const prefs = useColumnPreferences('system:role')
    expect(prefs.saved()).toBeUndefined()
    state.prefs = { tableColumns: { 'system:role': ['name', 'status'] } }
    expect(prefs.saved()).toEqual(['name', 'status'])
  })

  it('save 合并写：本页更新 + 其它页保留', () => {
    state.prefs = { tableColumns: { 'other:page': ['x'] } }
    const prefs = useColumnPreferences('monitor:operlog')
    prefs.save(['operId'])
    const last = state.writes.at(-1) as { tableColumns: Record<string, string[]> }
    expect(last.tableColumns['monitor:operlog']).toEqual(['operId'])
    expect(last.tableColumns['other:page']).toEqual(['x'])
  })

  it('同页连续 save 不丢其它页（多页共享 store 的覆盖写防线）', () => {
    state.prefs = { tableColumns: { 'other:page': ['x'] } }
    const prefs = useColumnPreferences('system:role')
    prefs.save(['a'])
    prefs.save(['a', 'b'])
    const pages = state.writes.map((w) => (w as { tableColumns: Record<string, string[]> }).tableColumns)
    // 每次合并写都必须保留其它页（历史手写版直接整对象覆盖正是立案缺陷）
    expect(pages.every((t) => t['other:page'] !== undefined)).toBe(true)
    expect(pages.at(-1)?.['other:page']).toEqual(['x'])
  })
})
