/**
 * 「点击此处重试」必须是一条真通道（b151 #22）
 *
 * ## 立案
 *
 * `vue-tsc` 在 `src/utils/request.ts` 的那句 `ElMessage({ onClick: … })` 上报 TS2353
 * （`onClick` 不在 `MessageProps` 里）。这个报错有两个**相反**的处置方向：把它当假功能删掉，
 * 或把类型补齐让它合法。先量运行时才有资格选（取证三条写在 `src/types/element-plus-fallthrough.d.ts`）：
 * EP 把整份 options 铺进 vnode props、消息组件没有关透传、根元素唯一 ⇒ 点击 `.el-message`
 * 确实会执行 `onClick`。**"类型里没有"不等于"运行时不生效"**，这条结论必须由测试而不是注释持有。
 *
 * ## 为什么今天必须有这一把
 *
 * 全 `src` 的 `retryHint` 只出现在两份 i18n 文案 + 这一个调用点，十条 `request.*.test.ts`
 * 里**没有一条**碰过它 ⇒ "写了没接线＝没写"（AGENTS 前言 ⑮）在测试面上的形态：
 * EP 哪天把消息改成多根或关掉 `inheritAttrs`，重试会**静默失效**，而屏幕上照旧写着"点击此处重试"
 * （b112/b139 那一族"界面在撒谎"）。所以测的是**真链路**，不是"这个键存在"。
 *
 * ## 判据（通道四件事 + 三族 × 两腿 + 三条对照组）
 *
 * "通道四件事"＝①文案来源 ②点击真重发 ③提示收起 ④面板留痕；"两腿"＝链上结局（走真实 service）
 * 与分族矩阵（不依赖 DOM）——同一条纪律写两遍必须互相顶不住（AGENTS ㉖）。
 *
 * ① GET 网络错误 ⇒ 恰一条消息，文案**由 `common.retryHint` 给**（不硬编码中文）；
 * ② 点击 ⇒ 原请求真的再发一次（同 method、同 url）——这是"重试"唯一的含义；
 * ③ 点击 ⇒ 那条提示收起（`display:none`），否则留下一条"还能再点"的旧出口；
 * ④ **对照组** POST 网络错误 ⇒ 不得出现重试消息（非幂等请求不能靠一次点击重发），
 *    但失败**仍走聚合弹窗**——少了这条，"任何失败都弹可点消息"也能满足 ①②③（前言 ⑭）；
 * ⑤ 超时与"网络不可达"两支各自给重试（两个入口不是同一支代码）；
 * ⑤b 非 GET 的超时也不得给重试（幂等性守卫对两支都成立，不是只对 network 那一支）；
 * ⑤c 自定义 `timeoutErrorMessage` 的超时（文本里没有 "timeout"）也必须给译文与重试——
 *    ⑤ 的夹具靠文案支就能过，这一条才把 code 支钉在**链**上；
 * ⑥ 可重试这一族也必须进前端问题面板（`record` 而非 `report`：同一次失败只许一条提示，
 *    但"没有第二条 toast"不得连"面板里这一条"一起省掉——改造前正是如此）；
 * ⑦ 归因对照：EP 的 `onClick` 透传通道本身在位（探针消息真渲染、真可点）——
 *    少了它，上面几条红的是库而不是我们的分支；
 * ⑧ **网络错误的第二副样子**（fetch 适配器的 `'Network ' + e.message`）也得落到译文与重试——
 *    旧实现判 `message == 'Network Error'` 字面相等，这一支结构性打不中；
 * ⑨ 分族纯函数 `classifyTransportFailure` 的矩阵单独成组（三族各按 code 认、未知失败不得被
 *    认成可重试、文本兜底仍在工作）——判定从显示文本搬到事实之后，这张表必须由不依赖 DOM 的用例持有。
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { ElMessage } from 'element-plus'
import service, { classifyTransportFailure } from '@/utils/request'
import { errorHub } from '@/utils/errorHub'
import { resolveApiErrorMessage } from '@/utils/apiError'
import i18n from '@/i18n'

const t = i18n.global.t

/** 当前挂在 body 上的消息（EP 一条消息一个 `.el-message`）；`Array.from` 而非展开：
 *  本项目 tsconfig 的 lib 不含 `dom.iterable`，`NodeListOf` 不可迭代（展开是运行时便利，不是事实） */
function messageNodes(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.el-message'))
}

function messageTexts(): string[] {
  return messageNodes().map((n) => (n.textContent ?? '').trim())
}

