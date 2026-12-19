/**
 * components/TaskProgress 覆盖测试（批六十五覆盖率工程）。
 *
 * 覆盖真实行为：登录态才订阅 WS / 任务新增与合并（同 id 覆盖）/ 超过 20 条截断并回收
 * dismissed / 状态文案与标签色映射 / 进度条 status 映射 / 忽略无效消息 / 关闭单条 /
 * 清除已完成（并回收 dismissed）/ 折叠切换 / 卸载取消订阅。
 *
 * 仅 mock 重依赖（图标 / 用户 store / wsService），组件内部逻辑全真实执行。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

const hoisted = vi.hoisted(() => ({
  token: 'tk' as string | undefined,
  on: vi.fn(),
  off: vi.fn(),
  listTask: vi.fn()
}))

vi.mock('@element-plus/icons-vue', async () => {
  const { h } = await import('vue')
  const mk = (cls: string) => ({ name: cls, render: () => h('i', { class: cls }) })
  return {
    Loading: mk('ic-loading'),
    Finished: mk('ic-finished'),
    ArrowUp: mk('ic-up'),
    ArrowDown: mk('ic-down'),
    Close: mk('ic-close')
  }
})

vi.mock('@/store/modules/user', () => ({
  default: () => ({
    get token() {
      return hoisted.token
    }
  })
}))

vi.mock('@/utils/websocket', () => ({
  wsService: { on: hoisted.on, off: hoisted.off }
}))

vi.mock('@/api/system/task', () => ({
  listTask: hoisted.listTask
}))

import TaskProgress from './index.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: {
    en: {
      taskProgress: {
        title: 'Tasks',
        statusWaiting: 'Waiting',
        statusRunning: 'Running',
        statusCompleted: 'Completed',
        statusFailed: 'Failed',
        statusCancelled: 'Cancelled',
        clearCompleted: 'Clear',
        collapse: 'Collapse'
      }
    }
  }
})

const stubs = {
  // 显式关闭内建过渡桩：默认桩会把 TransitionGroup 也替换掉，导致 v-show 丢失（折叠用例需真实渲染）
  transition: false,
  'transition-group': false,
  // 声明 emits 以阻止原生 click 冒泡与 $emit 双重触发（否则切换类操作被抵消）
  'el-button': { emits: ['click'], template: '<button class="btn" @click="$emit(\'click\')"><slot /></button>' },
  'el-tag': { props: ['type'], template: '<span class="tag" :data-type="type"><slot /></span>' },
  'el-progress': {
    props: ['percentage', 'status'],
    template: '<div class="prog" :data-p="percentage" :data-s="status" />'
  }
}

function factory() {
  return mount(TaskProgress, { global: { plugins: [i18n], stubs } })
}

/** 从 on 订阅里取出组件注册的 taskProgress 处理器 */
function getHandler(): (msg: unknown) => void {
  const call = hoisted.on.mock.calls.find((c) => c[0] === 'taskProgress')
  return call?.[1] as (msg: unknown) => void
}

/** 从 on 订阅里取出组件注册的 WS open 处理器（每次重连成功触发对账） */
function getOpenHandler(): () => void {
  const call = hoisted.on.mock.calls.find((c) => c[0] === 'open')
  return call?.[1] as () => void
}

const mkTask = (over: Record<string, unknown> = {}) => ({
  taskId: 1,
  taskType: 'export',
  taskName: 'T1',
  status: 'running',
  progress: 40,
  total: 10,
  current: 4,
  ...over
})

