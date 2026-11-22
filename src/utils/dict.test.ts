/**
 * utils/dict useDict 单元测试（b71 补测：并发去重 + pendingMap 生命周期 + 中英标签回退）
 *
 * 锁定的真实缺陷面：
 * 1. pendingMap 并发去重（同类型多次同步调用只发一次底层请求）；
 * 2. `.finally` 清理 pendingMap —— 曾把 settled/rejected Promise 永久留在 Map 里：
 *    失败后该字典在整个会话内再也加载不出来，缓存失效后也只会拿到旧数据；
 * 3. locale=en-US 时按 dictLabelEn 取标签，英文标签为空必须回退中文 dictLabel
 *    （同时保留 labelZh/labelEn，供 locale 切换免重查）；
 * 4. 底层请求失败/后端 data 缺失时结果必须是空数组（不抛错、不产生 unhandled rejection）；
 * 5. **b150**：失败必须**可归因**——原先 `.catch(() => { res[dictType] = [] })` 把 err 整个丢掉，
 *    请求层那句通用提示里说不出"是哪个字典空了"，而 dictType 只有 useDict 这一层知道；
 *    归因判据按请求层**真实产出的三种拒绝形状**各走一遍（401 的 `httpStatus` / axios 的
 *    `response.status` / 业务码失败的裸 `Error`），少喂一种就是那一支没有生效路径（㉓）；
 * 6. **b150**：同一次失败只许一条提示（b125⑤）——请求层已经报过，useDict 侧不得再补第二句。
 *
 * 仅 mock 字典 api 模块与 i18n 的 getLanguage；pinia store 用真实实例（每例新 pinia）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { SysDictData } from '@/types'

const h = vi.hoisted(() => {
  const getDicts = vi.fn<(dictType: string) => Promise<{ data?: SysDictData[] | null }>>()
  const getLanguage = vi.fn<() => string>(() => 'zh-CN')
  return { getDicts, getLanguage }
})

vi.mock('@/api/system/dict/data', () => ({ getDicts: h.getDicts }))
vi.mock('@/i18n', () => ({ getLanguage: h.getLanguage }))

import { useDict } from './dict'
import { attachTraceId } from './traceId'
import { isRequestLayerError, markRequestLayerError } from './requestError'
import useDictStore from '@/store/modules/dict'
import { errorHub } from '@/utils/errorHub'

async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * 401 的拒绝形状，逐字段照 `utils/request.ts` 的私有函数 `sessionExpiredError` 复刻
 * （该函数不该为了测试放开，所以这里复刻形状而不是引它）。
 *
 * 但形状**必须由它对齐**：401 走的是 `httpStatus` 而不是 `response.status`，
 * 读错一支 = 会话过期时字典静默变空且说不出原因。本仓已经因为"按被测方的注释造夹具"
 * 错过一次真缺陷（AGENTS ㉓：`permission.test.ts` 的 401 夹具结构与产出码不符，
 * 守卫的 401 分支结构上从来没有生效路径，17 条单测全绿地看着真机落进 /500）。
 */
