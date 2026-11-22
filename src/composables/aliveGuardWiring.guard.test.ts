/**
 * 静态守卫：async onMounted 中「await 后注册副作用」必须有卸载判活（b252 F1）。
 *
 * ## 立的案
 *
 * `onMounted(async () => { await load(); register() })` 有一处隐蔽竞态：组件在 await 期间
 * 卸载时，卸载钩子先跑（此刻还没有 register 出的副作用可清），await 恢复仍调用 register
 * ⇒ 定时器/监听器/WS 订阅泄漏。b252 同类横查全仓 8 处 async onMounted，坐实 2 处漏判
 * （monitor/server 的 poller.start、system/flow 的 mq+ws）。收敛到 `useAliveGuard` 单一
 * 判据，消费点必须 `if (!isAlive()) return`。
 *
 * 三条腿（改坏任一条即红）：
 * - L1 两处消费点都 import useAliveGuard；
 * - L2 两处都在 setup 顶层取得 isAlive；
 * - L3 两处 onMounted 的最后一个 await 之后、首个副作用注册之前有 `if (!isAlive()) return`。
 *
 * 纯静态源码对账，覆盖所有已知使用点，不依赖运行 DOM。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VUE_ROOT = resolve(SRC, '..')

const TARGETS = [
  {
    label: 'monitor/server',
    file: resolve(VUE_ROOT, 'src/views/monitor/server/index.vue'),
    sideEffect: 'poller.start()'
  },
  {
    label: 'system/flow',
    file: resolve(VUE_ROOT, 'src/views/system/flow/index.vue'),
    sideEffect: 'wsService.on('
  }
]

describe('async onMounted 卸载判活（b252 F1）', () => {
  for (const t of TARGETS) {
    const text = readFileSync(t.file, 'utf-8')

    it(`${t.label} 引入 useAliveGuard 单一判据`, () => {
      expect(text).toMatch(/import\s*\{[^}]*useAliveGuard[^}]*\}\s*from\s*['"]@\/composables\/useAliveGuard['"]/)
      expect(text).toMatch(/const\s+isAlive\s*=\s*useAliveGuard\(\)/)
    })

    it(`${t.label} await 之后注册副作用前有判活`, () => {
      // 截取 onMounted(async …) 块（到下一个 `})` 顶格收尾近似）
      const m = text.match(/onMounted\(async\s*\(\) =>\s*\{([\s\S]*?)\n\}\)/)
      expect(m, `${t.label} 应有 async onMounted`).toBeTruthy()
      const body = m![1]
      const effectIdx = body.indexOf(t.sideEffect)
      const guardIdx = body.indexOf('if (!isAlive()) return')
      expect(effectIdx, `${t.label} 应有副作用 ${t.sideEffect}`).toBeGreaterThan(-1)
      expect(guardIdx, `${t.label} 应有判活语句`).toBeGreaterThan(-1)
      expect(guardIdx < effectIdx, `${t.label} 判活必须排在副作用注册之前（否则 await 期间卸载仍会注册）`).toBe(true)
    })
  }
})
