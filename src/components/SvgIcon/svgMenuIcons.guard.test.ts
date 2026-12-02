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

/**
 * b178 / N-177-B：菜单图标的第二类写入来源——`UPDATE sys_menu SET icon`。
 *
 * `MENU_ROW_RE` 只认 15 列 INSERT 元组，扫不到迁移与 initialize 里约 25 处 `UPDATE ...
 * SET icon = 'X'`。这些 icon 值同样会渲染在侧边栏：写错名字的后果与 INSERT 一模一样
 * （空白图标），但守卫对它们完全失明。此处把 UPDATE 图标纳入同一份对账面：
 *
 * 1. **字面量**：`UPDATE sys_menu SET icon = 'message' WHERE ...` —— 直接取单引号里的名字；
 * 2. **参数化**：`format!("UPDATE sys_menu SET icon = '{}' ...", icon, menu_id)` ——
 *    图标名来自 `ICON_UPDATES` / `rollback_icons` 这类 `(menu_id, "icon")` 元组数组，
 *    从数组定义里取第二列。参数模板 `'{}'` 本身不是图标名，必须跳过。
 */
const UPDATE_ICON_LITERAL_RE = /\bUPDATE\s+sys_menu\s+SET\s+icon\s*=\s*'([^']+)'/gi
// 形如 (107, "message")：元组第二列是图标名；只收集声明为图标的数组块内的元组。
const ICON_TUPLE_RE = /\(\s*\d+\s*,\s*"([^"]+)"\s*\)/g
const ICON_ARRAY_DECL_RE = /(?:ICON_UPDATES|rollback_icons)\s*:\s*[^=]*=|\b(?:ICON_UPDATES|rollback_icons)\s*=/g

export interface MenuIconUpdateSite {
  file: string
  icon: string
  source: 'literal' | 'array'
}

/**
 * 判断匹配到的是否为 `format!` 的**插值占位符**而不是真实图标名（b448）。
 *
 * ## 为什么必须显式识别
 *
 * `format!("UPDATE sys_menu SET icon = '{good}' WHERE icon = '{bad}'", …)` 这类
 * 参数化修正语句，正则 `SET icon = '([^']+)'` 会把 `{good}` 当成图标名捕获。
 * 于是"修正数据"的代码被自己的守卫判成"写入了非法图标名"——判据把**解药当病灶**。
 *
 * 旧实现的 `m[1] === '{}'` 只挡住空占位符（`{}`），`{good}` / `{name}` 全部漏过。
 * 这里改为识别任意 `{identifier}` / `{0}` / `{:.2}` 形态的 Rust 格式化占位符。
 */
function isFormatPlaceholder(token: string): boolean {
  return /^\{[\w.:[\]()]*\}$/.test(token.trim())
}

