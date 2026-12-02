/**
 * 通用js方法封装处理
 * Copyright (c) 2026 Stepby
 */

import i18n from '@/i18n'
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
  let date: Date
  if (typeof time === 'object') {
    date = time
  } else {
    if (typeof time === 'string' && /^[0-9]+$/.test(time)) {
      time = parseInt(time)
    } else if (typeof time === 'string') {
      if (time.includes('T')) {
        // 后端 UTC 时间戳（ISO 8601，无时区标记）→ 追加 Z 按 UTC 解析为本地展示
        time = time.replace(new RegExp(/\.[\d]{3}/gm), '')
        if (!time.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(time)) {
          time = time + 'Z'
        }
      } else {
        // 空格分隔的本地串（前端日期选择器 / 本地显示串，如 2024-01-01 12:30:45）→ 按本地解释
        time = time.replace(new RegExp(/-/gm), '/')
      }
    }
    if (typeof time === 'number' && time.toString().length === 10) {
      time = time * 1000
    }
    date = new Date(time)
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

// 回显数据字典
export function selectDictLabel(
  datas: DictOption[] | Record<string, DictOption>,
  value: string | number | undefined
): string {
  if (value === undefined) {
    return ''
  }
  const actions: string[] = []
  const keys = Object.keys(datas)
  keys.some((key) => {
    const item = (datas as Record<string, DictOption>)[key]
    if (item && item.value == '' + value) {
      actions.push(item.label)
      return true
    }
    return false
  })
  if (actions.length === 0) {
    actions.push('' + value)
  }
  return actions.join('')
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
  value: string | number | undefined
): ElTagType | undefined {
  if (value === undefined || value === null) return undefined
  const keys = Object.keys(datas)
  for (const key of keys) {
    const item = (datas as Record<string, DictOption>)[key]
    if (item && item.value == '' + value) {
      const hit = EL_TAG_TYPES.find((t) => t === item.elTagType)
      // 空 listClass 的重复行不遮蔽后面配了颜色的同值行（见上方重复值说明）
      if (hit) return hit
    }
  }
  return undefined
}

// 回显数据字典（字符串、数组）
export function selectDictLabels(
  datas: DictOption[] | Record<string, DictOption>,
  value: string | number | (string | number)[] | undefined,
  separator?: string
): string {
  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    return ''
  }
  let valueStr: string
  if (Array.isArray(value)) {
    valueStr = value.join(',')
  } else {
    valueStr = '' + value
  }
  const actions: string[] = []
  const currentSeparator = undefined === separator ? ',' : separator
  const temp = valueStr.split(currentSeparator)
  Object.keys(valueStr.split(currentSeparator)).some((val) => {
    let match = false
    Object.keys(datas).some((key) => {
      const item = (datas as Record<string, DictOption>)[key]
      if (item && item.value == '' + temp[Number(val)]) {
        actions.push(item.label + currentSeparator)
        match = true
      }
    })
    if (!match) {
      actions.push(temp[Number(val)] + currentSeparator)
    }
  })
  return actions.join('').substring(0, actions.join('').length - 1)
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
  const childrenListMap: Record<string, Record<string, unknown>> = {}
  const tree: Record<string, unknown>[] = []
  for (const d of arr) {
    const idVal = d[config.id]
    childrenListMap[String(idVal)] = d
    if (!d[config.childrenList]) {
      d[config.childrenList] = [] as unknown[]
    }
  }

  for (const d of arr) {
    const parentKey = String(d[config.parentId])
    const parentObj = childrenListMap[parentKey]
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
  const res = p.replace('//', '/')
  if (res[res.length - 1] === '/') {
    return res.slice(0, res.length - 1)
  }
  return res
}

// 验证是否为 blob 格式
// 后端（或中间代理/网关）可能将 JSON 响应标记为 application/json;charset=utf-8，
// 仅精确比较会漏判导致把 JSON 错误响应当作文件下载，故按前缀匹配。
export function blobValidate(data: Blob): boolean {
  return !data.type.toLowerCase().startsWith('application/json')
}
