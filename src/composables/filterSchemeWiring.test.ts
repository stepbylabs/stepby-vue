import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mount } from '@vue/test-utils'

const { download, modal, t, routerReplace, routeState } = vi.hoisted(() => ({
  download: vi.fn(),
  modal: { msgSuccess: vi.fn(), msgError: vi.fn(), confirm: vi.fn() },
  t: vi.fn((key: string) => key),
  routerReplace: vi.fn(() => Promise.resolve()),
  routeState: { path: '/system/user', query: {} as Record<string, unknown> }
}))

vi.mock('@/utils/request', () => ({ download }))
vi.mock('@/plugins/modal', () => ({ default: modal }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t }) }))
vi.mock('element-plus', () => ({ ElMessageBox: { confirm: vi.fn() } }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: routerReplace }),
  useRoute: () => routeState
}))

import { useCrudTable } from './useCrudTable'
import { clearFilterSchemeCache, useActiveFilterContext } from './useFilterSchemes'

interface Query {
  pageNum: number
  pageSize: number
  userName: string
  status: string
  roleId: string
  flag: boolean
  nested: { beginTime?: string }
}

function mountCrud() {
  const queryParams = ref<Query>({
    pageNum: 1,
    pageSize: 20,
    userName: '',
    status: '',
    roleId: '',
    flag: false,
    nested: {}
  })
  const form = ref({ id: undefined as number | undefined })
  const formRef = ref(null) as never
  const queryResetFields = vi.fn()
  const queryRef = ref({ resetFields: queryResetFields }) as never
  const listApi = vi.fn(async () => ({ rows: [], total: 0 }))
  const onReset = vi.fn()
  const state = { queryParams, listApi, onReset, queryResetFields }

  const Comp = defineComponent({
    setup() {
      useCrudTable({
        listApi,
        idField: 'id',
        defaultForm: () => ({ id: undefined }),
        titleKey: 'test.title',
        queryParams,
        form,
        formRef,
        queryRef,
        onReset
      })

      return () => h('div')
    }
  })

  return { wrapper: mount(Comp), state }
}

describe('useCrudTable × 筛选方案上下文', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeState.query = {}
    clearFilterSchemeCache()
  })

  it('列表页挂载即注册上下文，卸载即摘除', () => {
    const { wrapper } = mountCrud()
    expect(useActiveFilterContext().value?.pageKey).toBe('/system/user')
    wrapper.unmount()
    expect(useActiveFilterContext().value).toBeNull()
  })

  it('快照只收非空标量条件，排除分页与嵌套对象', () => {
    const { wrapper, state } = mountCrud()
    const query = state.queryParams!
    query.value.userName = 'admin'
    query.value.status = '0'
    query.value.flag = true
    query.value.nested = { beginTime: '2026-01-01' }
    const ctx = useActiveFilterContext().value!
    expect(ctx.hasActiveFilters()).toBe(true)
    expect(ctx.snapshot()).toEqual({ userName: 'admin', status: '0', flag: true })

    query.value.userName = ''
    query.value.status = ''
    query.value.flag = false
    expect(ctx.hasActiveFilters()).toBe(false)
    expect(ctx.snapshot()).toEqual({})
    wrapper.unmount()
  })

  it('应用方案先回默认再按白名单注入并重查；未知键/分页不入请求', () => {
    const { wrapper, state } = mountCrud()
    const query = state.queryParams!
    query.value.userName = 'old'
    query.value.roleId = '9'
    query.value.pageNum = 7
    const ctx = useActiveFilterContext().value!

    ctx.apply({
      userName: 'bob',
      status: '1',
      pageNum: 99,
      pageSize: 5,
      unknownField: 'nope',
      nested: { beginTime: '2026-01-01' }
    })

    expect(state.onReset).toHaveBeenCalledTimes(1)
    expect(state.queryResetFields).toHaveBeenCalledTimes(1)
    expect(query.value.userName).toBe('bob')
    expect(query.value.status).toBe('1')
    expect(query.value.roleId).toBe('') // 未包含的旧条件回默认
    expect(query.value.pageNum).toBe(1)
    expect(query.value.pageSize).toBe(20) // 分页大小保留当前值
    expect('unknownField' in query.value).toBe(false)
    expect(query.value.nested).toEqual({})
    expect(state.listApi).toHaveBeenCalledWith(query.value)
    wrapper.unmount()
  })

  it('重置当前筛选回默认值并重查', () => {
    const { wrapper, state } = mountCrud()
    const query = state.queryParams!
    query.value.userName = 'old'
    query.value.pageNum = 3
    const ctx = useActiveFilterContext().value!
    ctx.reset()
    expect(query.value.userName).toBe('')
    expect(query.value.pageNum).toBe(1)
    expect(state.onReset).toHaveBeenCalledTimes(1)
    expect(state.listApi).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
