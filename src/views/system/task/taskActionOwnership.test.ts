/**
 * b653：任务中心操作按钮归属门控回归锁。
 *
 * 后端异步导出下载、导入报告下载、公开分享创建、取消/重试端点统一要求
 * 「任务创建者本人」或「平台超管（非 PAT、`*:*:*`）」；任务列表按租户下发，
 * 同租户其他成员能看到任务行但不满足归属。按钮必须提前按归属隐藏，避免
 * 「可见可点但必然 403」的假入口。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canOperateTask } from './taskActionPermission'

describe('任务中心操作归属门控（b653）', () => {
  it('创建者本人（正整数 operatorId 相等）才可操作；他人/空归属拒绝', () => {
    expect(canOperateTask({ operatorId: 7 }, 7, false)).toBe(true)
    expect(canOperateTask({ operatorId: 7 }, '7', false)).toBe(true)
    expect(canOperateTask({ operatorId: 8 }, 7, false)).toBe(false)
    expect(canOperateTask({ operatorId: null }, 7, false)).toBe(false)
    expect(canOperateTask({ operatorId: undefined }, 7, false)).toBe(false)
    expect(canOperateTask({}, 7, false)).toBe(false)
    expect(canOperateTask({ operatorId: 7 }, null, false)).toBe(false)
    expect(canOperateTask({ operatorId: 7 }, '', false)).toBe(false)
    expect(canOperateTask({ operatorId: 0 }, 0, false)).toBe(false)
  })

  it('平台超管（*:*:*）放行任意创建者任务，且兼容 operatorId 缺失', () => {
    expect(canOperateTask({ operatorId: 8 }, 1, true)).toBe(true)
    expect(canOperateTask({ operatorId: null }, 1, true)).toBe(true)
    expect(canOperateTask({}, 1, true)).toBe(true)
  })

  it('任务页五个归属敏感按钮的 v-if 都接入同一门控（静态接线锁）', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/system/task/index.vue'), 'utf8')
    const markers = [
      'handleDownloadExport(scope.row as SysTask)',
      'handleDownloadImportReport(scope.row as SysTask)',
      'handleOpenShare(scope.row as SysTask)',
      'handleCancelTask(scope.row as SysTask)',
      'handleRetryTask(scope.row as SysTask)'
    ]
    for (const marker of markers) {
      const clickIdx = source.indexOf(`@click="${marker}"`)
      expect(clickIdx, `${marker} 点击绑定缺失`).toBeGreaterThan(0)
      const buttonStart = source.lastIndexOf('<el-button', clickIdx)
      expect(buttonStart, `${marker} 所属按钮起点缺失`).toBeGreaterThan(0)
      const buttonHead = source.slice(buttonStart, clickIdx)
      expect(buttonHead, `${marker} 按钮缺少 canOperateTask 门控`).toContain('canOperateTask(scope.row as SysTask)')
    }
  })
})
