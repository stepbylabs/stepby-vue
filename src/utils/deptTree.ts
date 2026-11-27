/**
 * 部门树裁剪（**单一实现**）。
 *
 * 为什么要收成一处：页面的「启用部门下拉」与用户表单的「兼职部门树」原本各写一份递归，
 * 两份都是"就地改写入参"（`node.children = ...`），于是调用方被迫先
 * `JSON.parse(JSON.stringify(整棵树))` 深拷贝——3000+ 部门的租户里，每打开一次弹窗、
 * 每切换一次主部门都深拷贝一次整树（b339 在表单侧量到几十毫秒卡顿与 GC 抖动）。
 * 两个副本各自被修过一次，谁改了语义另一边不会红——这正是"同一判据两个副本"的形态。
 *
 * 现在的契约（三条都由 `deptTree.test.ts` 钉住）：
 *   1. **纯函数**：绝不改写入参；调用方不再需要深拷贝。
 *   2. **结构共享**：只复制被剪掉的路径上的节点，未受影响的子树直接复用原引用
 *      （`el-tree-select` 据此能跳过整棵子树的 diff）。
 *   3. **零变化零分配**：没有任何节点被丢弃时返回**入参原数组**（引用相等），
 *      避免每次 `getDeptTree()` 都让下游当成"新数据"重渲染。
 *
 * @param nodes 部门树（后端 `/system/user/deptTree` 的形态）
 * @param drop  返回 `true` 表示丢弃该节点（其整棵子树随之丢弃）
 */
import type { TreeSelect } from '@/types/api/common'

export function filterDeptTree(nodes: TreeSelect[], drop: (node: TreeSelect) => boolean): TreeSelect[] {
  let changed = false
  const kept: TreeSelect[] = []
  for (const node of nodes) {
    if (drop(node)) {
      changed = true
      continue
    }
    if (!node.children || node.children.length === 0) {
      kept.push(node)
      continue
    }
    const children = filterDeptTree(node.children, drop)
    if (children === node.children) {
      kept.push(node)
    } else {
      changed = true
      kept.push({ ...node, children })
    }
  }
  return changed ? kept : nodes
}
