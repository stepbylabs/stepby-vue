/**
 * b452：429 的用户可见提示必须**带秒数**。
 *
 * 立案：后端 `with_write_guard` / 限流器一直发 `Retry-After: N`，前端的 429 分支只把
 * 解析值挂到 `error.retryAfterSeconds` 供"UI 消费"——而**全站没有任何 UI 在消费它**
 * （`useRetryAfterLock` 只挂在登录/TOTP 两页）。于是"稍后重试"仍是唯一可见说法，
 * 用户不知道是 1 秒还是 30 秒，多数人立刻重按（再次 429）或直接放弃。
 *
 * 与 `blobRequest::failureText` 同一口径：那里早就拼进去了
 * （"消息（请在 N 秒后重试）"），普通通道必须一样，否则同一状态在下载通道和
 * 普通通道给出两种信息量。
 *
 * 两条判据都带反向对照：无头时**不得**凭空造一个默认秒数（那等于给界面一个猜的数）。
 */
import { describe, it, expect, afterEach } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import service, { RETRY_AFTER_HEADER } from '@/utils/request'
import { errorHub } from '@/utils/errorHub'
import i18n from '@/i18n'

/** 捕获 errorHub 弹窗文案（生产实现走 ElMessage；测试注入替换） */
function captureToasts(): { messages: string[]; restore: () => void } {
  const messages: string[] = []
  // 签名是 (level, source, count, message) —— 首版按数组写，捕获恒空（b452 实测）
  errorHub.setToastHandler((_level, _source, _count, message) => {
    messages.push(message)
  })
  return { messages, restore: () => errorHub.setToastHandler(null) }
}

async function rejectWith(status: number, headers: Record<string, string>): Promise<unknown> {
  const prev = service.defaults.adapter
  service.defaults.adapter = async (config) => {
    const response = {
      status,
      statusText: String(status),
      headers,
      config,
      data: {
        code: status,
        msg: '同一对象的另一次操作正在进行中，请稍后重试',
        status: 'error'
      }
    } as unknown as AxiosResponse
    throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, response)
  }
  try {
    await service.get('/__b452_retry_after_visible__')
    return undefined
  } catch (e) {
    return e
  } finally {
    service.defaults.adapter = prev
  }
}

describe('b452：429 提示文案带秒数', () => {
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    errorHub.clear()
  })

  it('429 + Retry-After ⇒ 弹窗文案含"多少秒后重试"', async () => {
    const cap = captureToasts()
    cleanup = cap.restore
    await rejectWith(429, { [RETRY_AFTER_HEADER]: '30' })
    // errorHub 的 flush 是 **600ms 微批**（`FLUSH_MS`，见 errorHub.ts）——不是微任务。
    // 首版等一个宏任务（setTimeout 0）⇒ 文案还没落地，判据假红（b452 实测）。
    await new Promise((r) => setTimeout(r, 700))
    const joined = cap.messages.join(' | ')
    expect(joined).toContain('30')
    // 文案模板本身也要对得上（防止只把数字拼进去而句子不成话）
    expect(joined).toContain(i18n.global.t('common.retryAfterSeconds', { seconds: 30 }))
  })

  it('反向对照：429 无头 ⇒ 文案不得凭空造秒数', async () => {
    const cap = captureToasts()
    cleanup = cap.restore
    await rejectWith(429, {})
    await new Promise((r) => setTimeout(r, 700))
    const joined = cap.messages.join(' | ')
    expect(joined).not.toContain(i18n.global.t('common.retryAfterSeconds', { seconds: 0 }))
    expect(joined).not.toMatch(/请在\s*\d+\s*秒后重试/)
    expect(joined).not.toMatch(/Please retry in \d+ seconds/)
  })
})
