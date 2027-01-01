/**
 * AI 问数历史页的三件事（b97）：
 *
 * 1. 租户筛选输入归一——`abc` / 负数是用户输入问题，必须当场提示且**不发请求**，
 *    而不是拼成 `tenantFilter=NaN` 让后端 400（原实现 `Number(tid)` 的直接后果）；
 * 2. 列表加载失败必须与「暂无数据」区分（ListEmpty 的 loadError 分支 + 重试）；
 * 3. 后端修复配套：`tenantId` / `userId` 两列来自真实列名（后端侧
 *    `admin_history_maps_tenant_and_user_from_snake_case_columns` 钉住），
 *    本页只负责把字段渲染出来。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  request: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  // 导出通道（直连 blobRequest，不走 @/utils/request 的响应拦截器）
  blobRequest: vi.fn(),
  saveHttpBlob: vi.fn()
}))

vi.mock('@/utils/request', () => ({
  default: (...a: unknown[]) => hoisted.request(...a)
}))

vi.mock('@/utils/blobRequest', () => ({
  blobRequest: (...a: unknown[]) => hoisted.blobRequest(...a),
  failureText: () => 'T:common.downloadError'
}))

vi.mock('@/utils/saveHttpBlob', () => ({
  saveHttpBlob: (...a: unknown[]) => hoisted.saveHttpBlob(...a)
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    warning: hoisted.warning,
    error: hoisted.error,
    success: hoisted.success
  }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import AiHistory from './index.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-input': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input class="tenant-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  'el-button': {
    props: ['loading'],
    emits: ['click'],
    template: '<button class="btn" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-table': { template: '<div><slot /><slot name="empty" /></div>' },
  'el-table-column': { template: '<div />' },
  'el-tag': { template: '<span><slot /></span>' },
  pagination: { template: '<div />' },
  // ListEmpty 的真实实现是 el-empty + 重试按钮；这里只暴露判据需要的两个信号
  'list-empty': {
    props: ['loadError'],
    emits: ['retry'],
    template:
      '<div class="list-empty" :data-error="String(!!loadError)"><button class="retry" @click="$emit(\'retry\')">retry</button></div>'
  }
}

function mountPage() {
  return mount(AiHistory, {
    global: {
      stubs,
      directives: { loading: {} }
    }
  })
}

function ok(items: Record<string, unknown>[] = []) {
  return { code: 200, data: { items, total: items.length } }
}

beforeEach(() => {
  hoisted.request.mockReset()
  hoisted.warning.mockReset()
  hoisted.error.mockReset()
  hoisted.success.mockReset()
  hoisted.blobRequest.mockReset()
  hoisted.saveHttpBlob.mockReset()
  hoisted.saveHttpBlob.mockResolvedValue(true)
})

describe('aiHistory page', () => {
  it('非法租户输入当场提示且不发请求', async () => {
    hoisted.request.mockResolvedValue(ok())
    const wrapper = mountPage()
    await flushPromises()
    const callsAfterMount = hoisted.request.mock.calls.length

    await wrapper.find('.tenant-input').setValue('abc')
    // 第一个按钮是「搜索」（模板顺序：搜索 / 刷新 / 导出）
    await wrapper.findAll('.btn')[0].trigger('click')
    await flushPromises()

    expect(hoisted.warning).toHaveBeenCalledWith('aiHistory.tenantInvalid')
    expect(hoisted.request.mock.calls.length).toBe(callsAfterMount)
  })

  it('合法租户输入按数值下发（不是字符串，也不带 NaN）', async () => {
    hoisted.request.mockResolvedValue(ok())
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.find('.tenant-input').setValue('7')
    await wrapper.findAll('.btn')[0].trigger('click')
    await flushPromises()

    const last = hoisted.request.mock.calls.at(-1)?.[0] as {
      params: Record<string, unknown>
    }
    expect(last.params.tenantFilter, '数字 7').toBe(7)
    expect(last.params.page).toBe(1)
  })

  it('导出截断：后端置 X-Export-Truncated 时只提示"仅导出部分"，不得再说"导出成功"', async () => {
    hoisted.request.mockResolvedValue(ok())
    hoisted.blobRequest.mockResolvedValue({
      ok: true,
      data: new Blob(['xlsx']),
      headers: { 'x-export-truncated': 'true' }
    })
    const wrapper = mountPage()
    await flushPromises()

    // 第三个按钮是「导出」（模板顺序：搜索 / 刷新 / 导出）
    await wrapper.findAll('.btn')[2].trigger('click')
    await flushPromises()

    expect(hoisted.saveHttpBlob).toHaveBeenCalledTimes(1)
    expect(hoisted.warning).toHaveBeenCalledWith('common.exportTruncated')
    expect(hoisted.success, '截断时再说"导出已开始"与"仅导出部分"自相矛盾').not.toHaveBeenCalled()
  })

  it('导出未截断：正常给"已发起下载"（对照组，防"恒警告"假修复）', async () => {
    hoisted.request.mockResolvedValue(ok())
    hoisted.blobRequest.mockResolvedValue({
      ok: true,
      data: new Blob(['xlsx']),
      headers: {}
    })
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.findAll('.btn')[2].trigger('click')
    await flushPromises()

    expect(hoisted.success).toHaveBeenCalledWith('aiHistory.exportStarted')
    expect(hoisted.warning).not.toHaveBeenCalled()
  })

  it('保存失败（含 HTTP 200 JSON 错误体）不报"已发起下载"', async () => {
    hoisted.request.mockResolvedValue(ok())
    hoisted.saveHttpBlob.mockResolvedValueOnce(false)
    hoisted.blobRequest.mockResolvedValue({
      ok: true,
      data: new Blob(['{"code":500,"msg":"boom"}'], { type: 'application/json' }),
      headers: { 'x-export-truncated': 'true' }
    })
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.findAll('.btn')[2].trigger('click')
    await flushPromises()

    expect(hoisted.saveHttpBlob).toHaveBeenCalledTimes(1)
    expect(hoisted.success, '错误体没落盘时不得声称下载已开始').not.toHaveBeenCalled()
    expect(hoisted.warning, '文件未交出时不得再提示"仅导出部分"').not.toHaveBeenCalled()
  })

  it('加载失败显示 ListEmpty 的失败分支，重试成功后回到正常空态', async () => {
    hoisted.request.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.list-empty').attributes('data-error')).toBe('true')

    hoisted.request.mockResolvedValueOnce(ok())
    await wrapper.find('.list-empty .retry').trigger('click')
    await flushPromises()

    expect(wrapper.find('.list-empty').attributes('data-error')).toBe('false')
    expect(hoisted.request.mock.calls.length).toBe(2)
  })

  it('R6-Q 用量统计聚合：展示累计/成功率/失败/tokens/今日/均值，接口无 usage 时不渲染', async () => {
    hoisted.request.mockResolvedValueOnce({
      code: 200,
      data: {
        items: [],
        total: 4,
        usage: {
          totalRequests: 4,
          successRequests: 3,
          failedRequests: 1,
          promptTokens: 100,
          completionTokens: 50,
          totalTokens: 150,
          avgDurationMs: 123.45,
          todayRequests: 2,
          todayTokens: 80
        }
      }
    })
    const wrapper = mountPage()
    await flushPromises()
    const box = wrapper.find('[data-test="ai-history-usage"]')
    expect(box.exists()).toBe(true)
    expect(wrapper.find('[data-test="usage-total-requests"]').text()).toBe('4')
    expect(wrapper.find('[data-test="usage-success-rate"]').text()).toBe('75.0%')
    expect(wrapper.find('[data-test="usage-failed-requests"]').text()).toBe('1')
    expect(wrapper.find('[data-test="usage-total-tokens"]').text()).toBe('150')
    expect(wrapper.find('[data-test="usage-today-requests"]').text()).toBe('2')
    expect(wrapper.find('[data-test="usage-today-tokens"]').text()).toBe('80')
    expect(wrapper.find('[data-test="usage-avg-duration"]').text()).toBe('123.5 ms')

    // 对照组：旧响应/个人视图无 usage 字段时，统计区不存在（不渲染一排 0 冒充有数据）
    hoisted.request.mockResolvedValueOnce(ok())
    await wrapper.findAll('.btn')[1].trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="ai-history-usage"]').exists()).toBe(false)
  })
})
