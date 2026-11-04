/**
 * 定时任务详情的「执行状态 / 异常信息 / 策略标签」回归锁（b154 立）。
 *
 * 立的案不是"这一页显示错了"，而是**同一族缺陷在本页的断面**：
 * 改造前这里写的是 `logForm.status == 0` / `jobForm.misfirePolicy == 0` 这类**数字比较**，
 * 而后端 `sys_job_log.status`、`sys_job.misfire_policy`、`concurrent` 三列都是
 * `Option<String>`（写侧只产出 `'0'`/`'1'` 与 `'1'`/`'2'`/`'3'`，
 * `service/sys_job_service.rs:35-42` 还把 misfire 显式限制成 1/2/3）。
 * 松散 `==` 恰好两边都能过，所以这一页**今天是对的**——但它对得很脆：
 * b151 解除 `global.d.ts` 的类型遮蔽后，同族在操作日志详情暴露成真缺陷
 * （`form.status === 0` 恒假 ⇒ 每条日志都画成红色「异常」，见 `operlog/detailStatus.test.ts`），
 * 而本页只要有人"顺手把 `==` 收成 `===`"而不看列的真实类型，就会立刻长出同一个洞。
 * 本批已把它收成 `=== '0'`，这条锁的作用就是让**退回数字比较**这件事必须红。
 *
 * 夹具形状取**生产码真实产出的形状**（字符串），而不是按被测方的注释造（㉓）。
 * 三条方向成对，防止"永远显示失败"或"标签全写死"这两种反向修法蒙过去。
 *
 * ④/④b 立的是同一族的**第二个断面**，而且是更贵的那个：改造前这两行读的是
 * `logForm.startTime` / `logForm.endTime`，而 `sys_job_log` **根本没有这两列**
 * （运行库 `PRAGMA table_info` 实测十列：无 start_time / end_time；写侧
 * `scheduler/mod.rs:1674-1689` 只落 `duration_ms` 与 `create_time`）⇒「开始时间」「结束时间」
 * 恒为空、`v-if` 里的「耗时」行**结构上永远不渲染**；而后端真实产出、且与
 * `/metrics` 的 job 直方图同一计时点的 `durationMs` 在前端**零消费点**（全仓 grep 只命中类型声明）。
 * 一句"界面显示两个后端从不产出的字段，同时把已经产出的那个扔掉"——这是前言 67(a)
 * 「字段存在不等于字段被消费」的反向形状：字段被消费了，但字段不存在。
 */
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import type { SysJob } from '@/types/api/monitor/job'
import type { SysJobLog } from '@/types/api/monitor/jobLog'

vi.mock('@/utils/dict', () => ({ useDict: () => ({ sys_job_group: ref([]) }) }))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k, te: () => false }) }
})

import JobDetail from './detail.vue'

