/**
 * 录制链拒绝文案的对账守卫（b342）。
 *
 * ## 立的案
 *
 * `maybeAutoDisarmCapture` 靠**文案子串**区分"录制链的失败"与"业务自己的 404/400/403"：
 * 采集头是全局注入的，只看状态码会把业务失败误判成录制被删（摘掉开关等于吃掉用户设置）。
 *
 * 脆弱点在后端：`service::op_recording` 的 404 走 `pick("录制不存在","Recording not found")`
 * ——**按请求 locale 切换**。前端判据原先只写中文，英文环境下这条永不命中：录制已被
 * 别人删掉，采集却继续带 `X-Record-Into` 头把每个业务请求打成 404。
 *
 * ## 判据
 *
 * 前端 `RECORDING_REJECT_TEXTS` 的**每一个判定子串**都必须仍出现在后端源码里
 * （`src/service/op_recording.rs` 或 `src/middleware/op_recording.rs`）。
 * 后端改文案而前端没同步 ⇒ 本守卫红（文案漂移 = 采集静默失效，不能靠人工记性兜）。
 *
 * 双向：采集面自证（两个后端文件都存在且够长）+ 至少一个变体是英文（证明 locale 语义
 * 被真实覆盖，而不是只把中文抄了两遍）。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RECORDING_REJECT_TEXTS } from './opRecordingCapture'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const AXUM = path.resolve(HERE, '../../../stepby-axum')
const SOURCES = ['src/service/op_recording.rs', 'src/middleware/op_recording.rs']

describe('录制链拒绝文案与后端对账（b342）', () => {
  it('后端两个拒绝面都存在且可读（采集面自证）', () => {
    for (const rel of SOURCES) {
      const p = path.join(AXUM, rel)
      expect(fs.existsSync(p), `缺文件：${rel}（跨仓布局变了要同步改本守卫）`).toBe(true)
      expect(fs.readFileSync(p, 'utf8').length, `${rel} 内容异常（空？）`).toBeGreaterThan(500)
    }
  })

  it('前端每个判定子串都必须仍能在后端源码里找到', () => {
    const all = SOURCES.map((rel) => fs.readFileSync(path.join(AXUM, rel), 'utf8')).join('\n')
    const missing = RECORDING_REJECT_TEXTS.filter((t) => !all.includes(t))
    expect(
      missing,
      `后端文案已改，前端判定子串失效（采集会静默不摘除）：\n${missing.join('\n')}\n` +
        '请同步 opRecordingCapture.ts 的 RECORDING_*_TEXTS 与后端 pick/硬编码文案'
    ).toEqual([])
  })

  it('404 判据必须同时覆盖中英两版（pick 按 locale 切换）', () => {
    expect(RECORDING_REJECT_TEXTS).toContain('录制不存在')
    expect(RECORDING_REJECT_TEXTS).toContain('Recording not found')
  })
})
