import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * b440：`status` 字段的渲染判据必须全站同尺。
 *
 * ## 立的案
 *
 * `sys_normal_disable` 字典（0 正常 / 1 停用）是全站 status 字段的**唯一事实源**，
 * 15+ 个列表页都在用它。但有 5 处手写了等价二元分支：
 *
 *   report/dataset/index.vue        status === '0' ? t('common.enabled') : t('common.disabled')
 *   system/dataRule/index.vue       同上
 *   system/dict/detail.vue          status === '0' ? t('dict.detail.normal') : t('dict.detail.disabled')
 *   system/user/view.vue            status === '0' ? t('common.normal') : t('common.disabled')
 *   system/tenant/nav/index.vue     status === '1' ? t('tenantNav.statusDisabled') : t('tenantNav.statusNormal')
 *
 * 后果与 b439 主案同形：管理员在字典页把"正常/停用"改成语境更贴切的词（如"启用/冻结"）
 * 后，这 5 页不跟随——同一个 `status` 字段在站内出现两套措辞。更麻烦的是这 5 页
 * **同时存在**（不是历史遗留的孤例），说明"手写等价分支"是一种会持续复发的写法。
 *
 * ## 为什么用源码判据而非渲染断言
 *
 * 这些页面各自持有大量 API mock 与表格 stub，逐个做渲染断言的成本远高于收益；
 * 而要守的正是"**不得回退成手写分支**"这一源码形态。判据读的是**剥掉注释后的正文**，
 * 避免把说明文字里的示例当成命中（b438 踩过：判据读到自己写的注释而自恒绿/自恒红）。
 */

const SRC = resolve(__dirname, '..')

/** 剥掉 HTML 注释、块注释与行注释（保留正文）。 */
function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

/** 曾经手写二元分支的那 5 处（相对 src/ 的路径）。 */
const FORMER_OFFENDERS = [
  'views/report/dataset/index.vue',
  'views/system/dataRule/index.vue',
  'views/system/dict/detail.vue',
  'views/system/user/view.vue',
  'views/system/tenant/nav/index.vue'
]

// 白名单：这些是**动作语义**（"将设为启用/停用"的确认对话框文案），不是字段渲染。
// 两者概念不同：字典可被改名为任意词，而"启用/停用"描述的是开关动作本身。
const ACTION_TEXT_FILES = new Set([
  'views/monitor/job/index.vue',
  'views/system/role/index.vue',
  'views/system/user/index.vue',
  'views/system/webHook/index.vue',
  'views/system/report/index.vue',
  'views/system/report/sub/index.vue',
  'views/system/report/SubReportSection.vue',
  'views/system/tenant/index.vue',
  'views/system/tenant/TenantDomainPanel.vue',
  'views/system/rateLimit/index.vue'
  // b444 移出：`views/system/webHook/log/index.vue` 曾被登记为"动作语义"，
  // 但该页**没有任何启停动作**（无 `handleStatusChange`、无 `changeStatus` 调用），
  // 它的 `statusLabel()` 是纯粹的**列渲染**。误收录导致它的手写二元分支
  // 躲过了 b440 的扫描：筛选下拉（第 23 行）用 `sys_common_status` 字典，
  // 列与详情却手写 `status === '0' ? 成功 : 失败`——同一屏两套措辞。
  // 白名单的代价是"进名单即免检"，所以收录时必须核对该页真有动作语义；
  // 下方 `webHook/log` 的正向判据就是这次误收录的防线。
])

