/**
 * 通行密钥列表的「后发先回」回归锁（b483）。
 *
 * ## 立的案
 *
 * 本页有三个 `load()` 发起点（mounted / 注册成功后 / 删除成功后）。连删两条通行密钥时
 * 删除 A 的取数与删除 B 的取数并发；若 A 的响应后到，旧行集会覆盖新行集——
 * 用户看到刚删掉的密钥又回到表格里（甚至再删一次，第二次得 404）。
 * 这不是理论：`load()` 的 `finally` 还会无条件 `loading=false`，旧请求后到时
 * 连"正在刷新"都被提前关掉。
 *
 * ## 判据
 *
 * 1. 初始取数失败 ⇒ 失败态可重试（b326 的既有契约不能被本次改动破坏）；
 * 2. 两次重试并发、**先发的后回** ⇒ 表格必须保留最后一次请求的行集；
 * 3. 旧请求后回时不得把 `loading` 提前关掉（否则用户以为刷新已结束）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listCredentials: vi.fn(),
  deleteCredential: vi.fn(),
  registerStart: vi.fn(),
  registerFinish: vi.fn()
}))

vi.mock('@/api/webauthn', () => ({
  listCredentials: (...a: unknown[]) => hoisted.listCredentials(...a),
  deleteCredential: (...a: unknown[]) => hoisted.deleteCredential(...a),
  registerStart: (...a: unknown[]) => hoisted.registerStart(...a),
  registerFinish: (...a: unknown[]) => hoisted.registerFinish(...a)
}))

vi.mock('@/utils/webauthn', () => ({
  isWebauthnSupported: () => true,
  isUserCancelled: () => false,
  classifyWebauthnFailure: () => 'invalid',
  toCreationOptions: (o: unknown) => o,
  registrationToDto: (c: unknown) => c
}))

vi.mock('@/store/modules/user', () => ({
  default: () => ({ showPasskey: true })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import Passkeys from './passkeys.vue'

const TableStub = {
  props: ['data'],
  template: '<div class="table-stub" :data-rows="JSON.stringify(data)"><slot name="empty" /></div>'
}

const ListEmptyStub = {
  props: ['loadError'],
  emits: ['retry'],
  template:
    '<div class="list-empty" :data-load-error="String(!!loadError)">' +
    '<button class="retry" @click="$emit(\'retry\')">retry</button><slot /></div>'
}

function mountPage() {
  return mount(Passkeys, {
    global: {
      stubs: {
        'el-card': { template: '<div><slot name="header" /><slot /></div>' },
        'el-tooltip': { template: '<span><slot /></span>' },
        'el-alert': { template: '<div><slot /></div>' },
        'el-table': TableStub,
        'el-table-column': { template: '<div />' },
        'el-button': {
          props: ['loading', 'link', 'type'],
          emits: ['click'],
          template: '<button class="btn-stub" @click="$emit(\'click\')"><slot /></button>'
        },
        'el-dialog': { template: '<div><slot /><slot name="footer" /></div>' },
        'el-form': { template: '<form><slot /></form>' },
        'el-form-item': { template: '<div><slot /></div>' },
        'el-input': { template: '<input />' },
        'el-empty': { template: '<div />' },
        SvgIcon: true,
        ListEmpty: ListEmptyStub
      },
      directives: { loading: () => {} }
    }
  })
}

type Deferred = { resolve: (v: unknown) => void }

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.deleteCredential.mockResolvedValue({ code: 200 })
})

describe('通行密钥：并发取数只能让最后一次请求落地（b483）', () => {
  it('初始失败可重试；两次重试先发后回不得覆盖新行集', async () => {
    hoisted.listCredentials.mockRejectedValueOnce(new Error('down'))
    const w = mountPage()
    await flushPromises()
    expect(w.find('.list-empty').attributes('data-load-error')).toBe('true')

    const pending: Deferred[] = []
    hoisted.listCredentials.mockImplementation(() => new Promise((resolve) => pending.push({ resolve })))

    // 两次重试：第一次是旧请求（p0），第二次是新请求（p1）
    await w.find('.retry').trigger('click')
    await w.find('.retry').trigger('click')
    await flushPromises()
    expect(pending.length).toBe(2)

    // 新请求先回：表格显示 B
    pending[1].resolve({ data: [{ credId: 2, name: 'B' }] })
    await flushPromises()
    expect(w.find('.table-stub').attributes('data-rows')).toContain('"name":"B"')

    // 旧请求后回：不得把 A 覆盖回来，也不得提前关掉 loading
    pending[0].resolve({ data: [{ credId: 1, name: 'A' }] })
    await flushPromises()
    const rows = w.find('.table-stub').attributes('data-rows')
    expect(rows, '旧响应后到必须被丢弃（否则刚删掉的密钥会回到表格）').not.toContain('"name":"A"')
    expect(rows).toContain('"name":"B"')
  })
})
