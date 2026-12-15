/**
 * ImageUpload 单请求上传的生命周期取消（b496）。
 *
 * 与 FileUpload 同一缺口：EP 的 `http-request` 没有销毁钩子，图片在弹窗关闭/
 * 切路由后仍会继续上传。这里锁住 signal 接线与“取消不弹失败、真实失败仍提示”。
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
    closeLoading: () => hoisted.closeLoading(),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))
vi.mock('@/utils/uploadRequest', () => ({
  uploadViaRequest: (...a: unknown[]) => hoisted.uploadViaRequest(...a)
}))
vi.mock('@/utils/validate', () => ({
  isExternal: () => false,
  verifyImageMagicBytes: vi.fn().mockResolvedValue(true)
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

import ImageUpload from './index.vue'

const stubs = {
  'el-upload': { name: 'ElUpload', props: ['httpRequest'], template: '<div><slot /></div>' },
  'el-icon': { template: '<i><slot /></i>' },
  plus: { template: '<i />' },
  'el-dialog': { template: '<div><slot /></div>' }
}

type HttpRequest = (options: unknown) => Promise<unknown>

function mountUpload() {
  return mount(ImageUpload, {
    props: { modelValue: '', drag: false, fileType: [], fileSize: 100 },
    global: { stubs }
  })
}

function requestOptions() {
  return {
    file: new File(['small'], 'small.png', { type: 'image/png' }),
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

describe('ImageUpload 单请求上传取消（b496）', () => {
  it('组件卸载：在飞图片请求被 abort，且不弹“上传失败”', async () => {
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
    expect(captured, '图片单请求必须把生命周期 signal 传给 uploadViaRequest').toBeDefined()

    w.unmount()
    expect(captured?.aborted, '卸载必须中断在飞图片请求').toBe(true)
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(hoisted.msgError).not.toHaveBeenCalled()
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
    expect(hoisted.msgError).toHaveBeenCalledWith('imageUpload.uploadFailed')
    w.unmount()
  })
})
