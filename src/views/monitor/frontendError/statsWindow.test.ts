/**
 * b338：前端错误页的统计窗口。
 *
 * 两个判据：
 * 1. 纯函数口径（未筛/同一天/跨天/非法输入/带时分秒）；
 * 2. **接线锁**：页面必须真的把窗口接到取数上（`statsWindowOf(dateRange.value)`）、
 *    区间两端必须传给后端、日期变化必须重取统计——只测纯函数等于只测"算得对"，
 *    没测"用了它"（本仓 b203 的教训：同一判据的副本漏改，全量跑才抓到）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { statsWindowOf } from './statsWindow'

const HERE = dirname(fileURLToPath(import.meta.url))

describe('frontendError/statsWindow', () => {
  it('未选日期 ⇒ 默认 7 天、不传区间', () => {
    expect(statsWindowOf([])).toEqual({ days: 7, label: '' })
    expect(statsWindowOf(['', ''])).toEqual({ days: 7, label: '' })
    expect(statsWindowOf([], 30)).toEqual({ days: 30, label: '' })
  })

  it('同一天 ⇒ 1 天（首尾都含）', () => {
    const w = statsWindowOf(['2026-11-26 00:00:00', '2026-11-26 23:59:59'])
    expect(w.days).toBe(1)
    expect(w.label).toBe('2026-11-26 ~ 2026-11-26')
    expect(w.beginTime).toBe('2026-11-26 00:00:00')
    expect(w.endTime).toBe('2026-11-26 23:59:59')
  })

  it('跨 29 天 ⇒ 30 天（闭区间，不是差值）', () => {
    expect(statsWindowOf(['2026-10-28 00:00:00', '2026-11-26 23:59:59']).days).toBe(30)
  })

  it('月份/闰年边界按自然日算，不按毫秒差取整', () => {
    // 2024-02-01 → 2024-03-01（闰年 29 天）⇒ 30 天
    expect(statsWindowOf(['2024-02-01 00:00:00', '2024-03-01 23:59:59']).days).toBe(30)
  })

  it('非法日期 ⇒ 退回默认窗口，不把 NaN 传给后端', () => {
    expect(statsWindowOf(['not-a-date', 'also-bad'])).toEqual({ days: 7, label: '' })
  })

  it('倒挂区间不产生负天数（文案仍显示原样，后端会 400 拒绝）', () => {
    const w = statsWindowOf(['2026-11-26 00:00:00', '2026-11-20 23:59:59'])
    expect(w.days).toBe(7)
    expect(w.label).toBe('2026-11-26 ~ 2026-11-20')
  })
})

describe('frontendError/index.vue 接线锁', () => {
  const src = readFileSync(resolve(HERE, 'index.vue'), 'utf-8')

  /** 返回缺失的接线点（纯函数，供变异自检复用） */
  function wiringViolations(text: string): string[] {
    const out: string[] = []
    if (!text.includes('statsWindowOf(dateRange.value)')) {
      out.push('页面没有用 statsWindowOf(dateRange.value) 计算统计窗口（又退回常量了？）')
    }
    if (!text.includes('beginTime: window.beginTime') || !text.includes('endTime: window.endTime')) {
      out.push('取数没有把区间两端传给后端（统计仍会退化成"最近 N 天"）')
    }
    if (!/watch\(\s*dateRange\s*,/.test(text)) {
      out.push('日期筛选变化没有触发统计重取（watch(dateRange, ...) 缺失）')
    }
    if (!text.includes("t('frontendError.stats.range'")) {
      out.push('区间窗口的文案没有展示（用户看不出统计的是哪一段）')
    }
    // b450：统计与列表必须**同一来源口径**。页面默认 excludeSource='vital' 让列表
    // 只显示异常，统计若不转发该参数，同一屏上会出现「来源分布只有 vital 一柱、
    // 列表 0 条」的自相矛盾（真机取证 bySource=[{vital:6920}] vs list total=0）。
    //
    // 判据用**词边界**而不是 `includes`：变异成 `excludeSourceX` 时 `includes` 仍为真，
    // 锁就成了恒真的（本仓 b447 踩过同款：判据自身是误报源）。
    if (!/\bexcludeSource\b/.test(text)) {
      out.push('统计请求没有转发 excludeSource（与列表口径分裂）')
    }
    // b450：拨动「包含性能采样」走 handleQuery —— 若它只刷列表，统计会停在旧口径上。
    if (!/function handleQueryAll\s*\(/.test(text)) {
      out.push('缺少 handleQueryAll（筛选变化只刷列表、不刷统计）')
    }
    if (!/\bhandleQueryAll\(\)/.test(text.replace(/function handleQueryAll\s*\([^)]*\)\s*\{[\s\S]*?\n\}/, ''))) {
      out.push('handleQueryAll 没有真正调用（空壳）')
    }
    if (/@(?:click|change|keyup\.enter|search)="handleQuery"/.test(text)) {
      out.push('仍有筛选入口直接绑 handleQuery（只刷列表、不刷统计）')
    }
    return out
  }

  it('窗口计算、区间传参、日期联动、文案四处都在', () => {
    expect(wiringViolations(src)).toEqual([])
  })

  it('变异：删掉 watch(dateRange) 必须被抓（锁不是恒真）', () => {
    const mutant = src.replace(/watch\(\s*dateRange\s*,[^)]*\)\s*/g, '')
    expect(wiringViolations(mutant)).toContain('日期筛选变化没有触发统计重取（watch(dateRange, ...) 缺失）')
  })

  it('变异：把区间参数去掉必须被抓', () => {
    const mutant = src.replaceAll('beginTime: window.beginTime', '').replaceAll('endTime: window.endTime', '')
    expect(wiringViolations(mutant).some((s) => s.includes('区间两端'))).toBe(true)
  })

  // b450：统计口径与列表分裂的两条变异（还原缺陷本身，锁必须红）
  it('变异：统计请求丢掉 excludeSource 必须被抓', () => {
    const mutant = src.replaceAll('excludeSource', 'excludeSourceX')
    expect(wiringViolations(mutant).some((s) => s.includes('excludeSource'))).toBe(true)
  })

  it('变异：筛选入口退回裸 handleQuery 必须被抓', () => {
    const mutant = src.replace('@click="handleQueryAll"', '@click="handleQuery"')
    expect(wiringViolations(mutant).some((s) => s.includes('handleQuery'))).toBe(true)
  })

  it('变异：handleQueryAll 变成空壳必须被抓', () => {
    const mutant = src.replace(/function handleQueryAll\(\)\s*\{[\s\S]*?\n\}/, 'function handleQueryAll() {}')
    expect(wiringViolations(mutant).some((s) => s.includes('空壳'))).toBe(true)
  })
})
