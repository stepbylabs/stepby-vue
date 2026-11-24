/**
 * 录制详情抽屉的「失败 / 陈旧 / 竞态」三种界面回归锁（b152）。
 *
 * ## 立的案
 *
 * `views/tool/recording/index.vue::openDetail` 改造前只写 `v-if="detail"` 一支，且
 * `reloadDetail` 没有任何 catch：
 * - 取数失败 ⇒ 抽屉里**什么都没有**，与"这条录制没有步骤"逐像素同形（前言 ㉗/㊷①）；
 * - 从 A 换到 B 时**没有丢快照**：B 在飞或失败期间，屏幕上还是 A 的名字与步骤，
 *   用户据此改错了对象（`updateStep` / `clearSteps` 用的正是 `detailRecordingId`）；
 * - 两次连点（先 A 后 B）会让**后到的 A 响应**盖掉 B 的抽屉（b119 的同一条竞态）。
 *
 * ## 本文件判六件事（每条都对着一个相反的动作）
 *
 * ① 失败且从未读到 ⇒ 错误条可见且说的是「加载失败」，`detail` 一支不渲染；
 * ② 换身份期间屏上**不得**残留上一条的名字（快照先丢）；
 * ③ 失败但旧数据仍在屏 ⇒ 错误条说的是「陈旧数据」，且旧值**不得**被清空（㊷①：
 *    "失败且已有旧值"与"失败且从未成功"是两种界面，不是两种文案）；
 * ④ 重试成功 ⇒ 错误条消失、详情渲染（防"永远禁用的假修复"）；
 * ⑤ 后发先回 ⇒ A 的迟到成功响应不得写进 B 的抽屉，也不得把 B 的在途态改写；
 * ⑥ HTTP 200 但载荷为空 ⇒ 同样算"没读到"（不得用空白冒充"这条录制没有详情"）。
 *
 * ## 为什么用 `vm.openDetail` 而不是点行内按钮
 *
 * 行内按钮在 `el-table-column` 的**作用域插槽**里，测试桩不渲染 scoped slot 的行迭代
 * （真实链路已由 main F158/F159 与 deep 的录制模块在真浏览器里逐条判过）。本文件的对象是
 * "失败之后屏幕上是什么"，与按钮可达性无关，因此直接驱动处理器；按钮可达性由那两个套件负责。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { OpRecording, OpRecordingDetail } from '@/api/tool/recording'

const hoisted = vi.hoisted(() => ({
  listRecording: vi.fn(),
  getRecording: vi.fn(),
  listRuns: vi.fn()
}))

vi.mock('@/store/modules/recordingCommand', () => ({
  // b319 起两页挂载 RecordingCommandManager/工作台任务卡 → setup 期即取本 store；
  // 本夹具不装 pinia，模块级 mock 拦在 pinia 之前（与其余 store mock 同款风格）。
  default: () => ({
    commands: [],
    loaded: true,
    loading: false,
    workbenchCommands: () => [],
    commandsForRoute: () => [],
    load: () => Promise.resolve(),
    execute: () => Promise.resolve(null),
    clearLocal: () => {}
  })
}))

vi.mock('@/api/tool/recording', () => ({
  listRecording: (...a: unknown[]) => hoisted.listRecording(...a),
  getRecording: (...a: unknown[]) => hoisted.getRecording(...a),
  listRuns: (...a: unknown[]) => hoisted.listRuns(...a),
  addRecording: vi.fn(),
  updateRecording: vi.fn(),
  delRecording: vi.fn(),
  clearSteps: vi.fn(),
  delStep: vi.fn(),
  updateStep: vi.fn(),
  exportScript: vi.fn(),
  importRecording: vi.fn(),
  replayRecording: vi.fn(),
  getRun: vi.fn()
}))

vi.mock('@/utils/permission', () => ({ checkPermi: () => true }))
vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})
vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  ElMessageBox: {
    confirm: vi.fn(() => Promise.resolve()),
    prompt: vi.fn(() => Promise.resolve({ value: '' }))
  }
}))
// b172：页面新增了深链落点（useRoute/useRouter）。query 为空 ⇒ onMounted 的
// 深链分支直接 early-return，不影响本文件关心的抽屉失败/竞态界面。
// 局部 mock：页面 import 链会拉起真实的 @/router（内部调 createRouter），
// 整体替换会把 createRouter 一起抹掉。
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => ({ query: {} }),
    useRouter: () => ({ replace: vi.fn().mockResolvedValue(undefined) })
  }
})

import RecordingPage from './index.vue'

const stubs = {
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-button': {
    props: ['disabled', 'loading'],
    emits: ['click'],
    template: '<button class="btn-stub" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': {
    props: ['title'],
    template: '<div class="alert-stub"><span class="alert-title">{{ title }}</span><slot /></div>'
  },
  'el-tag': { template: '<span><slot /></span>' },
  'el-tooltip': { template: '<span><slot /></span>' },
  'el-table': { props: ['data'], template: '<div class="table-stub"><slot /></div>' },
  'el-table-column': { template: '<div />' },
  'el-pagination': { template: '<div />' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-radio-group': { template: '<div><slot /></div>' },
  'el-radio': { template: '<label><slot /></label>' },
  'el-radio-button': { template: '<span><slot /></span>' },
  'el-input-number': { template: '<input />' },
  'el-dropdown': { template: '<div><slot /></div>' },
  'el-dropdown-menu': { template: '<div><slot /></div>' },
  'el-dropdown-item': { template: '<div><slot /></div>' },
  'right-toolbar': { template: '<div />' },
  pagination: { template: '<div />' },
  'el-switch': { template: '<div />' },
  'el-empty': { template: '<div class="empty-stub"><slot /></div>' },
  'el-drawer': {
    props: ['modelValue', 'title'],
    template: '<div v-if="modelValue" class="drawer-stub"><slot /></div>'
  },
  'el-descriptions': { template: '<div class="desc-stub"><slot /></div>' },
  'el-descriptions-item': {
    props: ['label'],
    template: '<div class="desc-item" :data-label="label"><slot /></div>'
  },
  'el-dialog': {
    props: ['modelValue'],
    template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>'
  },
  'list-empty': { props: ['loadError'], template: '<div class="list-empty-stub" />' }
}

/** 挂起的取数：把"在飞"做成可控事实，而不是靠时序碰运气 */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function detailOf(id: number, name: string): OpRecordingDetail {
  return {
    recordingId: id,
    name,
    description: null,
    source: 'manual',
    status: '0',
    stepCount: 1,
    lastRunStatus: null,
    lastRunTime: null,
    ownerId: null,
    ownerName: 'it-owner',
    createTime: null,
    updateTime: null,
    steps: [{ stepId: id * 10, recordingId: id, seq: 1, method: 'GET', path: `/it/${name}` }]
  }
}

