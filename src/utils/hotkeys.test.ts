import { describe, expect, it } from 'vitest'
import { formatHotkey, hotkeyFromKeyboardEvent, hotkeysOverlap, isReservedHotkey } from '@/utils/hotkeys'

describe('utils/hotkeys/formatHotkey', () => {
  it('returns empty string for empty input', () => {
    expect(formatHotkey('')).toBe('')
  })

  it('maps modifiers and punctuation tokens', () => {
    expect(formatHotkey('ctrl_k')).toBe('Ctrl + K')
    expect(formatHotkey('ctrl_shift_f')).toBe('Ctrl + Shift + F')
    expect(formatHotkey('alt_t')).toBe('Alt + T')
    expect(formatHotkey('meta_k')).toBe('Meta + K')
    expect(formatHotkey('ctrl_shift_comma')).toBe('Ctrl + Shift + ,')
    expect(formatHotkey('shift_slash')).toBe('Shift + /')
  })

  it('maps navigation and named keys without leaking raw tokens', () => {
    expect(formatHotkey('alt_left')).toBe('Alt + ←')
    expect(formatHotkey('ctrl_alt_right')).toBe('Ctrl + Alt + →')
    expect(formatHotkey('escape')).toBe('Esc')
    expect(formatHotkey('backspace')).toBe('Backspace')
  })
})

describe('utils/hotkeys/hotkeyFromKeyboardEvent', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }

  it('builds a canonical combo from a real key event', () => {
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'K', ctrlKey: true })).toBe('ctrl_k')
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'F', ctrlKey: true, shiftKey: true })).toBe('ctrl_shift_f')
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'T', altKey: true })).toBe('alt_t')
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'ArrowLeft', altKey: true })).toBe('alt_left')
  })

  it('uses the physical code for shifted symbols so useMagicKeys can match them', () => {
    expect(hotkeyFromKeyboardEvent({ ...base, key: '?', code: 'Slash', ctrlKey: true, shiftKey: true })).toBe(
      'ctrl_shift_slash'
    )
    expect(hotkeyFromKeyboardEvent({ ...base, key: '+', code: 'Equal', ctrlKey: true, shiftKey: true })).toBe(
      'ctrl_shift_equal'
    )
  })

  it('rejects modifier-only presses, plain keys, and unmappable symbols', () => {
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'Control', ctrlKey: true })).toBeNull()
    expect(hotkeyFromKeyboardEvent({ ...base, key: 'k' })).toBeNull()
    expect(hotkeyFromKeyboardEvent({ ...base, key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true })).toBeNull()
  })

  it('flags browser-reserved combinations', () => {
    expect(isReservedHotkey('ctrl_w')).toBe(true)
    expect(isReservedHotkey('ctrl_shift_t')).toBe(true)
    expect(isReservedHotkey('ctrl_j')).toBe(false)
  })

  it('treats the same physical key as a conflict under useMagicKeys semantics', () => {
    // useMagicKeys 的 ctrl_j 在 Ctrl+Shift+J / Ctrl+Alt+J 下都为真，因此同主键一律冲突
    expect(hotkeysOverlap('ctrl_j', 'ctrl_shift_j')).toBe(true)
    expect(hotkeysOverlap('ctrl_shift_j', 'ctrl_j')).toBe(true)
    expect(hotkeysOverlap('ctrl_j', 'alt_j')).toBe(true)
    expect(hotkeysOverlap('ctrl_j', 'ctrl_k')).toBe(false)
    // `?` 与 Shift+/、Ctrl+/ 都是同一物理键
    expect(hotkeysOverlap('?', 'shift_slash')).toBe(true)
    expect(hotkeysOverlap('?', 'ctrl_slash')).toBe(true)
  })
})
