import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listFilterSchemes: vi.fn(),
  listSharedFilterSchemes: vi.fn(),
  saveFilterScheme: vi.fn(),
  deleteFilterScheme: vi.fn(),
  listFilterSchemeShareOptions: vi.fn(),
  transferFilterScheme: vi.fn()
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

  it('loadShared 并发去重、按 pageKey 缓存并在强制刷新时替换列表', async () => {
    const { loadShared, sharedSchemes, sharedLoading, sharedPageKey } = useFilterSchemes()
    const shared = { ...scheme('fs_shared'), shared: true, ownerName: 'alice' }
    const first = deferred<{ data: SavedFilterScheme[] }>()
    api.listSharedFilterSchemes.mockReturnValueOnce(first.promise)
    api.listSharedFilterSchemes.mockResolvedValueOnce(ok([shared]))

    const p1 = loadShared('/system/user')
    const p2 = loadShared('/system/user')
    expect(api.listSharedFilterSchemes).toHaveBeenCalledTimes(1)
    expect(api.listSharedFilterSchemes).toHaveBeenCalledWith('/system/user')
    expect(sharedLoading.value).toBe(true)
    first.resolve(ok([shared]))
    await Promise.all([p1, p2])
    expect(sharedLoading.value).toBe(false)
    expect(sharedPageKey.value).toBe('/system/user')
    expect(sharedSchemes.value).toEqual([shared])

    await loadShared('/system/user')
    expect(api.listSharedFilterSchemes).toHaveBeenCalledTimes(1)

    await loadShared('/system/user', true)
    expect(api.listSharedFilterSchemes).toHaveBeenCalledTimes(2)
    expect(sharedSchemes.value).toEqual([shared])
  })

  it('loadShared 切换 pageKey 或清空缓存后丢弃旧响应，避免跨页/跨账号泄漏', async () => {
    const { loadShared, sharedSchemes } = useFilterSchemes()
    const stale = deferred<{ data: SavedFilterScheme[] }>()
    api.listSharedFilterSchemes.mockReturnValueOnce(stale.promise)
    const p1 = loadShared('/system/user')
    const staleRole = deferred<{ data: SavedFilterScheme[] }>()
    api.listSharedFilterSchemes.mockReturnValueOnce(staleRole.promise)
    const p2 = loadShared('/system/role')
    // 旧页面响应迟到不得覆盖新页面
    stale.resolve(ok([{ ...scheme('fs_old'), shared: true, ownerName: 'alice' }]))
    await p1
    expect(sharedSchemes.value).toEqual([])
    staleRole.resolve(ok([{ ...scheme('fs_role', '/system/role'), shared: true, ownerName: 'bob' }]))
    await p2
    expect(sharedSchemes.value.map((s) => s.id)).toEqual(['fs_role'])

    clearFilterSchemeCache()
    const staleAfterLogout = deferred<{ data: SavedFilterScheme[] }>()
    api.listSharedFilterSchemes.mockReturnValueOnce(staleAfterLogout.promise)
    const p3 = loadShared('/system/user')
    clearFilterSchemeCache()
    staleAfterLogout.resolve(ok([{ ...scheme('fs_leak'), shared: true, ownerName: 'old' }]))
    await p3
    expect(sharedSchemes.value).toEqual([])
    expect(useFilterSchemes().sharedPageKey.value).toBe('')
  })

  it('ensureShareOptions 并发去重、失败不置已加载、force 刷新并用登出 epoch 丢弃旧响应', async () => {
    const { ensureShareOptions, shareOptions, shareOptionsLoaded } = useFilterSchemes()
    type ShareOptionsResponse = {
      code: number
      msg: string
      data: { users: unknown[]; roles: unknown[] }
    }
    const first = deferred<ShareOptionsResponse>()
    api.listFilterSchemeShareOptions.mockReturnValueOnce(first.promise)
    const p1 = ensureShareOptions()
    const p2 = ensureShareOptions()
    expect(api.listFilterSchemeShareOptions).toHaveBeenCalledTimes(1)
    first.resolve({
      code: 200,
      msg: 'ok',
      data: {
        users: [{ userId: 201, userName: 'bob', nickName: 'Bob' }],
        roles: [{ roleId: 301, roleName: 'Ops', roleKey: 'ops' }]
      }
    })
    await Promise.all([p1, p2])
    expect(shareOptionsLoaded.value).toBe(true)
    expect(shareOptions.value.users.map((u) => u.userId)).toEqual([201])

    await ensureShareOptions()
    expect(api.listFilterSchemeShareOptions).toHaveBeenCalledTimes(1)

    api.listFilterSchemeShareOptions.mockRejectedValueOnce(new Error('network'))
    await expect(ensureShareOptions(true)).rejects.toThrow('network')
    expect(shareOptionsLoaded.value).toBe(true)

    const stale = deferred<ShareOptionsResponse>()
    api.listFilterSchemeShareOptions.mockReturnValueOnce(stale.promise)
    const p3 = ensureShareOptions(true)
    clearFilterSchemeCache()
    stale.resolve({
      code: 200,
      msg: 'ok',
      data: { users: [{ userId: 999, userName: 'leak', nickName: '' }], roles: [] }
    })
    await p3
    expect(shareOptions.value).toEqual({ users: [], roles: [] })
    expect(shareOptionsLoaded.value).toBe(false)
  })

  it('transferScheme 用返回列表替换缓存并作废共享缓存', async () => {
    const { transferScheme, ensureLoaded, loadShared, sharedLoaded, sharedSchemes, listForPage } = useFilterSchemes()
    const source = scheme('fs_source')
    const moved = scheme('fs_moved', '/system/role', '角色方案')
    api.listFilterSchemes.mockResolvedValueOnce(ok([source, moved]))
    await ensureLoaded()
    api.listSharedFilterSchemes.mockResolvedValueOnce(ok([{ ...source, shared: true, ownerName: 'alice' }]))
    await loadShared('/system/user')
    expect(sharedLoaded.value).toBe(true)
    expect(sharedSchemes.value.length).toBe(1)

    const remaining = { ...source, name: '保留方案' }
    api.transferFilterScheme.mockResolvedValueOnce(ok([remaining]))
    await expect(transferScheme('fs_moved', 201)).resolves.toEqual([remaining])
    expect(api.transferFilterScheme).toHaveBeenCalledWith({ schemeId: 'fs_moved', targetUserId: 201 })
    expect(listForPage('/system/role')).toEqual([])
    expect(listForPage('/system/user')).toEqual([remaining])
    expect(sharedLoaded.value).toBe(false)
    expect(sharedSchemes.value).toEqual([])
  })
})
