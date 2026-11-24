/**
 * 流程设计器「库里的图读不出来」这一档的回归锁（b157 立）。
 *
 * 立的案是前言 69(a) 那一族在**前端派生写侧**的最后一个断面：改造前
 * `parseGraphJson` 把"无法解析的 `graph_json`"折成一个**可编辑的空图**，
 * 于是屏幕上"这个流程没有节点"与"这一版的图我根本没读出来"逐像素同形，
 * 而版本对比那边同样把"有一侧读不出来"说成"两个版本没有差异"。
 * 这一族的代价不是显示错，而是**用户据此做出不可逆动作**（保存覆盖 / 认定版本一致），
 * 与 webhook `subscribed_events`（同批）、b133 的角色授权树同源。
 *
 * 三条方向缺一不可，各挡一种反向修法：
 * ① 读不出来 ⇒ 画布清空 + 原因可见 + **保存默认挡住**（挡住的是"看不见原因"，不是能力）；
 * ② 显式勾选确认 ⇒ 必须有**可达的效果**（骨架真的铺进画布、保存真的发出去），
 *    否则这条出口只是看着像出口的控件（前言 ⑯(c)）；
 * ③ 「真·空流程」与「读不出来」必须是两档（前者走校验文案 `graphInvalid`，后者走 `graphUnreadable`），
 *    以及**合法图必须照常直接保存**——否则"永远禁用"也能满足 ①，那是把缺陷换个方向。
 *
 * 用例一律卸载：本页挂着 `useUnsavedChangesGuard` 的 `beforeunload` 与路由离开钩子，
 * 不卸载会把监听留在 window 上、记账到下一个文件头上（前言 ㊵(c) 的同一条）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  add: vi.fn(),
  edit: vi.fn(),
  publish: vi.fn(),
  submitGraphDoc: vi.fn(),
  remove: vi.fn(),
  confirmAction: vi.fn(),
  msg: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() }
}))

vi.mock('@/api/flow', () => ({
  listFlowDefinitions: (...a: unknown[]) => hoisted.list(...a),
  getFlowDefinition: (...a: unknown[]) => hoisted.get(...a),
  addFlowDefinition: (...a: unknown[]) => hoisted.add(...a),
  editFlowDefinition: (...a: unknown[]) => hoisted.edit(...a),
  publishFlowDefinition: (...a: unknown[]) => hoisted.publish(...a),
  submitGraphDoc: (...a: unknown[]) => hoisted.submitGraphDoc(...a),
  removeFlowDefinition: (...a: unknown[]) => hoisted.remove(...a)
}))

vi.mock('@/utils/confirm', () => ({
  confirmAction: (...a: unknown[]) => hoisted.confirmAction(...a)
}))

vi.mock('element-plus', () => ({
  ElMessage: hoisted.msg,
  ElMessageBox: { confirm: vi.fn() }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      // 键名原样吐出（好判"这一档说了哪句话"），但**插值参数也必须带出来**——
      // 否则"点名是哪一侧版本读不出来"这条判据看不见 ids，等于只判了文案键
      t: (k: string, named?: Record<string, unknown>) => (named ? `${k}|${Object.values(named).join(',')}` : k)
    })
  }
})

import Designer from './index.vue'
import type { FlowDefinition } from '@/api/flow'

const stubs = {
  'el-button': {
    props: ['loading', 'disabled'],
    emits: ['click'],
    template: '<button class="btn" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': { props: ['type'], template: '<div class="alert-stub" :data-type="type"><slot /></div>' },
  // checkbox 必须走真实 change 通道：判据要判的是"勾选这件事确实改了状态并铺进画布"
  'el-checkbox': {
    props: ['modelValue'],
    emits: ['update:modelValue', 'change'],
    template:
      '<label class="cbx"><input type="checkbox" :checked="modelValue" ' +
      "@change=\"$emit('update:modelValue', $event.target.checked); $emit('change', $event.target.checked)\" /></label>"
  },
  // size 必须声明成 prop：落到原生 <input> 上会被当成数字属性 ⇒ DOMException 噪声
  'el-input': {
    props: ['modelValue', 'size'],
    emits: ['update:modelValue'],
    template: '<input class="inp" :value="modelValue" />'
  },
  'el-input-number': {
    props: ['modelValue', 'size'],
    emits: ['update:modelValue'],
    template: '<input type="number" />'
  },
  'el-select': { props: ['modelValue'], emits: ['update:modelValue'], template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-tag': { props: ['type'], template: '<span class="tag-stub" :data-type="type"><slot /></span>' },
  'el-card': { template: '<div class="card-stub"><slot /></div>' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
  'el-drawer': { template: '<div class="drawer-stub"><slot /></div>' },
  'el-table': { template: '<div><slot /><slot name="empty" /></div>' },
  'el-table-column': { template: '<div />' },
  'el-pagination': { template: '<div />' },
  'list-empty': { props: ['loadError'], emits: ['retry'], template: '<div class="list-empty" />' }
}

interface DiffShape {
  addedNodes: string[]
  removedNodes: string[]
  changedNodes: string[]
  addedEdges: string[]
  removedEdges: string[]
  changedEdges: string[]
}

interface DesignerVm {
  mode: 'list' | 'edit'
  graphDirty: boolean
  graphOverwriteConfirmed: boolean
  formNodes: { id: string }[]
  formEdges: unknown[]
  diffUnreadableIds: number[]
  diff?: DiffShape
  openEdit: (row?: FlowDefinition) => Promise<void>
  openDiff: (row: FlowDefinition) => Promise<void>
  handleSave: () => Promise<void>
}

type Page = ReturnType<typeof mount>

function vmOf(w: Page): DesignerVm {
  return w.vm as unknown as DesignerVm
}

/** 与后端白名单校验器同形的最小合法图（`flowGraph.ts` 要求恰一个 start、恰一个 end、可达） */
const VALID_GRAPH = JSON.stringify({
  nodes: [
    { id: 'start', type: 'start' },
    { id: 'a1', type: 'approve', name: 'a1', assignees: ['dept_leader'], multi: 'single' },
    { id: 'end', type: 'end' }
  ],
  edges: [
    { from: 'start', to: 'a1' },
    { from: 'a1', to: 'end' }
  ]
})

