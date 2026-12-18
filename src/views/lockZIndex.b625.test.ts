/**
 * b625 静态形状锁：锁屏覆盖层 z-index 必须走 EP 弹层池，不得写死 9999。
 *
 * 立案（实测）：lock.vue 的 `.lock-container` 带 `z-[9999]`（构建后 z-index:9999），
 * 而 Element Plus 弹层池从 2000 起取号——错误密码提示 toast 实测 z=2014，
 * `document.elementFromPoint(toast 中心)` 命中覆盖层 canvas ⇒ 整条提示完全不可见。
 * 修法同 b321/b347/b352：挂载时 `nextZIndex()` 取号并绑定到容器上。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const src = readFileSync(path.join(HERE, 'lock.vue'), 'utf8')
// 只看模板段：注释里提到旧实现 `z-[9999]` 不算违规（判定必须读事实而非全文子串）
const template = src.slice(0, src.indexOf('<script'))

describe('b625：锁屏 z-index 走 EP 弹层池', () => {
  it('不得写死 z-[9999] / 9999，必须从 useZIndex().nextZIndex() 取号', () => {
    expect(template.includes('z-[9999]'), '锁屏容器模板不得再写死 9999（会压住 ElMessage/ElMessageBox）').toBe(false)
    expect(src).toContain("import { useZIndex } from 'element-plus'")
    expect(src).toContain('const { nextZIndex } = useZIndex()')
    expect(src).toContain('lockZ.value = nextZIndex()')
    expect(src, '模板必须把取到的号绑到容器上').toContain(':style="{ zIndex: lockZ }"')
  })

  it('反脆弱：合成违规（把 z-[9999] 加回模板）必须被同一判据抓到', () => {
    const synthetic = template.replace(
      'class="lock-container fixed inset-0',
      'class="lock-container z-[9999] fixed inset-0'
    )
    expect(synthetic).not.toBe(template)
    expect(synthetic.includes('z-[9999]')).toBe(true)
  })
})
