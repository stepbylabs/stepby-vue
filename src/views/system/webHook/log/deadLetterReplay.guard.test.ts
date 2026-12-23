/**
 * b661 静态守卫：WebHook 死信筛选 + 一键重放全链路接线不得静默退化。
 *
 * 判据拆分（任一承诺站点删除都应转红，并附反例夹具证明不是恒真）：
 * - API：POST `/monitor/webHook/log/dead-letter/retry` 传 data 且返回具名结果类型；
 * - 页面：筛选下拉绑定 deadLetter(true/false)、按钮绑定 loading + 重试权限、
 *   handler 走 useRowActionGuard + 确认 + 调 API（带筛选条件与 50 条批次上限）；
 * - i18n：中英文均含搜索/按钮/确认/结果文案占位符。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const read = (rel: string) => readFileSync(resolve(SRC, rel), 'utf8')

const apiSrc = read('api/system/webHook.ts')
const pageSrc = read('views/system/webHook/log/index.vue')
const zhSrc = read('i18n/locales/zh-CN/system.ts')
const enSrc = read('i18n/locales/en-US/system.ts')

function apiViolations(src: string): string[] {
  const out: string[] = []
  if (!src.includes('replayWebHookDeadLetters')) out.push('缺少 replayWebHookDeadLetters API')
  if (!src.includes("'/monitor/webHook/log/dead-letter/retry'")) out.push('缺少死信重放端点')
  if (!/Promise<AjaxResult<WebHookDeadLetterReplayResult>>/.test(src)) out.push('返回类型未声明结果结构')
  if (!/method:\s*'post'/.test(src)) out.push('未使用 POST')
  return out
}

function pageViolations(src: string): string[] {
  const out: string[] = []
  for (const needle of [
    'v-model="queryParams.deadLetter"',
    ':value="true"',
    ':value="false"',
    'handleReplayDeadLetters',
    ':loading="replayLoading"',
    'v-hasPermi="[\'system:webHook:log:retry\']"',
    'guardReplayDeadLetters(',
    'replayWebHookDeadLetters({',
    'DEAD_LETTER_REPLAY_LIMIT',
    "modal.confirm(t('webHook.log.tip.confirmReplayDeadLetters'",
    'beginTime:',
    'endTime:'
  ]) {
    if (!src.includes(needle)) out.push(`页面缺少接线：${needle}`)
  }
  if (!src.includes('deadLetter: undefined')) out.push('查询初始值缺少 deadLetter')
  if (!src.includes('getList()')) out.push('重放后未刷新列表')
  return out
}

function i18nViolations(src: string): string[] {
  const out: string[] = []
  for (const key of [
    'deadLetterOnly',
    'deadLetterExclude',
    'replayDeadLetters',
    'confirmReplayDeadLetters',
    'replaySuccess'
  ]) {
    if (!src.includes(`${key}:`)) out.push(`i18n 缺少 ${key}`)
  }
  for (const ph of ['{limit}', '{selected}', '{succeeded}', '{failed}', '{skipped}']) {
    if (!src.includes(ph)) out.push(`i18n 缺少占位符 ${ph}`)
  }
  return out
}

describe('b661 WebHook 死信筛选与一键重放接线守卫', () => {
  it('API / 页面 / 双语 i18n 全部接线完整', () => {
    expect(apiViolations(apiSrc)).toEqual([])
    expect(pageViolations(pageSrc)).toEqual([])
    expect(i18nViolations(zhSrc)).toEqual([])
    expect(i18nViolations(enSrc)).toEqual([])
  })

  it('反例夹具：删除关键接线后判据能转红（非恒真）', () => {
    const brokenApi = apiSrc.replace("'/monitor/webHook/log/dead-letter/retry'", "'/wrong'")
    expect(apiViolations(brokenApi).length).toBeGreaterThan(0)
    const brokenPage = pageSrc.replace(':loading="replayLoading"', '')
    expect(pageViolations(brokenPage).length).toBeGreaterThan(0)
    const brokenI18n = zhSrc.replace('replaySuccess:', 'removed:')
    expect(i18nViolations(brokenI18n).length).toBeGreaterThan(0)
  })
})
