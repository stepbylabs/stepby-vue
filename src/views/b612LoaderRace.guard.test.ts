/**
 * b612 静态守卫：支路加载器单飞/判票、合规报告弹窗语义拆分、锁屏登出闸与录制命令弹窗并行加载。
 *
 * 行为回归分别由 alertOptions / operlog archiveRace / userDeptTree / lockLogout / recordingCommandManager
 * 测试兜底；本文件只钉关键不可回退形态。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (rel: string) => readFileSync(join(root, rel), 'utf-8')
const bodyOf = (src: string, startNeedle: string): string => {
  const start = src.indexOf(startNeedle)
  expect(start, `未找到函数起点：${startNeedle}`).toBeGreaterThanOrEqual(0)
  let depth = 0
  let started = false
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') {
      depth++
      started = true
    } else if (src[i] === '}') {
      depth--
      if (started && depth === 0) return src.slice(start, i + 1)
    }
  }
  throw new Error(`函数体未闭合：${startNeedle}`)
}

describe('b612 守卫：展示渠道映射与部门树支路加载器', () => {
  it('alert loadDisplayChannels：同步单飞 + 票据全出口判活 + 重试按钮 loading', () => {
    const src = read('src/views/monitor/alert/index.vue')
    const body = bodyOf(src, 'async function loadDisplayChannels()')
    expect(body).toMatch(/if \(displayChannelsLoading\.value\) return/)
    expect(body).toContain('const ticket = displayChannelsGuard.begin()')
    expect((body.match(/displayChannelsGuard\.isCurrent\(ticket\)/g) || []).length).toBeGreaterThanOrEqual(3)
    expect(src).toContain(':loading="displayChannelsLoading"')
    expect(src).toContain('const displayChannelsGuard = createLatestGuard()')
  })

  it('system/user getDeptTree/refreshDeptTree：同步单飞 + 票据判活 + TreePanel loading 接线', () => {
    const src = read('src/views/system/user/index.vue')
    const getTree = bodyOf(src, 'function getDeptTree()')
    expect(getTree).toMatch(/if \(deptTreeLoading\.value\) return/)
    expect(getTree).toContain('const ticket = deptTreeGuard.begin()')
    expect((getTree.match(/deptTreeGuard\.isCurrent\(ticket\)/g) || []).length).toBeGreaterThanOrEqual(3)
    const refresh = bodyOf(src, 'function refreshDeptTree()')
    expect(refresh).toMatch(/if \(deptTreeLoading\.value\) return/)
    expect(src).toContain(':loading="deptTreeLoading"')
    expect(src).toContain('const deptTreeLoading = ref(false)')
  })

  it('TreePanel：loading 为可选默认 false，刷新按钮与树区域接入', () => {
    const src = read('src/components/TreePanel/index.vue')
    expect(src).toMatch(/loading:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/)
    expect(src).toContain('v-loading="loading"')
    expect(src).toMatch(/:loading="loading"[\s\S]{0,80}@click="handleRefresh"/)
  })
})

describe('b612 守卫：审计合规报告弹窗打开/刷新语义分离', () => {
  const src = read('src/views/monitor/operlog/index.vue')

  it('loadComplianceReport：同步单飞 + 票据判活，不再无条件设置 complianceVisible', () => {
    const body = bodyOf(src, 'function loadComplianceReport()')
    expect(body).toMatch(/if \(complianceLoading\.value\) return/)
    expect(body).toContain('const ticket = complianceGuard.begin()')
    expect((body.match(/complianceGuard\.isCurrent\(ticket\)/g) || []).length).toBeGreaterThanOrEqual(3)
    expect(body).toContain('if (complianceOpenPending.value)')
  })

  it('打开与刷新分为两个入口，弹窗内刷新只调 refreshComplianceReport', () => {
    expect(src).toContain('function handleComplianceReport()')
    expect(src).toContain('function refreshComplianceReport()')
    expect(src).toContain('@click="refreshComplianceReport"')
    expect(src).not.toContain('@click="loadComplianceReport"')
    const refresh = bodyOf(src, 'function refreshComplianceReport()')
    expect(refresh).toContain('complianceOpenPending.value = false')
  })
})

describe('b612 守卫：锁屏退出与录制命令弹窗加载', () => {
  it('lock goLogin：同步在途闸、与解锁互斥、按钮 loading', () => {
    const src = read('src/views/lock.vue')
    expect(src).toContain('const loggingOut = ref<boolean>(false)')
    const body = bodyOf(src, 'const goLogin = async () =>')
    expect(body.indexOf('if (loggingOut.value || loading.value) return')).toBeGreaterThanOrEqual(0)
    expect(body.indexOf('loggingOut.value = true')).toBeGreaterThan(body.indexOf('if (loggingOut.value'))
    const unlock = bodyOf(src, 'const handleUnlock = async () =>')
    expect(unlock).toContain('if (loading.value || loggingOut.value || retryLocked.value) return')
    expect(unlock.indexOf('loading.value = true')).toBeGreaterThan(unlock.indexOf('if (loading.value'))
    expect(src).toMatch(/:disabled="loading \|\| loggingOut \|\| retryLocked"/)
    expect(src).toMatch(/:loading="loggingOut"[\s\S]{0,80}@click="goLogin"/)
    expect(src).toContain(':disabled="loading"')
  })

  it('RecordingCommandManager onOpen：同步单飞 + 票据判活 + allSettled 收口拒绝', () => {
    const src = read('src/components/RecordingCommandManager/index.vue')
    const body = bodyOf(src, 'async function onOpen()')
    expect(body).toMatch(/if \(recordingsLoading\.value\) return/)
    expect(body).toContain('const ticket = recordingsGuard.begin()')
    expect(body).toContain('Promise.allSettled')
    expect(body).toContain('recordingsGuard.isCurrent(ticket)')
    expect(src).toContain(':loading="recordingsLoading"')
  })
})
