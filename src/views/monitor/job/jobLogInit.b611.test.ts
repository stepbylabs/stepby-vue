/**
 * b611：定时任务调度日志深链初始化的失败收口与重试单飞。
 *
 * 立项：`initPage` 原先用 `loading = ref(true)` 但在取任务失败/任务已被删除（data:null）时
 * 从不复位 loading —— 模板 `SkeletonTable v-if="loading"` 会永远盖住失败空态与重试入口；
 * 重试连点也没有同步闸/票据，旧轮失败迟到可清空新轮已加载的日志。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  getJob: vi.fn(),
  listJobLog: vi.fn(),
  delJobLog: vi.fn(),
  cleanJobLog: vi.fn(),
  routeParams: { jobId: '7' } as Record<string, string>
}))

vi.mock('@/api/monitor/job', () => ({
  getJob: (...a: unknown[]) => hoisted.getJob(...a)
}))

vi.mock('@/api/monitor/jobLog', () => ({
  listJobLog: (...a: unknown[]) => hoisted.listJobLog(...a),
  delJobLog: (...a: unknown[]) => hoisted.delJobLog(...a),
  cleanJobLog: (...a: unknown[]) => hoisted.cleanJobLog(...a)
}))

vi.mock('@/api/system/dict', () => ({
  getDicts: vi.fn(async () => ({ data: [] }))
}))

vi.mock('@/utils/dict', () => ({
  useDict: () => ({
    sys_common_status: { value: [] },
    sys_job_group: { value: [] }
  })
}))

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return { ...actual, useRoute: () => ({ params: hoisted.routeParams }) }
})

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

vi.mock('@/composables/useMobileFilter', () => ({
  useMobileFilter: () => ({ isMobile: false })
}))

import JobLog from './log.vue'

const stubs = {
  JobStatsPanel: { template: '<div />' },
  JobDetail: { template: '<div />' },
  SkeletonTable: { template: '<div class="skeleton-stub" />' },
  'right-toolbar': { template: '<div />' },
  'dict-tag': { template: '<span />' },
  pagination: { template: '<div />' },
  'el-form': { template: '<div><slot /></div>' },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-date-picker': { template: '<div />' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-table': {
    props: ['data'],
    template: '<div class="table-stub"><slot /><slot v-if="!data || data.length === 0" name="empty" /></div>'
  },
  'el-table-column': { template: '<div />' },
  'list-empty': {
    props: ['loadError'],
    emits: ['retry'],
    template:
      '<div class="list-empty-stub" :data-error="String(loadError)"><button class="retry-stub" @click="$emit(\'retry\')">retry</button></div>'
  }
}

const globalOptions = {
  stubs,
  directives: { hasPermi: {}, loading: {} }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.getJob.mockReset()
  hoisted.listJobLog.mockReset()
  hoisted.routeParams = { jobId: '7' }
  hoisted.listJobLog.mockResolvedValue({ rows: [], total: 0 })
})

describe('定时任务日志深链初始化（b611）', () => {
  it('取任务失败：骨架必须结束并显示失败重试入口（不是永久 loading）', async () => {
    hoisted.getJob.mockRejectedValueOnce(new Error('net down'))
    const w = mount(JobLog, { global: globalOptions })
    await flushPromises()

    expect(w.find('.skeleton-stub').exists()).toBe(false)
    const empty = w.find('.list-empty-stub')
    expect(empty.exists()).toBe(true)
    expect(empty.attributes('data-error')).toBe('true')
  })

  it('任务已被删除（200 + data:null）：同样落失败态且结束骨架', async () => {
    hoisted.getJob.mockResolvedValueOnce({ data: null })
    const w = mount(JobLog, { global: globalOptions })
    await flushPromises()

    expect(w.find('.skeleton-stub').exists()).toBe(false)
    expect(w.find('.list-empty-stub').attributes('data-error')).toBe('true')
    expect(hoisted.listJobLog).not.toHaveBeenCalled()
  })

  it('失败重试连点只补发一轮，成功后按任务过滤加载日志', async () => {
    hoisted.getJob.mockRejectedValueOnce(new Error('net down'))
    const w = mount(JobLog, { global: globalOptions })
    await flushPromises()
    expect(hoisted.getJob).toHaveBeenCalledTimes(1)

    let release: (v: unknown) => void = () => {}
    hoisted.getJob.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    const retry = w.find('.retry-stub')
    await retry.trigger('click')
    await retry.trigger('click')
    await flushPromises()
    expect(hoisted.getJob).toHaveBeenCalledTimes(2)
    expect(w.find('.skeleton-stub').exists()).toBe(true)

    release({ data: { jobName: 'demo', jobGroup: 'DEFAULT' } })
    await flushPromises()
    expect(hoisted.listJobLog).toHaveBeenCalledTimes(1)
    expect(hoisted.listJobLog).toHaveBeenCalledWith(expect.objectContaining({ jobName: 'demo', jobGroup: 'DEFAULT' }))
    expect(w.find('.skeleton-stub').exists()).toBe(false)
    w.unmount()
  })
})
