/**
 * b615：录制快捷命令层守卫。
 *
 * - 全局右键菜单挂载预加载失败必须有 catch 收口，不得逸出未处理拒绝；
 * - 管理弹窗保存/删除在写前捕获会话代次，迟到响应不得写进新会话并弹成功提示；
 * - store 的本地写入口与 load 响应必须使用 localVersion 写读协调。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf8')

describe('b615 recording command guards', () => {
  it('RecordingCommandMenu onMounted 预加载 load 带 catch 收口', () => {
    const src = read('src/components/RecordingCommandMenu/index.vue')
    expect(src).toMatch(/void\s+store\.load\(\)\.catch\(\(\)\s*=>\s*\{\}\)/)
  })

  it('RecordingCommandManager 保存/删除捕获写前会话代次', () => {
    const src = read('src/components/RecordingCommandManager/index.vue')
    expect(src).toMatch(
      /const epochAtStart = store\.sessionEpoch[\s\S]*?await (?:updateRecordingCommand|addRecordingCommand)/
    )
    expect(src).toMatch(/if \(epochAtStart !== store\.sessionEpoch\) return/)
    expect(src).toMatch(/store\.upsertLocal\(res\.data, epochAtStart\)/)
    expect(src).toMatch(
      /await delRecordingCommand[\s\S]*?if \(epochAtStart !== store\.sessionEpoch\) return[\s\S]*?store\.removeLocal\(row\.commandId, epochAtStart\)/
    )
  })

  it('recordingCommand store 使用 localVersion 丢弃旧 load 快照并补拉', () => {
    const src = read('src/store/modules/recordingCommand.ts')
    expect(src).toMatch(/versionAtStart = this\.localVersion/)
    expect(src).toMatch(/if \(versionAtStart !== this\.localVersion\)[\s\S]*?this\.reloadQueued = true[\s\S]*?continue/)
    expect(src).toMatch(/upsertLocal\([^)]*expectedEpoch\?: number[\s\S]*?this\.localVersion \+= 1/)
    expect(src).toMatch(/removeLocal\([^)]*expectedEpoch\?: number[\s\S]*?this\.localVersion \+= 1/)
  })
})
