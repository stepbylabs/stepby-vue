import { describe, it, expect } from 'vitest'

import { filterDeptTree } from './deptTree'
import type { TreeSelect } from '@/types/api/common'

function node(id: number, disabled = false, children: TreeSelect[] = []): TreeSelect {
  return { id, label: `dept-${id}`, disabled, children }
}

describe('utils/deptTree filterDeptTree（部门树裁剪单源）', () => {
  it('递归丢弃 disabled 节点及其子树', () => {
    const tree = [node(1, false, [node(2, true, [node(3)]), node(4)]), node(5, true)]
    const out = filterDeptTree(tree, (n) => n.disabled)
    expect(out.map((n) => n.id)).toEqual([1])
    expect(out[0].children.map((n) => n.id)).toEqual([4])
  })

  it('未丢弃任何节点时返回**入参原数组**（引用相等，不触发下游重渲染）', () => {
    const tree = [node(1, false, [node(2)]), node(3)]
    const out = filterDeptTree(tree, (n) => n.disabled)
    expect(out).toBe(tree)
    expect(out[0]).toBe(tree[0])
  })

  it('结构共享：未受影响的子树复用原引用', () => {
    const untouched = node(10, false, [node(11)])
    const affected = node(20, false, [node(21, true)])
    const tree = [untouched, affected]

    const out = filterDeptTree(tree, (n) => n.disabled)

    expect(out).not.toBe(tree)
    expect(out[0]).toBe(untouched)
    expect(out[1]).not.toBe(affected)
    expect(out[1].id).toBe(20)
    expect(out[1].children).toEqual([])
  })

  it('按 id 排除节点（兼职部门树用法），且不得改写入参', () => {
    const tree = [node(1, false, [node(2), node(3, false, [node(4)])])]
    const snapshot = JSON.stringify(tree)

    const out = filterDeptTree(tree, (n) => n.id === 3)

    expect(out[0].children.map((n) => n.id)).toEqual([2])
    expect(JSON.stringify(tree)).toBe(snapshot)
  })

  it('空树与无 children 的叶子安全', () => {
    expect(filterDeptTree([], () => true)).toEqual([])
    expect(filterDeptTree([node(1)], () => false)).toEqual([node(1)])
  })
})
