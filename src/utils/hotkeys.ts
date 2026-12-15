/**
 * 快捷键展示与合并的纯函数出口。
 *
 * 从 `composables/useGlobalHotkeys` 拆出：帮助页 / 快捷键页只需要 `formatHotkey`，
 * 不应为一个字符串格式化把 `@vueuse/core`、Element Plus 与整套 store 拖进模块图。
 * 这里不导入任何运行时依赖，守卫测试与页面都能安全复用。
 */

const TOKEN_DISPLAY: Record<string, string> = {
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  meta: 'Meta',
  slash: '/',
  comma: ',',
  period: '.',
  semicolon: ';',
  quote: "'",
  bracketleft: '[',
  bracketright: ']',
  backslash: '\\',
  minus: '-',
  equal: '=',
  plus: '+',
  backquote: '`',
  space: 'Space',
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  escape: 'Esc',
  esc: 'Esc',
  enter: 'Enter',
  tab: 'Tab',
  delete: 'Delete',
  backspace: 'Backspace',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown'
}

/** 键盘事件 → 配置 token（只收能稳定映射到 useMagicKeys 的键） */
const KEY_NAME_TOKEN: Record<string, string> = {
  ' ': 'space',
  arrowleft: 'left',
  arrowright: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  escape: 'escape',
  esc: 'escape',
  enter: 'enter',
  tab: 'tab',
  backspace: 'backspace',
  delete: 'delete',
  insert: 'insert',
  home: 'home',
  end: 'end',
  pageup: 'pageup',
  pagedown: 'pagedown'
}

const CODE_TOKEN: Record<string, string> = {
  Slash: 'slash',
  Comma: 'comma',
  Period: 'period',
  Semicolon: 'semicolon',
  Quote: 'quote',
  BracketLeft: 'bracketleft',
  BracketRight: 'bracketright',
  Backslash: 'backslash',
  Minus: 'minus',
  Equal: 'equal',
  Backquote: 'backquote',
  Space: 'space'
}

const MODIFIER_KEY_NAMES = new Set(['Control', 'Shift', 'Alt', 'Meta'])

export interface HotkeyEventLike {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/**
 * 把一次按键归一成 `ctrl_shift_k` 形式；不满足"至少一个 Ctrl/Alt/Meta"或键位不可映射时返回 null。
 *
 * 只收字母/数字/F1-F12/方向键/功能键/常见符号（按物理 code 映射），避免产出
 * `useMagicKeys` 无法稳定匹配的 token（例如 Shift+数字得到的 `!`）。
 */
export function hotkeyFromKeyboardEvent(event: HotkeyEventLike): string | null {
  if (MODIFIER_KEY_NAMES.has(event.key)) return null
  let keyToken: string | null
  if (/^[a-z]$/i.test(event.key)) keyToken = event.key.toLowerCase()
  else if (/^[0-9]$/.test(event.key)) keyToken = event.key
  else if (/^f([1-9]|1[0-2])$/i.test(event.key)) keyToken = event.key.toLowerCase()
  else keyToken = KEY_NAME_TOKEN[event.key.toLowerCase()] ?? (event.code ? CODE_TOKEN[event.code] : undefined) ?? null
  if (!keyToken) return null
  if (!event.ctrlKey && !event.metaKey && !event.altKey) return null
  const tokens: string[] = []
  if (event.ctrlKey) tokens.push('ctrl')
  if (event.metaKey) tokens.push('meta')
  if (event.shiftKey) tokens.push('shift')
  if (event.altKey) tokens.push('alt')
  tokens.push(keyToken)
  return tokens.join('_')
}

/** 浏览器/系统已占用、网页无法可靠拦截的组合（不写进用户偏好） */
const RESERVED_HOTKEYS = new Set([
  'ctrl_w',
  'ctrl_t',
  'ctrl_n',
  'ctrl_l',
  'ctrl_r',
  'ctrl_shift_w',
  'ctrl_shift_t',
  'ctrl_shift_n',
  'ctrl_shift_r',
  'meta_w',
  'meta_t',
  'meta_n',
  'meta_l',
  'meta_r',
  'meta_q',
  'meta_shift_w',
  'meta_shift_t',
  'meta_shift_n',
  'meta_shift_r',
  'meta_shift_q',
  'alt_f4',
  'ctrl_tab',
  'ctrl_shift_tab'
])

export function isReservedHotkey(keyName: string): boolean {
  return RESERVED_HOTKEYS.has(keyName.toLowerCase())
}

type ParsedHotkey = { key: string }

function parseHotkeyParts(keyName: string): ParsedHotkey | null {
  const normalized = String(keyName || '')
    .trim()
    .toLowerCase()
  // `?` 是 Shift+/ 的显示形态；冲突判定按同一物理键处理。
  if (normalized === '?') return { key: 'slash' }
  const tokens = normalized.split('_').filter(Boolean)
  if (tokens.length === 0) return null
  return { key: tokens[tokens.length - 1] }
}

/**
 * 两个组合键是否会互相抢占：主键（物理键）相同即视为冲突。
 *
 * `useMagicKeys` 对 `ctrl_j` 的实现是"Ctrl 与 J 同时为真"，不会排斥额外修饰键：
 * - `ctrl_j` 与 `ctrl_shift_j` 在 Ctrl+Shift+J 下同时为真；
 * - `ctrl_j` 与 `alt_j` 在 Ctrl+Alt+J 下也同时为真。
 * 只查完全相等会放过第二种，因此这里按主键保守收口；用户可换一个主键。
 */
export function hotkeysOverlap(a: string, b: string): boolean {
  const left = parseHotkeyParts(a)
  const right = parseHotkeyParts(b)
  if (!left || !right) return false
  return left.key === right.key
}

/** 获取快捷键显示名称（如 `ctrl_shift_k` → `Ctrl + Shift + K`） */
export function formatHotkey(keyName: string): string {
  if (!keyName) return ''
  return keyName
    .split('_')
    .filter(Boolean)
    .map((token) => TOKEN_DISPLAY[token] ?? token.toUpperCase())
    .join(' + ')
}
