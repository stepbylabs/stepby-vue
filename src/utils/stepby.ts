/**
 * 通用js方法封装处理
 * Copyright (c) 2026 Stepby
 */

import i18n from '@/i18n'
import { isJsonMime } from '@/utils/mime'
import type { DictOption } from '@/types'

/**
 * 时区偏移标签（DST 安全，绝不硬编码）。
 * 基于给定日期的本地时区偏移生成 "GMT+8" / "GMT-5" / "GMT+5:30" / "GMT+0"。
 * 默认取当前时间；传入具体日期可得到该日期所处时区（含夏令时偏移）的正确标签。
 * 用于时间展示时标注"此时间是哪个时区的本地时间"，消除跨区域协作/排障的时区歧义。
 */
export function tzOffsetLabel(date: Date = new Date()): string {
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  const mm = m ? ':' + String(m).padStart(2, '0') : ''
  return `GMT${sign}${h}${mm}`
}

/** ISO 8601 时区后缀（`Z` 或 `±hh[:]mm`） */
const ISO_ZONE_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/i

/** 是否属于「绝对时刻」形态（带 T 或带时区后缀）——三处解析口径共用此判定（b507） */
function isIsoDateTimeText(text: string): boolean {
  return /[Tt]/.test(text) || ISO_ZONE_SUFFIX.test(text)
}

/**
 * 时间输入 → Date 的唯一解析入口（b507）：`parseTime` / `formatDate` / `formatTime` 共用。
 *
 * 兼容口径：
 * - `Date`：原样校验；非法 Date 返回 `null`；
 * - 数字 / 纯数字串：10 位按秒级时间戳换算毫秒，其余按毫秒；
 * - 绝对时刻串（含 `T`/`t` 或 `Z`/`±hh:mm` 后缀）：去掉任意位数小数秒（输出精度只有秒），
 *   无时区标记时补 `Z` 按 UTC 解析；空格分隔的 `YYYY-MM-DD hh:mm:ssZ` 也归此支；
 * - 空格分隔本地串（无时区标记）：去小数秒后把 `-` 换成 `/` 按本地时区解析。
 */
