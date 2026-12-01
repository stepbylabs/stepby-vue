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
 * ## b431 采集面修订（不是放宽，是**跟着实现走**）
 *
 * b430 把 `UserFormDialog.vue` 的手机号规则换成了**按地区校验**
 * （`isValidPhoneByRegion`，与个人中心、后端 `validate_phone_by_region` 同口径），
 * 那条 `pattern: /^1[3-9]\d{9}$/` 已经不存在了。旧判据把该文件钉在"必须有 pattern"
 * 上，等于要求实现回退到写死 CN 正则——这是**判据与实现互相矛盾**（红的是判据，不是代码）。
 *
 * 现在的分工：
 * - `system/dept/index.vue`（部门负责人电话，纯国内语义）：继续守"字符类内不得有字面 `|`"；
 * - `UserFormDialog.vue`（账号手机号）：改用**更强的**判据——必须走共享的地区校验器，
 *   且**不得**再自己写一条手机号 `pattern:`（写死 CN 正则正是 b430 修掉的缺陷形态）。
 *
 * ## 判据
 *
 * 1. 采集面：`dept/index.vue` 必须扫到手机号正则字面量（扫不到 = 采集面坏了，不判"无违规"）；
 * 2. 正则内不得出现字符类里的字面 `|`（`[…|…]` 形态）；
 * 3. 行为：`1|123456789` / `1|012345678` 必须 false，`13800138000` / `19912345678` 必须 true；
 * 4. `UserFormDialog.vue` 必须调用 `isValidPhoneByRegion` 且不含手机号 `pattern:`（b430 后的新契约）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
/** 仍用写死正则的站点（纯国内语义：部门负责人联系电话） */
const REGEX_SITES = ['src/views/system/dept/index.vue']
/** 改用共享地区校验器的站点（账号手机号） */
const REGION_SITE = 'src/views/system/user/UserFormDialog.vue'
const PHONE_RE = /pattern:\s*\/\^1\[([^\]]+)\]/g

describe('表单手机号正则不得放行字面竖线（b179）', () => {
  it('采集面自证：仍在用正则的表单必须扫到手机号正则', () => {
    for (const rel of REGEX_SITES) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
      const hits = [...src.matchAll(PHONE_RE)]
      expect(hits.length, `${rel} 必须扫到手机号正则（采集面坏了就不得判无违规）`).toBeGreaterThan(0)
    }
  })

  it('字符类内不得有字面竖线 |', () => {
    for (const rel of REGEX_SITES) {
      const src = readFileSync(resolve(VUE_ROOT, rel), 'utf8')
      for (const m of src.matchAll(PHONE_RE)) {
        expect(m[1], `${rel} 的手机号字符类不得含字面 |`).not.toContain('|')
      }
    }
  })

  it('行为：合法号通过，含竖线的伪号被拒', () => {
    for (const rel of REGEX_SITES) {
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

  it('账号手机号表单必须走共享地区校验器，不得再写死 CN 正则（b430 契约）', () => {
    const src = readFileSync(resolve(VUE_ROOT, REGION_SITE), 'utf8')
    expect(
      src.includes('isValidPhoneByRegion('),
      `${REGION_SITE} 必须调用 isValidPhoneByRegion（按所选地区校验，与后端同口径）`
    ).toBe(true)
    expect(
      [...src.matchAll(PHONE_RE)].length,
      `${REGION_SITE} 不得再有写死的手机号 pattern（b430 已改为按地区校验）`
    ).toBe(0)
  })
})
