import { describe, expect, it } from 'vitest'
import {
  EXPORT_CRON_PRESETS,
  EXPORT_PRESET_MODULES,
  exportPresetFields,
  exportPresetModulePermission,
  formatPresetTime,
  nextCopyName,
  parseFiltersText,
  stringifyFilters
} from './exportPresetMeta'

describe('exportPresetMeta', () => {
  it('module list and field catalogs align with backend module support', () => {
    expect(EXPORT_PRESET_MODULES).toEqual([
      'operlog',
      'logininfor',
      'audit_change',
      'user',
      'job_log',
      'web_hook_log',
      'flow_doc'
    ])
    expect(exportPresetFields('operlog')).toContain('operId')
    expect(exportPresetFields('operlog')).toHaveLength(11)
    expect(exportPresetFields('flow_doc')).toContain('docId')
    expect(exportPresetFields('flow_doc')).toHaveLength(10)
    expect(exportPresetFields('user')).toEqual([])
  })

  it('b654 module permission mapping matches backend AsyncExportModule::permission', () => {
    expect(EXPORT_PRESET_MODULES.map((m) => exportPresetModulePermission(m))).toEqual([
      'monitor:operlog:export',
      'monitor:logininfor:export',
      'system:audit-change:export',
      'system:user:export',
      'monitor:job:export',
      'system:webHook:log:query',
      'system:flow:list'
    ])
    expect(exportPresetModulePermission('unknown' as never)).toBe('')
  })

  it('cron presets are 6-field expressions with seconds', () => {
    for (const preset of EXPORT_CRON_PRESETS) {
      expect(preset.cron.split(' ')).toHaveLength(6)
    }
    expect(EXPORT_CRON_PRESETS.map((p) => p.key)).toEqual(['hourly', 'daily9', 'weeklyMon9', 'monthly1st9'])
  })

  it('parseFiltersText accepts blank/object and rejects invalid JSON or non-objects', () => {
    expect(parseFiltersText('   ')).toEqual({ ok: true, value: {} })
    expect(parseFiltersText('{"status":"0","params":{"beginTime":"2026-12-01"}}')).toEqual({
      ok: true,
      value: { status: '0', params: { beginTime: '2026-12-01' } }
    })
    expect(parseFiltersText('{bad')).toEqual({ ok: false, reason: 'invalid_json' })
    expect(parseFiltersText('[1,2]')).toEqual({ ok: false, reason: 'not_object' })
    expect(parseFiltersText('null')).toEqual({ ok: false, reason: 'not_object' })
    expect(parseFiltersText('"text"')).toEqual({ ok: false, reason: 'not_object' })
  })

  it('stringifyFilters returns empty string for empty object and pretty JSON otherwise', () => {
    expect(stringifyFilters(null)).toBe('')
    expect(stringifyFilters({})).toBe('')
    expect(JSON.parse(stringifyFilters({ status: '0' }))).toEqual({ status: '0' })
  })

  it('formatPresetTime formats valid epoch millis and degrades invalid values', () => {
    expect(formatPresetTime(null)).toBe('—')
    expect(formatPresetTime(undefined)).toBe('—')
    expect(formatPresetTime(0)).toBe('—')
    expect(formatPresetTime(Number.NaN)).toBe('—')
    const ms = new Date(2026, 11, 19, 9, 5, 7).getTime()
    expect(formatPresetTime(ms)).toBe('2026-12-19 09:05:07')
  })

  it('b644 nextCopyName appends suffix, avoids collisions and respects 30-char limit', () => {
    expect(nextCopyName('日志模板', [])).toBe('日志模板（副本）')
    expect(nextCopyName('日志模板', ['日志模板（副本）'])).toBe('日志模板（副本）2')
    const longName = '一二三四五六七八九十'.repeat(3)
    const copied = nextCopyName(longName, [], '（副本）', 30)
    expect([...copied]).toHaveLength(30)
    expect(copied.endsWith('（副本）')).toBe(true)
    expect([...nextCopyName(longName, [copied], '（副本）', 30)].length).toBeLessThanOrEqual(30)
    expect(nextCopyName('   ', [])).toBe('未命名（副本）')
  })
})
