/**
 * 文件页 PDF 预览的 objectURL 生命周期（b154 项4）。
 *
 * ## 立的案
 * 改造前 `handlePdfPreview` 起手写的是 `pdfPreview.url = ''`——**只丢句柄，不 revoke**，
 * 于是每换一个文件预览，上一份 PDF 的全部字节就永久挂在浏览器的 objectURL 表上，直到文档卸载。
 * 连点两个文件还叠了第二件事：先发的响应后到，会把**后点那个**的 `url` 覆盖成前一个文件的
 * PDF（标题与内容对不上），而覆盖本身又是一次"丢句柄"——同一份字节泄漏两遍。
 *
 * 第三条更隐蔽：**在途时用户关掉框**。`@closed` 触发时 `url` 还是空串 ⇒ 一次 revoke 都没发生；
 * 响应随后到达并造出 objectURL，而这一次没有人再为它调 revoke（下一次预览只会把它覆盖掉）。
 * 正确动作不是"造出来再回收"，而是**根本不要造**。
 *
 * ## 为什么是页面级而不是静态守卫
 * `blobDownload.guard.test.ts` 已经钉住"这个文件里 createObjectURL 与 revokeObjectURL 都在册"，
 * 但"在册"判不出**顺序与条件**——本批的四条缺陷没有一条是"少写了一句 revoke"，
 * 全都是"revoke 发生在错误的时机或错误的分支上"。时机只能由真实挂载 + 真实 promise 时序判（㉓）。
 *
 * ## 缓存页那一半（与项1/项2/项3 同一口径）
 * 关页签、缓存被回收 ⇒ `onBeforeUnmount`，此时框可能还开着，`@closed` 一次都不会触发 ⇒ 必须回收；
 * **失活（deactivated）不回收**——用户回来时框还在、`url` 还得能用。这两个方向刻意相反，
 * 都有用例钉着，少了任何一条都会在下一个批次被"顺手统一"掉。
 *
 * ## 桩的还原本身也判（b111 ③）
 * `URL.createObjectURL / revokeObjectURL` 在 jsdom 里并不总是存在，所以逐条用例前后各挂一次；
 * 不还原的话后续文件会继承一个"能造 objectURL"的假环境。`afterAll` 那条断言判的是
 * "还原真的执行了"，不是"我调用了还原函数"。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const hoisted = vi.hoisted(() => ({
  listFiles: vi.fn(),
  uploadFile: vi.fn(),
  downloadFileBlob: vi.fn(),
  msgError: vi.fn(),
  msgSuccess: vi.fn(),
  msgWarning: vi.fn(),
  downloadName: vi.fn()
}))

vi.mock('@/api/system/file', () => ({
  listFiles: (...a: unknown[]) => hoisted.listFiles(...a),
  uploadFile: (...a: unknown[]) => hoisted.uploadFile(...a),
  deleteFile: vi.fn(),
  downloadFileBlob: (...a: unknown[]) => hoisted.downloadFileBlob(...a)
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
  default: { name: (...a: unknown[]) => hoisted.downloadName(...a) }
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

/**
 * 真实路由上下文：`useCrudTable` 在拿不到 router 时降级为 null（生产码两条路都合规），
 * 但降级会让 Vue 打 `injection "Symbol(router)" not found`，把"夹具缺前置"混进真实告警里。
 * 挂一个 memory router ⇒ 夹具形状等于生产形状（㉓），stderr 只剩值得看的行。
 */
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', component: { template: '<div />' }, name: 'root' }]
})
function mountGlobal() {
  return { stubs, directives: { hasPermi: {}, loading: {} }, plugins: [router] }
}

// ── objectURL 通道（jsdom 不提供，逐条用例挂/还原）────────────────────────────
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
/** 造出来的句柄账：`{ url, from }` —— from 是这份 blob 来自哪个文件 */
let created: Array<{ url: string; from: string }> = []
/** 回收账 */
let revoked: string[] = []
let seq = 0

type TaggedBlob = Blob & { __from: string }
function fakeBlob(from: string): Blob {
  return { __from: from } as unknown as Blob
}

interface PageVm {
  handlePdfPreview: (row: { fileName: string }) => Promise<void>
  handleTextPreview: (row: { fileName: string }) => Promise<void>
  handleUpload: (options: { file: File }) => Promise<void>
  cancelPreviewIfCurrent: (kind: 'pdf' | 'text' | 'office') => void
  pdfPreview: { open: boolean; loading: boolean; url: string; name: string }
  textPreview: { open: boolean; loading: boolean; name: string; content: string; truncated: boolean }
}

function mountPage(): { wrapper: ReturnType<typeof mount>; vm: PageVm } {
  const wrapper = mount(FilePage, { global: mountGlobal() })
  return { wrapper, vm: wrapper.vm as unknown as PageVm }
}

