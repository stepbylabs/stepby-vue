/**
 * 字典加载失败出口的行为锁（b151 立，b154 补判据）。
 *
 * 立的案：`useDict` 失败时把选项折成空数组，而"因为失败而空"与"这个字典本来就没有项"
 * 在界面上逐像素同形 —— 用户看到"没有可用状态"，运维看到"字典表空了"，两边都会被那句话
 * 支使去改错的地方。出口只此一处（App 级），因此这一族的行为必须由这一处自己证明：
 *
 * 1. 有失败 ⇒ 提示条出现，并**逐条点名**是哪个 dictType、后端给的状态码；
 * 2. 状态码取不到（0）⇒ 说"未知"，不得回落成某一类失败（`httpStatusOf` 同一条纪律）；
 * 3. 合法空字典 ⇒ **不得**出现这一条（失败与空是两种事实，各自有各自的界面）；
 * 4. 点重试 ⇒ 只调一次通道；成功后归因被撤销 ⇒ 整条自己消失（不需要重挂载、不需要整页重载）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const hoisted = vi.hoisted(() => ({ retryFailedDicts: vi.fn(() => ['sys_normal_disable']) }))

vi.mock('@/utils/dict', () => ({
  // 真实通道**不收参数**（重试的就是"当前归因表里那几个 key"），所以这里不转发实参：
  // `(...a: unknown[]) => fn(...a)` 在 TS2556 下不成立，且把"它有参数"这个假形状写进夹具。
  retryFailedDicts: () => hoisted.retryFailedDicts()
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, named?: Record<string, unknown>) => (named ? `${k}:${Object.values(named).join(',')}` : k)
    })
  }
})

import DictFailureNotice from './index.vue'
import useDictStore from '@/store/modules/dict'

const NOTICE = '[data-testid="dict-failure-notice"]'

function mountNotice() {
  return mount(DictFailureNotice, {
    global: {
      stubs: {
        'el-button': {
          props: ['size', 'type', 'plain'],
          emits: ['click'],
          template: '<button @click="$emit(\'click\')"><slot /></button>'
        }
      }
    }
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('字典失败提示条：只陈述事实，且只此一处出口', () => {
  it('① 有失败 ⇒ 出现提示，逐条点名 dictType 与状态码（含可访问性）', () => {
    const store = useDictStore()
    store.markFailed('sys_normal_disable', 503)

    const w = mountNotice()
    const notice = w.find(NOTICE)
    expect(notice.exists(), '字典没加载出来必须看得见').toBe(true)
    expect(notice.attributes('role')).toBe('status')
    expect(notice.attributes('aria-live')).toBe('polite')
    expect(notice.text()).toContain('dictNotice.item:sys_normal_disable,503')
  })

  it('② 取不到状态码（0）⇒ 走 unknown 文案，不得冒充某一类失败', () => {
    useDictStore().markFailed('sys_oper_type', 0)

    const text = mountNotice().find(NOTICE).text()
    expect(text).toContain('dictNotice.itemUnknown:sys_oper_type')
    expect(text, '状态码未知时不得把键名换成"带状态码"那一条文案').not.toContain('dictNotice.item:')
  })

  it('③ 多条失败必须逐条都在（一条都不能被合并成"部分字典异常"）', () => {
    const store = useDictStore()
    store.markFailed('sys_normal_disable', 500)
    store.markFailed('sys_job_group', 401)

    const spans = mountNotice().find(NOTICE).findAll('span')
    const names = spans.map((s) => s.text())
    expect(names.filter((n) => /sys_normal_disable/.test(n))).toHaveLength(1)
    expect(names.filter((n) => /sys_job_group/.test(n))).toHaveLength(1)
  })

  it('④ 合法空字典不得出现这一条（"没有项"与"没加载出来"是两种界面）', () => {
    const store = useDictStore()
    // 真实链路：请求成功、后端回空数组 ⇒ setDict(key, [])，而不是 markFailed
    store.setDict('sys_empty_by_design', [])

    const w = mountNotice()
    expect(w.find(NOTICE).exists(), '零条目是事实，不是故障 ⇒ 不得弹失败条').toBe(false)
    expect(store.getDict('sys_empty_by_design'), '缓存里确实有一条"合法为空"的记录').toEqual([])
    expect(store.failed).toHaveLength(0)
  })

  it('⑤ 重试只走一次通道；成功撤销归因后提示条自己消失（无需重挂载）', async () => {
    const store = useDictStore()
    store.markFailed('sys_normal_disable', 500)

    const w = mountNotice()
    expect(w.find(NOTICE).exists()).toBe(true)

    await w.find('button').trigger('click')
    expect(hoisted.retryFailedDicts).toHaveBeenCalledTimes(1)
    // 在途期间不撤销归因（否则一次点击会先消失再出现，两条相反的画面）
    expect(w.find(NOTICE).exists(), '重试在途时不得先把提示条抹掉').toBe(true)

    // 成功分支：setDict 顺带 clearFailed ⇒ 派生读数让它自己消失
    store.setDict('sys_normal_disable', [{ labelZh: '正常', labelEn: 'Normal', value: '0' }])
    await flushPromises()
    expect(w.find(NOTICE).exists(), '恢复后提示条必须自己消失').toBe(false)
  })

  it('⑥ 再次失败 ⇒ 只刷新最近一次状态码，不重复堆积条目（同一件事只许说一句）', () => {
    const store = useDictStore()
    store.markFailed('sys_normal_disable', 500)
    store.markFailed('sys_normal_disable', 503)

    expect(store.failed).toHaveLength(1)
    expect(store.failed[0].status).toBe(503)
    expect(mountNotice().find(NOTICE).text()).toContain('dictNotice.item:sys_normal_disable,503')
  })
})
