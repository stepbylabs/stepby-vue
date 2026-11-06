/**
 * WebHook 订阅配置（`subscribed_events`）的三态解析与保存意图判定（b157）。
 *
 * 立的案：改造前视图把「库里存的值读不出来」折成空数组，而空数组在本页面是**一个有语义的值**
 * （= 订阅全部，后端归一为 NULL）。于是 `submitForm` 无条件把它写回去 ⇒ 一次「只想改回调 URL」
 * 的保存，把「后端 fail-closed 一条都不派发」静默扩成「所有目录事件都往这个地址推」。
 * 这与 AGENTS 铁律「范围读失败不得回退成『不限制』」、前言 69(a)「读不出来 ≠ 没有这件事」
 * 是同一条纪律在**出站订阅面**的断面：这里被折叠的不是显示，而是投递范围。
 *
 * 服务端 `hook_matches_subscribed` 本来就分三档（NULL/空白 = 全部；合法 JSON 数组 = 指定；
 * 非空但非法 = 脏数据 fail-closed 并记 WARN）。前端此前只有两档，两侧口径必然漂；
 * 本文件按**服务端同一把尺**补齐第三档，并只给事实不给文案（文案必须由模板里的
 * `t('...')` 字面量给出，否则 i18n 键锁看不见它 —— 同 `utils/ipCredentialState.ts` 的口径）。
 */

export interface SubscribedEventsFacts {
  /** 下拉框里应当回显的目录键（已去首尾空白、丢弃空项） */
  values: string[]
  /**
   * 库里存的是「读出来但读不出订阅范围」的形态：非空、但不是字符串数组，
   * 或数组里没有一个可用项。后端对这种值**不派发任何事件**，它既不等于「订阅全部」
   * 也不等于任何事件集合 ⇒ 界面不得把它显示成其中任何一种。
   */
  dirty: boolean
}

/**
 * 解析后的订阅集合不可用时的空事实（脏数据一律以「不知道订阅了什么」呈现，不替它编）。
 *
 * 刻意做成**函数而非常量**：常量会把同一个 `values` 数组引用交给每一次调用。消费点写的是
 * `formSubscribedEvents.value = facts.values`，那个数组从此进入下拉框的模型——任何一次就地
 * `push`/`sort` 都会永久污染模块级常量，于是下一条真正脏的记录会显示**上一条**的事件，
 * 而界面看起来一切正常（AGENTS 前言 55「同一份事实被两处持有」在夹具之外的断面）。
 */
function dirtyFacts(): SubscribedEventsFacts {
  return { values: [], dirty: true }
}

/** 合法形态：字符串数组（口径 = 服务端 `serde_json::from_str::<Vec<String>>`，非字符串元素即失败） */
function asStringList(parsed: unknown): string[] | null {
  if (!Array.isArray(parsed)) return null
  const out: string[] = []
  for (const item of parsed) {
    // 服务端按 Vec<String> 反序列化：`[1,2]`、`[{...}]` 一律 Err ⇒ 同一档脏数据，
    // 不得在这里"宽容地"转成字符串，否则前端能显示、后端却不派发
    if (typeof item !== 'string') return null
    const trimmed = item.trim()
    if (trimmed) out.push(trimmed)
  }
  return out
}

/**
 * 三态解析：`{values, dirty}`。
 *
 * - `null` / `undefined` / 空串 / 全空白 ⇒ `{[], false}`：这就是「订阅全部」，语义与改造前一致；
 * - 已是数组（后端某些形态直传数组）⇒ 按同一把尺校验元素；
 * - 字符串 ⇒ `JSON.parse`；解析失败、不是数组、或数组里没有一个可用项 ⇒ `dirty`。
 *
 * 最后那一支是刻意的：`[""]` / `["  "]` 在服务端解析**成功**（是合法字符串数组），
 * 但没有任何元素能命中事件键 ⇒ 实际是「订阅零个事件」。页面的语义模型里没有这一档，
 * 显示成「订阅全部」就是替用户撒了个谎，所以按脏数据处理（向报错倾斜）。
 */
export function parseSubscribedEvents(raw: unknown): SubscribedEventsFacts {
  if (raw == null) return { values: [], dirty: false }
  if (Array.isArray(raw)) {
    const list = asStringList(raw)
    if (!list || list.length === 0) return dirtyFacts()
    return { values: list, dirty: false }
  }
  if (typeof raw !== 'string') return dirtyFacts()
  const text = raw.trim()
  if (!text) return { values: [], dirty: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return dirtyFacts()
  }
  const list = asStringList(parsed)
  if (!list || list.length === 0) return dirtyFacts()
  return { values: list, dirty: false }
}

/** 载荷决策：`'keep'` = 本次保存不触碰订阅那一列（走后端 edit 的部分更新语义） */
export type SubscribedPayloadDecision = string[] | 'keep'

export interface SubscribedSubmitFacts {
  /** 打开对话框时解析出的脏标记 */
  dirty: boolean
  /** 用户此刻在下拉框里选中的目录键 */
  selected: string[]
  /** 用户在脏数据提示里显式勾选了「改为订阅全部」 */
  confirmedAll: boolean
}

/**
 * 保存时到底发什么。
 *
 * | 脏 | 选中的事件 | 显式确认全部 | 发送 | 理由 |
 * |---|---|---|---|---|
 * | 否 | 任意 | — | `selected`（含 `[]` = 用户明说订阅全部） | 语义与改造前一致，存量部署零行为变化 |
 * | 是 | 非空 | — | `selected` | 这次保存把脏数据修成明确订阅 |
 * | 是 | 空 | 否 | `'keep'` | **读不出来时不得替用户决定**：不发这个字段，后端保持现值（`subscribed_events` 为 None 分支） |
 * | 是 | 空 | 是 | `[]` | 用户显式要求改为订阅全部，能力保留（项目定位：能力全备，默认安全） |
 *
 * 默认档取 `'keep'` 而不是 `[]`：两者对用户的差别是「一条都不发」与「全部都发」，
 * 前者最坏只是维持现状，后者是**扩大**了出站面。
 */
export function decideSubscribedPayload(f: SubscribedSubmitFacts): SubscribedPayloadDecision {
  if (!f.dirty) return f.selected
  if (f.selected.length > 0) return f.selected
  return f.confirmedAll ? [] : 'keep'
}
