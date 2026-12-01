/**
 * `recyclePolicyText` 的判据（b434）。
 *
 * 失效形态是**静默说假话**：off 档（永久保留）被显示成"系统会自动清理"，
 * 或 on 档（真删）被显示成"永久保留"。两者都不报错，只是让人按错误的前提决策。
 */
import { describe, expect, it } from 'vitest'
import { recyclePolicyAlertType, recyclePolicyText } from './recyclePolicy'

const base = { retentionDays: 30, batchLimit: 200 }

describe('回收站策略文案（b434）', () => {
  it('三档各自映射到不同词条，参数带生效值', () => {
    expect(recyclePolicyText({ ...base, autoPurgeMode: 'on' })).toEqual({
      key: 'recycle.policyOn',
      params: { days: 30, limit: 200 }
    })
    expect(recyclePolicyText({ ...base, autoPurgeMode: 'dry_run' })).toEqual({
      key: 'recycle.policyDryRun',
      params: { days: 30 }
    })
    expect(recyclePolicyText({ ...base, autoPurgeMode: 'off' })).toEqual({
      key: 'recycle.policyOff',
      params: {}
    })
    // 三条 key 两两不同（复用同一个 key 就等于三档说同一句话）
    const keys = ['on', 'dry_run', 'off'].map((m) => recyclePolicyText({ ...base, autoPurgeMode: m })?.key)
    expect(new Set(keys).size).toBe(3)
  })

  it('未知档位与缺失策略都不显示（不猜、不套用 off 文案）', () => {
    // 前端比后端旧：新档位可能正在删数据，说成"永久保留"是主动误导
    expect(recyclePolicyText({ ...base, autoPurgeMode: 'archive' })).toBeNull()
    expect(recyclePolicyText({ ...base, autoPurgeMode: '' })).toBeNull()
    expect(recyclePolicyText(null)).toBeNull()
    expect(recyclePolicyText(undefined)).toBeNull()
  })

  it('只有 on 档用警告色', () => {
    expect(recyclePolicyAlertType({ ...base, autoPurgeMode: 'on' })).toBe('warning')
    expect(recyclePolicyAlertType({ ...base, autoPurgeMode: 'dry_run' })).toBe('info')
    expect(recyclePolicyAlertType({ ...base, autoPurgeMode: 'off' })).toBe('info')
    expect(recyclePolicyAlertType(null)).toBe('info')
  })
})
