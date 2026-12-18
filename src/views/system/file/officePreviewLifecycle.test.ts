// src/views/system/file/officePreviewLifecycle.test.ts
// b629：文件页 Office 在线预览的 latest-ticket / AbortController / 弹窗收尾行为。
// 与 PDF 预览共用同一预览槽：连点两个文件、旧请求晚到、页面卸载、失败关闭都不得把
// 旧文档画到新标题下，也不得留下孤儿 loading / 数据状态。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

const hoisted = vi.hoisted(() => ({
  listFiles: vi.fn(),
  uploadFile: vi.fn(),
  downloadFileBlob: vi.fn(),
  previewOfficeFile: vi.fn(),
  batchDownloadFiles: vi.fn(),
  msgError: vi.fn(),
  msgSuccess: vi.fn(),
  msgWarning: vi.fn()
}))

vi.mock('@/api/system/file', () => ({
  listFiles: (...a: unknown[]) => hoisted.listFiles(...a),
  uploadFile: (...a: unknown[]) => hoisted.uploadFile(...a),
  deleteFile: vi.fn(),
  downloadFileBlob: (...a: unknown[]) => hoisted.downloadFileBlob(...a),
  previewOfficeFile: (...a: unknown[]) => hoisted.previewOfficeFile(...a),
  batchDownloadFiles: (...a: unknown[]) => hoisted.batchDownloadFiles(...a)
}))

vi.mock('@/plugins/modal', () => ({
  default: {
    msgError: (...a: unknown[]) => hoisted.msgError(...a),
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a),
    msgWarning: (...a: unknown[]) => hoisted.msgWarning(...a),
    confirm: vi.fn(),
    loading: vi.fn(),
    closeLoading: vi.fn(),
    updateLoading: vi.fn()
  }
}))

vi.mock('@/plugins/download', () => ({
  default: { name: vi.fn() }
}))

vi.mock('@/api/upload', () => ({ shouldChunk: () => false, uploadFileChunked: vi.fn() }))
vi.mock('@/utils/clipboard', () => ({ copyText: async () => true }))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import FilePage from './index.vue'

const stubs = {
  'right-toolbar': true,
  pagination: true,
  'list-empty': true,
  Transition: false,
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<div />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-date-picker': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-tooltip': { template: '<div><slot /></div>' },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-tag': { template: '<span><slot /></span>' },
  'el-icon': { template: '<div><slot /></div>' },
  'el-image': { template: '<div />' },
  'el-upload': { template: '<div><slot /></div>' },
  'el-alert': { template: '<div><slot /></div>' },
  'el-dialog': { template: '<div><slot /></div>' },
  'el-tabs': { template: '<div><slot /></div>' },
  'el-tab-pane': { template: '<div />' }
}

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', component: { template: '<div />' }, name: 'root' }]
})

function mountPage() {
  const wrapper = mount(FilePage, {
    global: { stubs, directives: { hasPermi: {}, loading: {} }, plugins: [router] }
  })
  return { wrapper, vm: wrapper.vm as unknown as PageVm }
}

interface PreviewData {
  format: string
  truncated: boolean
  blocks: Array<{ kind: string; level: number; text: string; rows: string[][] }>
  sheets: Array<{ name: string; rows: string[][]; truncated: boolean }>
  slides: Array<{ index: number; paragraphs: string[] }>
}

interface PageVm {
  pdfPreview: { open: boolean }
  textPreview: { open: boolean }
  officePreview: { open: boolean; loading: boolean; name: string; data: PreviewData | null }
  officeSheetTab: string | number
  activeOfficeSheet: { name: string; rows: string[][] } | null
  handleOfficePreview: (row: { fileName: string }) => Promise<void>
  handlePdfPreview: (row: { fileName: string }) => Promise<void>
}