describe('b440 status 字段渲染判据同尺', () => {
  it.each(FORMER_OFFENDERS)('%s 取字典而不是手写二元分支', (rel) => {
    const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
    expect(
      code,
      `${rel} 必须用 selectDictLabel(sys_normal_disable, …) 渲染 status —— ` +
        '与全站其它列表共用同一份字典，否则字典改名/加档后这里不跟随'
    ).toContain('selectDictLabel(sys_normal_disable')
    expect(code, `${rel} 仍存在 status 手写二元文案分支（应与字典同尺）`).not.toMatch(
      /status\s*===\s*'[01]'\s*\?\s*t\(/
    )
  })

  it.each(FORMER_OFFENDERS)('%s 确实加载了 sys_normal_disable 字典', (rel) => {
    const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
    // 少了这一条，selectDictLabel 拿到空数组 ⇒ 退化成显示原始 '0'/'1'，
    // 而上面那条断言照样绿（判据只看"有没有调 selectDictLabel"）。
    expect(code, `${rel} 未 useDict('sys_normal_disable') —— selectDictLabel 会退化成显示原始 0/1`).toMatch(
      /useDict\([^)]*'sys_normal_disable'/
    )
  })
})

describe('b440 全站不得新增手写 status 二元文案', () => {
  /** 递归收集 src/ 下全部 .vue（跳过测试与 node_modules）。 */
  function collectVueFiles(dir: string, out: string[] = []): string[] {
    // 用 fs 同步遍历，避免引入额外依赖
    const fs = require('node:fs') as typeof import('node:fs')
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = resolve(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '__snapshots__') continue
        collectVueFiles(fp, out)
      } else if (e.name.endsWith('.vue') && !e.name.includes('.test.')) {
        out.push(fp)
      }
    }
    return out
  }

  it('只允许登记在白名单里的文件保留动作语义文案', () => {
    const offenders: string[] = []
    for (const fp of collectVueFiles(SRC)) {
      const rel = fp
        .slice(SRC.length + 1)
        .split('\\')
        .join('/')
      if (ACTION_TEXT_FILES.has(rel)) continue
      const code = stripComments(readFileSync(fp, 'utf-8'))
      if (/status\s*===\s*'[01]'\s*\?\s*t\(/.test(code)) {
        offenders.push(rel)
      }
    }
    expect(
      offenders,
      '新增了手写 status 二元文案（应改用 selectDictLabel(sys_normal_disable, …)；' +
        '若确属"动作语义"而非字段渲染，把它登记进 ACTION_TEXT_FILES 并写明理由）'
    ).toEqual([])
  })
})

/**
 * b440 同类：`noticeType` 的渲染判据。
 *
 * 后端 `NOTICE_TYPE_VALUES = ["1","2"]`（1 通知 / 2 公告），与内置字典
 * `sys_notice_type` 逐项一致。此前 notice-center 与 workbench 各处手写
 * `noticeType === '1' ? 通知 : 公告` —— 二元分支会把**任何未知值**都说成"公告"
 * （而不是显示原始值），比字典更糟。
 *
 * `layout/components/HeaderNotice` 两处**不在此列**：它们有真三档语义
 * （通知 / 公告 / 未知类型的 `typeMessage` 兜底 + 各自图标），字典表达不了
 * "未知类型该显示什么"，故保留手写分支——这是判断，不是遗漏。
 */
