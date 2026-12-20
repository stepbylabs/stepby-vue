/**
 * ExcelImportDialog 导入结局接线回归锁（b201）。
 *
 * 立项缺口：部分成功（后端已把成功行写入事务、只把校验失败行列进 errorList）时，
 * 旧实现把 emit('success') 卡在 `errorList.length === 0` 分支内 ⇒ 父组件 getList() 不执行，
 * 用户眼前列表不出现刚导入成功的数据，界面与库不一致（写侧结局与刷新订阅者接线缺失）。
 *
 * 这两条测试是可证伪的：把 emit('success') 移回全成功分支内，第一条立刻变红。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('@/composables/useDialogDirtyGuard', () => ({
  useDialogDirtyGuard: () => ({ beforeClose: vi.fn(), cancel: vi.fn() })
}))
vi.mock('@/utils/request', () => ({ download: vi.fn() }))
vi.mock('@/utils/uploadRequest', () => ({ uploadViaRequest: vi.fn() }))
vi.mock('@/plugins/modal', () => ({ default: { msgError: vi.fn() } }))

import ExcelImportDialog from './index.vue'
import { uploadViaRequest } from '@/utils/uploadRequest'
import { download } from '@/utils/request'

const uploadMock = vi.mocked(uploadViaRequest)
const downloadMock = vi.mocked(download)

const i18n = createI18n({
  legacy: false,
  locale: 'zh',
  messages: {
    zh: {
      excelImport: {
        dragText: 'drag',
        clickUpload: 'click',
        tip: 'tip',
        downloadTemplate: 'template',
        confirm: 'ok',
        cancel: 'cancel',
        title: 'import',
        updateSupportLabel: 'update',
        updateSupportDenied: '当前账号缺少编辑权限，不能覆盖更新',
        importResult: 'result',
        fileTypeError: 'fileType',
        successCount: '成功 {success}，失败 {error}',
        retryWithUpdateHint: '成功的记录已入库，重试请勾选覆盖更新',
        allSuccess: 'all success',
        errorTitle: 'errors',
        noError: 'no error',
        column: { rowNum: '#', error: 'error' }
      },
      common: { failed: 'failed' }
    }
  }
})

const stubs = {
  'el-dialog': { name: 'ElDialog', emits: ['close'], template: '<div><slot /><slot name="footer" /></div>' },
  'el-upload': {
    name: 'ElUpload',
    props: ['httpRequest'],
    template: '<div><slot /><slot name="tip" /></div>',
    methods: { clearFiles: vi.fn(), submit: vi.fn() }
  },
  'el-icon': { template: '<i><slot /></i>' },
  'upload-filled': { template: '<i />' },
  'el-checkbox': {
    props: ['disabled', 'modelValue'],
    template: '<label :data-disabled="String(!!disabled)"><slot /></label>'
  },
  'el-link': { template: '<a><slot /></a>' },
  'el-alert': { template: '<div :title="title"><slot /></div>', props: ['title', 'type'] },
  'el-table': { template: '<div><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-button': { template: '<button><slot /></button>' }
}

function factory(propsOverride: Record<string, unknown> = {}) {
  return mount(ExcelImportDialog, {
    props: { action: '/system/user/importData', ...propsOverride },
    global: { plugins: [i18n], stubs }
  })
}

/** 模拟后端「部分成功」响应：2 行入库、1 行校验失败 */
function partialResponse() {
  return {
    code: 200,
    msg: 'ok',
    data: { success: 2, errorList: [{ rowNum: 3, error: '用户名已存在' }] }
  }
}

