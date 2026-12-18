/**
 * 新手引导的"只提示一次"形状锁（b436）。
 *
 * ## 为什么需要锁
 * 这条链路上被改坏过两次，方向都是"用测试的方便牺牲产品行为"：
 * - 一开始 `onMounted` 就 `setTimeout(1000)` 无条件弹（这是**对的**，是 onboarding）；
 * - 后来为了 e2e 好过，先把它改成"静候 6 秒无交互才弹"，再改成"完全不自动弹"。
 *
 * 而用户真正的要求是：**只在第一次登录时显示一次**；有新功能/入口挪位置时，
 * 用版本号再提示一次（`TOUR_VERSION` +1）。所以判据不是"弹不弹"，而是这三条：
 * 1. "看没看过"必须落到**每用户**（服务端偏好），不能只放浏览器本地 ——
 *    否则换浏览器/清缓存就重复看，或共用电脑时第二个人永远看不到；
 * 2. 必须与 `TOUR_VERSION` 比对，版本变了才再弹一次；
 * 3. 只要**真的画出来了**就写标记（不是只有点「完成」才写）——
 *    用户看完直接关标签页，下次登录不该再来一遍。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const LAYOUT = resolve(HERE, '../layout/index.vue')
const TOUR = resolve(HERE, '../components/Tour/index.vue')
const HELP = resolve(HERE, '../views/tool/help/index.vue')

describe('新手引导只提示一次（b436）', () => {
  const layout = readFileSync(LAYOUT, 'utf8')
  const tour = readFileSync(TOUR, 'utf8')
  const help = readFileSync(HELP, 'utf8')

  it('"看没看过"取自每用户服务端偏好（不是只有 localStorage）', () => {
    expect(layout).toContain('getMessagePref')
    expect(layout).toContain('updateMessagePref')
    // 落库时必须带版本号字段，否则服务端那份永远是空的
    expect(layout).toMatch(/updateMessagePref\(\{\s*tourSeenVersion/)
  })

  it('与 TOUR_VERSION 比对：版本没变就不再弹', () => {
    expect(layout).toMatch(/const TOUR_VERSION = '/)
    expect(layout).toMatch(/seen === TOUR_VERSION/)
  })

  it('真的画出来就记"已看过"（关标签页/直接离开也算），而不是只在点完成时记', () => {
    // 组件侧：定位成功即上报
    expect(tour).toContain("emit('shown')")
    // 布局侧：shown 落到本地镜像（服务端在用户主动结束时落）
    expect(layout).toMatch(/@shown="markTourSeenLocal"/)
    expect(layout).toContain('function markTourSeenLocal')
  })

  it('一步都画不出来时**不写**"已看过"（否则引导被永久关掉）', () => {
    // Tour 侧：全缺失 → emit unavailable 并收起，绝不能走 finish()
    expect(tour).toMatch(/emit\('unavailable', missing\)/)
    // 布局侧：unavailable 只清 query，不落库
    const at = layout.indexOf('function onTourUnavailable')
    expect(at, 'onTourUnavailable 必须存在').toBeGreaterThan(0)
    const body = layout.slice(at, layout.indexOf('\n}', at))
    expect(body).not.toContain('persistTourSeen')
    expect(body).not.toContain('markTourSeenLocal')
  })

  it('b619 偏好请求返回前组件已卸载 ⇒ 不再排期弹引导（async onMounted 判活）', () => {
    expect(layout).toMatch(/import\s*\{[^}]*useAliveGuard[^}]*\}\s*from\s*['"]@\/composables\/useAliveGuard['"]/)
    expect(layout).toMatch(/const\s+isAlive\s*=\s*useAliveGuard\(\)/)
    const at = layout.indexOf('async function decideAutoTour')
    const body = layout.slice(at, layout.indexOf('\n}', at))
    const awaitIdx = body.indexOf('await resolveTourSeen()')
    const guardIdx = body.indexOf('if (!isAlive()) return')
    expect(awaitIdx, 'decideAutoTour 必须等待偏好请求').toBeGreaterThan(-1)
    expect(guardIdx, 'decideAutoTour 必须有卸载判活').toBeGreaterThan(-1)
    expect(guardIdx > awaitIdx, '判活必须排在 await 之后、排期 setTimeout 之前').toBe(true)
  })

  it('b620 引导本地镜像按账号分区（共用浏览器第二个账号不得继承前一个账号的已看标记）', () => {
    expect(layout).toMatch(
      /import\s*\{\s*accountScopedKey,\s*TOUR_LOCAL_STORAGE_BASE\s*\}\s*from\s*['"]@\/utils\/accountScopedStorage['"]/
    )
    expect(layout).toMatch(
      /const\s+tourStorageKey\s*=\s*computed\(\(\)\s*=>\s*accountScopedKey\(TOUR_LOCAL_STORAGE_BASE,\s*userStore\.id\)\)/
    )
    // 传给 Tour 组件自身的 storageKey 也必须是分区后的键，否则 finish/skip 仍写回全浏览器单键
    expect(layout).toContain(':storage-key="tourStorageKey"')
    expect(layout).not.toContain('storage-key="stepby-layout-tour"')
    expect(layout).toMatch(/cache\.local\.get\(tourStorageKey\.value\)/)
    expect(layout).toMatch(/cache\.local\.set\(tourStorageKey\.value,\s*TOUR_VERSION\)/)
    // 帮助中心"重看引导"：清当前账号的分区键，并清历史无分区旧键
    expect(help).toMatch(/accountScopedKey\(TOUR_LOCAL_STORAGE_BASE,\s*userStore\.id\)/)
    expect(help).toContain('cache.local.remove(TOUR_LOCAL_STORAGE_BASE)')
  })
})
