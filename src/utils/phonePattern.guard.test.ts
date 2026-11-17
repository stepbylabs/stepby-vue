/**
 * 静态守卫：表单里的中国大陆手机号正则不得把 `|` 当字符类的"或"（b179）。
 *
 * ## 立的案
 *
 * `UserFormDialog.vue` 与 `system/dept/index.vue` 写成 `/^1[3|4|5|6|7|8|9][0-9]\d{8}$/`。
 * 字符类 `[3|4|…]` 里的 `|` 没有任何"或"语义，就是**字面竖线**——于是 `1|123456789`
 * （11 字符）能通过前端校验，把脏数据放进保存链路。作者意图显然是 `[3-9]`。
 * 本轮已改为 `/^1[3-9]\d{9}$/`，本守卫把形状钉住，防止回退。
 *
 * ## 判据
 *
 * 1. 采集面：两处表单源码必须扫到手机号正则字面量（扫不到 = 采集面坏了，不判"无违规"）；
 * 2. 正则内不得出现字符类里的字面 `|`（`[…|…]` 形态）；
 * 3. 行为：`1|123456789` / `1|012345678` 必须 false，`13800138000` / `19912345678` 必须 true。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SITES = ['src/views/system/user/UserFormDialog.vue', 'src/views/system/dept/index.vue']
const PHONE_RE = /pattern:\s*\/\^1\[([^\]]+)\]/g

describe('表单手机号正则不得放行字面竖线（b179）', () => {
  it('采集面自证：两个表单的手机号正则都能扫到', () => {
    for (const rel of SITES) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
      const hits = [...src.matchAll(PHONE_RE)]
      expect(hits.length, `${rel} 必须扫到手机号正则（采集面坏了就不得判无违规）`).toBeGreaterThan(0)
    }
  })

  it('字符类内不得有字面竖线 |', () => {
    for (const rel of SITES) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
      for (const m of src.matchAll(PHONE_RE)) {
        expect(m[1], `${rel} 的手机号字符类不得含字面 |`).not.toContain('|')
      }
    }
  })

  it('行为：合法号通过，含竖线的伪号被拒', () => {
    for (const rel of SITES) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
      const m = src.match(PHONE_RE)
      expect(m, `${rel} 必须能提取正则`).not.toBeNull()
      // 从源码重建完整正则（严格只取表单里的那一条）
      const full = new RegExp(src.match(/pattern:\s*(\/\^1\[[^\]]+\][^/,]*\/)/)![1].slice(1, -1))
      expect(full.test('13800138000'), `${rel} 合法号应通过`).toBe(true)
      expect(full.test('19912345678'), `${rel} 合法号应通过`).toBe(true)
      expect(full.test('1|123456789'), `${rel} 含竖线伪号应被拒`).toBe(false)
      expect(full.test('1|012345678'), `${rel} 含竖线伪号应被拒`).toBe(false)
    }
  })
})
