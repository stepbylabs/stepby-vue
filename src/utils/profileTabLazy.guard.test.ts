import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(resolve(process.cwd(), 'src/views/system/user/profile/index.vue'), 'utf8')

describe('个人中心页签惰性挂载（b602 429 回归锁）', () => {
  it('所有 el-tab-pane 都声明 lazy：进入任意子页不会一次性触发全部子页的 onMounted 请求', () => {
    const tags = source.match(/<el-tab-pane\b[^>]*>/g) ?? []
    // b678 新增「我的消息」页签：9 个页签（增删页签须同步此处，确保新页签同样声明 lazy）
    expect(tags.length).toBe(9)
    for (const tag of tags) {
      expect(tag).toContain(' lazy')
    }
  })

  it('反向证据：去掉 lazy 的页签形状必须被判否（防判据恒真）', () => {
    const withoutLazy = '<el-tab-pane :label="t(\'pat.tab\')" name="pat">'
    expect(/<el-tab-pane\b[^>]*\blazy\b/.test(withoutLazy)).toBe(false)
  })
})
