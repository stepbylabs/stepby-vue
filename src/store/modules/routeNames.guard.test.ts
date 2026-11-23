/**
 * 静态守卫（b275 AG-1）：`resetRoutes` 保护的具名路由集合必须覆盖真实 router 里
 * `Index`/`Profile` 这两个**嵌套子路由**的 name。
 *
 * ## 立案
 *
 * `permission.ts::resetRoutes` 用 `constantRouteNames` 决定 `router.getRoutes()` 里
 * 哪些具名记录要保留。真实 router/index.ts 中 `extraConstantRoutes` 的 `Index`/`Profile`
 * 名字挂在 children 上（router/index.ts:146/159），顶层路由无 name。原实现只 map 顶层
 * name ⇒ 集合为空 ⇒ 每次 resetRoutes 都把这两个具名记录删掉；若紧随其后的 getRouters
 * 抖动失败（异常上抛、不再重注册），首页/个人中心塌成空 Layout，用户须整页刷新。
 *
 * 旧 `permission.test.ts` 的 mock 把 name 放顶层，使"顶层 name 集合"实现假绿。本守卫
 * **直接用真实 router 定义**，不再经 mock，结构上封死"守卫锁假形状"这类漏网。
 */
import { describe, it, expect } from 'vitest'
import { constantRoutes, extraConstantRoutes } from '@/router'
import { collectRouteNames } from './permission'
import type { AppRouteRecord } from '@/types'

describe('守卫：resetRoutes 的具名保护集覆盖真实嵌套子路由（b275 AG-1）', () => {
  it('真实 router：extraConstantRoutes 的 Index/Profile 挂在 children 上（形状自证）', () => {
    const topLevelNames = extraConstantRoutes.map((r) => (r as { name?: string }).name).filter(Boolean)
    // 顶层本就没有 Index/Profile——若哪天有人把它们挪到顶层，下面递归集仍覆盖，
    // 但这条形状断言会提示"注释描述的结构变了"，避免守卫假设与现实脱节。
    expect(topLevelNames, 'extraConstantRoutes 顶层不应有 Index/Profile（本守卫针对嵌套形状）').not.toContain('Index')
    const nestedNames = extraConstantRoutes.flatMap((r) =>
      (r.children ?? []).map((c) => (c as { name?: string }).name).filter(Boolean)
    )
    expect(nestedNames).toContain('Index')
    expect(nestedNames).toContain('Profile')
  })

  it('递归收集集真实包含 Index 与 Profile（原顶层-only 实现在此必红）', () => {
    const protectedNames = collectRouteNames([...constantRoutes, ...extraConstantRoutes] as AppRouteRecord[])
    expect(protectedNames.has('Index')).toBe(true)
    expect(protectedNames.has('Profile')).toBe(true)
  })

  it('可证伪：把 name 换成深层嵌套仍被收集（递归深度不限一层）', () => {
    const deep = collectRouteNames([
      { path: '/a', children: [{ path: 'b', children: [{ path: 'c', name: 'DeepLeaf' }] }] }
    ] as AppRouteRecord[])
    expect(deep.has('DeepLeaf')).toBe(true)
  })
})