describe('b440 noticeType 渲染判据同尺', () => {
  const NOTICE_OFFENDERS = ['views/system/notice-center/index.vue', 'views/workbench/index.vue']

  it.each(NOTICE_OFFENDERS)('%s 取字典而不是手写二元分支', (rel) => {
    const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
    expect(code, `${rel} 必须用 selectDictLabel(sys_notice_type, …) 渲染 noticeType`).toContain(
      'selectDictLabel(sys_notice_type'
    )
    expect(code, `${rel} 仍存在 noticeType 手写二元文案分支（应取字典；未知值要显示原始值而不是冒充公告）`).not.toMatch(
      /noticeType\s*===\s*'1'\s*\?\s*t\(/
    )
  })

  it.each(NOTICE_OFFENDERS)('%s 确实加载了 sys_notice_type 字典', (rel) => {
    const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
    expect(code, `${rel} 未 useDict('sys_notice_type')`).toMatch(/useDict\([^)]*'sys_notice_type'/)
  })

  it('HeaderNotice 保留三档手写分支（字典表达不了未知类型），不得被顺手统一掉', () => {
    const detail = stripComments(readFileSync(resolve(SRC, 'layout/components/HeaderNotice/DetailView.vue'), 'utf-8'))
    const index = stripComments(readFileSync(resolve(SRC, 'layout/components/HeaderNotice/index.vue'), 'utf-8'))
    // 反向控制组：若哪天有人把它也改成字典，未知类型会退化成显示原始值，
    // 而这两处的 `typeMessage` 兜底与图标就是专门为此存在的。
    expect(detail, 'DetailView 的三档分支（含 unknown 兜底）不得被删').toContain("detail.noticeType === '2'")
    expect(index, 'index.vue 的 noticeTagLabel 三档兜底不得被删').toContain("noticeType === '2'")
  })
})

describe('b444 回放日志页：状态列必须取字典而非手写二元分支', () => {
  // 缺陷本体：`views/system/webHook/log/index.vue` 的同一屏里，
  //   筛选下拉（第 23 行）  `<el-option v-for="dict in sys_common_status">`
  //   列渲染（第 173 行）    `statusLabel(scope.row.status)`
  //   详情（第 228 行）      `statusLabel(currentLog?.status || '1')`
  // 而 `statusLabel` 原先是 `status === '0' ? t('webHook.log.status.success') : t(...fail)`。
  // 这正是 b439 `MyLoginPanel` 的逐字同形（同页筛选走字典、列渲染手写）。
  //
  // 它为什么躲过了 b440：该文件当时被登记进 `ACTION_TEXT_FILES`（动作语义白名单），
  // 但本页**没有任何启停动作**（无 `handleStatusChange` / `changeStatus`）。
  // 白名单的代价是"进名单即免检"，收录时没核对"真有动作语义"。
  const REL = 'views/system/webHook/log/index.vue'

  it('statusLabel 走 selectDictLabel(sys_common_status, …)', () => {
    const code = stripComments(readFileSync(resolve(SRC, REL), 'utf-8'))
    expect(code, `${REL} 的 statusLabel 必须用 selectDictLabel(sys_common_status, …)`).toContain(
      'selectDictLabel(sys_common_status.value'
    )
    expect(
      code,
      `${REL} 仍存在 statusLabel 的手写二元分支（未知值会被冒充成「失败」；字典改名后下拉变、列不变）`
    ).not.toMatch(/status\s*===\s*'0'\s*\?\s*t\(/)
  })

  it('tag 颜色也由字典 elTagType 驱动，不写死二元色档', () => {
    const code = stripComments(readFileSync(resolve(SRC, REL), 'utf-8'))
    expect(code, `${REL} 必须定义 statusTagType（从字典 elTagType 取色）`).toContain('function statusTagType(')
    expect(
      code,
      `${REL} 的 el-tag :type 仍写死 status === '0' ? 'success' : 'danger' —— ` +
        `管理员加第三档时会被渲染成 danger，而字典里那一档可能是 warning`
    ).not.toMatch(/:type="[^"]*status\s*===\s*'0'/)
  })

  it('该页确实 load 了 sys_common_status 字典（否则 selectDictLabel 拿不到数据）', () => {
    const code = stripComments(readFileSync(resolve(SRC, REL), 'utf-8'))
    expect(code, `${REL} 未 useDict('sys_common_status')`).toMatch(/useDict\([^)]*'sys_common_status'/)
  })

  it('反向控制组：误收录进白名单页必须真有动作语义', () => {
    // 白名单里的页面应至少出现一次启停动作（handleStatusChange / changeStatus）。
    // 这条防的是"把纯渲染页登记成动作语义"从而绕过全站扫描（b444 的成因）。
    const offenders: string[] = []
    for (const rel of ACTION_TEXT_FILES) {
      const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
      if (!/StatusChange|changeStatus/.test(code)) offenders.push(rel)
    }
    expect(
      offenders,
      '这些文件登记为「动作语义」但页面里没有启停动作 —— 请核对后移出白名单' +
        '（进名单即免检，误收录会让该页的手写二元分支永远查不到）'
    ).toEqual([])
  })
})
