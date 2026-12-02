import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * b445：`status` 的**色档**也必须与字典同尺（b440/b444 只守住了文案）。
 *
 * ## 立的案
 *
 * b440 修的是"文案从字典来"（`selectDictLabel`），b444 修 `webHook/log` 时补了
 * "色档从字典来"（`elTagType`），但**两条判据都只盯单个文件**：
 *
 * - b440 的全站扫描锁要求 `=== '0' ? t(` —— 只匹配**文案**，颜色分支不匹配；
 * - b444 的 tag 判据把 `REL` 写死成一个路径，新增页面永远不进采集面。
 *
 * 于是同一 `status` 字段在站内仍是两套判据：文案跟随字典改名/加档，颜色写死二元。
 * 实测 6 处漏网（`MyLoginPanel` / `report/dataset` / `dataRule` / `dict/detail` /
 * `user/view` / `tenant/nav`）+ 1 处数字比较（`RecentOperLogWidget`）。
 *
 * 后果：管理员把某档在字典里标成 `warning`、或新增第三档（如「冻结」）后，
 * `<dict-tag>` 的页面（dept / dict/data / operlog …）会跟着变，而这 6 页不变
 * ——**同一状态在不同页面两种颜色**，且未知值一律落到 else 分支那一档。
 *
 * ## 为什么这次用全站扫描
 *
 * b440 的 `FORMER_OFFENDERS` 是"逐个点名"，新增页面不会进名单。本组反过来：
 * 扫全站 `.vue`，除显式豁免的动作语义页外，任何 `:type` 上的 status 二元色档都是红的。
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(HERE, '..')

/** 剥掉 HTML 注释、块注释与行注释（保留正文）。判据扫注释会自吞（b438/b444 踩过两次）。 */
function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

/**
 * 动作语义页白名单——与 `statusDictSameRuler.guard.test.ts` 的 `ACTION_TEXT_FILES`
 * **同源同因**：这些页的 status 是 `el-switch`（开关动作）或确认框文案（"将设为启用"），
 * 描述的是**动作本身**而不是字段取值，字典改名不应影响它们。
 *
 * ⚠ 进名单即免检。收录时必须核对该页真有启停动作（下方反向控制组会验）。
 */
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
])

/** 递归收集 src/ 下全部 .vue（跳过测试与 node_modules）。 */
function collectVueFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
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

function relOf(fp: string): string {
  return fp
    .slice(SRC.length + 1)
    .split('\\')
    .join('/')
}

