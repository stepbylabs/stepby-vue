/**
 * 分片上传的生命周期取消（b494）。
 *
 * 立的案：`api/upload.ts` 从 b310 起支持 `AbortSignal`，但生产端两个消费点都没传，
 * 也没有在组件销毁/缓存页失活时 abort ⇒ 关弹窗后上传继续跑完、服务端留下孤儿文件。
 * 这里用真实组件 + mock 编排器验行为：卸载/失活必须让 signal.aborted 变 true，
 * 且取消不得再弹“上传失败”红条。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, KeepAlive } from 'vue'

const MB = 1024 * 1024
const hoisted = vi.hoisted(() => ({
  loading: vi.fn(),
  closeLoading: vi.fn(),
  msgError: vi.fn(),
  uploadFileChunked: vi.fn(),
  updateLoading: vi.fn()
}))

vi.mock('@/utils/auth', () => ({ getToken: () => 'tkn' }))
vi.mock('@/store/modules/user', () => ({ default: () => ({}) }))
vi.mock('@/plugins/modal', () => ({
  default: {
    loading: (...a: unknown[]) => hoisted.loading(...a),
    updateLoading: (...a: unknown[]) => hoisted.updateLoading(...a),
    closeLoading: () => hoisted.closeLoading(),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))
vi.mock('@/utils/navigation', () => ({ goLogin: vi.fn() }))
vi.mock('@/api/upload', async (orig) => {
  const actual = await orig<typeof import('@/api/upload')>()
  return { ...actual, uploadFileChunked: (...a: unknown[]) => hoisted.uploadFileChunked(...a) }
})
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
  'el-upload': { name: 'ElUpload', props: ['beforeUpload'], template: '<div class="upload-stub"><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-link': { template: '<a><slot /></a>' },
  'el-icon': { template: '<i><slot /></i>' },
  'transition-group': { template: '<div><slot /></div>' }
}

function fileOf(name: string): File {
  return new File([new Uint8Array(9 * MB)], name, { type: 'application/octet-stream' })
}
function mountUpload() {
  return mount(FileUpload, {
    props: { modelValue: '', drag: false, fileType: [], fileSize: 100 },
    global: { stubs }
  })
}
function triggerChunked(w: ReturnType<typeof mountUpload>, name: string): void {
  const before = w.findComponent({ name: 'ElUpload' }).props('beforeUpload') as (f: File) => boolean
  before(fileOf(name)) // 9MB > 8MB 阈值 ⇒ 分片链，返回 false
}

/** 编排器 mock：记录 signal，并在 abort 时按真实语义 reject AbortError。 */
function captureAbortableUpload(): { signal: () => AbortSignal | undefined } {
  let captured: AbortSignal | undefined
  hoisted.uploadFileChunked.mockImplementation((_file: File, opts: { signal?: AbortSignal }) => {
    captured = opts.signal
    return new Promise((_resolve, reject) => {
      opts.signal?.addEventListener('abort', () => reject(new DOMException('upload aborted', 'AbortError')))
    })
  })
  return { signal: () => captured }
}

beforeEach(() => {
  hoisted.loading.mockReset()
  hoisted.closeLoading.mockReset()
  hoisted.msgError.mockReset()
  hoisted.updateLoading.mockReset()
  hoisted.uploadFileChunked.mockReset()
})

describe('FileUpload 分片上传取消（b494）', () => {
  it('组件卸载：在飞分片被 abort，且不弹“上传失败”', async () => {
    const capture = captureAbortableUpload()
    const w = mountUpload()
    triggerChunked(w, 'a.bin')
    await flushPromises()
    expect(hoisted.loading, '分片上传应先打开遮罩').toHaveBeenCalledTimes(1)
    expect(capture.signal()).toBeDefined()

    w.unmount()
    expect(capture.signal()?.aborted, '卸载必须中断在飞分片，否则后端会继续落盘成孤儿').toBe(true)
    await flushPromises()

    expect(hoisted.msgError, '用户关弹窗是取消，不是失败，不得补红条').not.toHaveBeenCalled()
    expect(hoisted.closeLoading, '取消后遮罩必须关闭，不能把页面留在 loading').toHaveBeenCalled()
  })

  it('卸载后普通错误晚到：signal 已 abort，也不得补“上传失败”', async () => {
    // 真实竞态：请求先因网络错误失败，catch 之前用户已经关掉弹窗。错误形状不是
    // AbortError，但 signal 已 abort ⇒ 仍按取消处理，不能在别的页面弹红条。
    hoisted.uploadFileChunked.mockImplementation((_file: File, opts: { signal?: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => reject(new Error('network down')))
      })
    })
    const w = mountUpload()
    triggerChunked(w, 'race.bin')
    await flushPromises()

    w.unmount()
    await flushPromises()

    expect(hoisted.msgError, '用户已离开，普通错误晚到也不得弹失败').not.toHaveBeenCalled()
    expect(hoisted.closeLoading).toHaveBeenCalled()
  })

  it('keep-alive 失活：同样中断在飞分片（切路由不靠 unmount）', async () => {
    const capture = captureAbortableUpload()
    const KeepAliveHost = defineComponent({
      components: { FileUpload },
      data: () => ({ show: true }),
      render() {
        return h(KeepAlive, null, {
          default: () =>
            this.show
              ? h(FileUpload, { modelValue: '', drag: false, fileType: [], fileSize: 100 })
              : h('div', { class: 'other' })
        })
      }
    })
    const k = mount(KeepAliveHost, { global: { stubs } })
    const ku = k.findComponent(FileUpload)
    const before = ku.findComponent({ name: 'ElUpload' }).props('beforeUpload') as (f: File) => boolean
    before(fileOf('c.bin'))
    await flushPromises()
    const captured = capture.signal()
    expect(captured).toBeDefined()

    // 切走（KeepAlive 缓存 FileUpload ⇒ onDeactivated）
    ;(k.vm as unknown as { show: boolean }).show = false
    await flushPromises()
    expect(captured?.aborted, 'keep-alive 失活必须 abort，否则切路由后上传仍在后台跑').toBe(true)
    k.unmount()
  })
})
