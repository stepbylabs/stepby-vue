/**
 * FileUpload 单请求上传的生命周期取消（b496）。
 *
 * 立的案：b495 只给文件页的 ≤8MB 单请求接入了 signal；`components/FileUpload`
 * 仍只覆盖 >8MB 的分片链。EP 的 `http-request` 没有销毁钩子，小文件在弹窗关闭/
 * 切路由后继续跑完，服务端留下无人引用的附件。本用例用真实组件 + mock 传输层
 * 验行为：卸载必须 abort，且取消不得再弹“上传失败”。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  loading: vi.fn(),
  closeLoading: vi.fn(),
  msgError: vi.fn(),
  uploadViaRequest: vi.fn()
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    loading: (...a: unknown[]) => hoisted.loading(...a),
    updateLoading: vi.fn(),
    closeLoading: () => hoisted.closeLoading(),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))
vi.mock('@/utils/uploadRequest', () => ({
  uploadViaRequest: (...a: unknown[]) => hoisted.uploadViaRequest(...a)
}))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, params?: Record<string, unknown>) => (params ? `${k}:${JSON.stringify(params)}` : k)
    })
  }
})

import FileUpload from './index.vue'

const stubs = {
  'el-upload': { name: 'ElUpload', props: ['beforeUpload', 'httpRequest'], template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-link': { template: '<a><slot /></a>' },
  'el-icon': { template: '<i><slot /></i>' },
  'transition-group': { template: '<div><slot /></div>' }
}

type HttpRequest = (options: unknown) => Promise<unknown>

function mountUpload() {
  return mount(FileUpload, {
    props: { modelValue: '', drag: false, fileType: [], fileSize: 100 },
    global: { stubs }
  })
}

function requestOptions() {
  return {
    file: new File(['small'], 'small.txt', { type: 'text/plain' }),
    data: {},
    onSuccess: vi.fn(),
    onError: vi.fn()
  }
}

function httpRequestOf(w: ReturnType<typeof mountUpload>): HttpRequest {
  return w.findComponent({ name: 'ElUpload' }).props('httpRequest') as HttpRequest
}

beforeEach(() => {
  hoisted.loading.mockReset()
  hoisted.closeLoading.mockReset()
  hoisted.msgError.mockReset()
  hoisted.uploadViaRequest.mockReset()
})

describe('FileUpload 单请求上传取消（b496）', () => {
  it('组件卸载：在飞单请求被 abort，且不弹“上传失败”', async () => {
    let captured: AbortSignal | undefined
    hoisted.uploadViaRequest.mockImplementation((_options: unknown, init: { signal?: AbortSignal }) => {
      captured = init.signal
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('upload aborted', 'AbortError')))
      })
    })
    const w = mountUpload()
    const pending = httpRequestOf(w)(requestOptions())
    await flushPromises()
    expect(captured, '单请求必须把生命周期 signal 传给 uploadViaRequest').toBeDefined()

    w.unmount()
    expect(captured?.aborted, '卸载必须中断在飞单请求，否则后端会继续落盘成孤儿').toBe(true)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })

    expect(hoisted.msgError, '用户关弹窗是取消，不是失败，不得补红条').not.toHaveBeenCalled()
  })

  it('普通失败仍提示一次（取消分支不得误伤真实错误）', async () => {
    hoisted.uploadViaRequest.mockResolvedValue({
      failed: true,
      sessionExpired: false,
      error: Object.assign(new Error('boom'), { status: 500 })
    })
    const w = mountUpload()
    const pending = httpRequestOf(w)(requestOptions())

    await expect(pending).rejects.toMatchObject({ message: 'boom' })
    expect(hoisted.msgError).toHaveBeenCalledWith('fileUpload.uploadFailed')
    w.unmount()
  })

  it('卸载后才启动的请求：signal 必须已 abort，不能成为新的孤儿', async () => {
    let captured: AbortSignal | undefined
    hoisted.uploadViaRequest.mockImplementation((_options: unknown, init: { signal?: AbortSignal }) => {
      captured = init.signal
      return Promise.resolve({ code: 200, fileName: '/late.txt' })
    })
    const w = mountUpload()
    const httpRequest = httpRequestOf(w)
    w.unmount()

    // 模拟异步校验（ImageUpload 的 magic bytes / FileUpload 的 before-upload 后续）
    // 在组件卸载之后才走到 EP 的 http-request
    await httpRequest(requestOptions())

    expect(captured, '卸载后仍必须把 signal 交给请求层').toBeDefined()
    expect(captured?.aborted, 'disposed 后的 begin 必须立即 abort，否则永远不会有人收它').toBe(true)
  })
})
