import useDictStore from '@/store/modules/dict'
import { getDicts } from '@/api/system/dict/data'
import { getLanguage } from '@/i18n'
import { httpStatusOf } from '@/utils/requestError'
import type { DictOption, DictRawOption, SysDictData } from '@/types'

// 并发请求去重：缓存正在进行的 Promise，避免多个组件同时请求同一字典类型
const pendingMap = new Map<string, Promise<DictRawOption[]>>()

/**
 * 把语言中立的缓存条目按当前 locale 解析成可显示的选项。
 *
 * 英文缺失回退中文（与后端 `dict_label_en` 允许为空的事实一致）。
 * 这是 `label` 的**唯一**计算处——缓存里不再存 label，于是 locale 切换
 * 只需要重新求值，不需要重新请求，也不需要清空缓存。
 */
export function resolveDictOptions(raw: DictRawOption[] | null, locale: string): DictOption[] {
  if (!Array.isArray(raw)) return []
  const isEn = locale === 'en-US'
  return raw.map((item) => ({
    label: isEn ? item.labelEn || item.labelZh : item.labelZh,
    labelZh: item.labelZh,
    labelEn: item.labelEn,
    value: item.value,
    elTagType: item.elTagType,
    elTagClass: item.elTagClass
  }))
}

/** SysDictData（后端原始行）→ 缓存条目（只留双语原文，不留 locale 相关结论） */
function toRawOptions(list: SysDictData[] | undefined | null): DictRawOption[] {
  return (list || []).map((item) => ({
    labelZh: item.dictLabel || '',
    labelEn: item.dictLabelEn || '',
    value: item.dictValue ?? '',
    elTagType: item.listClass,
    elTagClass: item.cssClass
  }))
}

/**
 * 取一个字典类型（命中缓存/在途请求则不重复出网），并把结局落成**两种不同的事实**：
 * - 成功：写缓存 + 撤销失败归因；
 * - 失败：**不写缓存** + 登记归因（含状态码），界面因此能把"没加载出来"和"合法为空"分开说。
 *
 * 失败不抛（请求层已对这次失败说了唯一一句提示，b125⑤），但归因必须由这里给：
 * dictType 只有这一层知道。状态码走 `httpStatusOf` 单一实现，取不到记 0 ⇒ 说 unknown
 * 而不冒充某一类失败；不转发异常原文（原文可能带用户已经看过的后端 msg，也可能带绝对路径）。
 */
function ensureDictLoaded(dictType: string): void {
  const store = useDictStore()
  if (!dictType) return
  if (store.getDict(dictType) !== null) return
  // b253 F-B：pending key 带会话代次。登出/换号 cleanDict() 会递增 epoch 并清缓存，
  // 但 pendingMap 里的旧 Promise 仍在途——若 key 不带代次，新会话对同 dictType 的请求
  // 会复用旧账号的在途结果（跨租户数据污染）。带代次后旧 key 自然不再命中。
  const epochAtStart = store.epoch
  const pendingKey = `${epochAtStart}:${dictType}`
  if (pendingMap.has(pendingKey)) return
  // 已发出的请求不会取消——回写/失败归因前再判一次代次，过期则丢弃。
  const p = getDicts(dictType)
    .then((resp) => {
      const data = toRawOptions(resp.data as SysDictData[])
      if (store.epoch === epochAtStart) {
        store.setDict(dictType, data)
      } else {
        // b272：失效（cleanDict 会话边界 / removeDict 显式失效）发生在途期间 ⇒
        // 回写作废。此时条目仍是 null，而 `useDict` 的 watch 只在条目值**变化**时
        // 补发（null→null 没有信号）——若不在这里主动补发一轮，"挂载后缓存尚未
        // 落地 + 中途一次失效"的组件会把空下拉保留到下一次交互。补发走
        // ensureDictLoaded 自身：新代次的 pendingKey 判据保证幂等（已在途就不重发）。
        ensureDictLoaded(dictType)
      }
      return data
    })
    .catch((err: unknown) => {
      if (store.epoch !== epochAtStart) {
        // 会话已切换/显式失效：旧请求的失败归因不得进新会话（新会话的失败由
        // 它自己的请求登记）。与 then 分支同理补发一轮，避免条目悬在 null 无人补。
        ensureDictLoaded(dictType)
        return [] as DictRawOption[]
      }
      const status = httpStatusOf(err)
      store.markFailed(dictType, status)
      if (import.meta.env.DEV) {
        console.warn(
          `[useDict] dict "${dictType}" load failed (HTTP ${status || 'unknown'}), fallback to empty options`
        )
      }
      return [] as DictRawOption[]
    })
    .finally(() => {
      pendingMap.delete(pendingKey)
    })
  pendingMap.set(pendingKey, p)
}

