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
    // b475：日期筛选的唯一触发点是 el-date-picker 上的 `@update:model-value="handleQueryAll"`
    // （Element Plus 的 date-picker **没有** `change` 事件——类型定义里只有 `update:modelValue`，
    // 写成 @change 会 vue-tsc 报 TS2353；这正是原实现只能靠 watch 兜统计、列表却漏刷的成因）。
    // 原实现只靠 `watch(dateRange, loadStats)`：改日期后列表不刷新（只有统计变了），
    // 同屏上下两半各停在不同口径。判据因此落在"日期控件自己绑了全刷入口"，
    // 并禁止再留 `watch(dateRange, ...)`（它会让一次改日期 loadStats 两次）。
    const datePickerAt = text.indexOf('type="daterange"')
    if (datePickerAt < 0) {
      out.push('找不到日期范围控件（type="daterange"）')
    } else {
      // 控件标签区间：从该属性向前找 `<el-date-picker`、向后找 `/>` 或 `</el-date-picker>`
      const tagStart = text.lastIndexOf('<el-date-picker', datePickerAt)
      const tagEnd = text.indexOf('/>', datePickerAt)
      const tag = tagStart >= 0 && tagEnd > tagStart ? text.slice(tagStart, tagEnd + 2) : ''
      if (!tag.includes('@update:model-value="handleQueryAll"')) {
        out.push('日期筛选变化没有触发全刷（date-picker 缺 @update:model-value="handleQueryAll"，列表会停在旧口径）')
      }
    }
    if (/watch\(\s*dateRange\s*,/.test(text)) {
      out.push('日期筛选仍挂 watch(dateRange)：会与 @change 重复取数（统计被请求两次）')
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
    // b457：b450 只修了 excludeSource，**漏了 source**。选了来源之后列表被收窄、
    // 分布图仍画全量 ⇒ 同屏两套口径（与 b450 同一族的另一半）。
    //
    // 判据必须落在**统计取数表达式**里，不能只 `/\bsource\b/` 全文件搜——那会被
    // `excludeSource` 里的 `source` 满足，判据恒绿（本轮首版就是这个错，变异当场抓到）。
    // 这里截出 `getFrontendErrorStats(` 到下一个 `)` 的实参区间，要求其中出现独立的
    // `source,` 或 `source:`。
    const statsCallAt = text.indexOf('getFrontendErrorStats(')
    if (statsCallAt < 0) {
      out.push('找不到统计取数调用（getFrontendErrorStats）')
    } else {
      const callArgs = text.slice(statsCallAt, statsCallAt + 600)
      // 独立标识符 `source`（前面不是 `exclude`，后面是 `,` / `:` / `}` 之一——
      // 末项省略逗号时是 `source }`，这是对象字面量的常见写法）
      if (!/(?<!exclude)\bsource\s*[,:}]/.test(callArgs)) {
        out.push('统计请求没有转发 source（选了来源后分布图仍是全量）')
      }
      // b707：统计必须跟随列表的全部筛选维度（级别/设备/错误名/显式租户）。
      // 判据落在统计取数函数块（`filterScope` 定义 + 调用实参）里，要求四个字段都出现，
      // 防止只把字段留在 queryParams 而未转发给后端（同屏列表收窄、统计仍是全量）。
      const statsBlockStart = text.indexOf('const excludeSource = queryParams.value.excludeSource')
      const statsBlock =
        statsBlockStart >= 0
          ? text.slice(statsBlockStart, text.indexOf('getFrontendErrorStats(', statsBlockStart) + 600)
          : ''
      for (const [field, scope] of [
        ['level', '级别'],
        ['name', '错误名'],
        ['deviceType', '设备类型'],
        ['tenantId', '租户']
      ] as const) {
        const fieldRe = new RegExp(`\\b${field}\\s*:\\s*queryParams\\.value\\.${field}\\b`)
        if (!fieldRe.test(statsBlock)) {
          out.push(`统计请求没有转发 ${field}（列表按${scope}收窄后统计卡片仍是全量口径）`)
        }
      }
    }
    // b457：来源下拉必须有联动处理——选 `vital` 时清掉 `excludeSource`，
    // 否则下拉里选着 vital、开关却显示"排除采样"，界面自相矛盾。
    if (!/function handleSourceChange\s*\(/.test(text)) {
      out.push('缺少 handleSourceChange（选 vital 时不会清掉 excludeSource，界面状态自相矛盾）')
    }
    if (!/@change="handleSourceChange"/.test(text)) {
      out.push('来源下拉没有绑定 handleSourceChange（联动不会触发）')
    }
    // b457：`includeVital` 的 getter 必须把"选了 vital"也算作包含，
    // 否则用户在小鹿 vital 的数据时看到开关是"关"的，读不出原因。
    if (!/includeVital[\s\S]{0,400}?source === 'vital'/.test(text)) {
      out.push("includeVital 的 getter 未把 source==='vital' 计入（开关显示与实际筛选相反）")
    }
    // b450：拨动「包含性能采样」走 handleQuery —— 若它只刷列表，统计会停在旧口径上。
    if (!/function handleQueryAll\s*\(/.test(text)) {
      out.push('缺少 handleQueryAll（筛选变化只刷列表、不刷统计）')
    }
    // 「空壳」判据：`handleQueryAll` 的**函数体**里必须真的同时调了列表与统计两路。
    //
    // 改造前是"剥掉函数体后看别处还有没有 `handleQueryAll()`"——那只要**任何一处**
    // （模板、其它函数、注释）提到它就算通过，把函数体清空也照样绿（b457 实测：
    // 新增 `handleSourceChange` 里调用它之后，这条变异就再也变不红了）。
    // 现在直接检查函数体内容：两个调用缺一不可。
    //
    // 正则必须能匹配**空函数体** `{}`（变异后就是它）：`\s*\{([\s\S]*?)\}` 里的
    // `[\s\S]*?` 惰性但可以为空，配合"取最近一个 `}`"——用 `[^}]*` 更精确，
    // 因为函数体里没有嵌套块。改造前用 `\n\}` 要求换行（空体没有），会一路跨到
    // 后面某个函数的结束括号，把别的代码当成本体（b457 实测：变异后判据恒绿）。
    const bodyMatch = text.match(/function handleQueryAll\s*\([^)]*\)\s*\{([^}]*)\}/)
    if (!bodyMatch) {
      out.push('handleQueryAll 没有可识别的函数体（空壳或写法变了）')
    } else {
      const body = bodyMatch[1]
      if (!/\bhandleQuery\(\)/.test(body)) {
        out.push('handleQueryAll 没有调用 handleQuery（列表不刷新）')
      }
      if (!/\bloadStats\(\)/.test(body)) {
        out.push('handleQueryAll 没有调用 loadStats（统计不刷新）')
      }
    }
    if (/@(?:click|change|keyup\.enter|search)="handleQuery"/.test(text)) {
      out.push('仍有筛选入口直接绑 handleQuery（只刷列表、不刷统计）')
    }
    // b708：统计改用 useWidgetLoad 的 scopeKey 守住"换筛选/窗口后失败不得保留旧口径数据"。
    // 口径必须包含窗口（days/beginTime/endTime）与全部列表筛选项，否则旧结果会被当成当前筛选的新结果。
    const scopeAt = text.indexOf('scopeKey:')
    if (scopeAt < 0) {
      out.push('统计 useWidgetLoad 未声明 scopeKey（换筛选/窗口后失败会把旧数据挂在新条件下）')
    } else {
      const scopeBlock = text.slice(scopeAt, scopeAt + 900)
      const expected: Array<[string, string]> = [
        ['days', 'statsDays\\.value'],
        ['beginTime', 'statsWindow\\.value\\.beginTime'],
        ['endTime', 'statsWindow\\.value\\.endTime'],
        ['excludeSource', 'queryParams\\.value\\.excludeSource'],
        ['source', 'queryParams\\.value\\.source'],
        ['level', 'queryParams\\.value\\.level'],
        ['name', 'queryParams\\.value\\.name'],
        ['deviceType', 'queryParams\\.value\\.deviceType'],
        ['tenantId', 'queryParams\\.value\\.tenantId']
      ]
      for (const [field, valueExpr] of expected) {
        const fieldRe = new RegExp(`\\b${field}\\s*:\\s*${valueExpr}\\b`)
        if (!fieldRe.test(scopeBlock)) {
          out.push(`scopeKey 未包含 ${field}（换该项后失败仍会显示旧口径统计）`)
        }
      }
    }
    return out
  }

  it('窗口计算、区间传参、日期联动、文案四处都在', () => {
    expect(wiringViolations(src)).toEqual([])
  })

  it('变异：删掉 date-picker 的 @update:model-value 必须被抓（锁不是恒真）', () => {
    // 只删日期控件那一处：把 date-picker 标签内的更新事件去掉（其它筛选触发点保留）
    const mutant = src.replace(/(<el-date-picker[\s\S]*?)\n\s*@update:model-value="handleQueryAll"/, '$1')
    expect(wiringViolations(mutant).some((s) => s.includes('日期筛选变化没有触发全刷'))).toBe(true)
  })

  it('变异：日期筛选退回 watch(dateRange) 必须被抓（重复取数）', () => {
    const mutant = src.replace(
      'const dateRange = ref<string[]>([])',
      'const dateRange = ref<string[]>([])\nwatch(dateRange, () => void loadStats())'
    )
    expect(wiringViolations(mutant).some((s) => s.includes('重复取数'))).toBe(true)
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

  // b457：source 转发、联动、getter 三处各一条变异（还原缺陷本身，锁必须红）
  it('变异：统计请求丢掉 source 必须被抓', () => {
    // 模拟"只转发 excludeSource"的旧写法：删掉 `const source = ...` 与两处 `source` 转发实参
    const mutant = src
      .replace(/const source = queryParams\.value\.source\s*\n/, '')
      .replace(/\bsource,\s*(?=\.\.\.filterScope)/g, '')
    expect(wiringViolations(mutant).some((s) => s.includes('统计请求没有转发 source'))).toBe(true)
  })

  // b707：列表筛选维度（级别/设备/错误名/租户）漏转发给统计时必须被抓
  it('变异：统计请求丢掉租户筛选必须被抓', () => {
    const mutant = src.replace(/\s*tenantId:\s*queryParams\.value\.tenantId/, '')
    expect(wiringViolations(mutant).some((s) => s.includes('没有转发 tenantId'))).toBe(true)
  })

  it('变异：统计请求丢掉级别筛选必须被抓', () => {
    const mutant = src.replace(/\s*level:\s*queryParams\.value\.level/, '')
    expect(wiringViolations(mutant).some((s) => s.includes('没有转发 level'))).toBe(true)
  })

  it('变异：删掉 handleSourceChange 必须被抓', () => {
    const mutant = src.replace(/@change="handleSourceChange"/, '')
    expect(wiringViolations(mutant).some((s) => s.includes('handleSourceChange'))).toBe(true)
  })

  it('变异：includeVital getter 退回只看 excludeSource 必须被抓', () => {
    const mutant = src.replace(
      /get: \(\) => !queryParams\.value\.excludeSource \|\| queryParams\.value\.source === 'vital'/,
      'get: () => !queryParams.value.excludeSource'
    )
    expect(wiringViolations(mutant).some((s) => s.includes('开关显示与实际筛选相反'))).toBe(true)
  })

  it('变异：筛选入口退回裸 handleQuery 必须被抓', () => {
    const mutant = src.replace('@click="handleQueryAll"', '@click="handleQuery"')
    expect(wiringViolations(mutant).some((s) => s.includes('handleQuery'))).toBe(true)
  })

  it('b708 变异：统计 useWidgetLoad 去掉 scopeKey 必须被抓（换筛选后失败会留旧口径数据）', () => {
    const mutant = src.replace('scopeKey:', 'scopeKeyDisabled:')
    expect(wiringViolations(mutant).some((s) => s.includes('未声明 scopeKey'))).toBe(true)
  })

  it('b708 变异：scopeKey 丢掉窗口天数必须被抓', () => {
    const mutant = src.replace(/\n\s*days:\s*statsDays\.value,/, '')
    expect(wiringViolations(mutant).some((s) => s.includes('scopeKey 未包含 days'))).toBe(true)
  })

  it('变异：handleQueryAll 变成空壳必须被抓', () => {
    const mutant = src.replace(/function handleQueryAll\(\)\s*\{[\s\S]*?\n\}/, 'function handleQueryAll() {}')
    // 空体 ⇒ 两个调用都缺，应同时点名"列表不刷新"与"统计不刷新"
    // （只断言"被判定有问题"就够——具体文案由上面那两条正向断言各自守）
    const violations = wiringViolations(mutant)
    expect(violations.some((s) => s.includes('列表不刷新') || s.includes('统计不刷新') || s.includes('空壳'))).toBe(
      true
    )
  })
})
