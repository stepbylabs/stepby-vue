/**
 * 取消判据（b495）。
 *
 * 请求层与上传层共用同一份实现：`AbortError`（原生/编排器）、`CanceledError`（axios
 * 信号中断）、`ERR_CANCELED`（axios 的 code）三种形态都必须认；普通错误与空值不得误判。
 */
import { describe, it, expect } from 'vitest'
import { isRequestAborted } from './requestAbort'
import { isUploadAborted } from './uploadAbort'

describe('isRequestAborted', () => {
  it('认原生 AbortError', () => {
    expect(isRequestAborted(new DOMException('aborted', 'AbortError'))).toBe(true)
  })

  it('认 axios CanceledError（name）', () => {
    const err = new Error('canceled')
    err.name = 'CanceledError'
    expect(isRequestAborted(err)).toBe(true)
  })

  it('认 axios ERR_CANCELED（code）', () => {
    expect(isRequestAborted({ code: 'ERR_CANCELED' })).toBe(true)
  })

  it('普通错误 / 空值不得误判为取消', () => {
    expect(isRequestAborted(new Error('boom'))).toBe(false)
    expect(isRequestAborted({ code: 'ECONNABORTED' })).toBe(false)
    expect(isRequestAborted(null)).toBe(false)
    expect(isRequestAborted('AbortError')).toBe(false)
  })

  it('上传域别名与请求域判据同源', () => {
    expect(isUploadAborted(new DOMException('x', 'AbortError'))).toBe(true)
    expect(isUploadAborted({ code: 'ERR_CANCELED' })).toBe(true)
    expect(isUploadAborted(new Error('x'))).toBe(false)
  })
})
