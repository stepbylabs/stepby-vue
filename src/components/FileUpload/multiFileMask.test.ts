/**
 * 多文件上传遮罩配对（b237）。
 *
 * 立的案：FileUpload 默认 `limit=5 / multiple=true`，旧实现在 before-upload 里**每个文件**
 * `modal.loading()` 压一层（lock:true），但 `uploadedSuccessfully` 收敛时只 `closeLoading()`
 * 一次 ⇒ 一次选 3 个文件残留 2 层全屏遮罩，页面卡死。与 system/file/index.vue 的
 * `beginChunkedMask/endChunkedMask`（b118 已修同类）同族，组件层当时漏横查。
 *
 * 判据用真实 modal mock（不是静态形状）：数 `loading`/`closeLoading` 调用次数，
 * 三个文件（分片链）全部成功后必须恰好开 1 次、关 1 次；一个失败 + 两个成功也如此。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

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
  // fileSize 放宽到 100MB：让 9MB 文件通过"声明上限"校验，仍 > 8MB 分片阈值走分片链
  return mount(FileUpload, {
    props: { modelValue: '', drag: false, fileType: [], fileSize: 100 },
    global: { stubs }
  })
}
function triggerChunked(w: ReturnType<typeof mountUpload>, name: string): void {
  const before = w.findComponent({ name: 'ElUpload' }).props('beforeUpload') as (f: File) => boolean
  before(fileOf(name)) // 9MB > 8MB 阈值 ⇒ 分片链，返回 false
}

beforeEach(() => {
  hoisted.loading.mockReset()
  hoisted.closeLoading.mockReset()
  hoisted.msgError.mockReset()
  hoisted.updateLoading.mockReset()
  hoisted.uploadFileChunked.mockReset()
})

describe('FileUpload 多文件共用单遮罩（b237）', () => {
  it('三个分片文件全部成功 ⇒ 开 1 次关 1 次（不得残留 lock 遮罩卡死页面）', async () => {
    hoisted.uploadFileChunked.mockResolvedValue({ code: 200, msg: 'ok', fileName: '/uploads/x.bin' })
    const w = mountUpload()
    triggerChunked(w, 'a.bin')
    triggerChunked(w, 'b.bin')
    triggerChunked(w, 'c.bin')
    await flushPromises()

    expect(hoisted.loading).toHaveBeenCalledTimes(1)
    expect(hoisted.closeLoading).toHaveBeenCalledTimes(1)
    expect(w.emitted('update:modelValue')).toBeTruthy()
  })

  it('一个失败 + 两个成功 ⇒ 仍开 1 次关 1 次（失败减在飞数，不得关别人的遮罩）', async () => {
    let call = 0
    hoisted.uploadFileChunked.mockImplementation(() => {
      call += 1
      return call === 1
        ? Promise.resolve({ code: 500, msg: 'boom', fileName: '' })
        : Promise.resolve({ code: 200, msg: 'ok', fileName: '/uploads/x.bin' })
    })
    const w = mountUpload()
    triggerChunked(w, 'a.bin')
    triggerChunked(w, 'b.bin')
    triggerChunked(w, 'c.bin')
    await flushPromises()

    expect(hoisted.loading).toHaveBeenCalledTimes(1)
    expect(hoisted.closeLoading).toHaveBeenCalledTimes(1)
  })
})
