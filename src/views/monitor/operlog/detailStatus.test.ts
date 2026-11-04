/**
 * 操作日志详情的「执行状态」与「异常信息」回归锁（b154 立）。
 *
 * 立的案（信号来自 b151 解除类型遮蔽后的 `TS2367` 计数，HEAD 复核确认缺陷仍在，本批按根修）：
 * 两处判据写的是 `form.status === 0` / `form.status !== 0`，而 `sys_oper_log.status` 的后端列是
 * `Option<String>`（写侧只产出 `"0"` / `"1"`，`middleware/oper_log.rs:376-380`），
 * 于是 `=== 0` **恒假**、`!== 0` **恒真**：
 * ① 每一条日志（包括成功的）都画成红色「异常」；② 每张详情都带出一块「异常信息」，
 * 成功日志里它还是空的。同一条事实在列表页走 `dict-tag`（值同为字符串）显示成「成功」
 * ⇒ 列表说成功、详情说异常，两屏互相矛盾。
 *
 * 三条判据（方向刻意成对，防止"永远显示异常"这种修法蒙过去）：
 * 1. `status='0'` ⇒ 标签必须是 success + 「正常」，且**不得**出现异常信息卡；
 * 2. `status='1'` ⇒ 标签必须是 danger + 「异常」，异常信息卡出现且带出 `errorMsg`；
 * 3. 卡片只由状态驱动：成功行即便带着 `errorMsg`（历史脏数据）也不显示异常卡，
 *    否则"成功但有残留文本"会再次把两屏分开说。
 */
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import type { SysOperLog } from '@/types/api/monitor/operlog'

vi.mock('@/utils/dict', () => ({
  useDict: () => ({ sys_oper_type: ref([]) })
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})

vi.mock('@/plugins/modal', () => ({ default: { msgSuccess: vi.fn(), msgError: vi.fn() } }))
vi.mock('@/utils/clipboard', () => ({ copyText: vi.fn(async () => true) }))

import OperlogDetail from './detail.vue'

const stubs = {
  'el-dialog': { template: '<div class="dialog-stub"><slot /></div>' },
  // type 与文本都要读：判据问的是"这一条被说成成功还是失败"，只看其中一个都能被蒙过去
  'el-tag': { props: ['type'], template: '<span class="tag-stub" :data-type="type"><slot /></span>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { props: ['span'], template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'el-tooltip': { template: '<span><slot /></span>' }
}

function mountDetail(row: SysOperLog) {
  return mount(OperlogDetail, {
    props: { row, visible: true },
    global: { stubs }
  })
}

/** 基本信息里那一枚「执行状态」标签（模板里唯一带 normal/abnormal 文案的 tag） */
function statusTag(w: ReturnType<typeof mountDetail>) {
  const tag = w.findAll('.tag-stub').find((n) => /normal|abnormal/.test(n.text()))
  if (!tag) throw new Error('详情里没有渲染出「执行状态」标签 ⇒ 判据读不到被测对象')
  return tag
}

describe('操作日志详情：状态与异常信息必须由 status 决定（b151）', () => {
  it('① status="0" ⇒ 绿色「正常」，且不出现异常信息卡', async () => {
    const w = mountDetail({ operId: 1, status: '0', errorMsg: '', operName: 'admin' })
    await flushPromises()

    expect(statusTag(w).attributes('data-type')).toBe('success')
    expect(statusTag(w).text()).toContain('operlog.detail.normal')
    expect(w.find('.error-msg').exists(), '成功日志不得带出「异常信息」卡').toBe(false)
  })

  it('② status="1" ⇒ 红色「异常」，异常信息卡出现并带出后端原文', async () => {
    const w = mountDetail({ operId: 2, status: '1', errorMsg: '租户闸门拒绝登录' })
    await flushPromises()

    expect(statusTag(w).attributes('data-type')).toBe('danger')
    expect(statusTag(w).text()).toContain('operlog.detail.abnormal')
    expect(w.find('.error-msg').text()).toBe('租户闸门拒绝登录')
  })

  it('③ 异常卡只由状态驱动：成功行残留的 errorMsg 不得让卡片显形', async () => {
    const w = mountDetail({ operId: 3, status: '0', errorMsg: '历史脏数据' })
    await flushPromises()

    expect(statusTag(w).attributes('data-type')).toBe('success')
    expect(w.find('.error-msg').exists(), '卡片跟着 status 走，不是跟着 errorMsg 有没有字走').toBe(false)
  })

  it('④ 缺失 status 不得被读成「正常」（未知态保守按异常说，且不谎称有内容）', async () => {
    const w = mountDetail({ operId: 4, errorMsg: '' })
    await flushPromises()

    expect(statusTag(w).attributes('data-type')).toBe('danger')
  })
})