/**
 * 桩适配器：记录每一次"真的出网"的 method+url，并按队列给出结局。
 * 形状与 `request.retryAfter.test.ts` / `request.upload.test.ts` 一致——
 * 走真实 service 与真实拦截器，不去摸拦截器的私有结构。
 *
 * ⚠ 三种失败的 `code`/`message` 一律取 **axios 自己会产出的形状**（前言 ㉓：夹具的形状必须
 * 等于生产码真实产出的形状，否则单测绿着修真缺陷）：
 * - 网络不可达（XHR 适配器）：`ERR_NETWORK` + `'Network Error'`；
 * - 网络不可达（fetch 适配器）：`ERR_NETWORK` + `'Network ' + e.message`——旧的分族只判
 *   `message == 'Network Error'`，这一副样子**结构性打不中**，于是既没有译文也没有重试；
 * - 超时：`ECONNABORTED`（`clarifyTimeoutError` 打开才是 `ETIMEDOUT`）+ `'timeout of Nms exceeded'`；
 * - 超时（调用方设了 `timeoutErrorMessage`）：`code` 不变，**整句文案换成自定义值**
 *   （`node_modules/axios/lib/adapters/xhr.js:179-192` 实测）⇒ 文本里没有 "timeout"，只有 code 认得它。
 */
function stubAdapter(
  replies: Array<
    | 'network'
    | 'networkText'
    | 'timeout'
    | 'timeoutText'
    | 'conflict'
    | 'conflictMsg'
    | 'unprocessable'
    | 'serverError'
    | 'gatewayMsg'
    | 'ok'
  >,
  calls: string[]
) {
  const prev = service.defaults.adapter
  service.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    calls.push(`${(config.method || 'get').toUpperCase()} ${config.url}`)
    const mode = replies.shift() ?? 'ok'
    if (mode === 'conflict') {
      // axios 对非 2xx 的产物：`ERR_BAD_REQUEST` + 那句通用文案 + 带 status 的 response
      throw new AxiosError('Request failed with status code 409', AxiosError.ERR_BAD_REQUEST, config, {}, {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config,
        data: { code: 409, msg: '' }
      } as unknown as AxiosResponse)
    }
    if (mode === 'conflictMsg') {
      // b229 D3：后端 409 带可操作文案（真实场景：回放并发锁点名"请等 N 秒或查看结论"）
      throw new AxiosError('Request failed with status code 409', AxiosError.ERR_BAD_REQUEST, config, {}, {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config,
        data: { code: 409, msg: '该录制已有回放正在运行，请稍后再试' }
      } as unknown as AxiosResponse)
    }
    // b231：422（extractor 不可处理）/ 500（边界层 AppError）走真实 HTTP 状态且 body 无 msg，
    // 验证错误分支回落到映射码文案而非 statusText 兜底；gatewayMsg 是未列举的 502 带后端 msg，
    // 验证 statusText 兜底不再吞掉后端可操作提示。
    const httpCase: Record<string, { status: number; statusText: string; data: unknown }> = {
      unprocessable: { status: 422, statusText: 'Unprocessable Entity', data: { code: 422, msg: '' } },
      serverError: { status: 500, statusText: 'Internal Server Error', data: { code: 500, msg: '' } },
      gatewayMsg: { status: 502, statusText: 'Bad Gateway', data: { msg: '网关上游暂时不可用，请稍后重试' } }
    }
    if (httpCase[mode]) {
      const c = httpCase[mode]
      throw new AxiosError(`Request failed with status code ${c.status}`, AxiosError.ERR_BAD_REQUEST, config, {}, {
        status: c.status,
        statusText: c.statusText,
        headers: {},
        config,
        data: c.data
      } as unknown as AxiosResponse)
    }
    if (mode !== 'ok') {
      const shape =
        mode === 'network'
          ? { message: 'Network Error', code: AxiosError.ERR_NETWORK }
          : mode === 'networkText'
            ? { message: 'Network Failed to fetch', code: AxiosError.ERR_NETWORK }
            : mode === 'timeoutText'
              ? { message: '接口等待超时', code: AxiosError.ECONNABORTED }
              : { message: 'timeout of 60000ms exceeded', code: AxiosError.ECONNABORTED }
      throw new AxiosError(shape.message, shape.code, config, {})
    }
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { code: 200, msg: '', data: null }
    } as unknown as AxiosResponse
  }
  return () => {
    service.defaults.adapter = prev
  }
}

/** 聚合弹窗通道换成可捕获的桩（不真弹）——否则"600ms 之后才弹"的调度时序会进判据（前言 ④） */
function captureAggregateToasts(): {
  captured: Array<{ message: string }>
  restore: () => void
} {
  const captured: Array<{ message: string }> = []
  errorHub.setToastHandler((_level, _source, _count, message) => {
    captured.push({ message })
  })
  return { captured, restore: () => errorHub.setToastHandler(null) }
}

