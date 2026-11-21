/**
 * 静态守卫：字节格式化必须收敛到 `utils/index.ts::formatFileSize` 单一实现（b233 F1）。
 *
 * ## 立的案
 *
 * 同一业务概念（字节 → 可读字符串）曾有 6 份实现：utils 的 formatFileSize +
 * CacheStats/health/observability 的 formatBytes + ip-location 的 formatSize +
 * http-debugger 内联。口径互不相同：小数位 0/1/2 三种、单位表止于 GB 或 TB 不一、
 * 非有限值与负数分别渲染成 "NaN undefined" / "Infinity TB" / "0 B" / "-"。
 * 收敛后任一小数值变化都只改一处；本守卫钉死"不得再有本地定义"，防止漂移回退。
 *
 * ## 判据
 *
 * - L1 全 `src` 下除 `utils/index.ts` 外，不得有 `function formatBytes` /
 *   `function formatSize` / `const formatBytes` 等本地格式化函数定义；
 * - L2 收敛后的 6 个消费点必须存在且 import 了 formatFileSize（采集面自证：
 *   少一个消费点就说明守卫扫错了目录，不能判绿）；
 * - L3 合成双向：注入一份本地定义必须被抓，合法委托形态不得误报。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const UTILS_ENTRY = resolve(SRC, 'utils', 'index.ts')

/** 收集 src 下所有 .vue/.ts 源码（跳过 node_modules/dist/测试文件由调用方决定） */
function collect(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') continue
    const abs = join(dir, ent.name)
    if (ent.isDirectory()) collect(abs, out)
    else if (/\.(vue|ts)$/.test(ent.name) && !/\.(test|spec)\.ts$/.test(ent.name)) out.push(abs)
  }
  return out
}

const LOCAL_DEF_RE = /(?:function|const)\s+(formatBytes|formatSize)\s*[=(]/g
const CONSUMERS = [
  'views/monitor/cache/CacheStats.vue',
  'views/monitor/health/index.vue',
  'views/monitor/observability/index.vue',
  'views/monitor/ip-location/index.vue',
  'views/tool/http-debugger/index.vue',
  'views/system/backup/index.vue'
]

describe('字节格式化单一事实源（b233 F1）', () => {
  it('L1：全 src 无本地 formatBytes/formatSize 定义（仅 utils/index.ts 提供 formatFileSize）', () => {
    const offenders: string[] = []
    for (const file of collect(SRC)) {
      if (file === UTILS_ENTRY) continue
      const text = readFileSync(file, 'utf-8')
      // 只取生产段：注释里提到的历史函数名不算定义
      const script = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
      for (const m of script.matchAll(LOCAL_DEF_RE)) {
        offenders.push(`${file.replace(SRC + '\\', '')}: ${m[0]}`)
      }
    }
    expect(offenders, `仍有本地格式化定义：\n${offenders.join('\n')}`).toEqual([])
  })

  it('L2：采集面自证——6 个消费点全在且都 import 了 formatFileSize', () => {
    for (const rel of CONSUMERS) {
      const abs = resolve(SRC, rel)
      expect(statSync(abs).isFile(), `消费点 ${rel} 不存在（守卫采集面漂移）`).toBe(true)
      const text = readFileSync(abs, 'utf-8')
      expect(text, `${rel} 未 import formatFileSize`).toMatch(
        /import\s*\{\s*formatFileSize\s*\}\s*from\s*['"]@\/utils['"]/
      )
    }
  })

  it('L3 合成双向：本地定义必须被抓，委托形态不得误报', () => {
    const bad = 'function formatBytes(bytes: number): string { return bytes + " B" }'
    const good = 'const label = formatFileSize(bytes)'
    expect(LOCAL_DEF_RE.test(bad)).toBe(true)
    LOCAL_DEF_RE.lastIndex = 0
    expect(LOCAL_DEF_RE.test(good)).toBe(false)
    LOCAL_DEF_RE.lastIndex = 0
  })
})
