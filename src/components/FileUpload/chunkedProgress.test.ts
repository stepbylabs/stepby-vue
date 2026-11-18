/**
 * FileUpload 分片上传进度接线（b117）。
 *
 * 立的案：`uploadFileChunked` 的 `onProgress` 全仓零消费点，>8MB 文件只有静态"请稍候"。
 * 本文件钉住接线本身（组件 → modal.updateLoading）以及两条收敛路径不因接线而改变：
 * 成功仍提交 modelValue 并关遮罩、失败仍关遮罩并提示。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  loading: vi.fn(),
  updateLoading: vi.fn(),
  closeLoading: vi.fn(),
  msgError: vi.fn(),
  uploadFileChunked: vi.fn(),
  chunkOpts: null as null | { onProgress?: (percent: number) => void }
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
vi.mock('@/api/upload', () => ({
  shouldChunk: () => true,
  uploadFileChunked: (file: File, opts: { onProgress?: (percent: number) => void }) => {
    hoisted.chunkOpts = opts
    return hoisted.uploadFileChunked(file)
  }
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
  'el-upload': {
    name: 'ElUpload',
    props: ['beforeUpload'],
    template: '<div class="upload-stub"><slot /></div>'
  },
  'el-button': { template: '<button><slot /></button>' },
  'el-link': { template: '<a><slot /></a>' },
  'el-icon': { template: '<i><slot /></i>' },
  'transition-group': { template: '<div><slot /></div>' }
}

function mountUpload() {
  return mount(FileUpload, {
    props: { modelValue: '', drag: false, fileType: [] },
    global: { stubs }
  })
}

function bigFile(): File {
  return new File(['x'], 'big.bin', { type: 'application/octet-stream' })
}

function triggerBeforeUpload(w: ReturnType<typeof mountUpload>, file: File): boolean {
  const upload = w.findComponent({ name: 'ElUpload' })
  const beforeUpload = upload.props('beforeUpload') as (f: File) => boolean
  return beforeUpload(file)
}

describe('FileUpload 分片上传进度接线（b117）', () => {
  beforeEach(() => {
    hoisted.loading.mockReset()
    hoisted.updateLoading.mockReset()
    hoisted.closeLoading.mockReset()
    hoisted.msgError.mockReset()
    hoisted.uploadFileChunked.mockReset()
    hoisted.chunkOpts = null
  })

  it('分片路径把 onProgress 接到遮罩文案（百分比来自服务端确认收下的分片数）', async () => {
    hoisted.uploadFileChunked.mockResolvedValue({
      code: 200,
      msg: 'ok',
      url: '/uploads/a.bin',
      fileName: '/uploads/a.bin'
    })
    const w = mountUpload()

    expect(triggerBeforeUpload(w, bigFile())).toBe(false) // before-upload 返回 false 阻止 el-upload 默认单请求
    await flushPromises()

    expect(hoisted.loading).toHaveBeenCalledTimes(1)
    expect(typeof hoisted.chunkOpts?.onProgress).toBe('function')

    hoisted.chunkOpts?.onProgress?.(42)
    expect(hoisted.updateLoading).toHaveBeenCalledWith('fileUpload.uploadingProgress:{"percent":42}')
  })

  it('成功仍提交 modelValue 并关遮罩（接线不得改变收敛路径）', async () => {
    hoisted.uploadFileChunked.mockResolvedValue({
      code: 200,
      msg: 'ok',
      url: '/uploads/a.bin',
      fileName: '/uploads/a.bin'
    })
    const w = mountUpload()
    triggerBeforeUpload(w, bigFile())
    await flushPromises()

    expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['/uploads/a.bin'])
    expect(hoisted.closeLoading).toHaveBeenCalledTimes(1)
  })

  it('失败关遮罩并提示（进度条不会停在"看起来快好了"）', async () => {
    hoisted.uploadFileChunked.mockRejectedValue(new Error('network down'))
    const w = mountUpload()
    triggerBeforeUpload(w, bigFile())
    await flushPromises()

    expect(hoisted.closeLoading).toHaveBeenCalledTimes(1)
    expect(hoisted.msgError).toHaveBeenCalledWith('fileUpload.uploadFailed')
  })

  it('b194 混合成功/失败：分片失败不得吞掉另一枚成功文件的 modelValue', async () => {
    // 触发顺序：A 分片成功 → B 分片失败。失败项扣掉在飞计数后必须收敛一次，
    // 否则 number 停在 1、uploadList.length=1 却永不触发合并（uploadedSuccessfully 只在
    // 成功路径被调用），成功文件的 URL 丢失。
    hoisted.uploadFileChunked
      .mockResolvedValueOnce({ code: 200, msg: 'ok', fileName: '/uploads/ok.bin' })
      .mockRejectedValueOnce(new Error('network down'))
    const w = mountUpload()
    triggerBeforeUpload(w, bigFile())
    triggerBeforeUpload(w, bigFile())
    await flushPromises()

    expect(hoisted.msgError).toHaveBeenCalledWith('fileUpload.uploadFailed')
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['/uploads/ok.bin'])
  })

  it('b194 混合成功/失败（反序）：失败先到也不得吞掉后到的成功文件', async () => {
    // 失败先扣 number=1、此时 uploadList 空不收敛；随后成功 push 后必须收敛。
    // 这一支钉住"收敛调用与失败时序无关"，防止只在成功后再补一次收敛的假修。
    hoisted.uploadFileChunked
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ code: 200, msg: 'ok', fileName: '/uploads/later.bin' })
    const w = mountUpload()
    triggerBeforeUpload(w, bigFile())
    triggerBeforeUpload(w, bigFile())
    await flushPromises()

    expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['/uploads/later.bin'])
  })
})
