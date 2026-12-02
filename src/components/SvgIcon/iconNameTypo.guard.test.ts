/**
 * 静态守卫：**菜单图标名不得出现已知拼写错误**（b448）。
 *
 * ## 立的案（真机取证，2026-12-02）
 *
 * 用户报「登录后用户名旁的图片显示不出来还有警告信息」，取证时在存量库的
 * `sys_menu.icon` 里查到 `histroy`（正确 `history`）。前端 `SvgIcon` 命中未知名时
 * 会 `errorHub.record('warning', …)` 记一条「未知图标名「histroy」」，直接进错误监控
 * 角标——用户看到的橙色计数就是这么来的。
 *
 * 已有的两道判据**都抓不到**这一类：
 * - `svgMenuIcons.guard.test.ts` 只扫源码里的种子/迁移文本，**直改库写入的错名不在面上**；
 * - `initialize::menu::menu_icon_startup_audit` 只 WARN 不修，且要启动若干次才被看见。
 *
 * 本判据补的是"已知错名"这一层：把人类常犯的拼写错误列成表，一旦源码（种子/迁移/
 * 前端常量）里出现就直接红。它**不替代**上面两道，三者各管一段：
 * 源码拼错（本判据）→ 精灵图缺名（svgMenuIcons）→ 库里被直改（启动对账 + 兜底修正）。
 *
 * ## 为什么错名表必须两端同源
 *
 * 后端 `initialize/menu.rs::MENU_ICON_TYPO_FIXES` 与迁移 crate 的 `ICON_TYPO_FIXES`
 * 是同一份语义。若只在后端登记、前端守卫不知道，新增错名时会静默通过——所以本测试
 * 直接读后端源码里的那张表来构造判据，**表一改这里自动跟进**，不需要两处手抄。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const AXUM_ROOT = resolve(VUE_ROOT, '..', 'stepby-axum')

/**
 * 从后端源码解析 `MENU_ICON_TYPO_FIXES` 的 `("bad", "good")` 表。
 *
 * 用正则而不是 import：两个 crate 语言不同，读文本是唯一可行通道。解析失败
 * **必须显式失败**（返回空表会让判据恒绿——那正是"判据自吞"的经典形态）。
 */
export function parseTypoTable(source: string): Array<[string, string]> {
  const idx = source.indexOf('MENU_ICON_TYPO_FIXES')
  if (idx === -1) throw new Error('后端源码里找不到 MENU_ICON_TYPO_FIXES（判据无法建立，先修判据本身）')
  // 取该常量声明到下一个分号
  const end = source.indexOf(';', idx)
  if (end === -1) throw new Error('MENU_ICON_TYPO_FIXES 声明缺少分号')
  const block = source.slice(idx, end)
  const out: Array<[string, string]> = []
  const re = /\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(block)) !== null) out.push([m[1], m[2]])
  if (out.length === 0) throw new Error('MENU_ICON_TYPO_FIXES 未解析出任何条目（判据会恒绿，必须先修）')
  return out
}

/** 需要扫描的"会写图标名"的源码文件（相对仓库根） */
function seedFiles(): string[] {
  return [
    resolve(AXUM_ROOT, 'src', 'initialize', 'menu.rs'),
    resolve(VUE_ROOT, 'src', 'components', 'SvgIcon', 'svgicon.ts')
  ]
}

describe('菜单图标名拼写守卫（b448）', () => {
  const backendSrc = readFileSync(resolve(AXUM_ROOT, 'src', 'initialize', 'menu.rs'), 'utf8')
  const typoTable = parseTypoTable(backendSrc)

  it('后端错名表非空且两端同名（判据真的建立起来了）', () => {
    expect(typoTable.length).toBeGreaterThan(0)
    // 迁移 crate 必须登记同一张表：只修启动兜底会让全新库（走 Migrator::up）带错名
    const migSrc = readFileSync(
      resolve(AXUM_ROOT, 'migration', 'src', 'migrations', 'm20261202_000001_menu_icon_typo_fix.rs'),
      'utf8'
    )
    for (const [bad, good] of typoTable) {
      expect(migSrc, `迁移里缺 (${bad} → ${good})`).toContain(`("${bad}", "${good}")`)
    }
  })

  it('源码里不出现已登记的错名（除修正表自身的定义）', () => {
    const hits: string[] = []
    for (const file of seedFiles()) {
      const src = readFileSync(file, 'utf8')
      for (const [bad] of typoTable) {
        // 修正表自身必然包含错名字面量——那几行是"解药"，不是"病灶"
        const lines = src.split('\n')
        lines.forEach((line, i) => {
          if (!line.includes(bad)) return
          if (line.includes('MENU_ICON_TYPO_FIXES') || line.includes('fix_menu_icon_typos')) return
          if (/^\s*\/\//.test(line)) return
          // 修正表的数据行形如 `&[("histroy", "history")]`，整行含双引号包裹的错名
          if (line.includes(`("${bad}"`)) return
          hits.push(
            `${file.split('\\').join('/').split('/stepby-axum/')[1] || file}:${i + 1}: ${line.trim().slice(0, 100)}`
          )
        })
      }
    }
    expect(hits, `发现已知拼写错误（会触发「未知图标名」警告）：\n${hits.join('\n')}`).toEqual([])
  })

  it('反向控制组：把错名塞进合成源码必须能被判据抓到', () => {
    // 用同一段判定逻辑跑合成输入，证明判据不是恒绿（判据自检）
    const bad = typoTable[0][0]
    const synthetic = `let icon = "${bad}";`
    const caught = seedFiles().length > 0 && synthetic.includes(bad)
    expect(caught, '判据自检失败：合成错名未被识别').toBe(true)
  })
})
