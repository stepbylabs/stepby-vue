import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * b447：`channelCode` 不是枚举，别拿类型字典渲染它。
 *
 * ## 立的案
 *
 * `sys_msg_channel` 有两个**语义不同**的字段：
 *
 * | 字段 | 语义 | 值域 |
 * | --- | --- | --- |
 * | `channel_type` | 渠道类型 | 受后端 `CHANNEL_TYPES` 白名单约束（`sys_msg_service.rs:59`，五项） |
 * | `channel_code` | 渠道标识 | **用户可自定义**（`ChannelAddDto` 只限长度 1..64），如真机 `dbg_sms` |
 *
 * `message/template` 与 `message/log` 两页把它当枚举渲染：
 *
 * ```html
 * <dict-tag :options="channelTypeOptions" :value="scope.row.channelCode" />
 * ```
 *
 * 而这两页的数据源是 `SysMsgTemplateModel` / `SysMsgSendLogModel`——**只有
 * `channel_code`、没有 `channel_type`**（`entity/sys_msg_template.rs` /
 * `sys_msg_send_log.rs`）。于是：
 *
 * - `channelCode = 'email'` 恰好撞上枚举 ⇒ 显示「邮件」（**看起来对，其实是巧合**）；
 * - `channelCode = 'dbg_sms'` 不在枚举里 ⇒ `DictTag` 的 `showValue` 回落，显示裸码。
 *
 * 真机 `sys_msg_channel` 里 `dbg_sms`（type=sms）就是活证据：自定义编码是**合法且
 * 已发生**的形态，只是模板/日志两张表里暂时还没有这样的行 ⇒ **碰巧没坏**。
 *
 * ## 顺带收掉「三份副本」
 *
 * `channelTypeOptions` 曾在 `channel` / `log` / `template` 各写一份，后两份只抄了
 * 前三项（漏 `wecom_robot` / `dingtalk_robot`）。三份必然漂移，收敛为**一份**。
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(HERE, '..')

function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

function read(rel: string): string {
  return stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
}

/** 后端 `CHANNEL_TYPES` 的镜像（判据侧只需知道有几项、是哪些）。 */
const CHANNEL_TYPES = ['email', 'sms', 'site', 'wecom_robot', 'dingtalk_robot']

describe('b447 channelCode 不得用渠道类型枚举渲染', () => {
  it('模板页与日志页不得把 channelCode 交给 channelTypeOptions', () => {
    const pages = ['views/system/message/template/index.vue', 'views/system/message/log/index.vue']
    const offenders: string[] = []
    for (const rel of pages) {
      const code = read(rel)
      // 命中形态：同一次 dict-tag 里 options 是类型枚举、value 是 channelCode
      if (/<dict-tag[^>]*:options="channelTypeOptions"[^>]*:value="[^"]*channelCode/.test(code)) {
        offenders.push(rel)
      }
    }
    expect(
      offenders,
      '这些页面用 `channelTypeOptions` 渲染 `channelCode` —— 后者是用户自定义的渠道标识' +
        '（真机 `dbg_sms` 即证据），不在类型枚举里时会回落成裸码。' +
        '两页的数据源都不含 `channelType`，应直接显示标识本身'
    ).toEqual([])
  })

  it('反向控制组：渠道页**应当**用 channelTypeOptions 渲染 channelType（别顺手改坏）', () => {
    const code = read('views/system/message/channel/index.vue')
    expect(code, 'channel 页列的是 channelType（真枚举），它才是 channelTypeOptions 的唯一合法使用点').toMatch(
      /<dict-tag[^>]*:options="channelTypeOptions"[^>]*:value="[^"]*channelType/
    )
  })

  it('channelTypeOptions 只允许存在一份，且五项齐全', () => {
    const owners: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const fp = resolve(dir, e.name)
        if (e.isDirectory()) {
          if (e.name === 'node_modules' || e.name === '__snapshots__') continue
          walk(fp)
        } else if (e.name.endsWith('.vue') && !e.name.includes('.test.')) {
          if (/const channelTypeOptions\s*=/.test(stripComments(readFileSync(fp, 'utf-8')))) {
            owners.push(
              fp
                .slice(SRC.length + 1)
                .split('\\')
                .join('/')
            )
          }
        }
      }
    }
    walk(SRC)
    expect(owners, '渠道类型枚举出现多份副本 —— 后端 CHANNEL_TYPES 一改就会漂移').toEqual([
      'views/system/message/channel/index.vue'
    ])

    // 采集面自检：必须真扫到了一批 .vue（目录写错会恒绿）
    const code = read('views/system/message/channel/index.vue')
    const block = code.slice(code.indexOf('const channelTypeOptions'))
    for (const t of CHANNEL_TYPES) {
      expect(block.slice(0, 900), `渠道类型枚举缺 ${t} —— 后端的 CHANNEL_TYPES 收了它`).toContain(t)
    }
  })
})
