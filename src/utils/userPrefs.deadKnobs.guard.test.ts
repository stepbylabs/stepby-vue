/**
 * 用户偏好「死旋钮」守卫（b503）。
 *
 * `UserPrefs` 是持久化形状，也是最容易被当成"加个开关就算功能"的地方：类型、默认值、
 * 对话框三处都加上了，运行时却没有任何读取点。b354 的 `timezone`、b503 的
 * `defaultPageSize`/`defaultSortOrder` 都是这个形状——界面看起来能设置，实际永远不生效。
 *
 * 本守卫对 `USER_PREFS_KEYS` 的每个键做源码级消费检查：除形状属主、偏好编辑器、
 * i18n 文案与测试外，`src` 的生产代码里必须至少出现一次该键。`followSystemDark`
 * 由 settings store 自己消费，因此 store 不算豁免。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { USER_PREFS_KEYS } from '@/utils/userPrefs'

const SRC_ROOT = resolve(process.cwd(), 'src')

/** 这些位置只声明/编辑偏好，不构成运行时消费 */
const EXEMPT_PATHS = [
  resolve(SRC_ROOT, 'utils/userPrefs.ts'),
  resolve(SRC_ROOT, 'components/UserPrefsDialog'),
  resolve(SRC_ROOT, 'i18n')
]

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walk(full))
      continue
    }
    if (!['.ts', '.vue'].includes(extname(entry.name))) continue
    if (/\.(test|spec)\.ts$/.test(entry.name)) continue
    if (
      EXEMPT_PATHS.some((exempt) => full === exempt || full.startsWith(`${exempt}\\`) || full.startsWith(`${exempt}/`))
    ) {
      continue
    }
    out.push(full)
  }
  return out
}

const productionSources = walk(SRC_ROOT).map((file) => ({ file, text: readFileSync(file, 'utf8') }))

describe('userPrefs 死旋钮守卫', () => {
  it.each(USER_PREFS_KEYS)('%s 必须有真实运行时消费点', (key) => {
    const pattern = new RegExp(`\\b${key}\\b`)
    const hits = productionSources.filter(({ text }) => pattern.test(text)).map(({ file }) => file)

    expect(
      hits.length,
      `${key} 只在类型/默认值/偏好对话框里出现，运行时没有读取点——这是假旋钮，必须接线或清退`
    ).toBeGreaterThan(0)
  })
})
