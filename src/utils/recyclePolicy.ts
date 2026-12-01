/**
 * 回收站自动清理策略 → 提示条文案（b434）。
 *
 * 抽成纯函数是为了让"三档语义"有判据：这段逻辑写在组件里就只能靠人眼复核，
 * 而它的失效形态是**静默说假话**——把 `off`（数据永久保留）显示成"系统会自动清理"，
 * 使用者于是不手动清理，数据一直堆着；反过来把 `on` 显示成"永久保留"，
 * 使用者以为还在，其实半夜已被删掉。两种都比"不显示"更坏。
 *
 * 约定：
 * - `policy` 为 `null`（后端老版本 / 请求失败）⇒ 返回 `null` = **不显示**，不猜；
 * - 未知档位（前端比后端旧）⇒ 同样返回 `null`：宁可不说，也不套用 `off` 的文案
 *   （新档位可能已经在删数据，说成"永久保留"是主动误导）。
 */
export interface RecyclePolicyLike {
  autoPurgeMode: string
  retentionDays: number
  batchLimit: number
}

export type RecyclePolicyText =
  | { key: 'recycle.policyOn'; params: { days: number; limit: number } }
  | { key: 'recycle.policyDryRun'; params: { days: number } }
  | { key: 'recycle.policyOff'; params: Record<string, never> }

export function recyclePolicyText(policy: RecyclePolicyLike | null | undefined): RecyclePolicyText | null {
  if (!policy) return null
  switch (policy.autoPurgeMode) {
    case 'on':
      return {
        key: 'recycle.policyOn',
        params: { days: policy.retentionDays, limit: policy.batchLimit }
      }
    case 'dry_run':
      return { key: 'recycle.policyDryRun', params: { days: policy.retentionDays } }
    case 'off':
      return { key: 'recycle.policyOff', params: {} }
    default:
      return null
  }
}

/** 提示条的视觉档位：`on` 是警告色（会删数据），其余中性。未知档位返回 `info`。 */
export function recyclePolicyAlertType(policy: RecyclePolicyLike | null | undefined): 'warning' | 'info' {
  return policy?.autoPurgeMode === 'on' ? 'warning' : 'info'
}