describe('ExcelImportDialog 导入结局接线（b201）', () => {
  beforeEach(() => vi.clearAllMocks())

  it('部分成功时仍 emit(success) —— 成功行已入库，列表必须刷新', async () => {
    const w = factory()
    ;(w.vm as unknown as { handleSuccess: (r: unknown) => void }).handleSuccess(partialResponse())
    await nextTick()
    const emitted = w.emitted('success')
    expect(emitted, '部分成功必须通知父组件刷新（旧实现这里为 undefined，即缺陷）').toBeTruthy()
    expect(emitted).toHaveLength(1)
  })

  it('部分成功时对话框保持打开并给出「勾选覆盖更新」引导', async () => {
    const w = factory()
    ;(w.vm as unknown as { handleSuccess: (r: unknown) => void }).handleSuccess(partialResponse())
    await nextTick()
    // 失败明细行存在 ⇒ 对话框不自动关闭（visible 仍为 true，由父组件 v-model 控制）
    // el-alert 的 title 经 attribute 传递（stub 渲染为 :title），故查 html 而非 text
    expect(w.html()).toContain('成功的记录已入库')
    // resultMessage 也是 el-alert 的 title，成功计数如实呈现
    expect(w.html()).toContain('成功 2')
  })

  it('b267：EP on-success 后的 nextTick(on-change, status=success) 不得清空部分成功结果', async () => {
    // 真实链路（element-plus use-handlers.mjs）：上传成功先 file.status='success'
    // + props.onSuccess（handleSuccess 写入结果），再 nextTick(props.onChange) 把同一
    // success 文件再回调一次。旧 handleFileChange 无条件清空 ⇒ 数据已入库、列表已刷新，
    // 用户却看到空白弹窗，无法修正失败行。b201 只测了直接调 handleSuccess，漏了这条链。
    const w = factory()
    const vm = w.vm as unknown as {
      handleSuccess: (r: unknown) => void
      handleFileChange: (f: { status: string; uid: number }) => void
    }
    vm.handleSuccess(partialResponse())
    await nextTick()
    expect(w.html()).toContain('成功的记录已入库') // 基线：引导先可见

    vm.handleFileChange({ status: 'success', uid: 1 }) // EP 紧随 onSuccess 的 onChange
    await nextTick()
    expect(w.html()).toContain('成功的记录已入库') // 变异：无条件清空时此行红
    expect(w.html()).toContain('成功 2')
  })

  it('上传接受类型与后端一致：只允许 .xlsx（.xls 会被后端 400）', () => {
    // b225：后端 `import_data` 只收 `.xlsx`（扩展名二次校验），而选择器此前写着
    // `accept=".xlsx, .xls"` —— 用户能选一个必然失败的文件，错误还得上传完才看到。
    const here = path.dirname(fileURLToPath(import.meta.url))
    const src = fs.readFileSync(path.join(here, 'index.vue'), 'utf8')
    expect(src).toContain('accept=".xlsx"')
    expect(src).not.toContain('accept=".xlsx, .xls"')
  })

  it('b294：错误表表头配色随主题切换（不得硬编码浅色 hex）', () => {
    // 暗色模式下 #f5f7fa 浅底压浅字 ⇒ 表头不可读；内联样式优先级高于主题 CSS 变量，
    // 必须直接用 CSS 变量让 Element Plus 暗色主题接管背景与文字色。
    const here = path.dirname(fileURLToPath(import.meta.url))
    const src = fs.readFileSync(path.join(here, 'index.vue'), 'utf8')
    expect(src).not.toContain('header-cell-style="{ background: \'#f5f7fa\' }"')
    const headerStyle = /:header-cell-style="([^"]+)"/.exec(src)?.[1] ?? ''
    expect(headerStyle).toContain('var(--el-fill-color-light)')
    expect(headerStyle).toContain('var(--el-table-header-text-color)')
  })

  it('全部成功时 emit(success) 恰好一次（防重复刷新回归）', async () => {
    const w = factory()
    ;(w.vm as unknown as { handleSuccess: (r: unknown) => void }).handleSuccess({
      code: 200,
      msg: 'ok',
      data: { success: 5, errorList: [] }
    })
    await nextTick()
    expect(w.emitted('success')).toHaveLength(1)
  })

  it('零成功全失败时不 emit(success)（无数据变更就不刷新）', async () => {
    const w = factory()
    ;(w.vm as unknown as { handleSuccess: (r: unknown) => void }).handleSuccess({
      code: 200,
      msg: 'ok',
      data: { success: 0, errorList: [{ rowNum: 1, error: 'x' }] }
    })
    await nextTick()
    expect(w.emitted('success')).toBeUndefined()
  })

  it('b496：关闭对话框会 abort 在途导入，不再让请求在后台跑完写库', async () => {
    let captured: AbortSignal | undefined
    uploadMock.mockImplementation((_options, init) => {
      captured = init.signal
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('import aborted', 'AbortError')))
      })
    })
    const w = factory()
    const httpRequest = w.findComponent({ name: 'ElUpload' }).props('httpRequest') as (
      options: unknown
    ) => Promise<unknown>
    const pending = httpRequest({
      file: new File(['x'], 'users.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }),
      data: {},
      onSuccess: vi.fn(),
      onError: vi.fn()
    })
    // 先挂拒绝处理器：handleClose 会同步 abort，避免 Vitest 把中间态当 unhandled rejection
    const settled = pending.then(
      () => null,
      (err: unknown) => err
    )
    await nextTick()
    expect(captured, '导入请求必须把生命周期 signal 传给 uploadViaRequest').toBeDefined()

    w.findComponent({ name: 'ElDialog' }).vm.$emit('close')
    expect(captured?.aborted, '关闭导入对话框必须中断在途请求').toBe(true)
    await expect(settled).resolves.toMatchObject({ name: 'AbortError' })
    w.unmount()
  })

  it('b655：无编辑权限时禁用覆盖更新、提示原因、请求不上送 updateSupport=1 且不显示误导性重试提示', async () => {
    uploadMock.mockResolvedValue({
      failed: false,
      response: { code: 200, msg: 'ok', data: { success: 1, errorList: [] } }
    } as never)
    const w = factory({ allowUpdate: false })
    expect(w.html()).toContain('当前账号缺少编辑权限')
    expect(w.find('[data-disabled="true"]').exists(), '无编辑权限时覆盖更新复选框必须禁用').toBe(true)

    // 即使内部开关被置 true，有效值仍为 false（请求只带 updateSupport=0）
    ;(w.vm as unknown as { updateSupport: boolean }).updateSupport = true
    await nextTick()
    const httpRequest = w.findComponent({ name: 'ElUpload' }).props('httpRequest') as (
      options: unknown
    ) => Promise<unknown>
    await httpRequest({
      file: new File(['x'], 'users.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }),
      data: {},
      onSuccess: vi.fn(),
      onError: vi.fn()
    })
    const init = uploadMock.mock.calls[0][1] as unknown as { params: { updateSupport: number } }
    expect(init.params.updateSupport, '无编辑权限时不得请求覆盖更新（后端 403）').toBe(0)

    // 部分成功时无编辑权限无法“勾选覆盖重传”，不得给出会诱导 403 的提示
    ;(w.vm as unknown as { handleSuccess: (r: unknown) => void }).handleSuccess(partialResponse())
    await nextTick()
    expect(w.html()).toContain('成功 2')
    expect(w.html()).not.toContain('成功的记录已入库')
  })

  it('b608：模板下载同拍双击只发起一次请求并保持 loading，结束后释放', async () => {
    let finishDownload!: (ok: boolean) => void
    downloadMock.mockReturnValue(new Promise<boolean>((resolve) => (finishDownload = resolve)))
    const w = factory({ templateAction: '/system/user/importTemplate' })
    const vm = w.vm as unknown as { handleDownloadTemplate: () => void; templateDownloading: boolean }

    vm.handleDownloadTemplate()
    vm.handleDownloadTemplate()
    await nextTick()

    expect(downloadMock).toHaveBeenCalledTimes(1)
    expect(vm.templateDownloading, '模板下载在途时按钮必须处于 loading').toBe(true)

    finishDownload(true)
    await flushPromises()
    expect(vm.templateDownloading, '结束后必须释放同步闸').toBe(false)
  })
})