export function parseDateInput(time: string | number | Date | null | undefined): Date | null {
  if (time === null || time === undefined) return null
  if (time instanceof Date) {
    return Number.isNaN(time.getTime()) ? null : time
  }
  if (typeof time === 'number') {
    if (!Number.isFinite(time)) return null
    const ms = String(time).length === 10 ? time * 1000 : time
    const date = new Date(ms)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof time !== 'string') return null
  const raw = time.trim()
  if (!raw) return null
  if (/^\d+$/.test(raw)) {
    const numeric = Number(raw)
    if (!Number.isFinite(numeric)) return null
    // 纯数字串按字面长度判定秒/毫秒：parseInt 会抹掉前导零，使 10 位秒级串
    // 被递归按 9 位毫秒解析（如 "0010000000" 少一个数量级）；直接构造 Date 避免二次套用启发式。
    const ms = raw.length === 10 ? numeric * 1000 : numeric
    const date = new Date(ms)
    return Number.isNaN(date.getTime()) ? null : date
  }
  // 任意位数小数秒（1/2/3/6/9 位）统一去掉；格式化占位符只到秒，无需保留毫秒
  let text = raw.replace(/\.\d+/, '')
  if (isIsoDateTimeText(text)) {
    // 统一成 Date 可稳定解析的 ISO 形态：分隔符 T、偏移带冒号、Z 大写，缺时区补 Z（UTC）
    text = text.replace(/^(\d{4}-\d{2}-\d{2})[Tt ]/, '$1T')
    text = text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
    text = text.replace(/z$/i, 'Z')
    if (!ISO_ZONE_SUFFIX.test(text)) text += 'Z'
  } else {
    text = text.replace(/-/g, '/')
  }
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

// 日期格式化
export function parseTime(
  time: string | number | Date | null | undefined,
  pattern?: string,
  tz: boolean = false
): string | null {
  if (arguments.length === 0 || !time) {
    return null
  }
  const format = pattern || '{y}-{m}-{d} {h}:{i}:{s}'
  const date = parseDateInput(time)
  // Invalid Date（`0000-00-00`、任意脏串、失效 Date 对象）不得渲染成 `NaN-NaN-NaN`
  if (!date) {
    return null
  }
  return formatDateValue(date, format, tz)
}

/**
 * 把**指定 IANA 时区的墙钟串**渲染成同一面墙钟的展示串（b458）。
 *
 * 为什么需要它：`parseTime` 对不带 `T`/`Z` 的空格串一律按**浏览器本地时区**解释
 * （那是给"日期选择器产出的本地串"用的）。但后端有些字段是**别的时区的墙钟**：
 * `JobVo.nextValidTime` 由 `format_tz_wallclock` 按 `[scheduler].timezone` 产出
 * （b335 订正 croner 契约后引入），格式是 `2026-12-04 03:00:00`、不带任何时区标记。
 *
 * 用 `parseTime` 渲染它会走"按本地解释"分支 ⇒ 调度时区 `Asia/Shanghai`、
 * 浏览器 `UTC+0` 时显示 03:00 而真实本地时刻是前一天 19:00（差 8 小时）。
 * 时区名与浏览器不同就**必然错**，且错得静默（数字看起来完全正常）。
 *
 * 实现口径：把墙钟串按 `tz` 解释成绝对时刻，再按**该时区**取分量渲染。
 * 刻意**不转成浏览器时区**——用户要看的是"任务会在调度时区的几点跑"，
 * 把它换算到本地反而对不上 cron 表达式的字面值（管理员写 `0 0 3 * * *`
 * 期望看到"03:00"，不是"19:00"）。
 *
 * `tz` 解析失败（非法 IANA 名 / 运行时无该时区数据）⇒ 回退 `parseTime`，
 * 并保留原值语义：宁可显示一个未标注时区的串，也不要显示空。
 */
export function formatZonedWallclock(
  time: string | null | undefined,
  tzName: string | null | undefined,
  pattern?: string
): string | null {
  if (!time) return null
  const value = time.trim()
  if (!value) return null
  if (!tzName) return parseTime(value)
  const format = pattern || '{y}-{m}-{d} {h}:{i}:{s}'
  // 已是绝对时刻（含 T 或 Z/偏移后缀）⇒ 交给 parseTime（语义明确，含小数秒）
  if (isIsoDateTimeText(value)) {
    return parseTime(value, pattern)
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value)
  if (!m) return parseTime(value)
  try {
    // 用 Intl 求"该墙钟在 tzName 下的绝对时刻"：先按 UTC 造一个 Date，
    // 再用该时区下的格式化结果反解偏移。比手写时区表可靠（含 DST）。
    const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tzName,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    // 反解：把 (墙钟 - 时区在该时刻的偏移) 作为绝对时刻。
    // 两轮迭代足以覆盖 DST 边界（第一轮用 UTC 近似求偏移，第二轮用真时刻复核）。
    let guess = asUtc
    for (let i = 0; i < 2; i += 1) {
      const parts = dtf.formatToParts(new Date(guess))
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
      const wallAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
      guess = asUtc - (wallAsUtc - guess)
    }
    // 按 tzName 取分量渲染（不转本地）
    const parts = dtf.formatToParts(new Date(guess))
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
    const year = get('year')
    const month = get('month')
    const day = get('day')
    // 星期几必须由目标时区的墙钟日期求（b531）：此前 `new Date(guess).getDay()` 取的是
    // 浏览器本地日期，跨日期线时目标墙钟星期五会被渲染成本地星期六。
    const weekdayDate = new Date(0)
    weekdayDate.setUTCHours(0, 0, 0, 0)
    weekdayDate.setUTCFullYear(year, month - 1, day)
    const formatObj: Record<string, number> = {
      y: year,
      m: month,
      d: day,
      h: get('hour'),
      i: get('minute'),
      s: get('second'),
      a: weekdayDate.getUTCDay()
    }
    return format.replace(/{(y|m|d|h|i|s|a)+}/g, (result, key: string) => {
      const value = formatObj[key]
      if (key === 'a') {
        const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
        return i18n.global.t(`time.weekdays.${weekdayKeys[value]}`)
      }
      if (result.length > 0 && value < 10) return '0' + value
      return String(value || 0)
    })
  } catch {
    // 非法时区名 / 运行时不支持 ⇒ 退回原语义（不显示空白）
    return parseTime(time)
  }
}

/** `parseTime` 的渲染内核（抽出供 `formatZonedWallclock` 复用同一套占位符与补零） */
function formatDateValue(date: Date, format: string, tz: boolean): string {
  // 防御性闸门：本函数是导出格式化路径的唯一内核，任何调用方漏检都不得产出 NaN 串。
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return ''
  }
  const formatObj: Record<string, number> = {
    y: date.getFullYear(),
    m: date.getMonth() + 1,
    d: date.getDate(),
    h: date.getHours(),
    i: date.getMinutes(),
    s: date.getSeconds(),
    a: date.getDay()
  }
  const time_str = format.replace(/{(y|m|d|h|i|s|a)+}/g, (result, key) => {
    const value = formatObj[key]
    // Note: getDay() returns 0 on Sunday
    if (key === 'a') {
      const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
      return i18n.global.t(`time.weekdays.${weekdayKeys[value]}`)
    }
    if (result.length > 0 && value < 10) {
      return '0' + value
    }
    // v8 ignore next —— 能走到此处 value 必 >= 10（<10 已被上方补零分支拦截），|| 0 兜底恒不触发
    return String(value || 0)
  })
  // 仅当格式含时间分量（时/分/秒）才追加时区后缀；纯日期展示不加（避免误导为某时刻）
  if (tz && /{(h|i|s)}/.test(format)) {
    return `${time_str} ${tzOffsetLabel(date)}`
  }
  return time_str
}

