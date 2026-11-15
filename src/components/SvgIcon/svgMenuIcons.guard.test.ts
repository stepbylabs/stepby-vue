/**
 * 静态守卫：后端菜单种子里的**页面图标**必须在精灵图里真实存在（b177 / N-175-B 收口）。
 *
 * ## 立的案
 *
 * 菜单图标有两个来源，守卫面此前只覆盖了前一半：
 * 1. 前端模板里的静态名 —— `elementIcons.guard.test.ts` 已对账（Element Plus 图标）；
 * 2. **后端种子/迁移写进 `sys_menu.icon` 的精灵图名** —— 没有任何判据。
 *
 * b177 用真实库与种子双向取证：种子里有 14 个页面菜单的图标名在 `src/assets/icons/svg/`
 * 下不存在（`ai` / `alert` / `audit` / `connection` / `history` / `info` / `ip` / `key` /
 * `mail` / `rule` / `send` / `task` / `video` / `warning`），运行时的表现是**侧边栏留一块空白**
 * —— 控制台、a11y、请求面全都看不见（与 b175 的 `<arrow-left />` 空白图标同形）。
 *
 * ## 判据
 *
 * - 扫描 `stepby-axum/migration/src/migrations/*.rs` 与 `src/initialize/*.rs` 里的菜单行
 *   （15 列形状：menu_id, menu_name, parent_id, order_num, path, component, query,
 *   route_name, is_frame, is_cache, menu_type, visible, status, perms, icon）；
 * - 取 `menu_type ∈ {C, M}`（页面/目录会渲染图标；`F` 是按钮，不渲染）且 icon 非空非 `#` 的行，
 *   逐个与精灵图文件名对账；
 * - 采集面下限 + must-hit（`dashboard` / `user` / `system` 必须被扫到）保证判据真的跑起来了。
 *
 * 失败时的处置是**补图标**（或改数据），不是登记豁免：图标缺失是用户可见缺陷。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const SPRITE_DIR = resolve(VUE_ROOT, 'src', 'assets', 'icons', 'svg')
const AXUM_ROOT = resolve(VUE_ROOT, '..', 'stepby-axum')
const SEED_DIRS = [resolve(AXUM_ROOT, 'migration', 'src', 'migrations'), resolve(AXUM_ROOT, 'src', 'initialize')]

/** 精灵图里真实存在的图标名（文件名即 `<use xlink:href="#icon-<name>">` 的 name） */
export function spriteNames(dir: string = SPRITE_DIR): Set<string> {
  return new Set(
    readdirSync(dir)
      .filter((f) => f.endsWith('.svg'))
      .map((f) => f.slice(0, -4))
  )
}

/**
 * 菜单行（15 列形状）→ 页面图标名。
 *
 * 只认 `C`（页面）/`M`（目录）：`F` 是按钮，`el-button` 不消费 `icon` 列；
 * `#` 是历史占位值（按钮行常见），不是图标名。
 */
const MENU_ROW_RE =
  /\((\d+),\s*'([^']*)',\s*(\d+),\s*(\d+),\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([CMF])',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)'/g

export interface MenuIconSite {
  file: string
  menuId: number
  menuName: string
  menuType: string
  icon: string
}

export function scanMenuIcons(src: string, file = '<synthetic>'): MenuIconSite[] {
  const out: MenuIconSite[] = []
  for (const m of src.matchAll(MENU_ROW_RE)) {
    const menuType = m[11]
    const icon = m[15]
    if (menuType !== 'C' && menuType !== 'M') continue
    if (!icon || icon === '#') continue
    out.push({ file, menuId: Number(m[1]), menuName: m[2], menuType, icon })
  }
  return out
}

function seedFiles(): string[] {
  const files: string[] = []
  for (const dir of SEED_DIRS) {
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.rs')) files.push(resolve(dir, name))
    }
  }
  return files
}

describe('后端菜单种子的页面图标必须在精灵图里存在', () => {
  const sprites = spriteNames()
  const sites = seedFiles().flatMap((f) => scanMenuIcons(readFileSync(f, 'utf8'), f))

  it('采集面自证：扫到足够多的种子文件与页面菜单行', () => {
    expect(seedFiles().length).toBeGreaterThanOrEqual(15)
    expect(new Set(sites.map((s) => s.icon)).size).toBeGreaterThanOrEqual(25)
    // must-hit：这些是真实页面菜单，缺席说明扫描逻辑坏了（而不是"种子恰好没有图标"）
    for (const icon of ['dashboard', 'user', 'peoples']) {
      expect(
        sites.some((s) => s.icon === icon),
        `采集面缺少 ${icon}（扫描未覆盖真实菜单行）`
      ).toBe(true)
    }
  })

  it('真实树：所有页面菜单图标都在精灵图里（缺失 = 侧边栏空白图标）', () => {
    const missing = sites
      .filter((s) => !sprites.has(s.icon))
      .map((s) => `${s.file.split(/[\\/]/).pop()}#${s.menuId}(${s.menuName})=${s.icon}`)
    expect(missing, `未登记的菜单图标：${missing.join(', ')}`).toEqual([])
  })

  it('b177 修掉的那批图标必须仍在（回归锁，逐名点名）', () => {
    const fixed = [
      'ai',
      'alert',
      'audit',
      'connection',
      'history',
      'info',
      'ip',
      'key',
      'mail',
      'rule',
      'send',
      'task',
      'video',
      'warning'
    ]
    const absent = fixed.filter((name) => !sprites.has(name))
    expect(absent, `b177 补齐的菜单图标被删：${absent.join(', ')}`).toEqual([])
  })

  it('扫描器合成双向：页面行命中、按钮行与占位符忽略、未知图标被点名', () => {
    const src = `
      (4100, '页面甲', 1, 1, 'a', 'a/index', '', '', '1', '0', 'C', '0', '0', 'x:list', 'dashboard', 'admin', {now}, '', '0'), \\
      (4101, '按钮乙', 4100, 1, '', '', '', '', '1', '0', 'F', '0', '0', 'x:add', 'no-such-icon', 'admin', {now}, '', '0'), \\
      (4102, '目录丙', 0, 1, 'c', '', '', '', '1', '0', 'M', '0', '0', '', '#', 'admin', {now}, '', '0'), \\
      (4103, '页面丁', 1, 2, 'd', 'd/index', '', '', '1', '0', 'C', '0', '0', 'y:list', 'definitely-missing', 'admin', {now}, '', '0')
    `
    const scan = scanMenuIcons(src)
    expect(scan.map((s) => s.icon)).toEqual(['dashboard', 'definitely-missing'])
    const missing = scan.filter((s) => !sprites.has(s.icon)).map((s) => s.icon)
    expect(missing).toEqual(['definitely-missing'])
  })
})
