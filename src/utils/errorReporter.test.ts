import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const recordSpy = vi.fn()
vi.mock('@/utils/errorHub', () => ({
  errorHub: {
    record: (...args: unknown[]) => recordSpy(...args)
  }
}))

import { errorReporter } from '@/utils/errorReporter'

describe('utils/errorReporter', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    recordSpy.mockClear()
    errorReporter.configure(() => {})
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleErrorSpy.mockRestore()
    errorReporter.configure(() => {})
  })

  it('b552：transport 同步抛错时 report 不得抛错，且 errorHub.record 仍被写入', () => {
    errorReporter.configure(() => {
      throw new Error('transport boom')
    })
    const err = new Error('business boom')
    expect(() =>
      errorReporter.report(err, { type: 'Vue ErrorHandler', source: 'vue', level: 'warning', message: '业务失败' })
    ).not.toThrow()

    expect(recordSpy).toHaveBeenCalledTimes(1)
    expect(recordSpy).toHaveBeenCalledWith('warning', 'vue', '业务失败')
    expect(consoleErrorSpy).toHaveBeenCalledWith('[errorReporter] transport failed', expect.any(Error))
  })

  it('transport 正常时转发原始错误与上下文', () => {
    const transport = vi.fn()
    errorReporter.configure(transport)
    const err = new Error('boom')
    const context = { type: 'Global', source: 'global', message: '全局错误' }
    expect(() => errorReporter.report(err, context)).not.toThrow()
    expect(transport).toHaveBeenCalledWith(err, context)
    expect(recordSpy).toHaveBeenCalledWith('error', 'global', '全局错误')
  })
})
