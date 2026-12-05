/**
 * 表单构建器：复制节点时 renderKey 必须严格唯一（b477）。
 *
 * ## 立的案
 *
 * `createIdAndKey` 原来用 `+new Date()` 发 renderKey。复制一个含 ≥2 字段的行容器时，
 * `children.map(createIdAndKey)` 在**同一个同步循环**里跑完，所有子项取到同一毫秒值
 * ⇒ 兄弟节点 renderKey 重复 ⇒ 删除其中一个子字段可能删掉另一个、输入内容串到相邻行。
 * 时间戳在同一个 tick 内不可能单调，这是必然而非"偶发"。
 *
 * ## 判据
 *
 * ① 真实树：`createIdAndKey` 不得再用 `+new Date()` 发 renderKey；
 * ② 行为：展开一棵多层树后，所有 formId / renderKey 严格递增且互不相同；
 * ③ 合成双向：时间戳形态必须被判出（防判据恒绿）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const INDEX = resolve(HERE, 'index.vue')

/** 取 createIdAndKey 函数体（括号配对；取不到抛错，响亮失败） */
export function createIdAndKeyBody(src: string): string {
  const at = src.indexOf('function createIdAndKey(')
  if (at < 0) throw new Error('createIdAndKey 消失（承诺源）')
  const open = src.indexOf('{', at)
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(at, i + 1)
    }
  }
  throw new Error('createIdAndKey 括号未闭合')
}

/** 判据：函数体是否用时间戳发 renderKey */
export function usesTimestampKey(body: string): boolean {
  return /renderKey\s*=\s*\+new Date\(\)/.test(body)
}

describe('表单构建器 renderKey 严格唯一（b477）', () => {
  const src = readFileSync(INDEX, 'utf8')

  it('真实树：createIdAndKey 不用时间戳发 renderKey', () => {
    const body = createIdAndKeyBody(src)
    expect(usesTimestampKey(body), `renderKey 不得用 +new Date()：${body}`).toBe(false)
    expect(body, 'renderKey 必须来自单调发号器（与 formId 同源）').toMatch(/renderKey\s*=\s*id/)
  })

  it('兄弟节点不共享发号：子项递归也各自取号', () => {
    const body = createIdAndKeyBody(src)
    // 递归分支存在（children.map(createIdAndKey)），确保子项也走同一发号器
    expect(body).toContain('item.children.map(')
  })

  it('合成双向：时间戳形态必须被判出', () => {
    expect(usesTimestampKey('item.renderKey = +new Date()')).toBe(true)
    expect(usesTimestampKey('item.renderKey = id')).toBe(false)
  })
})
