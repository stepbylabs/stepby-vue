/**
 * 「边操作边录制」采集开关的单元回归锁（b171）。
 *
 * 本模块挂在**全站 axios 拦截器**上——判定错误的影响面是"要么全站请求都带脏头，
 * 要么该录的一个都录不上"。每个用例对着一条真实故障形状：
 *
 * ① 只对写方法补头，GET/HEAD 不补（服务端 decide_capture 也不收，带头徒增噪声）；
 * ② 排除前缀与后端逐字同源——少排一条就会把「开始采集」自己的请求录成第 1 步；
 * ③ 显式设置的头不被覆盖（外部脚本经同一实例指定别条录制的通道）；
 * ④ 未装备时一律不补头（零成本默认，与后端中间件的默认零成本对齐）；
 * ⑤ 四种 fail-loud 失败形状各自触发自动摘除，且业务自身的 404/400 不得误摘；
 * ⑥ sessionStorage 恢复：刷新后开关仍在（徽标随之可见），坏形状一律丢弃。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('element-plus', () => ({
  ElMessage: { warning: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))

import {
  RECORD_INTO_HEADER,
  armCapture,
  disarmCapture,
  captureState,
  isCaptureArmed,
  isCaptureExcludedPath,
  maybeInjectCaptureHeader,
  maybeAutoDisarmCapture,
  resetCaptureForTest,
  resetCaptureForLogout,
  captureStopReasonKey
} from './opRecordingCapture'
import { getItem, setItem } from './webStorage'

const config = (over: { method?: string; url?: string; header?: unknown } = {}) => ({
  method: over.method,
  url: over.url,
  headers: (over.header === undefined ? {} : { [RECORD_INTO_HEADER]: over.header }) as Record<string, unknown>
})

beforeEach(() => {
  resetCaptureForTest()
})

describe('请求侧：开关头注入', () => {
  it('未装备时一律不补头（零成本默认）', () => {
    const cfg = config({ method: 'post', url: '/system/user' })
    maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBeUndefined()
  })

  it('装备后写方法补头，值为字符串化的录制 ID', () => {
    armCapture(42, '巡检流程', 3)
    const cfg = config({ method: 'post', url: '/system/user' })
    maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBe('42')
  })

  it.each(['get', 'head', 'options'])('%s 不补头（服务端不采非写方法）', (method) => {
    armCapture(42, '巡检流程', 0)
    const cfg = config({ method, url: '/system/user' })
    maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBeUndefined()
  })

  it('排除前缀不补头——/tool/recording 在列（否则开始采集自己的请求变成第 1 步）', () => {
    armCapture(42, '巡检流程', 0)
    for (const url of [
      '/tool/recording',
      '/tool/recording/1/steps',
      '/auth/logout',
      '/common/upload',
      '/system/file/list',
      '/ai/chat',
      '/monitor/frontendError'
    ]) {
      const cfg = config({ method: 'post', url })
      maybeInjectCaptureHeader(cfg)
      expect(cfg.headers[RECORD_INTO_HEADER], url).toBeUndefined()
    }
  })

  it('查询串不参与排除判定：/system/user?x=1 照常补头', () => {
    armCapture(42, '巡检流程', 0)
    const cfg = config({ method: 'put', url: '/system/user?notify=1' })
    maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBe('42')
  })

  it('显式设置的头不被覆盖（外部脚本经同一实例指定别条录制的通道）', () => {
    armCapture(42, '巡检流程', 0)
    const cfg = config({ method: 'post', url: '/system/user', header: '7' })
    maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBe('7')
  })
})

describe('排除判定 isCaptureExcludedPath', () => {
  it('与后端 CAPTURE_EXCLUDED_PREFIXES 同源（逐字）', () => {
    // 这条断言同时是两份清单漂移的报警器：后端加前缀而前端漏排时，
    // 请同步更新 opRecordingCapture.ts 的 CAPTURE_EXCLUDED_PREFIXES 并在此补行
    expect(isCaptureExcludedPath('/auth/login')).toBe(true)
    expect(isCaptureExcludedPath('/tool/recording/1/replay')).toBe(true)
    expect(isCaptureExcludedPath('/common/upload')).toBe(true)
    expect(isCaptureExcludedPath('/file/download')).toBe(true)
    expect(isCaptureExcludedPath('/system/file/upload')).toBe(true)
    expect(isCaptureExcludedPath('/monitor/frontendError')).toBe(true)
    expect(isCaptureExcludedPath('/ai/panel')).toBe(true)
    expect(isCaptureExcludedPath('/system/user')).toBe(false)
    expect(isCaptureExcludedPath('/system/profile/pref')).toBe(false)
    expect(isCaptureExcludedPath(undefined)).toBe(true)
  })
})

describe('响应侧：自动摘除', () => {
  it('未装备时任何失败都不动作', () => {
    expect(maybeAutoDisarmCapture(404, '录制不存在')).toBeNull()
    expect(isCaptureArmed()).toBe(false)
  })

  it('404「录制不存在」⇒ 摘除（继续带头只会让业务请求接连失败）', () => {
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(404, '录制不存在')).toBe('deleted')
    expect(isCaptureArmed()).toBe(false)
  })

  it('400「已归档的录制不再接收新步骤」⇒ 摘除', () => {
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(400, '已归档的录制不再接收新步骤')).toBe('archived')
    expect(isCaptureArmed()).toBe(false)
  })

  it('请求体超上限 ⇒ 摘除（用户重试即可成功，不必先懂采集机制）', () => {
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(413, '请求体超过录制采集上限（64 KiB），请关闭 X-Record-Into 后重试')).toBe(
      'oversize'
    )
    expect(isCaptureArmed()).toBe(false)
  })

  it('403 采集权限缺失/跨租户 ⇒ 摘除', () => {
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(403, '缺少操作录制采集权限（tool:recording:record）')).toBe('forbidden')
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(403, '不能把操作录进其它租户的录制')).toBe('forbidden')
  })

  it('英文 locale 下 service 层 404 走 pick 的英文文案 ⇒ 同样摘除（b342）', () => {
    armCapture(42, '巡检流程', 0)
    // `pick("录制不存在","Recording not found")` 在英文请求下返回英文——
    // 只匹配中文会让"录制已被别人删掉"的采集永不摘除（后续每个请求继续失败）。
    expect(maybeAutoDisarmCapture(404, 'Recording not found')).toBe('deleted')
    expect(isCaptureArmed()).toBe(false)
  })

  it('业务自身的 404/400/403 不得误摘（摘了开关等于吃掉用户设置）', () => {
    armCapture(42, '巡检流程', 0)
    expect(maybeAutoDisarmCapture(404, '岗位不存在')).toBeNull()
    expect(maybeAutoDisarmCapture(400, '岗位编码已存在')).toBeNull()
    expect(maybeAutoDisarmCapture(403, '权限拒绝：缺少所需权限 system:user:add')).toBeNull()
    expect(maybeAutoDisarmCapture(400, '已归档的流程定义不可修改')).toBeNull()
    expect(isCaptureArmed()).toBe(true)
  })

  it('摘除后 lastDisarm 留落点（详情抽屉据此刷新步数）', () => {
    armCapture(42, '巡检流程', 5)
    maybeAutoDisarmCapture(404, '录制不存在')
    expect(captureState().lastDisarm).toEqual({
      recordingId: 42,
      reason: 'deleted',
      baseStepCount: 5
    })
  })

  it('手动停录不弹自动摘除话术（原因各归各话）', () => {
    expect(captureStopReasonKey('manual')).toBe('recording.captureStopped')
    expect(captureStopReasonKey('deleted')).toBe('recording.captureStoppedDeleted')
  })
})

describe('状态生存期', () => {
  it('arm 后快照步数与时刻，disarm 清空并留落点', () => {
    const before = Date.now()
    armCapture(9, '备份链', 12)
    expect(captureState().recordingId).toBe(9)
    expect(captureState().recordingName).toBe('备份链')
    expect(captureState().baseStepCount).toBe(12)
    expect(captureState().armedAt).toBeGreaterThanOrEqual(before)
    disarmCapture('manual')
    expect(captureState().recordingId).toBeNull()
    expect(captureState().lastDisarm?.recordingId).toBe(9)
    expect(captureState().lastDisarm?.baseStepCount).toBe(12)
  })

  it('arm 覆盖旧的 lastDisarm 基准不串条（A 的落点不得算进 B 的 delta）', () => {
    armCapture(1, 'A', 3)
    disarmCapture('manual')
    armCapture(2, 'B', 0)
    expect(captureState().recordingId).toBe(2)
    // lastDisarm 仍是 A 的落点，但 B 的 baseStepCount 是 B 自己的快照
    expect(captureState().baseStepCount).toBe(0)
  })

  it('刷新（模块重载）后从 sessionStorage 恢复开关——徽标随之可见，静默停录不成立', async () => {
    armCapture(7, '恢复测', 4)
    // 模拟整页刷新：重置模块注册表后重新加载，状态应从 sessionStorage 回来
    vi.resetModules()
    const mod = await import('./opRecordingCapture')
    expect(mod.captureState().recordingId).toBe(7)
    expect(mod.captureState().recordingName).toBe('恢复测')
    expect(mod.captureState().baseStepCount).toBe(4)
    expect(mod.isCaptureArmed()).toBe(true)
    // 重载实例继续可用：注入头照常工作
    const cfg = config({ method: 'post', url: '/system/user' })
    mod.maybeInjectCaptureHeader(cfg)
    expect(cfg.headers[RECORD_INTO_HEADER]).toBe('7')
  })

  it('sessionStorage 里的坏形状（坏 JSON / 非法 id）一律丢弃，不得当成"在录"', async () => {
    setItem('opRecordingCapture', '{bad json', 'session')
    vi.resetModules()
    const mod = await import('./opRecordingCapture')
    expect(mod.isCaptureArmed()).toBe(false)

    setItem('opRecordingCapture', JSON.stringify({ recordingId: -3, recordingName: 'x' }), 'session')
    vi.resetModules()
    const mod2 = await import('./opRecordingCapture')
    expect(mod2.isCaptureArmed()).toBe(false)

    setItem('opRecordingCapture', JSON.stringify({ recordingId: 3, recordingName: '   ' }), 'session')
    vi.resetModules()
    const mod3 = await import('./opRecordingCapture')
    expect(mod3.isCaptureArmed()).toBe(false)
  })

  it('恢复时逐字段收口：步数必须是非负安全整数，未来 armedAt 不得让已录时长变负', async () => {
    const before = Date.now()
    setItem(
      'opRecordingCapture',
      JSON.stringify({
        recordingId: 8,
        recordingName: '  巡检  ',
        baseStepCount: '3',
        armedAt: before + 24 * 60 * 60 * 1000
      }),
      'session'
    )
    vi.resetModules()
    const mod = await import('./opRecordingCapture')

    expect(mod.isCaptureArmed()).toBe(true)
    expect(mod.captureState().recordingName).toBe('巡检')
    expect(mod.captureState().baseStepCount).toBe(0)
    expect(mod.captureState().armedAt).toBeGreaterThanOrEqual(before)
    expect(mod.captureState().armedAt).toBeLessThanOrEqual(Date.now() + 5000)
  })

  it('停录后 sessionStorage 清空（下次刷新不再恢复）', async () => {
    armCapture(7, '恢复测', 0)
    disarmCapture('manual')
    expect(getItem('opRecordingCapture', 'session')).toBeNull()
    vi.resetModules()
    const mod = await import('./opRecordingCapture')
    expect(mod.isCaptureArmed()).toBe(false)
  })

  // b305：登出重置与 disarm 的语义差异——不留落点（登出不是"停录动作"，
  // 详情抽屉不该为它弹"已停止"提示），键同样删净（下个账号登录不恢复旧账号状态）
  it('resetCaptureForLogout：清空且不写 lastDisarm 落点，键删除不再恢复', async () => {
    armCapture(9, '登出测', 5)
    resetCaptureForLogout()
    expect(captureState().recordingId).toBeNull()
    expect(captureState().recordingName).toBe('')
    expect(captureState().baseStepCount).toBe(0)
    expect(captureState().armedAt).toBe(0)
    expect(captureState().lastDisarm).toBeNull()
    expect(getItem('opRecordingCapture', 'session')).toBeNull()
    // 模拟下个账号刷新登录：sessionStorage 无键 ⇒ 不恢复旧账号"在录"状态
    vi.resetModules()
    const mod2 = await import('./opRecordingCapture')
    expect(mod2.isCaptureArmed()).toBe(false)
  })
})
