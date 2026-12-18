import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { accountScopedKey, ANNOUNCEMENT_DISMISS_STORAGE_BASE, TOUR_LOCAL_STORAGE_BASE } from './accountScopedStorage'

const HERE = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(resolve(HERE, rel), 'utf8')

describe('accountScopedStorage（b620）', () => {
  it('同一键基名按账号标识分区：不同账号得到不同键', () => {
    expect(accountScopedKey(TOUR_LOCAL_STORAGE_BASE, '100')).toBe('stepby-layout-tour:100')
    expect(accountScopedKey(TOUR_LOCAL_STORAGE_BASE, '200')).toBe('stepby-layout-tour:200')
    expect(accountScopedKey(TOUR_LOCAL_STORAGE_BASE, '100')).not.toBe(accountScopedKey(TOUR_LOCAL_STORAGE_BASE, '200'))
  })

  it('数字账号标识与字符串标识归一为同一键；去首尾空白', () => {
    expect(accountScopedKey('k', 7)).toBe('k:7')
    expect(accountScopedKey('k', ' 7 ')).toBe('k:7')
  })

  it('缺失/空白/非标量标识归入 anonymous 分区，不产生空后缀或跨账号串键', () => {
    expect(accountScopedKey('k', undefined)).toBe('k:anonymous')
    expect(accountScopedKey('k', null)).toBe('k:anonymous')
    expect(accountScopedKey('k', '')).toBe('k:anonymous')
    expect(accountScopedKey('k', '   ')).toBe('k:anonymous')
    expect(accountScopedKey('k', { id: 1 })).toBe('k:anonymous')
  })

  it('标识中的特殊字符被编码，不能借冒号/换行伪造另一账号分区', () => {
    expect(accountScopedKey('k', 'a:b')).toBe('k:a%3Ab')
    expect(accountScopedKey('k', 'a\nb')).toBe('k:a%0Ab')
    expect(accountScopedKey('k', 'a:b')).not.toBe(accountScopedKey('k', 'a'))
  })

  it('不同业务键基名不会相互碰撞', () => {
    expect(accountScopedKey(TOUR_LOCAL_STORAGE_BASE, '1')).not.toBe(
      accountScopedKey(ANNOUNCEMENT_DISMISS_STORAGE_BASE, '1')
    )
  })

  it('公告横幅关闭记录接入账号分区（不得退回全浏览器单键）', () => {
    const banner = read('../components/AnnouncementBanner/index.vue')
    expect(banner).toContain('accountScopedKey(ANNOUNCEMENT_DISMISS_STORAGE_BASE, userStore.id)')
    expect(banner).toMatch(/cache\.local\.getJSON\(DISMISS_KEY\.value\)/)
    expect(banner).toMatch(/cache\.local\.setJSON\(DISMISS_KEY\.value,\s*\{/)
    expect(banner).toContain('loadGuard.invalidate()')
  })
})
