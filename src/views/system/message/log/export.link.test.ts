// src/views/system/message/log/export.link.test.ts
// 发送记录导出链路守卫（b666）：
// 1) 失败终态（status='1'，重试耗尽/不可投递）无法自动清理的旧缺陷改由 create_time 终态清理，
//    并保留 status='2' 待重试队列；清理前可按 status='1' 导出死信归档。
// 2) 前端导出按钮复用 useExport（同步重入闸 + 成功提示），筛选条件与列表同源。
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEW = path.join(HERE, 'index.vue')
const REPO = path.resolve(HERE, '../../../../../../stepby-axum/src/repository/sys_msg_send_log.rs')
const SERVICE = path.resolve(HERE, '../../../../../../stepby-axum/src/service/sys_msg_service.rs')
const HANDLER = path.resolve(HERE, '../../../../../../stepby-axum/src/handler/sys_msg_handler.rs')

function readRequired(fp: string, label: string): string {
  if (!fs.existsSync(fp)) {
    throw new Error(`${label} 读不到输入：${fp}（校验没有跑，不得当成通过）`)
  }
  return fs.readFileSync(fp, 'utf8')
}

function localeLeaf(locale: unknown, dotted: string): unknown {
  let cur: unknown = locale
  for (const seg of dotted.split('.')) {
    if (cur && typeof cur === 'object' && seg in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[seg]
    } else {
      return undefined
    }
  }
  return cur
}

function fnBody(src: string, decl: string, stop = '\n}'): string {
  const start = src.indexOf(decl)
  expect(start, `${decl} 不存在`).toBeGreaterThanOrEqual(0)
  const rest = src.slice(start)
  const end = rest.indexOf(stop)
  expect(end, `${decl} 函数体未闭合`).toBeGreaterThan(0)
  return rest.slice(0, end)
}

const viewSrc = readRequired(VIEW, '发送记录页')
const repoSrc = readRequired(REPO, '发送记录仓储')
const serviceSrc = readRequired(SERVICE, '消息服务')
const handlerSrc = readRequired(HANDLER, '消息 handler')

describe('发送记录导出与清理策略', () => {
  it('前端导出按钮接 useExport、权限复用 log:list，并透传当前筛选/时间范围', () => {
    expect(viewSrc).toContain("t('msg.log.btn.export')")
    expect(viewSrc).toContain('@click="handleExport"')
    expect(viewSrc).toContain(':loading="exportLoading"')
    expect(viewSrc).toContain('v-hasPermi="[\'system:msg:log:list\']"')
    expect(viewSrc).toContain("'/system/msg/log/export'")
    expect(viewSrc).toContain("'msg_send_log'")
    const body = fnBody(viewSrc, 'function handleExport()')
    expect(body).toContain('rawHandleExport(addDateRange(')
    expect(body).toContain('queryParams.value')
    expect(body).toContain('dateRange.value')
  })

  it('后端导出复用列表筛选（含 status=1 死信）并限制导出行数上限', () => {
    const fn = fnBody(serviceSrc, 'pub async fn export_send_logs', '\n    }')
    expect(fn).toContain('query_send_logs(')
    expect(fn).toContain('EXPORT_MAX_ROWS')
    const list = fnBody(serviceSrc, 'pub async fn get_send_log_page', '\n    }')
    expect(list).toContain('query_send_logs(')
    expect(list).toContain('page.offset()')
    expect(list).toContain('page.limit()')
    // 列表与导出共用同一查询实现，不能各写一份过滤条件
    const helper = fnBody(serviceSrc, 'async fn query_send_logs', '\n    }')
    expect(helper).toContain('query.status.as_deref()')
    expect(helper).toContain('tenant_scope(operator_tid)')
    expect(handlerSrc).toContain('"/system/msg/log/export"')
    const handler = fnBody(handlerSrc, 'pub async fn send_log_export')
    expect(handler).toContain('export_send_logs(')
    expect(handler).toContain('msg_send_log_columns()')
  })

  it('保留期清理与手工清空共用终态谓词：按 create_time 删终态、待重试永不删', () => {
    const condition = fnBody(repoSrc, 'fn terminal_send_log_condition()')
    expect(condition).toContain('Column::Status.is_in(["0", "1"])')
    expect(condition).toContain('Column::SendTime.is_not_null()')
    const retention = fnBody(repoSrc, 'pub async fn delete_older_than', '\n    }')
    expect(retention).toContain('Column::CreateTime.lt(cutoff)')
    expect(retention).toContain('terminal_send_log_condition()')
    expect(retention).not.toContain('Column::SendTime.lt(cutoff)')
    const clean = fnBody(repoSrc, 'pub async fn clean(', '\n    }')
    expect(clean).toContain('terminal_send_log_condition()')
    expect(clean).not.toContain('execute_unprepared')
  })

  it('文案双语：导出按钮存在且不同；清空提示明确保留待重试记录', () => {
    for (const [locale, name] of [
      [zhCN, 'zh-CN'],
      [enUS, 'en-US']
    ] as const) {
      const exp = localeLeaf(locale, 'msg.log.btn.export')
      expect(typeof exp, `${name} 缺 btn.export`).toBe('string')
      const tip = localeLeaf(locale, 'msg.log.tip.confirmClean')
      expect(typeof tip, `${name} 缺 confirmClean`).toBe('string')
      expect(
        (tip as string).toLowerCase().includes(name === 'zh-CN' ? '待重试' : 'pending'),
        `${name} 清空提示必须说明待重试记录保留`
      ).toBe(true)
    }
    expect(localeLeaf(zhCN, 'msg.log.btn.export')).not.toBe(localeLeaf(enUS, 'msg.log.btn.export'))
  })
})
