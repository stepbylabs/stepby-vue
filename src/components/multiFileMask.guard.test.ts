/**
 * 多文件/多图上传遮罩范式守卫（b237）。
 *
 * 立的案：FileUpload / ImageUpload 默认 `limit=5 / multiple=true`，旧实现在 before-upload
 * 里每文件各压一层 `modal.loading()`（lock:true），收敛只 close 一次 ⇒ 多文件残留遮罩卡死。
 * system/file/index.vue 早有引用计数单遮罩范式（b118），两个组件漏横查。本守卫钉住
 * **两个组件副本**都采用"number 兼作在飞引用计数 + 首个开/归零关"，防止只修一处。
 *
 * 这是静态形状守卫（判范式接线，与 FileUpload/multiFileMask.test.ts 的运行时计数互补）：
 * - before-upload 不得再有裸 `modal.loading(...)` 后跟 `number.value++` 的旧形态；
 * - 必须有 `number.value++ === 0` 条件开店 与 endUploadMask 里的 `number.value === 0` 关店。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const TARGETS = ['FileUpload/index.vue', 'ImageUpload/index.vue']

describe('多文件上传共用单遮罩范式（b237，两个组件副本）', () => {
  for (const rel of TARGETS) {
    it(`${rel}：number 兼作引用计数，首个开/归零关，无裸 loading+number++ 旧形态`, () => {
      const src = readFileSync(resolve(HERE, rel), 'utf8')
      // 开店：条件式 number.value++ === 0（首个）
      expect(src, `${rel} 缺"首个文件才开遮罩"的引用计数判据`).toMatch(/number\.value\+\+\s*===\s*0/)
      // 关店：归零判断（endUploadMask 内；FileUpload 写成 `> 0 return` 早退、ImageUpload 写成 `=== 0`，两种都认）
      expect(src, `${rel} 缺"归零才关遮罩"的判据`).toMatch(/number\.value\s*(?:===\s*0|>\s*0)/)
      // 必须有 endUploadMask 这个统一收尾函数（失败路径都经它，运行时由 multiFileMask.test.ts 钉死）
      expect(src, `${rel} 缺统一的 endUploadMask 收尾`).toMatch(/function endUploadMask\s*\(/)
      // 旧形态必须绝迹：`modal.loading(...)` 紧接 `number.value++`（逐行相邻）
      const lines = src.split('\n')
      const oldShape = lines.some(
        (l, i) => l.includes('modal.loading(') && (lines[i + 1] ?? '').includes('number.value++')
      )
      expect(oldShape, `${rel} 仍有每文件各开一层遮罩的旧形态（lock 残留卡死）`).toBe(false)
    })
  }
})