function rowOf(id: number, name: string): OpRecording {
  return {
    recordingId: id,
    name,
    description: null,
    source: 'manual',
    status: '0',
    stepCount: 1,
    lastRunStatus: null,
    lastRunTime: null,
    ownerId: null,
    ownerName: 'it-owner'
  }
}

/** 抽屉里"名称"这一格的实测文本（取 `data-label` 定位，不读整页文本——前言 ㉗①） */
function nameCell(wrapper: ReturnType<typeof mount>): string {
  const cell = wrapper.findAll('.desc-item').find((c) => c.attributes('data-label') === 'recording.name')
  return cell ? cell.text() : ''
}

function drawerErrorTitle(wrapper: ReturnType<typeof mount>): string | null {
  const alert = wrapper.find('[data-test="recording-detail-load-error"]')
  if (!alert.exists()) return null
  const title = alert.find('.alert-title')
  return title.exists() ? title.text().trim() : null
}

function openDetail(wrapper: ReturnType<typeof mount>, row: OpRecording) {
  const vm = wrapper.vm as unknown as { openDetail: (r: OpRecording) => Promise<void> }
  return vm.openDetail(row)
}

function reloadDetail(wrapper: ReturnType<typeof mount>) {
  const vm = wrapper.vm as unknown as { reloadDetail: () => Promise<void> }
  return vm.reloadDetail()
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listRecording.mockReset()
  hoisted.getRecording.mockReset()
  hoisted.listRuns.mockReset()
  hoisted.listRecording.mockResolvedValue({ rows: [], total: 0 })
  hoisted.listRuns.mockResolvedValue({ data: [] })
})

function mountPage() {
  return mount(RecordingPage, {
    global: { stubs, directives: { loading: {}, hasPermi: {} } }
  })
}