export function scanMenuIconUpdates(src: string, file = '<synthetic>'): MenuIconUpdateSite[] {
  const out: MenuIconUpdateSite[] = []
  // ① 字面量 UPDATE
  for (const m of src.matchAll(UPDATE_ICON_LITERAL_RE)) {
    if (!m[1] || m[1] === '#' || isFormatPlaceholder(m[1])) continue
    out.push({ file, icon: m[1], source: 'literal' })
  }
  // ② 参数化数组：先定位声明，再截取到数组闭合 `]`，在其中取元组第二列
  for (const decl of src.matchAll(ICON_ARRAY_DECL_RE)) {
    const tail = src.slice(decl.index! + decl[0].length)
    const open = tail.indexOf('[')
    if (open < 0) continue
    const block = tail.slice(open + 1, tail.indexOf(']', open) < 0 ? undefined : tail.indexOf(']', open))
    for (const m of block.matchAll(ICON_TUPLE_RE)) {
      if (!m[1] || m[1] === '#' || isFormatPlaceholder(m[1])) continue
      out.push({ file, icon: m[1], source: 'array' })
    }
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

/**
 * b180 / N-177-B 余项：后端启动期对账用的精灵图名快照（menu.rs 的 SPRITE_ICON_NAMES）。
 * 静态种子守卫只能覆盖写进源码的名字，手工建菜单/直改库的未知名靠运行时回退兜住；
 * 后端启动期 DISTINCT 对账用这份硬编码快照。此函数把快照从 Rust 源码解析出来，
 * 与 svg 目录**双向**对账——快照漂移（新增/删除 sprite 忘了同步后端）即刻判红。
 */
export function spriteIconSnapshot(): Set<string> {
  const src = readFileSync(resolve(AXUM_ROOT, 'src', 'initialize', 'menu.rs'), 'utf8')
  const m = /SPRITE_ICON_NAMES:\s*&\[&str\]\s*=\s*&\[([\s\S]*?)\]/.exec(src)
  if (!m) throw new Error('menu.rs 里找不到 SPRITE_ICON_NAMES 常量——后端启动期对账快照丢失')
  const names = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
  return new Set(names)
}

describe('后端菜单种子的页面图标必须在精灵图里存在', () => {
  const sprites = spriteNames()
  const seedTexts = seedFiles().map((f) => ({ f, src: readFileSync(f, 'utf8') }))
  const sites = seedTexts.flatMap(({ f, src }) => scanMenuIcons(src, f))
  const updateSites = seedTexts.flatMap(({ f, src }) => scanMenuIconUpdates(src, f))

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

  // ---- b178 / N-177-B：UPDATE 图标写入面 ----

  it('UPDATE 采集面自证：字面量与参数化数组两路都扫到（含 must-hit）', () => {
    expect(updateSites.length).toBeGreaterThanOrEqual(20)
    expect(updateSites.some((s) => s.source === 'literal')).toBe(true)
    expect(updateSites.some((s) => s.source === 'array')).toBe(true)
    // 这两枚只出现在 UPDATE 语句/数组里，不在 INSERT 元组——缺席说明 UPDATE 扫描坏了
    for (const icon of ['message', 'peoples', 'backup']) {
      expect(
        updateSites.some((s) => s.icon === icon),
        `UPDATE 采集面缺少 ${icon}（UPDATE 扫描未覆盖真实来源）`
      ).toBe(true)
    }
  })

  it('真实树：所有 UPDATE sys_menu 写入的图标都在精灵图里', () => {
    const missing = updateSites
      .filter((s) => !sprites.has(s.icon))
      .map((s) => `${s.file.split(/[\\/]/).pop()}[${s.source}]=${s.icon}`)
    expect(missing, `未在精灵图里的 UPDATE 图标：${missing.join(', ')}`).toEqual([])
  })

  it('UPDATE 扫描器合成双向：字面量 / 参数化各命中，参数模板与占位符忽略，未知图标点名', () => {
    const src = `
      conn.execute_unprepared("UPDATE sys_menu SET icon = 'bell' WHERE menu_id = 1");
      conn.execute_unprepared("UPDATE sys_menu SET icon = '{}' WHERE menu_id = {}", icon, id);
      const ICON_UPDATES: &[(i64, &str)] = &[
        (2, "peoples"),
        (3, "definitely-missing-update"),
      ];
      let rollback_icons = [(4, "dashboard"), (5, "#")];
    `
    const scan = scanMenuIconUpdates(src)
    expect(scan.map((s) => s.icon)).toEqual(['bell', 'peoples', 'definitely-missing-update', 'dashboard'])
    expect(scan.map((s) => s.source)).toEqual(['literal', 'array', 'array', 'array'])
    const missing = scan.filter((s) => !sprites.has(s.icon)).map((s) => s.icon)
    expect(missing).toEqual(['definitely-missing-update'])
  })

  /**
   * b448：`format!` 命名占位符不得被当成图标名。
   *
   * 立的案：新增的拼写修正迁移写成
   * `format!("UPDATE sys_menu SET icon = '{good}' WHERE icon = '{bad}'", …)`，
   * 旧扫描器只挡 `'{}'`，于是 `{good}` 被收集成"图标名"并在"真实树"用例里报红
   * ——**判据把解药当病灶**。这里锁定该形态必须被忽略，同时不放过真实错名。
   */
  it('UPDATE 扫描器忽略 format 命名占位符（{good} / {name} / {0}）', () => {
    const src = `
      conn.execute_unprepared(&format!("UPDATE sys_menu SET icon = '{good}' WHERE icon = '{bad}'"))?;
      conn.execute_unprepared("UPDATE sys_menu SET icon = '{name}' WHERE menu_id = 1");
      conn.execute_unprepared("UPDATE sys_menu SET icon = '{0}' WHERE menu_id = 1");
      conn.execute_unprepared("UPDATE sys_menu SET icon = 'bell' WHERE menu_id = 1");
      conn.execute_unprepared("UPDATE sys_menu SET icon = 'histroy' WHERE menu_id = 1");
    `
    const scan = scanMenuIconUpdates(src)
    expect(
      scan.map((s) => s.icon),
      '占位符必须被忽略，真实名必须保留'
    ).toEqual(['bell', 'histroy'])
  })

  // ---- b180 / N-177-B 余项：后端启动期对账快照 ↔ svg 目录双向对账 ----

  it('后端精灵图快照与 svg 目录逐名双向相等（新增/删 sprite 忘了同步后端即红）', () => {
    const snapshot = spriteIconSnapshot()
    expect(snapshot.size, '后端快照图标数（采集面下限）').toBeGreaterThanOrEqual(100)
    // must-hit：回退图标自身与真实页面图标必须在快照里
    for (const icon of ['component', 'dashboard', 'peoples']) {
      expect(snapshot.has(icon), `后端快照缺少 must-hit ${icon}`).toBe(true)
    }
    // 双向集合差：svg 有而快照没有（后端会对合法图标误告警）/ 快照有而 svg 没有（后端漏检）
    const missingInBackend = [...sprites].filter((s) => !snapshot.has(s)).sort()
    const missingInSprites = [...snapshot].filter((s) => !sprites.has(s)).sort()
    expect(
      missingInBackend,
      `svg 目录有但后端快照缺失（启动期会对这些合法图标误告警）：${missingInBackend.join(', ')}`
    ).toEqual([])
    expect(
      missingInSprites,
      `后端快照有但 svg 目录缺失（快照漂移，前端渲染会空白）：${missingInSprites.join(', ')}`
    ).toEqual([])
  })
})