describe('b445 全站 status 色档必须与字典同尺', () => {
  it('不得再出现手写的 status 色档二元分支', () => {
    const offenders: string[] = []
    for (const fp of collectVueFiles(SRC)) {
      const rel = relOf(fp)
      if (ACTION_TEXT_FILES.has(rel)) continue
      const code = stripComments(readFileSync(fp, 'utf-8'))
      // 三种形态都算（b445 立案时全站实测都存在）：
      //   :type="scope.row.status === '0' ? 'success' : 'danger'"   ← 字符串比较
      //   :type="row.status === 0 ? 'success' : 'danger'"           ← 数字比较（b440 锁的盲区）
      //   :type="row.status === '1' ? 'danger' : 'success'"         ← 反着写
      if (/[:@]type="[^"]*status\s*===\s*['"]?[0-9]['"]?\s*\?/.test(code)) {
        offenders.push(rel)
      }
    }
    expect(
      offenders,
      '这些页面在 el-tag 的 :type 上手写了 status 二元色档 —— 应改用 ' +
        'selectDictTagType(<字典>, value)（文案与色档同源；未知值/新增档位才不会落到 else 分支）。' +
        '若确属动作语义页，登记进 ACTION_TEXT_FILES 并写明理由'
    ).toEqual([])
  })

  it('已改用字典色档的页面必须真的加载了字典', () => {
    // 反向风险：改用 selectDictTagType 但忘了 useDict 时字典是 [] ⇒ 一律返回 undefined
    // ⇒ 界面上"所有标签都变灰"而不是"颜色错"，更难被发现。
    const RENDERERS = [
      'views/report/dataset/index.vue',
      'views/system/dataRule/index.vue',
      'views/system/dict/detail.vue',
      'views/system/user/view.vue',
      'views/system/tenant/nav/index.vue',
      'views/system/webHook/log/index.vue',
      'views/monitor/logininfor/MyLoginPanel.vue',
      'views/dashboard/widgets/RecentOperLogWidget.vue'
    ]
    const missing: string[] = []
    for (const rel of RENDERERS) {
      const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
      if (!code.includes('selectDictTagType(')) {
        missing.push(`${rel}（未用 selectDictTagType）`)
      } else if (!/useDict\(/.test(code)) {
        missing.push(`${rel}（未 useDict）`)
      }
    }
    expect(missing, '这些页面渲染字典色档但没接字典：色档会全部退化成 EP 缺省样式').toEqual([])
  })

  it('采集面自检：扫描必须真的覆盖到全站 .vue', () => {
    // 防"目录写错 ⇒ 扫到 0 个文件 ⇒ 空数组恒等于 [] ⇒ 判据恒绿"。
    const files = collectVueFiles(SRC)
    expect(files.length, '采集面异常：扫到的 .vue 数量过少，判据等于没跑').toBeGreaterThan(60)
    // 且必须包含本组点名过的页面（证明路径拼接正确）
    const rels = new Set(files.map(relOf))
    for (const rel of ['views/system/role/index.vue', 'views/system/dict/detail.vue']) {
      expect(rels.has(rel), `采集面漏了 ${rel}，relOf/目录基准可能错了`).toBe(true)
    }
  })

  it('反向控制组：白名单每项必须真有动作语义，不得误收录', () => {
    // 与 b444 同一条防线：进名单即免检，误收录会让该页的手写色档永远查不到
    // （b444 就是 `webHook/log` 被误收成"动作语义"而躲过 b440 一整年）。
    const offenders: string[] = []
    for (const rel of ACTION_TEXT_FILES) {
      const code = stripComments(readFileSync(resolve(SRC, rel), 'utf-8'))
      if (!/StatusChange|changeStatus|<el-switch/.test(code)) offenders.push(rel)
    }
    expect(
      offenders,
      '这些文件登记为「动作语义」但页面里既没有启停动作也没有 el-switch —— ' +
        '请核对后移出白名单（进名单即免检，误收录会让该页的手写色档永远查不到）'
    ).toEqual([])
  })

  it('反向控制组：el-switch 的 status 列不得被"统一"成字典色档', () => {
    // 全站扫描发现豁免项时最省事的"修法"是把开关也改成 el-tag + 字典色档，
    // 那会把可操作的开关降级成只读标签，并让 switch 的配色脱离 EP 语义。
    const code = stripComments(readFileSync(resolve(SRC, 'views/system/role/index.vue'), 'utf-8'))
    expect(code, 'role 页的 status 列应是 el-switch（可操作），不得被改成 el-tag + 字典色档').toContain('<el-switch')
    expect(code, 'role 页的 status 列不得被改成 el-tag').not.toMatch(/prop="status"[\s\S]{0,400}?<el-tag/)
  })
})

describe('b445 selectDictTagType 与 DictTag 同一份档位表', () => {
  it('DictTag 必须复用 EL_TAG_TYPES，不得自己再写一份档位', () => {
    const code = readFileSync(resolve(SRC, 'components/DictTag/index.vue'), 'utf-8')
    expect(code, 'DictTag 未从 utils/stepby 取 EL_TAG_TYPES —— 两份档位表迟早漂移').toContain('EL_TAG_TYPES')
    expect(code, 'DictTag 仍在自己写类型联合（与 stepby.ts 的 ElTagType 重复定义）').not.toMatch(/^type ElTagType\s*=/m)
  })

  it('档位表内容与 EP el-tag 的五个具名档位一致', () => {
    const code = readFileSync(resolve(SRC, '../src/utils/stepby.ts'), 'utf-8')
    // 反查：EP 的 el-tag type 只有这五档，多写一个会渲染成无样式的类
    for (const t of ['primary', 'success', 'info', 'warning', 'danger']) {
      expect(code, `EL_TAG_TYPES 缺 ${t}`).toMatch(new RegExp(`'${t}'`))
    }
  })
})