describe('components/TaskProgress', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hoisted.token = 'tk'
    hoisted.listTask.mockResolvedValue({ rows: [], total: 0 })
  })

  it('登录态挂载 → 订阅 taskProgress + open；卸载 → 两条都按同一引用取消订阅', async () => {
    const w = factory()
    await flushPromises()
    expect(hoisted.on).toHaveBeenCalledWith('taskProgress', expect.any(Function))
    expect(hoisted.on).toHaveBeenCalledWith('open', expect.any(Function))
    // 取挂载时注册的那一份引用，卸载时必须用它取消（b337：匿名闭包永远摘不掉，
    // 每「登出→登录」一次多留一个孤儿监听，重连时对账请求成倍叠加）
    const openHandler = hoisted.on.mock.calls.find((c) => c[0] === 'open')?.[1]
    expect(openHandler, 'open 监听未注册').toBeTypeOf('function')
    w.unmount()
    expect(hoisted.off).toHaveBeenCalledWith('taskProgress', expect.any(Function))
    expect(hoisted.off).toHaveBeenCalledWith('open', openHandler)
    // 反向：若组件改回匿名闭包，上式取到的引用与实际注册的不同名，取消会落空
    expect(hoisted.off.mock.calls.filter((c) => c[0] === 'open')).toHaveLength(1)
  })

  it('未登录（无 token）→ 不订阅', () => {
    hoisted.token = undefined
    factory()
    expect(hoisted.on).not.toHaveBeenCalled()
  })

  it('新任务 unshift 渲染；同 id 消息合并覆盖', async () => {
    const w = factory()
    await flushPromises()
    const h = getHandler()
    h({ type: 'taskProgress', data: mkTask({ taskId: 1, taskName: 'Alpha', progress: 10 }) })
    await nextTick()
    expect(w.text()).toContain('Alpha')
    expect(w.find('.prog').attributes('data-p')).toBe('10')
    // 同 id 更新
    h({ type: 'taskProgress', data: mkTask({ taskId: 1, taskName: 'Alpha', progress: 80 }) })
    await nextTick()
    expect(w.find('.prog').attributes('data-p')).toBe('80')
    expect(w.findAll('.task-progress-item')).toHaveLength(1)
  })

  it('无效消息（缺 taskId）忽略', async () => {
    const w = factory()
    await flushPromises()
    getHandler()({ type: 'taskProgress', data: {} })
    await nextTick()
    expect(w.findAll('.task-progress-item')).toHaveLength(0)
  })

  it('超过 20 条 → 截断保留前 20', async () => {
    const w = factory()
    await flushPromises()
    const h = getHandler()
    for (let i = 1; i <= 25; i++) h({ type: 'taskProgress', data: mkTask({ taskId: i, taskName: `T${i}` }) })
    await nextTick()
    expect(w.findAll('.task-progress-item')).toHaveLength(20)
    expect(w.text()).toContain('T25')
  })

  it('状态映射：文案 / 标签色 / 进度条 status', async () => {
    const w = factory()
    await flushPromises()
    const h = getHandler()
    h({ type: 'taskProgress', data: mkTask({ taskId: 1, status: 'success' }) })
    h({ type: 'taskProgress', data: mkTask({ taskId: 2, status: 'failed' }) })
    h({ type: 'taskProgress', data: mkTask({ taskId: 3, status: 'pending' }) })
    h({ type: 'taskProgress', data: mkTask({ taskId: 4, status: 'cancelled' }) })
    await nextTick()
    const text = w.text()
    expect(text).toContain('Completed')
    expect(text).toContain('Failed')
    expect(text).toContain('Waiting')
    expect(text).toContain('Cancelled')
    const tags = w.findAll('.tag').map((t) => t.attributes('data-type'))
    expect(tags).toContain('success')
    expect(tags).toContain('danger')
    expect(tags).toContain('info')
    const progs = w.findAll('.prog').map((p) => p.attributes('data-s'))
    expect(progs).toContain('success')
    expect(progs).toContain('exception')
    expect(progs).toContain('warning')
    expect(progs).toContain('')
  })

  it('关闭单条 → 从可见列表移除（仅终态任务有关闭按钮）', async () => {
    const w = factory()
    await flushPromises()
    getHandler()({ type: 'taskProgress', data: mkTask({ taskId: 1, taskName: 'Only', status: 'success' }) })
    await nextTick()
    expect(w.text()).toContain('Only')
    const closeBtn = w.findAll('.task-progress-item button.btn')[0]
    expect(closeBtn).toBeTruthy()
    await closeBtn.trigger('click')
    await nextTick()
    expect(w.findAll('.task-progress-item')).toHaveLength(0)
  })

  it('b640 已取消任务：显示 cancelled 状态、可关闭、自动清理按终态处理', async () => {
    const w = factory()
    await flushPromises()
    getHandler()({
      type: 'taskProgress',
      data: mkTask({ taskId: 8, taskName: 'CancelledTask', status: 'cancelled' })
    })
    await nextTick()
    expect(w.text()).toContain('CancelledTask')
    expect(w.text()).toContain('Cancelled')
    const closeBtn = w.findAll('.task-progress-item button.btn')[0]
    expect(closeBtn).toBeTruthy()
    await closeBtn.trigger('click')
    await nextTick()
    expect(w.findAll('.task-progress-item')).toHaveLength(0)
  })

  it('清除已完成 → 仅保留 pending/running', async () => {
    const w = factory()
    await flushPromises()
    const h = getHandler()
    h({ type: 'taskProgress', data: mkTask({ taskId: 1, status: 'success', taskName: 'Done' }) })
    h({ type: 'taskProgress', data: mkTask({ taskId: 2, status: 'running', taskName: 'Run' }) })
    await nextTick()
    expect(w.find('.count').text()).toBe('2')
    // 头部第二个按钮为「清除已完成」
    await w.findAll('.task-progress-header button.btn')[1].trigger('click')
    await nextTick()
    // 计数收敛为 1（离开动画在 jsdom 下不移除节点，故以计数断言而非文本）
    expect(w.find('.count').text()).toBe('1')
  })

  it('折叠切换 → 图标由展开切为收起（collapsed 状态翻转）', async () => {
    const w = factory()
    await flushPromises()
    getHandler()({ type: 'taskProgress', data: mkTask({ taskId: 1 }) })
    await nextTick()
    // !collapsed → ArrowUp 分支
    expect(w.find('.ic-up').exists()).toBe(true)
    await w.findAll('.task-progress-header button.btn')[0].trigger('click')
    await nextTick()
    // collapsed → ArrowDown 分支
    expect(w.find('.ic-down').exists()).toBe(true)
  })

  it('无可见任务时不渲染浮层', async () => {
    const w = factory()
    await flushPromises()
    expect(w.find('.task-progress-float').exists()).toBe(false)
  })

  it('b613 断线重连：开放态快照缺席的本地 running 任务按 taskIds 回查终态并收口', async () => {
    hoisted.listTask.mockImplementation(async (query: Record<string, unknown>) => {
      if (query.taskIds === '42') {
        return {
          rows: [mkTask({ taskId: 42, taskName: 'Export', status: 'success', progress: 100 })],
          total: 1
        }
      }
      return { rows: [], total: 0 }
    })
    const w = factory()
    await flushPromises()
    // 断线前收到 running 帧；断线期间任务已成功，终态帧不可重放
    getHandler()({ type: 'taskProgress', data: mkTask({ taskId: 42, taskName: 'Export', progress: 40 }) })
    await nextTick()
    expect(w.text()).toContain('Running')

    getOpenHandler()()
    await flushPromises()
    await nextTick()
    expect(hoisted.listTask).toHaveBeenCalledWith(expect.objectContaining({ taskIds: '42', pageNum: 1, pageSize: 1 }))
    expect(w.text()).toContain('Completed')
    expect(w.find('.prog').attributes('data-p')).toBe('100')
    expect(w.find('.prog').attributes('data-s')).toBe('success')
  })

  it('b613 断线重连：回查不到的服务端已删除任务从浮层移除，不再永久 loading', async () => {
    const w = factory()
    await flushPromises()
    getHandler()({ type: 'taskProgress', data: mkTask({ taskId: 77, taskName: 'Gone', progress: 10 }) })
    await nextTick()
    expect(w.text()).toContain('Gone')

    getOpenHandler()()
    await flushPromises()
    await nextTick()
    expect(hoisted.listTask).toHaveBeenCalledWith(expect.objectContaining({ taskIds: '77' }))
    expect(w.find('.task-progress-float').exists()).toBe(false)
  })

  it('b613 终态保护：迟到/乱序的 running 快照不得把已终态任务改回进行中', async () => {
    hoisted.listTask.mockImplementation(async (query: Record<string, unknown>) => {
      if (query.status === 'running') {
        return { rows: [mkTask({ taskId: 5, taskName: 'Done', status: 'running', progress: 30 })], total: 1 }
      }
      return { rows: [], total: 0 }
    })
    const w = factory()
    await flushPromises()
    getHandler()({
      type: 'taskProgress',
      data: mkTask({ taskId: 5, taskName: 'Done', status: 'success', progress: 100 })
    })
    await nextTick()
    expect(w.text()).toContain('Completed')

    getOpenHandler()()
    await flushPromises()
    await nextTick()
    expect(w.text()).toContain('Completed')
    expect(w.find('.prog').attributes('data-p')).toBe('100')
    expect(w.find('.prog').attributes('data-s')).toBe('success')
  })

  it('b613 对账票据：较旧对账响应晚于新对账返回时不得覆盖新进度', async () => {
    let resolveFirst: ((v: { rows: unknown[]; total: number }) => void) | undefined
    let runningCalls = 0
    hoisted.listTask.mockImplementation((query: Record<string, unknown>) => {
      if (query.status === 'running') {
        runningCalls += 1
        if (runningCalls === 1) {
          return new Promise((resolve) => {
            resolveFirst = resolve
          })
        }
        return Promise.resolve({
          rows: [mkTask({ taskId: 9, taskName: 'Slow', status: 'running', progress: 70 })],
          total: 1
        })
      }
      return Promise.resolve({ rows: [], total: 0 })
    })
    const w = factory()
    await nextTick()
    getOpenHandler()()
    await flushPromises()
    await nextTick()
    expect(w.find('.prog').attributes('data-p')).toBe('70')

    resolveFirst?.({
      rows: [mkTask({ taskId: 9, taskName: 'Slow', status: 'running', progress: 10 })],
      total: 1
    })
    await flushPromises()
    await nextTick()
    expect(w.find('.prog').attributes('data-p')).toBe('70')
  })
})
