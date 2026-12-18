import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listFilterSchemes: vi.fn(),
  saveFilterScheme: vi.fn(),
  deleteFilterScheme: vi.fn()
}))

vi.mock('@/api/system/pref', () => api)

import {
  clearFilterSchemeCache,
  registerFilterContext,
  useActiveFilterContext,
  useFilterSchemes
} from './useFilterSchemes'
import type { SavedFilterScheme } from '@/types'

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const scheme = (id: string, pageKey = '/system/user', name = '方案'): SavedFilterScheme => ({
  id,
  pageKey,
  name,
  query: { status: '0' },
  updatedAt: 1700000000000
})

const ok = (data: SavedFilterScheme[]) => ({ code: 200, msg: 'ok', data })

describe('composables/useFilterSchemes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearFilterSchemeCache()
  })

  it('注册上下文按令牌清理：旧页面迟到清理不误伤新页面', () => {
    const base = {
      pageKey: '/system/user',
      snapshot: () => ({}),
      hasActiveFilters: () => false,
      apply: vi.fn(),
      reset: vi.fn()
    }
    const disposeA = registerFilterContext(base)
    expect(useActiveFilterContext().value?.pageKey).toBe('/system/user')

    const disposeB = registerFilterContext({ ...base, pageKey: '/system/role' })
    disposeA()
    expect(useActiveFilterContext().value?.pageKey).toBe('/system/role')

    disposeB()
    expect(useActiveFilterContext().value).toBeNull()
  })

  it('ensureLoaded 并发去重、成功后缓存、支持强制刷新', async () => {
    const { ensureLoaded, listForPage, loaded, loading } = useFilterSchemes()
    const first = deferred<{ data: SavedFilterScheme[] }>()
    api.listFilterSchemes.mockReturnValueOnce(first.promise)
    api.listFilterSchemes.mockResolvedValueOnce(ok([scheme('fs_2', '/system/user', '启用')]))

    const p1 = ensureLoaded()
    const p2 = ensureLoaded()
    expect(api.listFilterSchemes).toHaveBeenCalledTimes(1)
    expect(loading.value).toBe(true)
    first.resolve(ok([scheme('fs_1'), scheme('fs_x', '/system/role')]))
    await Promise.all([p1, p2])
    expect(loading.value).toBe(false)
    expect(loaded.value).toBe(true)
    expect(listForPage('/system/user').map((s) => s.id)).toEqual(['fs_1'])
    expect(listForPage('/system/role').map((s) => s.id)).toEqual(['fs_x'])
    expect(listForPage(undefined)).toEqual([])

    await ensureLoaded()
    expect(api.listFilterSchemes).toHaveBeenCalledTimes(1)

    await ensureLoaded(true)
    expect(api.listFilterSchemes).toHaveBeenCalledTimes(2)
    expect(listForPage('/system/user').map((s) => s.name)).toEqual(['启用'])
  })

  it('saveScheme / removeScheme 用服务端返回列表替换缓存', async () => {
    const { saveScheme, removeScheme, listForPage } = useFilterSchemes()
    const created = scheme('fs_1', '/system/user', '启用账号')
    api.saveFilterScheme.mockResolvedValueOnce(ok([created]))
    await expect(saveScheme({ pageKey: '/system/user', name: created.name, query: created.query })).resolves.toEqual([
      created
    ])
    expect(api.saveFilterScheme).toHaveBeenCalledWith({
      pageKey: '/system/user',
      name: created.name,
      query: created.query
    })
    expect(listForPage('/system/user')).toEqual([created])

    api.deleteFilterScheme.mockResolvedValueOnce(ok([]))
    await expect(removeScheme('fs_1')).resolves.toEqual([])
    expect(api.deleteFilterScheme).toHaveBeenCalledWith('fs_1')
    expect(listForPage('/system/user')).toEqual([])
    expect(useFilterSchemes().loaded.value).toBe(true)
  })

  it('clearFilterSchemeCache 丢弃登出前在途响应，避免旧账号方案泄漏', async () => {
    const { ensureLoaded, schemes, loaded } = useFilterSchemes()
    const stale = deferred<{ data: SavedFilterScheme[] }>()
    api.listFilterSchemes.mockReturnValueOnce(stale.promise)
    const p = ensureLoaded()
    clearFilterSchemeCache()
    stale.resolve(ok([scheme('fs_old', '/system/user', '旧账号')]))
    await p
    expect(schemes.value).toEqual([])
    expect(loaded.value).toBe(false)

    api.listFilterSchemes.mockResolvedValueOnce(ok([scheme('fs_new', '/system/user', '新账号')]))
    await ensureLoaded()
    expect(schemes.value.map((s) => s.id)).toEqual(['fs_new'])
  })
})
