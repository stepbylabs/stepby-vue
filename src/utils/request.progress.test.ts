/**
 * b516：请求层与进度条 token 记账的接线测试。
 *
 * 缺陷形态：旧实现 request 拦截器只对非 GET startProgress()，响应成功/失败却对所有
 * 请求无条件 doneProgress() ⇒ GET（页面里最密集的请求）会提前消耗慢写请求/路由切换的
 * 进度名额；请求拦截器 reject（重复提交）也调用 doneProgress()，同样误伤别人。
 * 这里用隔离的 progress mock 钉住：只有真正发出的非 GET 请求才 start，并按同一 token
 * 在成功/失败/取消时恰好归还一次；上传载荷按 UPLOAD_TIMEOUT 放宽保险时限。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import axios, { AxiosError, AxiosHeaders } from 'axios'
import { UPLOAD_TIMEOUT } from '@/utils/timeouts'

const progressMock = vi.hoisted(() => {
  let seq = 0
  return {
    start: vi.fn((_safetyTimeoutMs?: number) => ++seq),
    done: vi.fn((_token?: number) => undefined),
    reset() {
      seq = 0
      this.start.mockClear()
      this.done.mockClear()
    }
  }
})

vi.mock('@/utils/progress', () => ({
  startProgress: progressMock.start,
  doneProgress: progressMock.done
}))

import service, { isRelogin } from './request'

type Case = { status?: number; body?: unknown; network?: boolean; canceled?: boolean }
let respond: Case | null = null

// @ts-expect-error 测试注入自定义 adapter（覆盖默认 http adapter）；非 2xx 必须 throw AxiosError
service.defaults.adapter = async (config) => {
  if (respond?.canceled) {
    throw new axios.CanceledError('canceled', config)
  }
  if (respond?.network) {
    throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
  }
  const status = respond?.status ?? 200
  const body = respond?.body ?? { code: 200, msg: 'ok', data: null }
  if (status >= 400) {
    throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, {
      data: body,
      status,
      statusText: String(status),
      headers: new AxiosHeaders(),
      config
    } as never)
  }
  return {
    data: body,
    status,
    statusText: String(status),
    headers: {},
    config,
    request: {}
  } as unknown as Awaited<ReturnType<typeof axios.request>>
}

describe('utils/request 进度条 token 记账（b516）', () => {
  beforeEach(() => {
    respond = null
    isRelogin.show = false
    progressMock.reset()
  })

  it('GET 成功不 start 也不 done（旧实现会误消耗别人的 pending）', async () => {
    respond = { body: { code: 200, msg: 'ok', data: [] } }
    await service.get('/progress/get-ok-' + Date.now())
    expect(progressMock.start).not.toHaveBeenCalled()
    expect(progressMock.done).not.toHaveBeenCalled()
  })

  it('GET 网络失败同样不 start/done', async () => {
    respond = { network: true }
    await expect(service.get('/progress/get-net-' + Date.now())).rejects.toBeTruthy()
    expect(progressMock.start).not.toHaveBeenCalled()
    expect(progressMock.done).not.toHaveBeenCalled()
  })

  it('GET HTTP 4xx 失败同样不 start/done', async () => {
    respond = { status: 404, body: { code: 404, msg: 'not found' } }
    await expect(service.get('/progress/get-404-' + Date.now())).rejects.toBeTruthy()
    expect(progressMock.start).not.toHaveBeenCalled()
    expect(progressMock.done).not.toHaveBeenCalled()
  })

  it('POST 成功：按请求自身 timeout+5s 登记保险，并按同一 token 归还一次', async () => {
    respond = { body: { code: 200, msg: 'ok', data: { ok: true } } }
    await service.post('/progress/post-ok-' + Date.now(), { a: 1 })
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.start).toHaveBeenCalledWith(35000)
    expect(progressMock.done).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledWith(1)
  })

  it('POST 网络失败/取消也只归还一次且带同一 token', async () => {
    respond = { network: true }
    await expect(
      service.post('/progress/post-net-' + Date.now(), { a: 1 }, { headers: { repeatSubmit: false } })
    ).rejects.toBeTruthy()
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledWith(1)

    progressMock.reset()
    respond = { canceled: true }
    await expect(
      service.post('/progress/post-cancel-' + Date.now(), { a: 1 }, { headers: { repeatSubmit: false } })
    ).rejects.toBeTruthy()
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledWith(1)
  })

  it('上传载荷（FormData）按 UPLOAD_TIMEOUT+5s 放宽保险时限', async () => {
    respond = { body: { code: 200, msg: 'ok', data: {} } }
    const form = new FormData()
    form.append('file', new Blob(['x']), 'a.txt')
    await service.post('/progress/upload-' + Date.now(), form)
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.start).toHaveBeenCalledWith(UPLOAD_TIMEOUT + 5000)
    expect(progressMock.done).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledWith(1)
  })

  it('重复提交在发网前被拒：不 start 也不 done（不占/不误还名额）', async () => {
    respond = { body: { code: 200, msg: 'ok', data: {} } }
    const url = '/progress/repeat-' + Date.now()
    await service.post(url, { same: true })
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledTimes(1)

    await expect(service.post(url, { same: true })).rejects.toBeTruthy()
    // 第二次被重复提交闸拦下：不得再 start，也不得额外 done 消耗别的 pending
    expect(progressMock.start).toHaveBeenCalledTimes(1)
    expect(progressMock.done).toHaveBeenCalledTimes(1)
  })
})