function sessionExpiredFixture(message: string): Error & { httpStatus?: number } {
  const err = new Error(message) as Error & { httpStatus?: number }
  err.httpStatus = 401
  return err
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('utils/dict useDict', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    h.getDicts.mockReset()
    h.getLanguage.mockReset().mockReturnValue('zh-CN')
    // errorHub 是模块级单例，不清就会跨用例累积计数（b126/㉕：跨用例污染全局容器）
    errorHub.clear()
  })

  it('同一字典类型并发调用只发一次底层请求（pendingMap 去重）', async () => {
    const d = deferred<{ data?: SysDictData[] | null }>()
    h.getDicts.mockReturnValue(d.promise)

    const first = useDict('sys_dedup')
    const second = useDict('sys_dedup')
    const third = useDict('sys_dedup', 'sys_dedup')

    expect(h.getDicts).toHaveBeenCalledTimes(1)
    expect(h.getDicts).toHaveBeenCalledWith('sys_dedup')
    expect(first['sys_dedup'].value).toEqual([])

    d.resolve({ data: [{ dictLabel: '男', dictValue: '0' }] })
    await flush()

    expect(first['sys_dedup'].value).toEqual([{ label: '男', labelZh: '男', labelEn: '', value: '0' }])
    expect(second['sys_dedup'].value).toEqual(first['sys_dedup'].value)
    expect(third['sys_dedup'].value).toEqual(first['sys_dedup'].value)
  })

  it('一次调用多个字典类型时按类型分别请求', async () => {
    h.getDicts.mockResolvedValue({ data: [] })

    useDict('type_a', 'type_b')

    expect(h.getDicts.mock.calls.map((c) => c[0])).toEqual(['type_a', 'type_b'])
  })

  it('解析成功后写入字典 store，后续同类型调用直接命中缓存不再请求', async () => {
    h.getDicts.mockResolvedValue({ data: [{ dictLabel: '启用', dictValue: '0' }] })

    const first = useDict('sys_cache_hit')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(1)
    expect(useDictStore().getDict('sys_cache_hit')).toHaveLength(1)

    const second = useDict('sys_cache_hit')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(1)
    // 首次调用的响应式结果与二次调用（走 store 缓存）内容一致
    expect(first['sys_cache_hit'].value).toEqual([{ label: '启用', labelZh: '启用', labelEn: '', value: '0' }])
    expect(second['sys_cache_hit'].value).toEqual(first['sys_cache_hit'].value)
  })

  it('完成后 pendingMap 被 .finally 清理：store 缓存失效后重新请求而非复用已完成的旧 Promise', async () => {
    h.getDicts.mockResolvedValueOnce({ data: [{ dictLabel: '旧值', dictValue: '1' }] })
    const first = useDict('sys_stale')
    await flush()
    expect(first['sys_stale'].value).toEqual([{ label: '旧值', labelZh: '旧值', labelEn: '', value: '1' }])

    // 模拟字典维护后 store 侧缓存被清除（如语言/字典变更后 removeDict）
    expect(useDictStore().removeDict('sys_stale')).toBe(true)
    h.getDicts.mockResolvedValueOnce({ data: [{ dictLabel: '新值', dictValue: '2' }] })

    const second = useDict('sys_stale')
    expect(h.getDicts).toHaveBeenCalledTimes(2)
    await flush()
    expect(second['sys_stale'].value).toEqual([{ label: '新值', labelZh: '新值', labelEn: '', value: '2' }])
  })

  it('locale=en-US：有英文标签用英文，英文缺失回退中文标签', async () => {
    h.getLanguage.mockReturnValue('en-US')
    h.getDicts.mockResolvedValue({
      data: [
        { dictLabel: '男', dictLabelEn: 'Male', dictValue: '0', listClass: 'primary', cssClass: 'tag-a' },
        { dictLabel: '未知', dictValue: '2' },
        { dictLabel: '女', dictLabelEn: '', dictValue: '1' },
        { dictLabel: '空值项', dictLabelEn: 'Empty' }
      ]
    })

    const res = useDict('sys_en_fallback')
    await flush()

    // b151：`getLanguage()` 由 computed **在读取时**调用，不在 useDict() 里预取——
    // 这句就是"缓存存语言中立条目、切语言免重拉"这条设计的活性判据。
    // 断言顺序不可颠倒：先在 useDict 之后断"已调用"会红在惰性求值上（改造前它确实提前算好 label）。
    expect(h.getLanguage, 'useDict 不得提前解析语言（label 是派生读数）').not.toHaveBeenCalled()
    const items = res['sys_en_fallback'].value
    expect(h.getLanguage).toHaveBeenCalled()
    expect(items).toHaveLength(4)
    expect(items[0]).toEqual({
      label: 'Male',
      labelZh: '男',
      labelEn: 'Male',
      value: '0',
      elTagType: 'primary',
      elTagClass: 'tag-a'
    })
    // 英文标签缺失 → 回退中文，且原始中英文字段保留（locale 切换无需重查）
    expect(items[1]).toEqual({ label: '未知', labelZh: '未知', labelEn: '', value: '2' })
    expect(items[1].elTagType).toBeUndefined()
    expect(items[2].label).toBe('女')
    // dictValue 缺失 → 归一为空串
    expect(items[3]).toEqual({ label: 'Empty', labelZh: '空值项', labelEn: 'Empty', value: '' })
  })

  /**
   * b151 的一条边界，按实登记而不留假判据：本文件的 `getLanguage` 是 **mock**，
   * 常量函数不是响应式源 ⇒ `computed` 不会因"语言变了"而重算。
   * 这里曾写过"切语言后读数换标签"，实测红在 `expected 'Male' to be '男'`——
   * **红的是夹具的形状，不是产品**（AGENTS ㉓：夹具必须等于生产码真实产出的形状）。
   * 生产里 `getLanguage()` 读的是 `i18n.global.locale.value` 那枚响应式源，所以
   * "切语言只重算、不重拉、不清缓存"由 **`dictLocaleSwitch.test.ts` 用真 i18n** 来钉；
   * 本文件只钉 mock 下也成立的两件事：语言选取规则 + 惰性求值（上面那条 `not.toHaveBeenCalled`）。
   */
  it('locale=zh-CN：即使有英文标签也取中文', async () => {
    h.getLanguage.mockReturnValue('zh-CN')
    h.getDicts.mockResolvedValue({ data: [{ dictLabel: '男', dictLabelEn: 'Male', dictValue: '0' }] })

    const res = useDict('sys_zh_label')
    await flush()

    expect(res['sys_zh_label'].value).toEqual([{ label: '男', labelZh: '男', labelEn: 'Male', value: '0' }])
    expect(res['sys_zh_label'].value[0].elTagClass).toBeUndefined()
  })

  it('底层请求失败：结果为空数组且不抛出，再次调用会重新请求（.finally 清理 rejected Promise）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      h.getDicts.mockRejectedValueOnce(new Error('字典服务不可用'))

      const res = useDict('sys_fail')
      await flush()
      expect(res['sys_fail'].value).toEqual([])
      expect(useDictStore().getDict('sys_fail')).toBeNull()

      h.getDicts.mockResolvedValueOnce({ data: [{ dictLabel: '恢复', dictValue: '9' }] })
      const retry = useDict('sys_fail')
      expect(h.getDicts).toHaveBeenCalledTimes(2)
      await flush()
      expect(retry['sys_fail'].value).toEqual([{ label: '恢复', labelZh: '恢复', labelEn: '', value: '9' }])
    } finally {
      warn.mockRestore()
    }
  })

  /**
   * 失败归因必须按**请求层真实产出的三种拒绝形状**各判一遍（b150 F3 / AGENTS ㉓）。
   *
   * 为什么一条不够：`utils/request.ts` 对不同失败走**不同**的 reject 形状，而
   * `httpStatusOf` 是这三条的唯一读法——只喂其中两条，第三条漏读照样绿。
   * 夹具一律由**生产码自己的构造函数**造，不按注释的形状手搓（㉓ 立的正是这件事：
   * `permission.test.ts` 拿 `{ response: { status: 401 } }` 当 401 的夹具，而真实 401
   * 是 `sessionExpiredError()` 造的 `Error`（只有 `httpStatus`、没有 `response`），
   * 于是那条守卫的 401 分支结构上从来没有生效路径，17 条单测全绿地看着真机落进 /500）。
   */
  it('失败归因：三种真实拒绝形状各说出自己的状态码（不得丢弃 err）', async () => {
    vi.stubEnv('DEV', true)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // ① 401：与 request.ts 同一条构造链（sessionExpiredError → attachTraceId → 打请求层标记）
      const expired = attachTraceId(sessionExpiredFixture('会话已过期'), 'trace-401')
      markRequestLayerError(expired)
      // ② HTTP 错误：axios 错误原样透出（状态码在 response.status）
      const gateway = attachTraceId(
        Object.assign(new Error('后端返回的那句话'), { response: { status: 503 } }),
        'trace-503'
      )
      markRequestLayerError(gateway)
      // ③ 业务码失败（400/403/500）：`new Error(msg)` —— 结构上带不出状态码
      const biz = attachTraceId(new Error('该字典已被停用'), 'trace-biz')
      markRequestLayerError(biz)
      // ④ 非请求层的意外（本层自己抛的）：读不出状态，也不得被当成请求层失败
      const bare = new Error('字典服务不可用')

      h.getDicts.mockRejectedValueOnce(expired).mockRejectedValueOnce(gateway).mockRejectedValueOnce(biz)
      useDict('dict_expired')
      useDict('dict_gateway')
      useDict('dict_biz_code')
      await flush()

      const lines = warn.mock.calls.map((call) => String(call[0]))
      const find = (name: string) => lines.find((line) => line.includes(name))
      // 每一条都必须点名到"是哪个字典空了"——归因是这一条存在的理由
      for (const name of ['dict_expired', 'dict_gateway', 'dict_biz_code']) {
        expect(find(name), `留痕必须点名 ${name}`).toBeDefined()
      }
      // ① 401 走 `httpStatus`：漏读这一支就等于"会话过期时字典静默变空且说不出原因"
      expect(find('dict_expired')).toContain('401')
      // ② axios 形状
      expect(find('dict_gateway')).toContain('503')
      // ③ 取不到状态一律 unknown，不得回落成某个具体状态码（与 `Number(null) === 0` 同族）
      expect(find('dict_biz_code')).toContain('unknown')
      // 不转发异常原文：那句话请求层已经提示过（同一次失败只许一条），且原文可能带路径（C.9）
      for (const leak of ['后端返回的那句话', '该字典已被停用', '会话已过期']) {
        expect(lines.join('\n'), `不得把请求层原文再抄一遍：${leak}`).not.toContain(leak)
      }

      // ④ 非请求层的意外同样要能归因（这一支防"只有打标记的才留痕"那种实现）
      warn.mockClear()
      h.getDicts.mockRejectedValueOnce(bare)
      useDict('dict_not_request_layer')
      await flush()
      expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toContain('dict_not_request_layer')
      expect(isRequestLayerError(bare), '裸 Error 不得被当成请求层失败（边界须按未知处理）').toBe(false)
      expect(isRequestLayerError(expired), '请求层拒绝必须带标记（同一次失败只许一条的依据）').toBe(true)
    } finally {
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })

  it('同一次失败只许一条提示：请求层报过之后 useDict 不得再补第二句（b125⑤）', async () => {
    // 正控用 record 而不是 report：report 会调度 600ms 的聚合弹窗定时器，
    // 用例之间不该留下一个还会自己弹框的时钟（㉓(c)：定时器会跨用例记账）。
    errorHub.record('error', 'api', '请求层的那句提示')
    const before = errorHub.issues.length
    // 正控必须成立——否则"计数没变"什么也证明不了（⑥：反脆弱要配真能转红的正控）
    expect(before).toBe(1)

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      h.getDicts.mockRejectedValueOnce(new Error('字典服务不可用'))
      useDict('dict_single_sentence')
      await flush()
      expect(errorHub.issues.length).toBe(before)
    } finally {
      warn.mockRestore()
      errorHub.clear()
    }
  })

  it('后端 data 缺失（undefined/null）时映射为空数组而不是抛错', async () => {
    h.getDicts.mockResolvedValueOnce({}).mockResolvedValueOnce({ data: null })

    const a = useDict('sys_no_data')
    const b = useDict('sys_null_data')
    await flush()

    expect(a['sys_no_data'].value).toEqual([])
    expect(b['sys_null_data'].value).toEqual([])
    expect(useDictStore().getDict('sys_no_data')).toEqual([])
  })

  // b253 F-B：登出/换号是会话边界。字典按 operator.tenant_id 过滤，若旧账号在途
  // 请求在 cleanDict() 之后回来并写 store，会把 A 租户的字典选项污染进 B 租户新会话。
  it('跨越 cleanDict 会话边界的在途字典响应不得写进新会话 store', async () => {
    const store = useDictStore()
    let resolveOld: ((v: { data: SysDictData[] }) => void) | undefined
    h.getDicts.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve
        })
    )

    useDict('sys_cross_session')
    await flush() // 请求已发出，挂在途
    expect(h.getDicts).toHaveBeenCalledWith('sys_cross_session')

    // 换号：clearLocalSession 调用 cleanDict（epoch++、清缓存与失败归因）
    store.cleanDict()
    const epochAfterSwitch = store.epoch
    expect(epochAfterSwitch).toBeGreaterThan(0)

    // b272：迟到响应被丢弃的同一拍会以**新代次补发一轮**（条目仍是 null、
    // watch 无变化信号，不补发则已挂载组件空到下次交互）。先 stub 补发这轮的响应。
    h.getDicts.mockResolvedValueOnce({
      data: [{ dictValue: 'b_tenant', dictLabel: 'B 租户', dictType: 'sys_cross_session' } as SysDictData]
    })

    // 旧账号（A 租户）的响应迟到
    resolveOld!({
      data: [{ dictValue: 'a_tenant_only', dictLabel: 'A 租户专属', dictType: 'sys_cross_session' } as SysDictData]
    })
    await flush()

    // 旧数据不得写入：此刻缓存里若有数据，只能是补发轮拿到的新会话数据
    // （补发在同一拍以新 epoch 出网——旧值 a_tenant_only 必须缺席）
    const got = store.getDict('sys_cross_session')?.map((o) => o.value) ?? []
    expect(got, '旧会话在途结果不得写入新会话字典缓存（跨租户污染）').not.toContain('a_tenant_only')
    expect(got).toEqual(['b_tenant'])
    // 旧 1 次 + 补发 1 次：丢弃分支立即重新出网（补发走新 epoch 的 pendingKey）
    expect(h.getDicts).toHaveBeenCalledTimes(2)

    // 新会话再请求同类型：补发已落地（条目在缓存），不再出网
    useDict('sys_cross_session')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(2)
    expect(store.getDict('sys_cross_session')?.map((o) => o.value)).toEqual(['b_tenant'])
  })

  it('b272：removeDict 显式失效后，在途旧数据不得写回缓存且失效后的重取不被旧 pending 挡路', async () => {
    const store = useDictStore()
    // ① 在途请求挂起（字典数据编辑前的旧数据在路上）
    const d = deferred<{ data?: SysDictData[] | null }>()
    h.getDicts.mockReturnValueOnce(d.promise)
    useDict('sys_edit_race')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(1)

    // ② 显式失效：条目尚未落地 removeDict 返回 false，但代次必须递增——
    //    无条件失效否则"无条目 + 在途"窗口里旧响应照常写回（b272 缺陷面）。
    const epochBefore = store.epoch
    expect(store.removeDict('sys_edit_race')).toBe(false)
    expect(store.epoch).toBe(epochBefore + 1)

    // ③ 失效后的重取（useDict 的 watch / 新挂载触发）：新代次 pendingKey 不被
    //    旧在途挡住 ⇒ 真正出网拿编辑后的数据。
    h.getDicts.mockResolvedValueOnce({
      data: [{ dictValue: 'fresh', dictLabel: '新值', dictType: 'sys_edit_race' } as SysDictData]
    })
    useDict('sys_edit_race')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(2)
    expect(store.getDict('sys_edit_race')?.map((o) => o.value)).toEqual(['fresh'])

    // ④ 旧响应迟到：回写作废（不得覆盖 fresh）；丢弃分支的补发命中已落地条目
    //    （ensureDictLoaded 首判 getDict 非 null 直接返回）⇒ 不重复出网。
    d.resolve({
      data: [{ dictValue: 'stale', dictLabel: '旧值', dictType: 'sys_edit_race' } as SysDictData]
    })
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(2)
    expect(store.getDict('sys_edit_race')?.map((o) => o.value)).toEqual(['fresh'])
  })

  it('b272：removeDict 删除已落地条目时同样递增代次，失效后的在途旧数据不得复活', async () => {
    const store = useDictStore()
    // ① 首次加载落地
    h.getDicts.mockResolvedValueOnce({
      data: [{ dictValue: 'v1', dictLabel: '第一版', dictType: 'sys_edit_landed' } as SysDictData]
    })
    useDict('sys_edit_landed')
    await flush()
    expect(store.getDict('sys_edit_landed')?.map((o) => o.value)).toEqual(['v1'])

    // ② removeDict 删条目（返回 true）→ 代次递增 → watch（条目 null）触发重取
    const epochBefore = store.epoch
    expect(store.removeDict('sys_edit_landed')).toBe(true)
    expect(store.epoch).toBe(epochBefore + 1)
    expect(store.getDict('sys_edit_landed')).toBeNull()

    // ③ 重取在途挂起（编辑前旧版数据还在路上）
    const d = deferred<{ data?: SysDictData[] | null }>()
    h.getDicts.mockReturnValueOnce(d.promise)
    useDict('sys_edit_landed')
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(2)

    // ④ 连续第二次显式失效（管理员又删了一次）：代次再递增 ⇒ ③ 的在途回写作废
    expect(store.removeDict('sys_edit_landed')).toBe(false)
    expect(store.epoch).toBe(epochBefore + 2)

    // ⑤ ③ 的响应迟到：epoch 不匹配 ⇒ 不写回；丢弃分支补发一轮拿到最新数据
    h.getDicts.mockResolvedValueOnce({
      data: [{ dictValue: 'v2', dictLabel: '第二版', dictType: 'sys_edit_landed' } as SysDictData]
    })
    d.resolve({
      data: [{ dictValue: 'v1', dictLabel: '第一版', dictType: 'sys_edit_landed' } as SysDictData]
    })
    await flush()
    expect(h.getDicts).toHaveBeenCalledTimes(3)
    expect(store.getDict('sys_edit_landed')?.map((o) => o.value)).toEqual(['v2'])
  })
})