/** 真被截断过的行：`JSON.parse` 直接抛——这是事故形状，不是"结构合法但字段缺失"那种派生态 */
const CORRUPT_GRAPH = '{"nodes": [oops'
/** 真·空流程：结构与「读不出来」在事实层是两件事 */
const TRULY_EMPTY = '{"nodes":[],"edges":[]}'

let current: Page | null = null

function def(flowId: number, graphJson: string, isLatest: boolean): FlowDefinition {
  return {
    flowId,
    flowCode: 'leave',
    flowName: `v${flowId}`,
    remark: '',
    graphJson,
    version: isLatest ? 2 : 1,
    // b313 AK-01：后端 is_latest 是 String '1'/'0'（集成测试 assert as_str()=="0"），
    // 夹具必须产出真实形状——旧夹具写 boolean 固化了错误类型，让"最新版"判定恒真漏网。
    isLatest: isLatest ? '1' : '0',
    status: 'draft'
  } as FlowDefinition
}

/** 起页面：列表里放给定版本行，详情按 flowId 分派（`openDiff` 也读同一份 rows） */
async function mountPage(rows: FlowDefinition[]): Promise<Page> {
  hoisted.list.mockResolvedValue({ code: 200, rows, total: rows.length })
  hoisted.get.mockImplementation((flowId: number) => {
    const hit = rows.find((r) => r.flowId === flowId)
    return Promise.resolve({ code: 200, data: hit })
  })
  const w = mount(Designer, { global: { stubs, directives: { hasPermi: {}, loading: {} } } }) as Page
  current = w
  await flushPromises()
  return w
}

function saveButton(w: Page) {
  const btn = w.findAll('.btn').find((b) => b.text() === 'common.save')
  if (!btn) throw new Error('编辑态工具栏里没有「保存」按钮 ⇒ 判据读不到被测对象')
  return btn
}

beforeEach(() => {
  for (const fn of [hoisted.list, hoisted.get, hoisted.add, hoisted.edit, hoisted.publish, hoisted.remove]) {
    fn.mockReset()
  }
  hoisted.submitGraphDoc.mockReset()
  hoisted.confirmAction.mockReset()
  for (const fn of [hoisted.msg.error, hoisted.msg.warning, hoisted.msg.success, hoisted.msg.info]) {
    fn.mockReset()
  }
})

afterEach(() => {
  // 卸载是硬要求：beforeunload / 路由离开钩子跨用例残留会把下一条用例记在错误页面上
  current?.unmount()
  current = null
})

