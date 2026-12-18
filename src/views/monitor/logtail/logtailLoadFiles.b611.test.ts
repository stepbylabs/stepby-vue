/**
 * b611：日志查看页文件列表重试的同步单飞与错误态收口。
 *
 * 立项：`loadFiles` 原先直接 await 后写 files/filesLoadError，既没有 loading 闸也没有票据；
 * 失败空态由 ListEmpty 的 `@retry="loadFiles"` 提供，连点会并行发多轮 listLogFiles，
 * 先发的旧失败迟到会把后发成功刚加载好的文件列表改写成"加载失败"（且 currentFile 可能被旧响应改掉）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listLogFiles: vi.fn(),
  tailLogFile: vi.fn()
}))

vi.mock('@/api/monitor/logtail', () => ({
  listLogFiles: (...a: unknown[]) => hoisted.listLogFiles(...a),
  tailLogFile: (...a: unknown[]) => hoisted.tailLogFile(...a)
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import LogTail from './index.vue'

const stubs = {
  'el-card': { template: '<div><slot /></div>' },
  'el-select': { template: '<div><slot /></div>' },
  'el-option': { template: '<div />' },
  'el-input': { template: '<input />' },
  'el-button': { template: '<button><slot /></button>' },
  'el-switch': { template: '<span />' },
  'el-icon': { template: '<span><slot /></span>' },
  'el-alert': { props: ['title'], template: '<div class="alert-stub">{{ title }}</div>' },
  'list-empty': {
    props: ['loadError'],
    emits: ['retry'],
    template:
      '<div class="list-empty-stub" :data-error="String(loadError)"><button class="retry-stub" @click="$emit(\'retry\')">retry</button></div>'
  }
}

type Vm = {
  files: Array<{ fileName: string }>
  currentFile: string
  filesLoadError: boolean
  loadFiles: () => Promise<void>
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listLogFiles.mockReset()
  hoisted.tailLogFile.mockReset()
  hoisted.tailLogFile.mockResolvedValue({
    data: { total: 1, rows: [{ no: 1, level: 'INFO', text: 'hello' }] }
  })
})

describe('日志查看页文件列表重试单飞（b611）', () => {
  it('首屏失败后连点重试只补发一轮，成功后清失败态并自动选中最新文件', async () => {
    hoisted.listLogFiles.mockRejectedValueOnce(new Error('down'))
    const w = mount(LogTail, { global: { stubs, directives: { loading: {} } } })
    await flushPromises()
    const vm = w.vm as unknown as Vm
    expect(vm.filesLoadError).toBe(true)
    const empty = w.find('.list-empty-stub')
    expect(empty.exists()).toBe(true)
    expect(empty.attributes('data-error')).toBe('true')
    expect(hoisted.listLogFiles).toHaveBeenCalledTimes(1)

    let release: (v: unknown) => void = () => {}
    hoisted.listLogFiles.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await empty.find('.retry-stub').trigger('click')
    await empty.find('.retry-stub').trigger('click')
    await flushPromises()
    expect(hoisted.listLogFiles).toHaveBeenCalledTimes(2)

    release({ data: { rows: [{ fileName: 'newest.log', fileSizeStr: '2KB' }] } })
    await flushPromises()
    expect(vm.filesLoadError).toBe(false)
    expect(vm.files.map((f) => f.fileName)).toEqual(['newest.log'])
    expect(vm.currentFile).toBe('newest.log')
    expect(hoisted.tailLogFile).toHaveBeenCalled()
    expect(w.find('.list-empty-stub').exists()).toBe(false)
    w.unmount()
  })
})