/**
 * 一次请求并吞掉拒绝（拦截器已把结局变成消息与面板记录，这里要的是副作用）。
 *
 * ⚠ **每条用例用各自不同的 URL**：请求拦截器的重复提交闸（post/put + 同 url + 同 data + 1 秒内）
 * 会把第二条挡在出网之前——那时红的是这对用例的先后顺序，不是产品（前言 ④ 在测试自身顺序上的形态）。
 * GET 不受该闸约束，但同样给独立 URL，免得将来给 GET 加闸时又要重排。
 */
async function runRequest(method: 'get' | 'post', url: string): Promise<void> {
  try {
    await (method === 'get' ? service.get(url) : service.post(url, { a: 1 }))
  } catch {
    /* 预期失败：结局由消息 / 面板记录 / 出网次数判定 */
  }
}

describe('网络错误的重试通道（src/utils/request.ts）', () => {
  let calls: string[] = []
  let restoreAdapter: (() => void) | undefined
  let restoreToasts: (() => void) | undefined

  afterEach(() => {
    restoreAdapter?.()
    restoreToasts?.()
    restoreAdapter = undefined
    restoreToasts = undefined
    calls = []
    // 消息与面板都是模块级状态：不还原会把失败态留给后续用例（㊹②/㊺(c) 同一条）
    ElMessage.closeAll()
    errorHub.clear()
    document.querySelectorAll('.el-message').forEach((n) => n.remove())
  })

  it('① GET 网络错误 ⇒ 恰一条可点消息，文案是 retryHint 渲染出来的那一句', async () => {
    restoreAdapter = stubAdapter(['network'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_get__')
    await nextTick()
    expect(messageNodes().length, `内容=${JSON.stringify(messageTexts())}`).toBe(1)
    expect(messageTexts()[0]).toBe(t('common.retryHint', { message: t('common.backendConnectionError') }))
    // 可点击必须看得出来：文案承诺"点击此处重试"而界面没有任何可点击的样子，
    // 这条通道就等于只对读到那行字的人存在（㊺"不可观测"写成"可用"的同一族）
    expect(messageNodes()[0].classList.contains('cursor-pointer'), '重试提示失去了可点击的样子').toBe(true)
    expect(calls).toEqual(['GET /__retry_probe_get__'])
    // ⑥ 失败进面板；且不因进面板而多弹一条聚合 toast（同一次失败只许一条提示）
    const apiIssues = errorHub.issues.filter((i) => i.source === 'api')
    expect(apiIssues).toHaveLength(1)
    expect(apiIssues[0].message).toBe(t('common.backendConnectionError'))
    await vi.waitFor(() => expect(toasts.captured).toHaveLength(0), { timeout: 2000 })
  })

  it('②③ 点击那条消息 ⇒ 原请求真的再发一次，并且提示同时收起', async () => {
    restoreAdapter = stubAdapter(['network', 'ok'], calls)
    await runRequest('get', '/__retry_probe_click__')
    await nextTick()
    const el = messageNodes()[0]
    expect(el, '消息没出现，谈不上点击').toBeDefined()
    expect(calls).toEqual(['GET /__retry_probe_click__'])

    el.click()
    // "点了"不等于"重发了"：出网次数只能由桩适配器给（前言 ⑭ 在测试面上的同一件事）
    await vi.waitFor(() => expect(calls).toEqual(['GET /__retry_probe_click__', 'GET /__retry_probe_click__']), {
      timeout: 2000
    })
    // 收起由 v-show 直接写 display，不依赖过渡真的跑完（jsdom 里没有过渡，
    // 拿"节点被移除"当判据就是把实现细节交给环境）
    await vi.waitFor(() => expect(el.style.display).toBe('none'), { timeout: 2000 })
  })

  it('④ 对照组：POST 网络错误不得给可重试消息，但失败仍进聚合弹窗', async () => {
    restoreAdapter = stubAdapter(['network'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('post', '/__retry_probe_post__')
    await nextTick()
    expect(messageNodes(), `非幂等请求不该出现重试入口：${JSON.stringify(messageTexts())}`).toHaveLength(0)
    await vi.waitFor(() => expect(toasts.captured).toHaveLength(1), { timeout: 2000 })
    expect(toasts.captured[0].message).toBe(t('common.backendConnectionError'))
    expect(calls).toEqual(['POST /__retry_probe_post__'])
  })

  it('⑤ 超时这一支同样给重试（canRetry 是两个比较，不是同一个）', async () => {
    restoreAdapter = stubAdapter(['timeout', 'ok'], calls)
    await runRequest('get', '/__retry_probe_timeout__')
    await nextTick()
    expect(messageTexts()).toEqual([t('common.retryHint', { message: t('common.requestTimeout') })])
    messageNodes()[0].click()
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 2000 })
  })

  it('⑤b 对照组：非 GET 的超时也不得给重试，失败照常进弹窗', async () => {
    restoreAdapter = stubAdapter(['timeout'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('post', '/__retry_probe_post_timeout__')
    await nextTick()
    expect(messageNodes()).toHaveLength(0)
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe(t('common.requestTimeout')), { timeout: 2000 })
  })

  it('⑤c 自定义 timeoutErrorMessage（文本里没有 "timeout"）也必须落到译文并给重试', async () => {
    // ⑤ 的夹具带着 `'timeout of …ms exceeded'`，所以它**只靠文案支**就能过——于是把分族退回
    // "只认文案"（变异 F）时，⑤ 照常绿：链上面这一族其实没人守。这一条把夹具换成 axios 在
    // `timeoutErrorMessage` 下真实产出的形状（文本换成自定义句子、code 仍是 ECONNABORTED），
    // 译文与重试就**只能**由 code 支给出来（前言 ㉖：两条腿互不顶班；㉓：夹具形状=产出形状）。
    restoreAdapter = stubAdapter(['timeoutText', 'ok'], calls)
    await runRequest('get', '/__retry_probe_timeout_msg__')
    await nextTick()
    expect(messageTexts(), '自定义超时文案没落到译文 ⇒ 分族又回到读显示了').toEqual([
      t('common.retryHint', { message: t('common.requestTimeout') })
    ])
    messageNodes()[0].click()
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 2000 })
  })

  it('⑧ fetch 适配器的网络错误副样子也得给译文与重试（旧的字面相等结构性打不中）', async () => {
    // axios 的 fetch 适配器把底层异常拼成 `'Network ' + e.message`（如 `Network Failed to fetch`）。
    // 改造前分族判的是 `message == 'Network Error'` ⇒ 这一支既不翻译也不给重试：
    // 屏幕上留下整句英文原文，"点击此处重试"这条通道无声消失（用户只能刷新）。
    restoreAdapter = stubAdapter(['networkText'], calls)
    await runRequest('get', '/__retry_probe_fetch__')
    await nextTick()
    expect(messageTexts(), 'fetch 形态的网络错误没有落到译文').toEqual([
      t('common.retryHint', { message: t('common.backendConnectionError') })
    ])
    messageNodes()[0].click()
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 2000 })
  })

  it('⑨ HTTP 409（冲突）有专门分支：回落 error.409 且不重试', async () => {
    // b229 D3：409 不再掉到 statusText 兜底（旧行为显示"系统接口409异常"+英文 axios 原文）。
    // 空 msg 时回落 error.409（"数据已存在/请勿重复操作"），比通用异常可操作；且仍不给重试。
    restoreAdapter = stubAdapter(['conflict'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_conflict__')
    await nextTick()
    expect(messageNodes(), `409 不该长出重试入口：${JSON.stringify(messageTexts())}`).toHaveLength(0)
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe(resolveApiErrorMessage(409)), {
      timeout: 2000
    })
    // b231 反裸键守卫：旧断言 `t('error.409')` 与缺陷同源（缺失键渲染成键本身），
    // 两边都得到裸键 "error.409" ⇒ 假绿。真实文案必须是已翻译的 errorCode.409，
    // 绝不能是 "error.409" 这个不存在的键名。
    expect(toasts.captured[0]?.message).not.toBe('error.409')
    expect(resolveApiErrorMessage(409)).not.toBe('error.409')
    expect(calls).toEqual(['GET /__retry_probe_conflict__'])
  })

  it('⑨c HTTP 422（不可处理）回落映射码文案，不吞成 statusText 通用异常', async () => {
    // b231：restful 档 422 走真实状态码且 body.msg 为空 ⇒ 必须展示已登记的 422 文案。
    restoreAdapter = stubAdapter(['unprocessable'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_422__')
    await nextTick()
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe(resolveApiErrorMessage(422)), {
      timeout: 2000
    })
    expect(toasts.captured[0]?.message).not.toBe('系统接口422异常')
  })

  it('⑨d HTTP 500（边界层）回落映射码文案', async () => {
    restoreAdapter = stubAdapter(['serverError'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_500__')
    await nextTick()
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe(resolveApiErrorMessage(500)), {
      timeout: 2000
    })
  })

  it('⑨e 未列举的 HTTP 502 带后端 msg 时展示 msg，不再吞成 axios 通用异常', async () => {
    // b231 statusText 兜底：502 无专门分支，后端 msg 必须原样透出。
    restoreAdapter = stubAdapter(['gatewayMsg'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_502__')
    await nextTick()
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe('网关上游暂时不可用，请稍后重试'), {
      timeout: 2000
    })
  })

  it('⑨b HTTP 409 带后端 msg 时展示可操作文案（不吞掉后端提示）', async () => {
    // b229 D3 核心：后端 409 精心构造的文案（回放并发锁等）必须原样展示，
    // 否则用户只看到泛化文案，不知道"等 N 秒/查看结论"这类下一步动作。
    restoreAdapter = stubAdapter(['conflictMsg'], calls)
    const toasts = captureAggregateToasts()
    restoreToasts = toasts.restore
    await runRequest('get', '/__retry_probe_conflict_msg__')
    await nextTick()
    await vi.waitFor(() => expect(toasts.captured[0]?.message).toBe('该录制已有回放正在运行，请稍后再试'), {
      timeout: 2000
    })
    expect(messageNodes()).toHaveLength(0)
  })

  it('⑦ 归因对照：EP 的透传通道本身在位（否则上面几条红的是库不是我们的分支）', async () => {
    let hits = 0
    const handler = ElMessage({ message: 'b151-channel-probe', duration: 0, onClick: () => (hits += 1) })
    await nextTick()
    const el = messageNodes().find((n) => (n.textContent ?? '').includes('b151-channel-probe'))
    expect(el, '探针消息没渲染出来 ⇒ 采集面坏了').toBeDefined()
    el!.click()
    expect(hits, 'onClick 没有落到 DOM ⇒ 透传通道变了，须改实现而不是改类型').toBe(1)
    handler.close()
  })
})

/**
 * 分族纯函数矩阵（`classifyTransportFailure`）。
 *
 * 上面那几条走真实 service、判的是界面结局；这一组把"哪一种错误算哪一族"单独钉住——
 * 判定从显示文本搬到事实之后，必须由一组不依赖 DOM/计时器的用例持有这张表，
 * 否则下一次有人把 `code` 比较改回文案匹配，界面侧只剩一条红且归不了因（前言 ㉖：两条腿互不顶班）。
 */
describe('传输层失败分族（classifyTransportFailure）', () => {
  it('按 code 认三族，且 timeout 优先于文案（自定义 timeoutErrorMessage 不再丢失分族）', () => {
    expect(classifyTransportFailure({ code: AxiosError.ERR_NETWORK, message: 'Network Error' })).toBe('network')
    // fetch 适配器的第二副样子：文本不是 'Network Error'，只有 code 认得它
    expect(classifyTransportFailure({ code: AxiosError.ERR_NETWORK, message: 'Network Failed to fetch' })).toBe(
      'network'
    )
    expect(classifyTransportFailure({ code: AxiosError.ECONNABORTED, message: 'timeout of 60000ms exceeded' })).toBe(
      'timeout'
    )
    expect(classifyTransportFailure({ code: AxiosError.ETIMEDOUT, message: 'timeout exceeded' })).toBe('timeout')
    // 调用方设了 timeoutErrorMessage ⇒ 文本里没有 "timeout"，但 code 还在
    expect(classifyTransportFailure({ code: AxiosError.ECONNABORTED, message: '接口等待超时' })).toBe('timeout')
    expect(
      classifyTransportFailure({ message: 'Request failed with status code 409', response: { status: 409 } })
    ).toBe('statusText')
  })

  it('三件都不是的情形不得被认成可重试（"未知失败"与"网络失败"必须可区分）', () => {
    // 业务码分支自己 reject 的普通 Error（无 code、无 response）
    expect(classifyTransportFailure({ message: '密码已过期' })).toBeUndefined()
    // 有 response 但文本不是 axios 那句通用文案（后端给了自定义 reason）
    expect(classifyTransportFailure({ message: 'Conflict', response: { status: 409 } })).toBeUndefined()
    // "Request failed with status code" 但没有 status ⇒ 拿不到事实就不要编一个码进文案
    expect(classifyTransportFailure({ message: 'Request failed with status code 409' })).toBeUndefined()
  })

  it('文本兜底仍在工作（旧 axios / 手写错误没有 code）', () => {
    expect(classifyTransportFailure({ message: 'Network Error' })).toBe('network')
    expect(classifyTransportFailure({ message: 'timeout of 3000ms exceeded' })).toBe('timeout')
  })
})
