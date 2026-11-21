/**
 * v-desensitize 敏感数据脱敏指令
 * Copyright (c) 2026 Stepby
 *
 * 用途：在前端展示敏感信息时自动脱敏，原始数据仅保留在内存中（不上写 DOM）
 *
 * 用法：
 *   <span v-desensitize="'phone'">{{ user.phoneNumber }}</span>
 *   <span v-desensitize="{ type: 'idCard', keepEdge: 2 }">{{ user.idCard }}</span>
 *   <span v-desensitize="'email'">{{ user.email }}</span>
 *   <span v-desensitize="'name'">{{ user.name }}</span>
 *   <span v-desensitize="'bankCard'">{{ user.bankCard }}</span>
 *
 * 类型：phone / idCard / email / name / bankCard / address / custom
 */

import { watch, type WatchStopHandle } from 'vue'
import i18n from '@/i18n'

type DesensitizeType = 'phone' | 'idCard' | 'email' | 'name' | 'bankCard' | 'address' | 'custom'

interface DesensitizeOptions {
  type: DesensitizeType
  keepEdge?: number // 自定义类型保留首尾字符数
  customRegex?: RegExp // 自定义正则
  customReplace?: string // 自定义替换字符
}

const DESSENSITIZE_RULES: Record<DesensitizeType, (text: string, opts?: DesensitizeOptions) => string> = {
  // 手机号：138****8888
  phone: (text) => {
    const s = String(text || '').trim()
    if (s.length < 7) return s.replace(/.(?=.)/g, '*')
    return s.replace(/(\d{3})\d*(\d{4})/, '$1****$2')
  },
  // 身份证：110101********1234
  idCard: (text) => {
    const s = String(text || '').trim()
    if (s.length < 6) return '*'.repeat(s.length)
    return s.substring(0, 6) + '*'.repeat(Math.max(0, s.length - 10)) + s.substring(s.length - 4)
  },
  // 邮箱：a***@example.com
  email: (text) => {
    const s = String(text || '').trim()
    const atIdx = s.indexOf('@')
    if (atIdx < 1) return s
    const name = s.substring(0, atIdx)
    const domain = s.substring(atIdx)
    const masked = name.length <= 1 ? '*' : name[0] + '*'.repeat(Math.max(1, name.length - 1))
    return masked + domain
  },
  // 姓名：张** / 欧阳**
  name: (text) => {
    const s = String(text || '').trim()
    if (s.length <= 1) return s
    if (s.length === 2) return s[0] + '*'
    return s[0] + '*'.repeat(s.length - 2) + s[s.length - 1]
  },
  // 银行卡：6222 **** **** 1234
  bankCard: (text) => {
    const s = String(text || '').replace(/\s/g, '')
    if (s.length < 8) return '*'.repeat(s.length)
    return s.substring(0, 4) + ' **** **** ' + s.substring(s.length - 4)
  },
  // 地址：北京市朝阳区建国路***
  address: (text) => {
    const s = String(text || '').trim()
    if (s.length <= 6) return '*'.repeat(s.length)
    return s.substring(0, 6) + '*'.repeat(Math.min(s.length - 6, 10))
  },
  // 自定义
  custom: (text, opts) => {
    const s = String(text || '')
    if (!opts?.customRegex) return s
    const replaceChar = opts.customReplace || '*'
    return s.replace(opts.customRegex, (match) => replaceChar.repeat(match.length))
  }
}

function desensitize(value: unknown, opts: DesensitizeOptions): string {
  const text = value == null ? '' : String(value)
  const rule = DESSENSITIZE_RULES[opts.type] || DESSENSITIZE_RULES.name
  return rule(text, opts)
}

interface DesensitizeHTMLElement extends HTMLElement {
  _rawContent?: string
  _desensitized?: string
}

// b217 F2：title 是 i18n 文案，必须在 locale 切换时刷新。指令不在组件 setup 上下文里，
// 改用 watch(i18n.global.locale) 订阅，stopper 按元素存 WeakMap 并在 unmounted 释放——
// 这样即使宿主组件未因语言切换重渲染（纯数据展示单元常见），文案也不会冻结在旧语言。
const titleWatchers = new WeakMap<HTMLElement, WatchStopHandle>()

export default {
  beforeMount(el: HTMLElement, { value }: DirectiveBinding) {
    const opts: DesensitizeOptions = typeof value === 'string' ? { type: value } : value
    const dEl = el as DesensitizeHTMLElement
    // 保存原始内容（仅内存，不写入 DOM 避免泄漏）
    const raw = el.textContent || ''
    dEl._rawContent = raw
    const masked = desensitize(raw, opts)
    // 记录已脱敏基线：updated 以此区分「文本未变（textContent 仍是已脱敏
    // 结果，短路跳过）」与「数据更新（新原文，重新脱敏并刷新基线）」。
    // 缺陷修复：此前基线缺失，每次 updated（父组件任意重渲染触发）都把已
    // 脱敏结果当新原文重跑脱敏——显示值因各规则对自身输出幂等而侥幸不变，
    // 但 _rawContent（原始内容仅存内存契约）被污染、每次 patch 冗余重算，
    // 且行为依赖规则幂等巧合（规则一旦调整立即劣化为数据破坏）。
    dEl._desensitized = masked
    el.textContent = masked
    // b217 F2：hover 提示是 i18n 文案，挂载时求值一次会冻结在旧语言。
    // 订阅 locale，切换时重设 title；stopper 存 WeakMap，unmounted 释放（无泄漏）。
    const refreshTitle = () => el.setAttribute('title', i18n.global.t('desensitize.maskedData'))
    refreshTitle()
    titleWatchers.set(
      el,
      watch(() => i18n.global.locale.value, refreshTitle)
    )
  },
  updated(el: HTMLElement, { value }: DirectiveBinding) {
    const opts: DesensitizeOptions = typeof value === 'string' ? { type: value } : value
    const dEl = el as DesensitizeHTMLElement
    const raw = el.textContent || ''
    // 若文本被 Vue 响应式更新为新值（且非已脱敏结果），重新脱敏
    if (raw !== dEl._desensitized) {
      dEl._rawContent = raw
      const masked = desensitize(raw, opts)
      dEl._desensitized = masked
      el.textContent = masked
    }
  },
  unmounted(el: HTMLElement) {
    const stop = titleWatchers.get(el)
    if (stop) {
      stop()
      titleWatchers.delete(el)
    }
  }
}

export { desensitize, DESSENSITIZE_RULES }
export type { DesensitizeType, DesensitizeOptions }