/**
 * 重新拉取当前处于失败态的字典，返回触发重试的字典类型清单。
 *
 * 不在重试前撤销归因：那会让提示条先消失再出现（一次点击两条相反的画面），
 * 而失败分支的 `markFailed` 本来就按 key 去重、只刷新最近一次的状态码。
 * 成功分支由 `setDict` 顺带 `clearFailed`，提示条自己消失，
 * 且所有已挂载页面的下拉因为是派生读数而直接长出选项——不需要重挂载、不需要整页重载。
 * 在途期间再次点击是 no-op（`ensureDictLoaded` 的 pendingMap 判据），不会把一次重试打成两请求。
 */
export function retryFailedDicts(): string[] {
  const keys = useDictStore().failed.map((item) => item.key)
  keys.forEach(ensureDictLoaded)
  return keys
}

/**
 * 获取字典数据
 *
 * 返回的每个键都是一个**派生读数**（依赖缓存条目 + 当前 locale），所以：
 * - locale 切换后已挂载页面的选项自动跟着换语言（无需重新请求，也无需清缓存）；
 * - 重试成功后已挂载页面的下拉/标签直接回填，不会被"只在挂载时取一次"的快照洗成空。
 *
 * 兼容性：`label` 供 `<dict-tag>`、`selectDictLabel` 等直接使用。
 *
 * ⚠ 派生读数只解决"值变了要重算"，不解决"**没人再取**"：`ensureDictLoaded` 原本是
 * 调用点上的一个副作用，而缓存条目会被站内动作作废——`views/system/dict/index.vue`
 * 的增/改/删与「刷新缓存」（`cleanDict`）、`views/system/dict/data.vue` 的字典数据写
 * （`removeDict`，3 处）。本仓页面在 `<keep-alive :include="cachedViews">` 里，页签不关
 * 实例就不销毁 ⇒ 作废之后已挂载页面的读数永久停在 `[]`，而且**不是失败**（没有任何请求
 * 在等），全局失败条也说不出来。改造前用户看到的是"刷新了字典缓存，另一个页签的下拉空了，
 * 只能关掉页签重进"。所以取数必须跟着缓存条目走，而不是只跟着挂载走。
 *
 * 判据取**条目变回 `null`**，不取"读数为空数组"——后者会把合法空字典
 * （200 + `data: []`，缓存里是一条 `value=[]` 的记录）读成"没读到"，于是一次作废
 * 变成每轮重拉。`dictInvalidate.test.ts` 的 ③（失败只补一轮）与 ⑤（空字典只补一轮）
 * 两头钉住这条边界，中间没有"读到空就再发一次"的写法可钻。
 */
export function useDict(...args: string[]): Record<string, ComputedRef<DictOption[]>> {
  const store = useDictStore()
  const res: Record<string, ComputedRef<DictOption[]>> = {}
  args.forEach((dictType) => {
    ensureDictLoaded(dictType)
    // 只在**有作用域**时注册：生产里 `useDict` 全部在 `setup` 内调用，监听随组件卸载释放；
    // 没有作用域还挂，就是给每个裸调用点留一条永生监听（`getCurrentScope()` 正是这一区分）。
    if (getCurrentScope()) {
      watch(
        () => store.getDict(dictType),
        (raw: DictRawOption[] | null) => {
          if (raw === null) ensureDictLoaded(dictType)
        }
      )
    }
    res[dictType] = computed(() => resolveDictOptions(store.getDict(dictType), getLanguage()))
  })
  return res
}