describe('设计器：库里的图读不出来时不得伪装成空流程', () => {
  it('① 不可解析 ⇒ 画布清空 + 原因可见 + 保存禁用，且保存一次请求都不发', async () => {
    const rows = [def(11, CORRUPT_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)

    await vm.openEdit(rows[0])
    await flushPromises()

    expect(vm.graphDirty, '读不出来必须置脏').toBe(true)
    expect(vm.formNodes, '脏态画布只能是空占位，不能假装是原图').toHaveLength(0)
    expect(w.find('[data-test="flow-graph-unreadable"]').exists(), '必须有单独一档可见原因').toBe(true)

    expect(saveButton(w).attributes('disabled'), '未确认时按钮必须禁用').toBeDefined()
    await vm.handleSave()
    expect(hoisted.edit, '函数首行这道安全边界必须挡住（按钮只是 UI 约定）').not.toHaveBeenCalled()
    expect(hoisted.add).not.toHaveBeenCalled()
    expect(hoisted.msg.error).toHaveBeenCalledWith('flowDef.graphUnreadableBlocked')
    expect(vm.mode, '被挡住不得把整页支使出编辑态').toBe('edit')
  })

  it('② 显式勾选确认 ⇒ 骨架真铺进画布、保存真发出去（对照组：出口可达而不是永远禁用）', async () => {
    const rows = [def(12, CORRUPT_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)
    await vm.openEdit(rows[0])
    await flushPromises()

    await w.find('[data-test="flow-graph-overwrite"] input').setValue(true)
    await flushPromises()

    expect(vm.graphOverwriteConfirmed, '勾选走的是真实 change 通道').toBe(true)
    expect(vm.formNodes, '确认必须有效果：标准骨架铺进画布').toHaveLength(3)
    expect(w.find('[data-test="flow-graph-rebuilt"]').exists(), '骨架来源必须说清楚').toBe(true)
    expect(saveButton(w).attributes('disabled'), '确认后按钮必须解禁').toBeUndefined()

    await vm.handleSave()
    await flushPromises()
    expect(hoisted.edit, '确认之后保存必须真的落库').toHaveBeenCalledTimes(1)
    const payload = hoisted.edit.mock.calls[0][0] as { graphJson: string }
    expect(JSON.parse(payload.graphJson).nodes).toHaveLength(3)
    expect(hoisted.msg.success).toHaveBeenCalledWith('common.operationSuccess')
  })

  it('③ 真·空流程与"读不出来"是两档：空流程不挂脏档、走校验文案', async () => {
    const rows = [def(13, TRULY_EMPTY, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)
    await vm.openEdit(rows[0])
    await flushPromises()

    expect(vm.graphDirty, '结构合法的空图不是"读不出来"').toBe(false)
    expect(w.find('[data-test="flow-graph-unreadable"]').exists()).toBe(false)
    expect(saveButton(w).attributes('disabled')).toBeUndefined()

    await vm.handleSave()
    expect(hoisted.msg.error).toHaveBeenCalledWith('flowDef.graphInvalid')
    expect(hoisted.edit, '空图仍由校验器按既有口径拦住，不得由脏档代答').not.toHaveBeenCalled()
  })

  it('④ 合法图照常直接保存（对照组：①③ 不是"这页永远不能存"）', async () => {
    const rows = [def(14, VALID_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)
    await vm.openEdit(rows[0])
    await flushPromises()

    expect(vm.graphDirty).toBe(false)
    expect(vm.formNodes).toHaveLength(3)
    await vm.handleSave()
    await flushPromises()
    expect(hoisted.edit).toHaveBeenCalledTimes(1)
  })

  it('⑤ 脏标记不得跨身份残留：读不出来之后点「新建」必须可存', async () => {
    const rows = [def(15, CORRUPT_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)
    await vm.openEdit(rows[0])
    await flushPromises()
    expect(vm.graphDirty).toBe(true)

    await vm.openEdit()
    await flushPromises()
    expect(vm.graphDirty, '新建是换身份，旧的"读不出来"属于上一次读').toBe(false)
    expect(vm.graphOverwriteConfirmed).toBe(false)
    expect(w.find('[data-test="flow-graph-unreadable"]').exists()).toBe(false)
    expect(saveButton(w).attributes('disabled')).toBeUndefined()
  })
})

describe('版本对比：有一侧读不出来不得说成"没有差异"', () => {
  it('⑥ 脏侧点名 flowId，且不出现「无差异」', async () => {
    const rows = [def(21, CORRUPT_GRAPH, false), def(22, VALID_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)

    await vm.openDiff(rows[0])
    await flushPromises()

    expect(vm.diffUnreadableIds, '必须点名哪一侧读不出来').toEqual([21])
    expect(vm.diff, '对比没有做 ⇒ 不得产出一个"差异集合"').toBeUndefined()
    const alert = w.find('[data-test="flow-diff-unreadable"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('21')
    expect(w.text(), '读不出来不得被说成两个版本一致').not.toContain('flowDef.diffNoChange')
  })

  it('⑦ 两侧都可读但确实相同 ⇒「无差异」这句话仍然可达（证明 ⑥ 不是把它摘了）', async () => {
    const rows = [def(23, VALID_GRAPH, false), def(24, VALID_GRAPH, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)

    await vm.openDiff(rows[0])
    await flushPromises()

    expect(vm.diffUnreadableIds).toEqual([])
    expect(w.find('[data-test="flow-diff-unreadable"]').exists()).toBe(false)
    expect(w.text()).toContain('flowDef.diffNoChange')
  })

  it('⑧ 两侧都可读且有差异 ⇒ 出清单（对照组）', async () => {
    const changed = JSON.stringify({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'a1', type: 'approve', name: '改名了', assignees: ['dept_leader'], multi: 'single' },
        { id: 'end', type: 'end' }
      ],
      edges: [
        { from: 'start', to: 'a1' },
        { from: 'a1', to: 'end' }
      ]
    })
    const rows = [def(25, VALID_GRAPH, false), def(26, changed, true)]
    const w = await mountPage(rows)
    const vm = vmOf(w)

    await vm.openDiff(rows[0])
    await flushPromises()

    expect(vm.diffUnreadableIds).toEqual([])
    expect(vm.diff?.changedNodes).toEqual(['a1'])
    expect(w.text()).not.toContain('flowDef.diffNoChange')
  })
})