// 表单重置
// 已移除：调用方应改用 useTemplateRef 直接持有 ref 并调用 .value?.resetFields()。
// 例如：
//   const formRef = useTemplateRef('formRef')
//   formRef.value?.resetFields()

// 添加日期范围
export function addDateRange<T extends Record<string, unknown>>(
  params: T,
  dateRange: string[] | undefined,
  propName?: string
): T & { params: Record<string, string | undefined> } {
  const search = params as T & { params: Record<string, string | undefined> }
  search.params =
    typeof search.params === 'object' && search.params !== null && !Array.isArray(search.params)
      ? (search.params as Record<string, string | undefined>)
      : {}
  const range = Array.isArray(dateRange) ? dateRange : []
  if (typeof propName === 'undefined') {
    search.params['beginTime'] = range[0]
    search.params['endTime'] = range[1]
  } else {
    search.params['begin' + propName] = range[0]
    search.params['end' + propName] = range[1]
  }
  return search
}

/**
 * 清理入口的「时间范围」参数（b419）。
 *
 * 判据与后端 `common::cleanup_range` 同源：**两侧都有效才算区间**；
 * 任一侧空白/缺失 ⇒ 返回 `undefined`，调用方走保留期清理分支。
 *
 * 为什么不能直接把 `addDateRange({}, dateRange)` 传给清理接口：
 * 日期选择器清空后可能留下 `['', '']`，`addDateRange` 会把它写成
 * `params[beginTime]=&params[endTime]=`；后端若把"键存在"当区间模式，
 * 就会拿 `None, None` 去删整表（b419 立案：前端异常清理会清空全部记录）。
 */
export function cleanupRangeParams(dateRange: string[] | undefined): Record<string, unknown> | undefined {
  const range = Array.isArray(dateRange) ? dateRange : []
  const begin = typeof range[0] === 'string' ? range[0].trim() : ''
  const end = typeof range[1] === 'string' ? range[1].trim() : ''
  if (!begin || !end) return undefined
  return addDateRange({}, [begin, end]) as Record<string, unknown>
}

/**
 * 从字典里挑出与 `value` 对应的**那一个**选项行（b446）。
 *
 * ## 为什么需要这个"选行"步骤单独存在
 *
 * `sys_dict_data` 允许同 `(dict_type, dict_value)` 多行（真机确实存在：
 * `sys_normal_disable` 的 `dict_code` 1 与 6 都是 `value='0'`——b444 记录的旧编号行）。
 * 而 `selectDictLabel`（文案）与 `selectDictTagType`（色档）是**两个独立函数**。
 * 只要各自遍历的规则有一点不同，就会出现
 * 「**同一个单元格里文案来自 A 行、颜色来自 B 行**」：
 *
 * ```js
 * datas = [ {value:'0', label:'正常(旧行)', elTagType:''},
 *           {value:'0', label:'正常',      elTagType:'primary'} ]
 * // 修前：label 取首行 → '正常(旧行)'；tagType 跳过空档位 → 'primary'
 * //       两者来自不同行，拼在一起是任何人都没在字典里配过的组合
 * ```
 *
 * 所以**选行规则只有一份**，两个 API 都调它、且用**同一个偏好**——
 * 偏好不同等于规则有两份，只是把缺陷挪了个位置。
 *
 * ## 规则：优先"信息更全"的行
 *
 * 记分 = label 非空 + 档位合法，取**得分最高**的那行；同分取**最先出现**的。
 * 这样：
 * - 单行场景（绝大多数）行为与改造前逐字一致；
 * - 多行场景下文案与颜色必然来自**同一行**，不会拼出没人配过的组合；
 * - 与 `DictTag` 的视觉也一致：它 `v-for` 渲染所有匹配项，信息最全的那行最显眼。
 */