beforeEach(() => {
  vi.clearAllMocks()
  created = []
  revoked = []
  seq = 0
  hoisted.listFiles.mockResolvedValue({ rows: [], total: 0 })
  URL.createObjectURL = ((blob: Blob) => {
    const url = `blob:mock/${++seq}`
    created.push({ url, from: (blob as TaggedBlob).__from })
    return url
  }) as typeof URL.createObjectURL
  URL.revokeObjectURL = ((url: string) => {
    revoked.push(url)
  }) as typeof URL.revokeObjectURL
})

afterEach(() => {
  URL.createObjectURL = original.create
  URL.revokeObjectURL = original.revoke
})

afterAll(() => {
  // 「我调用了还原」与「环境真的回到原样」是两件事（b111 ③）
  expect(URL.createObjectURL).toBe(original.create)
  expect(URL.revokeObjectURL).toBe(original.revoke)
})

describe('文件页 PDF 预览：一次预览一份 objectURL，且只有"这次请求"能写屏', () => {
  it('① 连点两个文件、先发后到：屏上是后点那个的 PDF，旧响应连 objectURL 都不造', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    let finishA!: (b: Blob) => void
    let finishB!: (b: Blob) => void
    hoisted.downloadFileBlob.mockImplementation((name: string) =>
      name === 'a.pdf'
        ? new Promise<Blob>((resolve) => (finishA = resolve))
        : new Promise<Blob>((resolve) => (finishB = resolve))
    )

    void vm.handlePdfPreview({ fileName: 'a.pdf' })
    void vm.handlePdfPreview({ fileName: 'b.pdf' })
    await flushPromises()

    expect(hoisted.downloadFileBlob).toHaveBeenCalledWith('a.pdf', expect.any(AbortSignal))
    expect(hoisted.downloadFileBlob).toHaveBeenCalledWith('b.pdf', expect.any(AbortSignal))
    expect(vm.pdfPreview.name, '标题跟的是最后一次点击').toBe('b.pdf')
    expect(vm.pdfPreview.loading, '两次都在飞 ⇒ 仍是在加载').toBe(true)

    // 后发的先到：正常落地
    finishB(fakeBlob('b.pdf'))
    await flushPromises()
    expect(created, '后点那个必须造出一枚句柄').toEqual([{ url: 'blob:mock/1', from: 'b.pdf' }])
    expect(vm.pdfPreview.url).toBe('blob:mock/1')
    expect(vm.pdfPreview.loading, '最后一次请求已回 ⇒ 骨架屏必须关掉').toBe(false)

    // 先发的后到：既不得覆盖内容，也不得多造一枚（那既是串台也是第二份泄漏）
    finishA(fakeBlob('a.pdf'))
    await flushPromises()
    expect(vm.pdfPreview.url, '旧响应把新结果顶掉 = 标题与 PDF 对不上').toBe('blob:mock/1')
    expect(vm.pdfPreview.name).toBe('b.pdf')
    expect(created.length, '旧响应不得造句柄（造出来没有人会 revoke 它）').toBe(1)
    expect(vm.pdfPreview.loading, '旧请求不得改动新请求的收尾状态').toBe(false)

    wrapper.unmount()
  })

  it('①b 旧请求先回、新请求还在飞：骨架屏不得被旧请求关掉（b119 义务 2 的收尾半边）', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    let finishA!: (b: Blob) => void
    let finishB!: (b: Blob) => void
    hoisted.downloadFileBlob.mockImplementation((name: string) =>
      name === 'a.pdf'
        ? new Promise<Blob>((resolve) => (finishA = resolve))
        : new Promise<Blob>((resolve) => (finishB = resolve))
    )

    void vm.handlePdfPreview({ fileName: 'a.pdf' })
    void vm.handlePdfPreview({ fileName: 'b.pdf' })
    await flushPromises()

    // 先发的这一条**先到**：此刻屏上仍在等后点那个 ⇒ 它连"落地"的资格都没有
    finishA(fakeBlob('a.pdf'))
    await flushPromises()
    expect(
      vm.pdfPreview.loading,
      '旧请求在 finally 里不判票 ⇒ 新请求的骨架屏被提前关掉，屏上是一片空白加"已经加载完"的错觉'
    ).toBe(true)
    expect(created, '旧请求不得造句柄').toEqual([])
    expect(vm.pdfPreview.url).toBe('')

    finishB(fakeBlob('b.pdf'))
    await flushPromises()
    expect(vm.pdfPreview.loading).toBe(false)
    expect(created).toEqual([{ url: 'blob:mock/1', from: 'b.pdf' }])

    wrapper.unmount()
  })

  it('①c 连点两个文件：前一个在飞请求被 abort，不再后台下载整份 PDF', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    const signals: Record<string, AbortSignal | undefined> = {}
    let finishA!: (b: Blob) => void
    let finishB!: (b: Blob) => void
    hoisted.downloadFileBlob.mockImplementation((name: string, signal?: AbortSignal) => {
      signals[name] = signal
      return name === 'a.pdf'
        ? new Promise<Blob>((resolve) => (finishA = resolve))
        : new Promise<Blob>((resolve) => (finishB = resolve))
    })

    void vm.handlePdfPreview({ fileName: 'a.pdf' })
    await flushPromises()
    void vm.handlePdfPreview({ fileName: 'b.pdf' })
    await flushPromises()

    expect(signals['a.pdf'], '第一份 PDF 也必须带 signal').toBeInstanceOf(AbortSignal)
    expect(signals['a.pdf']?.aborted, '票已作废的旧请求不得继续占用带宽').toBe(true)
    expect(signals['b.pdf']?.aborted, '当前这份不能被误伤').toBe(false)

    // 旧响应即使到达也不得造句柄；新响应正常落地
    finishA(fakeBlob('a.pdf'))
    finishB(fakeBlob('b.pdf'))
    await flushPromises()
    expect(vm.pdfPreview.url).toBe('blob:mock/1')
    expect(created).toEqual([{ url: 'blob:mock/1', from: 'b.pdf' }])

    wrapper.unmount()
  })

  it('② 切文件预览：上一枚句柄当场回收，句柄数与在屏文件数一致', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()
    hoisted.downloadFileBlob.mockImplementation((name: string) => Promise.resolve(fakeBlob(name)))

    await vm.handlePdfPreview({ fileName: 'a.pdf' })
    expect(vm.pdfPreview.url).toBe('blob:mock/1')

    await vm.handlePdfPreview({ fileName: 'b.pdf' })

    expect(revoked, '换文件必须先 revoke 上一枚，而不是把句柄抹成空串').toEqual(['blob:mock/1'])
    expect(vm.pdfPreview.url).toBe('blob:mock/2')
    expect(created.map((c) => c.from)).toEqual(['a.pdf', 'b.pdf'])

    wrapper.unmount()
    expect(revoked, '卸载把最后一枚也收掉 ⇒ 在途与在屏的句柄账必须闭合').toEqual(['blob:mock/1', 'blob:mock/2'])
  })

  it('③ 在途时用户关掉框：立即作废票据并 abort 请求，且不造 objectURL（b495 / b707）', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()
    let finish!: (b: Blob) => void
    let signal: AbortSignal | undefined
    hoisted.downloadFileBlob.mockImplementation((_name: string, s?: AbortSignal) => {
      signal = s
      return new Promise<Blob>((resolve) => (finish = resolve))
    })

    void vm.handlePdfPreview({ fileName: 'a.pdf' })
    await flushPromises()
    expect(vm.pdfPreview.open).toBe(true)
    expect(signal?.aborted).toBe(false)

    // 用户关掉对话框（v-model 置 false 触发 @close）：在途请求必须立即中止，不能继续下载整份文件
    vm.pdfPreview.open = false
    vm.cancelPreviewIfCurrent('pdf')
    expect(signal?.aborted, '关框后仍在下载 = 白占带宽（b707）').toBe(true)
    expect(vm.pdfPreview.loading, '关闭后 loading 必须立即落下，不等待被 abort 的请求').toBe(false)

    finish(fakeBlob('a.pdf'))
    await flushPromises()

    expect(created, '没有观众的 blob 不得造句柄').toEqual([])
    expect(revoked).toEqual([])
    expect(vm.pdfPreview.url).toBe('')
    expect(vm.pdfPreview.loading).toBe(false)

    wrapper.unmount()
    expect(revoked, '没有句柄可收 ⇒ 卸载也不得多调一次').toEqual([])
  })

  it('③b 切到文本预览后，旧 PDF 框迟到的 close 不得误伤新请求（b707 槽位判定）', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()
    const signals: Record<string, AbortSignal | undefined> = {}
    const finishes: Record<string, (b: Blob) => void> = {}
    hoisted.downloadFileBlob.mockImplementation((name: string, s?: AbortSignal) => {
      signals[name] = s
      return new Promise<Blob>((resolve) => (finishes[name] = resolve))
    })

    void vm.handlePdfPreview({ fileName: 'old.pdf' })
    await flushPromises()
    void vm.handleTextPreview({ fileName: 'new.txt' })
    await flushPromises()

    expect(signals['old.pdf']?.aborted, '换预览时旧请求已被 abort').toBe(true)
    expect(signals['new.txt']?.aborted, '新请求在途').toBe(false)
    expect(vm.textPreview.loading).toBe(true)

    // 模拟旧 PDF 对话框的 close 事件在新请求启动之后才送达：不得作废/中止文本预览
    vm.cancelPreviewIfCurrent('pdf')
    expect(signals['new.txt']?.aborted, '旧槽位的 close 误伤了新槽位请求').toBe(false)
    expect(vm.textPreview.loading, '旧槽位的 close 不得清掉新槽位 loading').toBe(true)

    // 真正关闭文本预览：只收当前槽位，并立即使 loading 落下
    vm.textPreview.open = false
    vm.cancelPreviewIfCurrent('text')
    expect(signals['new.txt']?.aborted).toBe(true)
    expect(vm.textPreview.loading).toBe(false)

    // 两条被取消的请求即使后到也不得写屏/造句柄
    finishes['old.pdf'](fakeBlob('old.pdf'))
    finishes['new.txt'](fakeBlob('new.txt'))
    await flushPromises()
    expect(created).toEqual([])
    expect(vm.textPreview.content).toBe('')
    wrapper.unmount()
  })

  it('④ 缓存页：失活不回收（回来还要能看），卸载才回收', async () => {
    const Other = defineComponent({ name: 'SwitchedAway', template: '<div />' })
    const showFile = ref(true)
    const Host = defineComponent({
      components: { FilePage, Other },
      template: '<keep-alive><FilePage v-if="showFile" key="file" /><Other v-else key="other" /></keep-alive>',
      setup: () => ({ showFile })
    })

    const wrapper = mount(Host, { global: mountGlobal() })
    const vm = wrapper.findComponent(FilePage).vm as unknown as PageVm
    await flushPromises()
    hoisted.downloadFileBlob.mockImplementation((name: string) => Promise.resolve(fakeBlob(name)))

    await vm.handlePdfPreview({ fileName: 'a.pdf' })
    expect(vm.pdfPreview.url).toBe('blob:mock/1')

    // 切走（deactivated）：实例脱离 DOM 但不卸载 ⇒ url 必须还在，且**不得**回收
    showFile.value = false
    await flushPromises()
    expect(revoked, '失活不是结束：缓存页回来时框还得能显示同一份 PDF').toEqual([])
    expect(vm.pdfPreview.url).toBe('blob:mock/1')

    // 切回来仍在屏上
    showFile.value = true
    await flushPromises()
    expect(vm.pdfPreview.url).toBe('blob:mock/1')

    // 关页签（宿主卸载 ⇒ 缓存子树一起卸载）：`@closed` 一次都不会触发，只能由卸载通道收
    wrapper.unmount()
    expect(revoked).toEqual(['blob:mock/1'])
  })

  it('⑤ 在途时页面销毁：请求被 abort，响应到达也不再造句柄（b495）', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    let finish!: (b: Blob) => void
    let signal: AbortSignal | undefined
    hoisted.downloadFileBlob.mockImplementation((_name: string, s?: AbortSignal) => {
      signal = s
      return new Promise<Blob>((resolve) => (finish = resolve))
    })

    void vm.handlePdfPreview({ fileName: 'a.pdf' })
    await flushPromises()
    expect(signal).toBeInstanceOf(AbortSignal)

    // 关闭页签 / 缓存被回收：onBeforeUnmount 必须先作废票再 abort
    wrapper.unmount()
    expect(signal?.aborted, '已经卸载的页面不得继续下载整份 PDF').toBe(true)

    // 即使底层请求在 abort 之后仍把 blob 交回来，也不能在已销毁的组件里造 objectURL
    finish(fakeBlob('a.pdf'))
    await flushPromises()
    expect(created, '没有观众的 blob 不得造句柄').toEqual([])
    expect(revoked).toEqual([])
  })

  it('⑥ ≤8MB 单请求上传在页面销毁时 abort，且不再弹成功（b495）', async () => {
    const { wrapper, vm } = mountPage()
    await flushPromises()

    let finish!: (v: { code: number; msg: string }) => void
    let signal: AbortSignal | undefined
    hoisted.uploadFile.mockImplementation((_data: unknown, s?: AbortSignal) => {
      signal = s
      return new Promise((resolve) => (finish = resolve))
    })

    void vm.handleUpload({ file: new File(['small'], 'small.txt', { type: 'text/plain' }) })
    await flushPromises()
    expect(signal, '小文件上传也必须接生命周期信号').toBeInstanceOf(AbortSignal)

    wrapper.unmount()
    expect(signal?.aborted, '页面销毁后不得继续上传整包').toBe(true)

    // 即使底层请求在 abort 后仍返回成功，也不能把 toasts/getList 打到已销毁的页面
    finish({ code: 200, msg: 'ok' })
    await flushPromises()
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
  })
})
