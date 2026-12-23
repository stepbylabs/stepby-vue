/**
 * ImageUpload 上传策略与拖拽生命周期回归（b555）。
 *
 * 1. 声明上限按闭区间比较、`fileSize=0` 语义为不限制（与 FileUpload/Editor 统一走 uploadPolicy）；
 * 2. 保存时只剥离开头 baseUrl：外链或路径中间恰好含 baseUrl 的站内相对路径不得被替换坏；
 * 3. drag/disabled 变化早于已排队的 nextTick 回调时，过期回调不得再创建 Sortable 实例。
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { Component } from 'vue'

const hoisted = vi.hoisted(() => ({
  loading: vi.fn(),
  closeLoading: vi.fn(),
  msgError: vi.fn(),
  verifyImageMagicBytes: vi.fn(),
  create: vi.fn(),
  destroy: vi.fn()
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    loading: (...a: unknown[]) => hoisted.loading(...a),
    closeLoading: (...a: unknown[]) => hoisted.closeLoading(...a),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))
vi.mock('@/utils/validate', () => ({
  isExternal: (p: string) => /^(https?:|mailto:|tel:|\/\/)/i.test(p),
  verifyImageMagicBytes: (...a: unknown[]) => hoisted.verifyImageMagicBytes(...a)
}))
vi.mock('sortablejs', () => ({
  default: {
    create: (...a: unknown[]) => hoisted.create(...a)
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

let ImageUpload: Component
const BASE = '/mock-api'
const MB = 1024 * 1024

beforeAll(async () => {
  vi.stubEnv('VITE_APP_BASE_API', BASE)
  ImageUpload = (await import('./index.vue')).default
}, 60000)

const stubs = {
  'el-upload': {
    name: 'ElUpload',
    props: ['httpRequest', 'beforeUpload', 'onSuccess', 'onError', 'beforeRemove', 'fileList'],
    template: '<div><div class="el-upload-list"><slot /></div></div>'
  },
  'el-icon': { template: '<i><slot /></i>' },
  plus: { template: '<i />' },
  'el-dialog': { template: '<div><slot /></div>' }
}

function mountUpload(props: Record<string, unknown> = {}) {
  return mount(ImageUpload, {
    props: { modelValue: '', drag: false, fileType: [], fileSize: 5, ...props },
    global: { stubs },
    attachTo: document.body
  })
}

function beforeUploadOf(w: ReturnType<typeof mountUpload>) {
  return w.findComponent({ name: 'ElUpload' }).props('beforeUpload') as (file: File) => Promise<boolean>
}

function fileOf(bytes: number, name: string): File {
  return new File([new Uint8Array(bytes)], name, { type: 'image/png' })
}

beforeEach(() => {
  hoisted.loading.mockReset()
  hoisted.closeLoading.mockReset()
  hoisted.msgError.mockReset()
  hoisted.verifyImageMagicBytes.mockReset()
  hoisted.verifyImageMagicBytes.mockResolvedValue(true)
  hoisted.create.mockReset()
  hoisted.destroy.mockReset()
  hoisted.create.mockImplementation(() => ({ destroy: hoisted.destroy }))
})

describe('ImageUpload 上传策略（b555）', () => {
  it('大小上限是闭区间：恰好 5MB 放行，超过 1 字节拒绝', async () => {
    const w = mountUpload({ fileSize: 5 })
    const before = beforeUploadOf(w)
    expect(await before(fileOf(5 * MB, 'exact.png'))).toBe(true)
    expect(hoisted.msgError).not.toHaveBeenCalled()

    expect(await before(fileOf(5 * MB + 1, 'big.png'))).toBe(false)
    expect(hoisted.msgError).toHaveBeenCalledWith('imageUpload.fileSizeExceeded:{"size":5}')
  })

  it('fileSize=0 表示不限制，大图仍放行', async () => {
    const w = mountUpload({ fileSize: 0 })
    expect(await beforeUploadOf(w)(fileOf(9 * MB, 'big.png'))).toBe(true)
    expect(hoisted.msgError).not.toHaveBeenCalled()
  })
})

describe('ImageUpload baseUrl 剥离（b555）', () => {
  it('只剥离开头 baseUrl：外链与中间含 baseUrl 的站内相对路径保持原样', async () => {
    const external = `https://cdn.example.com${BASE}/ext.png`
    const nested = `/files${BASE}/nested.png`
    const w = mountUpload({
      modelValue: `${BASE}/keep.png,${external},${nested}`
    })
    await flushPromises()

    const beforeRemove = w.findComponent({ name: 'ElUpload' }).props('beforeRemove') as (file: {
      name: string
    }) => boolean
    expect(beforeRemove({ name: `${BASE}/keep.png` })).toBe(false)

    const emitted = w.emitted('update:modelValue')?.at(-1)?.[0]
    expect(emitted, '外链不得被替换掉中间子串，站内相对路径应还原为原始存储值').toBe(`${external},${nested}`)
  })
})

describe('ImageUpload Sortable 生命周期（b555）', () => {
  it('onMounted 排队的 nextTick 回调在 disabled 之后才执行时不得补建实例', async () => {
    const w = mountUpload({ drag: true, disabled: false })
    // 同步切换 disabled，早于 onMounted 里 setupSortable 排队的 nextTick 回调
    w.setProps({ disabled: true })
    await flushPromises()
    expect(hoisted.create, 'disabled 后过期的 nextTick 回调不得再创建 Sortable').not.toHaveBeenCalled()
    w.unmount()
  })

  it('正常启用时建立实例，切换 disabled 会销毁旧实例', async () => {
    const w = mountUpload({ drag: true, disabled: false })
    await flushPromises()
    expect(hoisted.create).toHaveBeenCalledTimes(1)

    await w.setProps({ disabled: true })
    await flushPromises()
    expect(hoisted.destroy, '切到 disabled 必须销毁已创建的 Sortable').toHaveBeenCalledTimes(1)
    w.unmount()
  })
})
