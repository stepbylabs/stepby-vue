/**
 * 硬编码 Tailwind 灰色文字守卫（b339）。
 *
 * 立的案：`text-gray-500`(#6b7280) 是固定色，不随主题变。暗色卡片底（#1d1e1f）下
 * 对比度约 3.5:1，且这些文字多为 12px 小字，低于 WCAG AA 4.5:1——提示文字在暗色下
 * 几乎看不清。本仓已有语义令牌（`text-text-secondary` / `text-text-placeholder`，
 * 映射 `--el-text-color-*`，暗色自动变亮），实测 `text-text-secondary` 已在 140 处使用。
 *
 * 判据：src 下所有 .vue 的模板/样式中出现 `text-gray-<数字>` 即违规；`bg-gray-*` 不在
 * 本判据面（描边/骨架屏底色不承担文字对比度，且部分场景需要固定浅灰）。
 * 采集面由事实派生；合成夹具双向自证。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')
const PATTERN = /\btext-gray-\d{2,3}\b/g

function collect(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) collect(full, out)
    else if (ent.name.endsWith('.vue')) out.push(full)
  }
  return out
}

export function findHardcodedGray(code: string): string[] {
  const hits: string[] = []
  for (const m of code.matchAll(PATTERN)) {
    // 行号：匹配位置之前的换行数
    const line = code.slice(0, m.index).split('\n').length
    hits.push(`${line}: ${m[0]}`)
  }
  return hits
}

describe('硬编码灰色文字守卫（b339）', () => {
  it('src 下 .vue 不得使用 text-gray-*（暗色对比度不足）', () => {
    const files = collect(SRC)
    expect(files.length).toBeGreaterThan(150)
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/')
      for (const hit of findHardcodedGray(fs.readFileSync(f, 'utf8'))) {
        bad.push(`${rel}:${hit}`)
      }
    }
    expect(bad, `改用 text-text-secondary / text-text-placeholder：\n${bad.join('\n')}`).toEqual([])
  })

  it('判据双向自证', () => {
    expect(findHardcodedGray('<span class="text-xs text-gray-500">x</span>')).toHaveLength(1)
    expect(findHardcodedGray('<span class="text-text-secondary">x</span>')).toHaveLength(0)
    // bg-gray-* 不在判据面
    expect(findHardcodedGray('<div class="bg-gray-100" />')).toHaveLength(0)
  })
})
