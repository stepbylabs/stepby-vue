/**
 * b281：EP `el-upload` 自定义传输的回调驱动契约（防双驱动回归）。
 *
 * 背景：`uploadViaRequest` 曾在 `await request` 后自行调用 `options.onSuccess(res)`，
 * 而四个消费方的 `async handleHttpRequest` 返回的 Promise 又被 element-plus 无条件
 * `.then(options.onSuccess, options.onError)` 一次 ⇒ 同一次上传 onSuccess 两次，第二次
 * 入参 `undefined`。后果：导入失败弹"全部成功（0）"、部分成功的 errorList 被抹空、
 * FileUpload/ImageUpload/Editor 的 onSuccess 抛 TypeError。
 *
 * 本守卫三腿：① 工具函数体不得自行驱动回调；② 四个消费方必须 return 真实响应 /
 * throw 真实失败；③ 行为夹具忠实复刻 EP 的 `.then` 接线，证明"恰好一次 + 真实入参"，
 * 并用变异（消费方先自行驱动）证明夹具确实能抓到双驱动，不是恒真正控。
 */
import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UploadRequestOptions } from 'element-plus'

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const readSrc = (rel: string) => fs.readFileSync(path.join(srcRoot, rel), 'utf8')

const CONSUMERS = [
  'src/components/ExcelImportDialog/index.vue',
  'src/components/FileUpload/index.vue',
  'src/components/ImageUpload/index.vue',
  'src/components/Editor/index.vue'
]

describe('b281 · 上传回调驱动权单一归 EP（形状锁）', () => {
  it('uploadViaRequest 函数体不得出现 options.onSuccess / options.onError', () => {
    const src = readSrc('src/utils/uploadRequest.ts')
    const start = src.indexOf('export async function uploadViaRequest')
    expect(start, 'uploadViaRequest 改名后本锁必须同步').toBeGreaterThan(-1)
    const body = src.slice(start)
    expect(body).not.toContain('options.onSuccess(')
    expect(body).not.toContain('options.onError(')
  })

  it('四个消费方都 return outcome.response 且 throw outcome.error', () => {
    for (const rel of CONSUMERS) {
      const src = readSrc(rel)
      expect(src, `${rel} 未把真实响应交回 EP`).toContain('return outcome.response')
      expect(src, `${rel} 未把真实失败交回 EP`).toContain('throw outcome.error')
    }
  })

  it('采集面下限：四个消费方仍在（删文件/改名不得让本锁静默缩水）', () => {
    expect(CONSUMERS.length).toBe(4)
    for (const rel of CONSUMERS) {
      expect(fs.existsSync(path.join(srcRoot, rel)), `${rel} 消失`).toBe(true)
    }
  })
})

// ————— 行为夹具：忠实复刻 EP upload-content.vue 的 doUpload 接线 —————
const requestMock = vi.fn()
vi.mock('@/utils/request', () => ({ default: (...args: unknown[]) => requestMock(...args) }))

import { uploadViaRequest } from './uploadRequest'

type Opts = {
  options: UploadRequestOptions
  onSuccess: ReturnType<typeof vi.fn>
  onError: ReturnType<typeof vi.fn>
}

function makeOptions(): Opts {
  const onSuccess = vi.fn()
  const onError = vi.fn()
  const options = {
    file: new File(['abc'], 'a.png', { type: 'image/png' }),
    data: undefined,
    onSuccess,
    onError,
    onProgress: vi.fn(),
    filename: 'file',
    action: '/common/upload',
    method: 'post',
    headers: {}
  } as unknown as UploadRequestOptions
  return { options, onSuccess, onError }
}

/** 消费方 handleHttpRequest 的正确形态：把真实值交回 EP，不自行驱动回调 */
async function compliantHandler(options: UploadRequestOptions) {
  const outcome = await uploadViaRequest(options, { url: '/common/upload' })
  if (outcome.failed) throw outcome.error
  return outcome.response
}

/** b281 缺陷形态：先自行驱动一次真实响应，再返回 void（等价于旧工具内驱动 + 组件无返回值） */
async function buggyHandler(options: UploadRequestOptions) {
  const outcome = await uploadViaRequest(options, { url: '/common/upload' })
  // 注意：此处故意复刻旧缺陷——第一次拿到真实 res，EP 的 .then 第二次拿到 undefined。
  if (!outcome.failed) options.onSuccess(outcome.response)
  return undefined
}

/** EP `upload-content.vue`：const request = httpRequest(options); request.then(onSuccess, onError) */
function elementPlusUpload(handler: (o: UploadRequestOptions) => Promise<unknown>, options: UploadRequestOptions) {
  const request = handler(options)
  void request.then(options.onSuccess, options.onError)
  return request
}

describe('b281 · EP 接线行为夹具（恰好一次回调 + 真实入参）', () => {
  it('成功：onSuccess 恰好一次，入参是真实响应而非 undefined，onError 零次', async () => {
    const response = { code: 200, data: { success: 2, errorList: [{ row: 3 }] } }
    requestMock.mockResolvedValueOnce(response)
    const { options, onSuccess, onError } = makeOptions()

    await elementPlusUpload(compliantHandler, options)
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))

    expect(onSuccess).toHaveBeenCalledWith(response)
    expect(onError).not.toHaveBeenCalled()
  })

  it('失败：onError 恰好一次，onSuccess 绝不带着 undefined 被调用', async () => {
    requestMock.mockRejectedValueOnce(Object.assign(new Error('导入失败'), { httpStatus: 400 }))
    const { options, onSuccess, onError } = makeOptions()

    await expect(elementPlusUpload(compliantHandler, options)).rejects.toBeDefined()
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1))

    expect(onSuccess).not.toHaveBeenCalled()
    expect((onError.mock.calls[0][0] as Error).message).toBe('导入失败')
  })

  it('活性实证：消费方多驱动一次时夹具必须红（不是恒真的正控）', async () => {
    requestMock.mockResolvedValueOnce({ code: 200, data: { success: 1 } })
    const { options, onSuccess } = makeOptions()

    await elementPlusUpload(buggyHandler, options)
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(2))

    expect(onSuccess.mock.calls[1][0]).toBeUndefined()
  })
})