function dictRowScore(item: DictOption): number {
  let score = 0
  if (item.label) score += 1
  if (EL_TAG_TYPES.includes(item.elTagType as ElTagType)) score += 1
  return score
}

function pickDictRow(datas: DictOption[] | Record<string, DictOption>, value: string | number): DictOption | undefined {
  const keys = Object.keys(datas)
  let best: DictOption | undefined
  let bestScore = -1
  for (const key of keys) {
    const item = (datas as Record<string, DictOption>)[key]
    if (!item || item.value != '' + value) continue
    const score = dictRowScore(item)
    // 严格大于：同分保留**先出现**的那行（与改造前的"首个匹配"一致）
    if (score > bestScore) {
      best = item
      bestScore = score
    }
    if (bestScore === 2) break // 已经满分，后面的不可能更好
  }
  return best
}

// 回显数据字典
export function selectDictLabel(
  datas: DictOption[] | Record<string, DictOption>,
  value: string | number | null | undefined
): string {
  if (value === undefined || value === null) {
    return ''
  }
  const hit = pickDictRow(datas, value)
  // 未命中 ⇒ 返回**原值**（不是空串）：与服务端 `dict_label_or_code` 逐字一致，
  // 未知 code 至少可诊断，不会被渲染成空白单元格。
  return hit ? hit.label : '' + value
}

/**
 * 回显数据字典的**标签色档**（b445）。
 *
 * 为什么要有这个函数：`selectDictLabel` 只解决"文案从哪来"，色档长期是各页面手写的
 * `status === '0' ? 'success' : 'danger'`。同一 `status` 字段于是有两套判据：
 * 文案跟字典走、颜色不跟。管理员把「停用」改成语境更贴切的词、或加第三档（如「冻结」）后，
 * 文案会跟随而颜色仍被硬渲染成二元色，且未知值一律落到 else 分支那一档。
 *
 * 与 `components/DictTag` 的 `tagTypeOf` **同一判据**：`el-tag` 的 `type` 只接受五个具名档位，
 * 档位外的值（含空串、后端自由字符串）一律返回 `undefined`，交给 EP 用缺省样式
 * ——与 `DictTag` 渲染出的视觉等价。
 *
 * ⚠ 档位表与 `DictTag` 必须一致：两处各写一份迟早漂移，故此处导出常量，
 * `DictTag` 若新增档位，`dictTagSameRuler.guard.test.ts` 会要求同步。
 *
 * ⚠ **重复 `dict_value` 时取哪一行**（b445 真机实测踩到）：
 * `sys_dict_data` 允许同 `(dict_type, dict_value)` 多行，存量库里确实存在
 * （`sys_normal_disable` 的 `dict_code` 1 与 6 都是 `value='0'`，前者 `listClass` 为空、
 * 后者是 `primary` —— 这正是 b444 记录的"旧编号行"）。
 * 按"首个匹配"取会命中空 `listClass` 那行 ⇒ 返回 `undefined` ⇒ 页面上所有标签都变灰，
 * 而管理员在字典页明明把该档设成了 `primary`。
 * 因此**命中后优先取有合法档位的那一行**：同一 value 的多行里，只要有一行配了颜色就沿用它；
 * 全都没配才返回 `undefined`。这与 `DictTag` 的视觉结果一致（它按 `v-for` 渲染所有匹配项，
 * 其中带 `elTagType` 的那个会画出彩色标签）。
 */
export type ElTagType = 'primary' | 'success' | 'info' | 'warning' | 'danger'
export const EL_TAG_TYPES: readonly ElTagType[] = ['primary', 'success', 'info', 'warning', 'danger']

export function selectDictTagType(
  datas: DictOption[] | Record<string, DictOption>,
  value: string | number | null | undefined
): ElTagType | undefined {
  if (value === undefined || value === null) return undefined
  // 与 `selectDictLabel` 共用**同一套选行**（`pickDictRow`、同一个偏好）。
  // 偏好若不同，文案与颜色会来自不同的字典行——那等于没修，只是把缺陷挪了位置。
  const hit = pickDictRow(datas, value)
  return EL_TAG_TYPES.find((t) => t === hit?.elTagType)
}

