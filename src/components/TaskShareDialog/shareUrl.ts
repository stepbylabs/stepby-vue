/**
 * 公开下载分享链接的绝对 URL 构造（b645）。
 *
 * 后端只返回相对 API 根路径的 `sharePath`（`/public/async-download/{token}`），
 * 由前端按当前部署形态拼完整地址：
 * - 同源相对基址（embedded 为空、prod `/prod-api`、dev `/dev-api`）→ `当前 Origin + base + path`；
 * - 跨域绝对基址（`VITE_APP_BASE_API=https://api.example.com/prod-api`）→ 直接跟随基址主机。
 */
import { isHttp } from '@/utils/validate'

export function buildPublicShareUrl(path: string, origin: string, baseApi: string): string {
  const rawPath = String(path ?? '').trim()
  if (!rawPath) return ''
  if (isHttp(rawPath) && !rawPath.startsWith('//')) return rawPath
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  const rawBase = String(baseApi ?? '').trim()
  if (isHttp(rawBase)) {
    return `${rawBase.replace(/\/+$/, '')}${normalizedPath}`
  }
  const cleanOrigin = String(origin ?? '').replace(/\/+$/, '')
  const cleanBase = rawBase.replace(/\/+$/, '')
  const prefix = cleanBase ? (cleanBase.startsWith('/') ? cleanBase : `/${cleanBase}`) : ''
  return `${cleanOrigin}${prefix}${normalizedPath}`
}

/** 分享链接有效期选项（分钟）——与后端 5 ~ 10080 边界内的常用档位一致 */
export const SHARE_EXPIRE_OPTIONS = [
  { value: 60, labelKey: 'task.share.expire1h' },
  { value: 1440, labelKey: 'task.share.expire24h' },
  { value: 10080, labelKey: 'task.share.expire7d' }
] as const

/** 单链接最大下载次数选项（`0` = 不限次数） */
export const SHARE_MAX_DOWNLOAD_OPTIONS = [
  { value: 0, labelKey: 'task.share.maxUnlimited' },
  { value: 1, labelKey: 'task.share.max1' },
  { value: 5, labelKey: 'task.share.max5' },
  { value: 20, labelKey: 'task.share.max20' }
] as const
