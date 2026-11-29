import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * b393 守卫：el-select 的 `:remote-method` 必须绑防抖版搜索（*Debounced）。
 *
 * 立的案：远程搜索下拉此前经 useRemoteOptions.search 直连 remote-method——
 * 用户每敲一个字符就发一个 DB 查询（SQLite 档单写者连接上串行排队）。
 * 修复后组合子同时暴露 search（立即，供 await 时序依赖）与 searchDebounced
 * （防抖 300ms，供连续输入流），5 处既有绑定全部换绑 Debounced。
 *
 * 为什么需要守卫而不仅是文档：未来新页面写 `:remote-method="search"` 是
 * 复制粘贴惯性最强的点——绑定时类型正确、运行时正确（后发先回守卫兜底），
 * 唯一的代价是请求浪费，肉眼不可见。这条守卫把"绑错"从静默浪费变成显式红。
 *
 * 判据形状：所有 `.vue` 里 `:remote-method="X"` 的 X 必须以 `Debounced` 结尾。
 * 采集面是模板属性字面量（el-select 的公开 API），无需解析 SFC 结构。
 */

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function collectVueFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      // 只扫业务视图（views）：组件里的下拉多为受控静态选项，真出现 remote-method
      // 时同样会被 views 外的这条遍历覆盖——这里不设目录豁免，宁多勿漏。
      collectVueFiles(full, out)
    } else if (name.endsWith('.vue')) {
      out.push(full)
    }
  }
  return out
}

describe('b393 守卫：remote-method 必须绑防抖版搜索', () => {
  it('全仓 :remote-method 绑定名必须以 Debounced 结尾', () => {
    const files = collectVueFiles(resolve(HERE, 'views'))
    expect(files.length, '采集面不得为空（views 目录搬走时这里红）').toBeGreaterThan(0)

    const violations: string[] = []
    let hits = 0
    for (const file of files) {
      const src = readFileSync(file, 'utf8')
      const rel = relative(HERE, file).replaceAll('\\\\', '/')
      for (const m of src.matchAll(/:remote-method="(\w+)"/g)) {
        hits += 1
        const target = m[1]
        if (!target.endsWith('Debounced')) {
          violations.push(
            `${rel} → ${target}（应绑 searchXxxDebounced，改绑前先读 useRemoteOptions.ts 的 searchDebounced 文档）`
          )
        }
      }
    }
    expect(hits, '采集面不得为空（全仓 remote-method 消失说明模板结构被改，重审判据）').toBeGreaterThan(0)
    expect(violations, violations.join('\n')).toEqual([])
  })
})