const stubs = {
  'el-dialog': { template: '<div class="dialog-stub"><slot /><slot name="footer" /></div>' },
  // type 与文本都要读：判据问的是"这一条被说成成功还是失败"，只看其中一个都能被蒙过去
  'el-tag': { props: ['type'], template: '<span class="tag-stub" :data-type="type"><slot /></span>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-row': { template: '<div><slot /></div>' },
  'el-col': { props: ['span'], template: '<div><slot /></div>' },
  'el-button': { template: '<button><slot /></button>' },
  'dict-tag': { template: '<span class="dict-stub" />' }
}

function mountView(row: SysJob | SysJobLog, type: 'job' | 'log') {
  return mount(JobDetail, {
    props: { row, type, visible: true },
    global: { stubs }
  })
}

/** 按"标签里出现哪个键"取标签：文本与 `data-type` 同源于同一个节点，才叫读被测对象 */
function tagWith(w: ReturnType<typeof mountView>, keyRe: RegExp) {
  const tag = w.findAll('.tag-stub').find((n) => keyRe.test(n.text()))
  if (!tag) throw new Error(`详情里没有渲染出匹配 ${keyRe} 的标签 ⇒ 判据读不到被测对象`)
  return tag
}

describe('任务执行日志详情：状态与异常卡必须由 status（字符串）决定', () => {
  it('① status="0" ⇒ 绿色「正常」，且不出现异常信息卡', async () => {
    const w = mountView({ jobLogId: 1, status: '0', exceptionInfo: '' }, 'log')
    await flushPromises()

    expect(tagWith(w, /job\.tip\.(normal|fail)/).attributes('data-type')).toBe('success')
    expect(w.find('.error-msg').exists(), '成功日志不得带出「异常信息」卡').toBe(false)
  })

  it('② status="1" ⇒ 红色「失败」，异常卡出现并带出后端原文', async () => {
    const w = mountView({ jobLogId: 2, status: '1', exceptionInfo: '任务执行超时' }, 'log')
    await flushPromises()

    expect(tagWith(w, /job\.tip\.(normal|fail)/).attributes('data-type')).toBe('danger')
    expect(w.find('.error-msg').text()).toBe('任务执行超时')
  })

  it('③ 数字 0 不得被认成「正常」（退回 `status == 0` 式数字比较必须在这条上红）', async () => {
    // 后端列是 `Option<String>` ⇒ 生产码**产不出**数字 0；把它喂进来是为了让"判据只看类型"这件事受力
    const w = mountView({ jobLogId: 3, status: 0 as unknown as '0', exceptionInfo: '旧写法残留' }, 'log')
    await flushPromises()

    expect(tagWith(w, /job\.tip\.(normal|fail)/).attributes('data-type'), '数字 0 走的是 else 支（诚实按失败说）').toBe(
      'danger'
    )
  })

  it('④「耗时」只由后端 duration_ms 决定：有值就显示（成功与失败一样），缺值不得凭空画一个 0', async () => {
    const ok = mountView({ jobLogId: 4, status: '0', durationMs: 1234 }, 'log')
    await flushPromises()
    expect(ok.text()).toContain('jobLog.detail.costTime')
    expect(ok.text()).toContain('1234')

    const failed = mountView({ jobLogId: 5, status: '1', durationMs: 88 }, 'log')
    await flushPromises()
    expect(failed.text(), '失败行的耗时同样是实测事实，不该因为状态就藏起来').toContain('88')

    const missing = mountView({ jobLogId: 6, status: '0' }, 'log')
    await flushPromises()
    expect(missing.text(), '后端没落 duration_ms（旧行）时整行必须缺席，而不是显示算出来的 0').not.toContain(
      'jobLog.detail.costTime'
    )

    const zero = mountView({ jobLogId: 7, status: '0', durationMs: 0 }, 'log')
    await flushPromises()
    expect(zero.text(), '0 毫秒是合法读数，不得被真值判断当成缺值').toContain('jobLog.detail.costTime')
  })

  it('④b「开始时间 / 结束时间」两行不得回来：`sys_job_log` 没有这两列，界面只能显示真实产出的字段', async () => {
    const w = mountView({ jobLogId: 12, status: '0', durationMs: 5, createTime: '2026-11-04 10:00:03' }, 'log')
    await flushPromises()
    expect(w.text(), '读回不存在的字段 = 又造出一行永远为空的"字段"（前言 67(a) 的反向断面）').not.toContain(
      'jobLog.detail.startTime'
    )
    expect(w.text()).not.toContain('jobLog.detail.endTime')
    expect(w.text(), '「记录时间」是后端真实列 create_time，必须仍在').toContain('jobLog.detail.recordTime')
    expect(w.text()).toContain('2026-11-04 10:00:03')
  })
})

describe('任务配置详情：策略与并发标签必须由字符串值决定', () => {
  it.each([
    ['1', 'job.tip.executeImmediate'],
    ['2', 'job.tip.executeOnce'],
    ['3', 'job.tip.abandon']
  ] as const)('⑤ misfirePolicy="%s" ⇒ 只出现 %s 这一枚标签', async (value, key) => {
    const w = mountView({ jobId: 7, misfirePolicy: value }, 'job')
    await flushPromises()

    const tags = w.findAll('.tag-stub').map((n) => n.text())
    expect(tags.filter((t) => /job\.tip\.(executeImmediate|executeOnce|abandon)/.test(t))).toEqual([key])
  })

  it('⑥ misfirePolicy 取不到（NULL）⇒ 兜底给「-」而不得谎称某一策略', async () => {
    const w = mountView({ jobId: 8 }, 'job')
    await flushPromises()

    const fallback = w.findAll('.tag-stub').find((n) => n.text() === '-')
    expect(fallback, '未知/缺失策略必须落到兜底标签').toBeTruthy()
    expect(w.text()).not.toContain('job.tip.executeImmediate')
  })

  it('⑦ concurrent="0" ⇒ 「允许」绿色，"1" ⇒ 「禁止」红色（方向成对，防"永远允许"）', async () => {
    const allow = mountView({ jobId: 9, concurrent: '0' }, 'job')
    await flushPromises()
    expect(tagWith(allow, /job\.tip\.(allowConcurrent|forbidConcurrent)/).attributes('data-type')).toBe('success')

    const forbid = mountView({ jobId: 10, concurrent: '1' }, 'job')
    await flushPromises()
    expect(tagWith(forbid, /job\.tip\.(allowConcurrent|forbidConcurrent)/).attributes('data-type')).toBe('danger')
  })

  it('⑧ 任务状态 "0" ⇒ 「正常」，"1" ⇒ 「暂停」（与日志的 normal/fail 是两套文案，不得互串）', async () => {
    const paused = mountView({ jobId: 11, status: '1' }, 'job')
    await flushPromises()
    expect(tagWith(paused, /job\.tip\.(normal|paused)/).text()).toContain('job.tip.paused')
    expect(paused.text(), '任务详情里不该出现日志用的「失败」键').not.toContain('job.tip.fail')
  })
})
