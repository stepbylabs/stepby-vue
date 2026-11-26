/**
 * b347：`layout/components` 取数代次守卫形状锁。
 *
 * ## 立案
 *
 * `latestRequest.guard.test.ts` 的采集面是 `views/`（列表页规则 A/B 不适用于 layout），
 * `src/layout/components` 因此是守卫面盲区：HeaderNotice 的详情抽屉 `fetchDetail`
 * 裸写 `getNotice(id).then(res => (detail.value = ...))` 存活到 b347 才被修——
 * 慢网下点公告 A 再点公告 B，B 先渲染、A 的响应后到覆盖 `detail.value`，
 * 抽屉标题/正文显示的是 A 而用户以为在读 B。修一处必须立一把锁堵住"下一处"。
 *
 * ## 判据
 *
 * `layout/components` 下凡 **import 自 `@/api/`** 且脚本内有异步取数形状
 * （`.then(` / `await get|list|query|fetch[A-Z]`）的 `.vue`，必须出现
 * `createLatestGuard(`（三段判票的单一原语，b119）。非取数的 promise
 * （登出/router.push/Notification.requestPermission/store 返回值，Navbar 与
 * TagsView 的既有形状）不进判据——它们没有"旧响应覆盖新数据"的竞态面。
 *
 * 三条腿：真实树 0 违规 + 必扫文件点名（采集面走偏 ≠ 没缺口）+ 合成双向夹具
 * （坏形状必须红、合规形状与 TagsView 同形的非取数 promise 不误报）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { muteComments } from '@/utils/e2eSuiteScanKit'

const HERE = resolve(dirname(fileURLToPath(import.meta.url)))
const LAYOUT_COMPONENTS = HERE

/** API 取数 import（判据只认 @/api 前缀——本地 store/composable 不构成响应乱序面） */
const API_IMPORT_RE = /from\s+['"]@\/api\//
/** 异步取数形状：.then 链 或 await + 取数动词开头的小驼峰调用 */
const ASYNC_FETCH_RE = /\.then\(|\bawait\s+(?:get|list|query|fetch)[A-Z]\w*\s*\(/
/** 竞态唯一原语（b119）：出现任一即视为已接守卫 */
const GUARD_RE = /createLatestGuard\(/

function walkVue(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name)
    if (e.isDirectory()) walkVue(abs, out)
    else if (e.name.endsWith('.vue')) out.push(abs)
  }
  return out
}

describe('layout/components 取数代次守卫形状锁（b347）', () => {
  /** 采集面体量下限：当前 20 个 .vue；低于下限 = 目录被挪走/判据走偏 */
  const files = walkVue(LAYOUT_COMPONENTS)

  it('采集面体量：layout/components 下 .vue 数量不低于 20', () => {
    expect(files.length, `只扫到 ${files.length} 个 .vue ⇒ walk 或目录坏了`).toBeGreaterThanOrEqual(20)
  })

  it('b347 修复的 HeaderNotice/DetailView 必须在采集面且已接守卫', () => {
    const hit = files.find((f) => f.replace(/\\/g, '/').endsWith('HeaderNotice/DetailView.vue'))
    expect(hit, 'HeaderNotice/DetailView.vue 不在采集面 ⇒ 采集走偏').toBeTruthy()
    expect(GUARD_RE.test(readFileSync(hit as string, 'utf8')), '详情抽屉未接 createLatestGuard').toBe(true)
  })

  it('import @/api 且异步取数的组件必须接 createLatestGuard（真实树 0 违规）', () => {
    const offenders: string[] = []
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      const script = muteComments(text)
      if (API_IMPORT_RE.test(script) && ASYNC_FETCH_RE.test(script) && !GUARD_RE.test(script)) {
        offenders.push(relative(LAYOUT_COMPONENTS, f))
      }
    }
    expect(offenders, `缺代次守卫的取数组件：\n${offenders.join('\n')}`).toEqual([])
  })

  it('合成双向：坏形状必须命中，TagsView 同形的非取数 promise 不误报', () => {
    const bad = [
      '<script setup lang="ts">',
      "import { getNotice } from '@/api/system/notice'",
      'getNotice(1).then((res) => { detail.value = res.data })',
      '</script>'
    ].join('\n')
    const goodGuarded = bad.replace('getNotice(1).then', 'const g = createLatestGuard()\ngetNotice(1).then')
    const unrelated = [
      '<script setup lang="ts">',
      "import { userStore } from '@/store/modules/user'",
      "userStore.logOut().then(() => router.push('/login'))",
      '</script>'
    ].join('\n')

    const judge = (text: string): boolean => {
      const script = muteComments(text)
      return API_IMPORT_RE.test(script) && ASYNC_FETCH_RE.test(script) && !GUARD_RE.test(script)
    }
    expect(judge(bad), '坏形状必须被判据命中').toBe(true)
    expect(judge(goodGuarded), '已接守卫的合规形状不得误报').toBe(false)
    expect(judge(unrelated), '非 @/api 的 promise 不得误报').toBe(false)
  })
})
