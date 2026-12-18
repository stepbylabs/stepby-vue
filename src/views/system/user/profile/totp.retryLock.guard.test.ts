import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'

const source = fs.readFileSync(path.resolve(__dirname, './totp.vue'), 'utf-8')

function sliceBlock(startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker)
  const end = source.indexOf(endMarker, start)
  expect(start, `未找到起点: ${startMarker}`).toBeGreaterThan(-1)
  expect(end, `未找到终点: ${endMarker}`).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('个人中心 TOTP 关闭动作 Retry-After 锁定（b622）', () => {
  it('handleDisable 与 handleVerify 共用 startRetryLock/stopRetryLock，不形成第二套锁定口径', () => {
    const block = sliceBlock('async function handleDisable', 'function copySuccess')
    expect(block).toContain('retryLocked.value')
    expect(block).toContain('startRetryLock(err)')
    expect(block).toContain('stopRetryLock()')
    expect(block).toContain('disableLoading.value = false')
  })

  it('关闭表单确认按钮绑定锁定倒计时并禁用重复提交', () => {
    const template = source.split('<script', 1)[0]
    const btn = template.slice(
      template.indexOf('@click="handleDisable"') - 120,
      template.indexOf('handleDisable') + 260
    )
    expect(btn).toContain(':loading="disableLoading"')
    expect(btn).toContain(':disabled="retryLocked"')
    expect(btn).toContain("t('profile.totp.retryIn', { seconds: retryRemaining })")
  })

  it('模板绑定的倒计时文案键存在于中英文语言包', () => {
    for (const lang of ['zh-CN', 'en-US']) {
      const locale = fs.readFileSync(path.resolve(__dirname, `../../../../i18n/locales/${lang}/system.ts`), 'utf-8')
      expect(locale, `${lang} 缺少 profile.totp.retryIn`).toContain('retryIn')
    }
  })
})