function docxPreview(text: string): { code: number; msg: string; data: PreviewData } {
  return {
    code: 200,
    msg: 'ok',
    data: {
      format: 'docx',
      truncated: false,
      blocks: [{ kind: 'paragraph', level: 0, text, rows: [] }],
      sheets: [],
      slides: []
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listFiles.mockResolvedValue({ rows: [], total: 0 })
})

describe('文件页 Office 在线预览生命周期（b629）', () => {
  it('① 连点两个文件、旧响应晚到：旧响应不得覆盖新文档，旧请求被 abort', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    const signals: Record<string, AbortSignal | undefined> = {}
    let finishA!: (value: unknown) => void
    let finishB!: (value: unknown) => void
    hoisted.previewOfficeFile.mockImplementation((name: string, signal?: AbortSignal) => {
      signals[name] = signal
      return name === 'a.docx'
        ? new Promise((resolve) => (finishA = resolve))
        : new Promise((resolve) => (finishB = resolve))
    })

    void vm.handleOfficePreview({ fileName: 'a.docx' })
    await flushPromises()
    void vm.handleOfficePreview({ fileName: 'b.docx' })
    await flushPromises()

    expect(signals['a.docx']).toBeInstanceOf(AbortSignal)
    expect(signals['a.docx']?.aborted).toBe(true)
    expect(signals['b.docx']?.aborted).toBe(false)
    expect(vm.officePreview.name).toBe('b.docx')
    expect(vm.officePreview.loading).toBe(true)

    finishB(docxPreview('新文档'))
    await flushPromises()
    expect(vm.officePreview.data?.blocks[0].text).toBe('新文档')
    expect(vm.officePreview.loading).toBe(false)

    finishA(docxPreview('旧文档'))
    await flushPromises()
    expect(vm.officePreview.data?.blocks[0].text, '旧响应不得覆盖后点文件').toBe('新文档')

    wrapper.unmount()
  })

  it('② 打开 Office 预览会收起 PDF/文本预览；卸载时 abort 并清空数据', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    let finish!: (value: unknown) => void
    let signal: AbortSignal | undefined
    hoisted.previewOfficeFile.mockImplementation((_name: string, s?: AbortSignal) => {
      signal = s
      return new Promise((resolve) => (finish = resolve))
    })

    void vm.handleOfficePreview({ fileName: 'report.xlsx' })
    await flushPromises()
    expect(vm.pdfPreview.open).toBe(false)
    expect(vm.textPreview.open).toBe(false)
    expect(signal).toBeInstanceOf(AbortSignal)

    wrapper.unmount()
    expect(signal?.aborted, '页面卸载应中止在途 Office 预览请求').toBe(true)
    finish({
      code: 200,
      msg: 'ok',
      data: {
        format: 'xlsx',
        truncated: false,
        blocks: [],
        sheets: [{ name: 'Sheet1', rows: [['A']], truncated: false }],
        slides: []
      }
    })
    await flushPromises()
    expect(vm.officePreview.data, '卸载后旧响应不得写回数据').toBeNull()
  })

  it('③ 空 data 响应给出提示并关闭弹窗；请求失败时关闭并收尾 loading', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    hoisted.previewOfficeFile.mockResolvedValueOnce({ code: 200, msg: 'ok', data: null })
    await vm.handleOfficePreview({ fileName: 'empty.docx' })
    expect(hoisted.msgError).toHaveBeenCalledWith('file.tip.officePreviewFailed')
    expect(vm.officePreview.open).toBe(false)
    expect(vm.officePreview.loading).toBe(false)

    hoisted.previewOfficeFile.mockRejectedValueOnce(new Error('bad office file'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await vm.handleOfficePreview({ fileName: 'broken.pptx' })
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
    expect(vm.officePreview.open).toBe(false)
    expect(vm.officePreview.loading).toBe(false)

    wrapper.unmount()
  })

  it('④ xlsx 多工作表时 activeOfficeSheet 跟随 officeSheetTab 切换', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()
    hoisted.previewOfficeFile.mockResolvedValueOnce({
      code: 200,
      msg: 'ok',
      data: {
        format: 'xlsx',
        truncated: false,
        blocks: [],
        sheets: [
          { name: '清单', rows: [['名称']], truncated: false },
          { name: '汇总', rows: [['总计']], truncated: false }
        ],
        slides: []
      }
    })

    await vm.handleOfficePreview({ fileName: 'book.xlsx' })
    expect(vm.activeOfficeSheet?.name).toBe('清单')
    vm.officeSheetTab = '1'
    expect(vm.activeOfficeSheet?.name).toBe('汇总')
    // 越界页签回退到首个工作表，避免空白弹窗
    vm.officeSheetTab = '99'
    expect(vm.activeOfficeSheet?.name).toBe('清单')

    wrapper.unmount()
  })
})