// 回显数据字典（字符串、数组）
export function selectDictLabels(
  datas: DictOption[] | Record<string, DictOption>,
  value: string | number | null | undefined | (string | number)[],
  separator?: string
): string {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
    return ''
  }
  // 空分隔符无法切分编码，回退默认逗号（与 undefined 同口径，b507）
  const currentSeparator = undefined === separator || separator === '' ? ',' : separator
  // b540：数组入参按元素直接取值，不能再 join 后按自定义分隔符切分——否则
  // `['1','2']` 配 `-` 会变成一个 `'1,2'` token 查不到字典而原样回显；元素内
  // 本身含分隔符时也不应被二次拆分。非数组仍按编码分隔符拆分。
  const tokens = Array.isArray(value)
    ? value.map((item) => (item === null || item === undefined ? '' : String(item)))
    : ('' + value).split(currentSeparator)
  // 与 selectDictLabel / selectDictTagType 共用 pickDictRow：同 dict_value 多行时选同一行、
  // 单值只输出一个 label；未命中保留原值便于诊断（b507）
  return tokens
    .map((token) => {
      const hit = pickDictRow(datas, token)
      return hit ? hit.label : token
    })
    .join(currentSeparator)
}

// 转换字符串，undefined,null等转化为""
export function parseStrEmpty(str: unknown): string {
  if (!str || str == 'undefined' || str == 'null') {
    return ''
  }
  return String(str)
}

/**
 * 构造树型结构数据
 * @param data 数据源
 * @param id id字段 默认 'id'
 * @param parentId 父节点字段 默认 'parentId'
 * @param children 孩子节点字段 默认 'children'
 */
export function handleTree<T>(data: T[], id?: string, parentId?: string, children?: string): T[] {
  const config = {
    id: id || 'id',
    parentId: parentId || 'parentId',
    childrenList: children || 'children'
  }

  // 内部按 Record<string, unknown> 处理（仅用于字段访问，不改变对外类型 T）
  const arr = data as unknown as Record<string, unknown>[]
  // Map 而非普通对象：节点 id 来自接口/调用方，`__proto__` / `constructor` / `toString`
  // 等键在普通对象上会命中原型链（查父节点得到函数或改变对象原型，随后 push 抛错）；
  // Map 只认显式登记的字符串键，且无原型污染面。
  const childrenListMap = new Map<string, Record<string, unknown>>()
  const tree: Record<string, unknown>[] = []
  for (const d of arr) {
    if (!d || typeof d !== 'object') continue
    const idVal = d[config.id]
    childrenListMap.set(String(idVal), d)
    // 已有数组保留并追加（兼容预置 children）；非数组脏值必须归零，否则后续 push 崩溃。
    if (!Array.isArray(d[config.childrenList])) {
      d[config.childrenList] = [] as unknown[]
    }
  }

  for (const d of arr) {
    if (!d || typeof d !== 'object') continue
    const parentKey = String(d[config.parentId])
    const parentObj = childrenListMap.get(parentKey)
    if (!parentObj) {
      tree.push(d)
    } else {
      ;(parentObj[config.childrenList] as unknown[]).push(d)
    }
  }
  return tree as unknown as T[]
}

/**
 * 参数处理
 * @param params  参数
 */
export function transParams(params: Record<string, unknown>): string {
  let result = ''
  for (const propName of Object.keys(params)) {
    const value = params[propName]
    const part = encodeURIComponent(propName) + '='
    if (value !== null && value !== '' && typeof value !== 'undefined') {
      if (typeof value === 'object' && value !== null) {
        const objValue = value as Record<string, unknown>
        for (const key of Object.keys(objValue)) {
          if (objValue[key] !== null && objValue[key] !== '' && typeof objValue[key] !== 'undefined') {
            const params = propName + '[' + key + ']'
            const subPart = encodeURIComponent(params) + '='
            result += subPart + encodeURIComponent(String(objValue[key])) + '&'
          }
        }
      } else {
        result += part + encodeURIComponent(String(value)) + '&'
      }
    }
  }
  return result
}

// 返回项目路径
export function getNormalPath(p: string): string {
  if (p.length === 0 || !p || p == 'undefined') {
    return p
  }
  // 折叠所有连续斜杠（不只首个 `//`）并去掉全部尾斜杠（b507）
  return p.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
}

// 验证是否为 blob 格式
// 后端（或中间代理/网关）可能将 JSON 响应标记为 application/json;charset=utf-8，
// 仅精确比较会漏判导致把 JSON 错误响应当作文件下载。b493 起统一按 MIME essence
// 判断，并覆盖 application/problem+json / application/vnd.api+json 等 `+json` 变体。
export function blobValidate(data: Blob): boolean {
  return !isJsonMime(data.type)
}