describe('录制详情抽屉：失败、陈旧与竞态必须是三种界面', () => {
  it('① 取数失败且从未读到 ⇒ 错误条说「加载失败」，详情一支不渲染', async () => {
    hoisted.getRecording.mockRejectedValue(new Error('boom'))
    const wrapper = mountPage()
    await flushPromises()

    await openDetail(wrapper, rowOf(101, 'A'))
    await flushPromises()

    expect(drawerErrorTitle(wrapper)).toBe('recording.detailLoadFailed')
    // 「没加载出来」不得显示成「这条录制没有内容」：详情区（含表头）必须整块缺席
    expect(wrapper.find('.desc-stub').exists()).toBe(false)
  })

  it('② 换身份期间不得残留上一条的名字（快照先丢）', async () => {
    hoisted.getRecording.mockResolvedValue({ data: detailOf(201, 'A') })
    const wrapper = mountPage()
    await flushPromises()
    await openDetail(wrapper, rowOf(201, 'A'))
    await flushPromises()
    expect(nameCell(wrapper)).toContain('A')

    // 换到 B：让 B 的取数挂在半空，此刻屏幕上**不该**还能读到 A
    const gate = deferred<{ data: OpRecordingDetail }>()
    hoisted.getRecording.mockImplementation((id: number) =>
      id === 202 ? gate.promise : Promise.resolve({ data: detailOf(201, 'A') })
    )
    const pending = openDetail(wrapper, rowOf(202, 'B'))
    await flushPromises()

    expect(nameCell(wrapper)).toBe('')
    expect(wrapper.find('.desc-stub').exists()).toBe(false)

    gate.resolve({ data: detailOf(202, 'B') })
    await pending
    await flushPromises()
    expect(nameCell(wrapper)).toContain('B')
  })

  it('③ 刷新同一条失败但旧数据仍在屏 ⇒ 说「陈旧数据」而不是清空成空态', async () => {
    hoisted.getRecording.mockResolvedValue({ data: detailOf(301, 'C') })
    const wrapper = mountPage()
    await flushPromises()
    await openDetail(wrapper, rowOf(301, 'C'))
    await flushPromises()
    expect(nameCell(wrapper)).toContain('C')

    hoisted.getRecording.mockRejectedValueOnce(new Error('network'))
    await reloadDetail(wrapper)
    await flushPromises()

    expect(drawerErrorTitle(wrapper)).toBe('common.staleDataHint')
    // 旧值必须**留在屏上**（㊷①：清空成空态同时冒充了"没有数据"和"加载完成"）
    expect(nameCell(wrapper)).toContain('C')
  })

  it('④ 重试成功 ⇒ 错误条消失且详情渲染（防"永远禁用"的假修复）', async () => {
    hoisted.getRecording.mockRejectedValueOnce(new Error('first'))
    const wrapper = mountPage()
    await flushPromises()
    await openDetail(wrapper, rowOf(401, 'D'))
    await flushPromises()
    expect(drawerErrorTitle(wrapper)).toBe('recording.detailLoadFailed')

    hoisted.getRecording.mockResolvedValueOnce({ data: detailOf(401, 'D') })
    const retry = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.retry'))
    expect(retry, '失败条里必须有可点的重试入口').toBeTruthy()
    await retry!.trigger('click')
    await flushPromises()

    expect(drawerErrorTitle(wrapper)).toBeNull()
    expect(nameCell(wrapper)).toContain('D')
  })

  it('⑤ 后发先回：A 的迟到成功响应不得写进 B 的抽屉', async () => {
    const gateA = deferred<{ data: OpRecordingDetail }>()
    const gateB = deferred<{ data: OpRecordingDetail }>()
    hoisted.getRecording.mockImplementation((id: number) => (id === 501 ? gateA.promise : gateB.promise))
    const wrapper = mountPage()
    await flushPromises()

    const pendingA = openDetail(wrapper, rowOf(501, 'A'))
    const pendingB = openDetail(wrapper, rowOf(502, 'B'))
    gateB.resolve({ data: detailOf(502, 'B') })
    await pendingB
    await flushPromises()
    expect(nameCell(wrapper)).toContain('B')

    // A 的后发响应到达：既不得改写数据，也不得把已经落定的 B 抽屉打回错误态
    gateA.resolve({ data: detailOf(501, 'A') })
    await pendingA
    await flushPromises()

    expect(nameCell(wrapper)).toContain('B')
    expect(drawerErrorTitle(wrapper)).toBeNull()
  })

  it('⑥ HTTP 200 但载荷为空同样算"没读到"：不得用空白冒充"没有详情"', async () => {
    hoisted.getRecording.mockResolvedValue({ data: null })
    const wrapper = mountPage()
    await flushPromises()

    await openDetail(wrapper, rowOf(601, 'E'))
    await flushPromises()

    expect(drawerErrorTitle(wrapper)).toBe('recording.detailLoadFailed')
    expect(wrapper.find('.desc-stub').exists()).toBe(false)
  })
})
