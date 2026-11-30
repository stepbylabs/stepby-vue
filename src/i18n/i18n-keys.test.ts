import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import { muteComments } from '@/utils/e2eSuiteScanKit'

// i18n 静态回归守卫：扫描全部 .vue/.ts 源码里的 t('a.b.c') / $t('a.b') 字面量键，
// 断言每个键在 zh-CN 与 en-US 语言包中都存在（词条缺失时 vue-i18n 会回退渲染裸键，
// 属"看得见的坏"但 HTTP/console/toast 运行时信号抓不到）。与运行时采集器互补：
// 采集器只看单次渲染可见的泄漏，本测试静态覆盖到未渲染的分支/交互态键。
const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..')

function flattenKeys(obj: unknown, prefix = '', out = new Set<string>()): Set<string> {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const k of Object.keys(obj as Record<string, unknown>)) {
      flattenKeys((obj as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k, out)
    }
  } else {
    out.add(prefix)
  }
  return out
}

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__snapshots__') continue
      yield* walk(fp)
    } else if (/\.(vue|ts)$/.test(e.name) && !/\.d\.ts$/.test(e.name) && !/\.(test|spec)\.ts$/.test(e.name)) {
      yield fp
    }
  }
}

// b275 AK-1：匹配"以字符串字面量为第一参数"的 i18n 调用。
// 旧正则 `[\w]*(?:\.[\w]+)+` 强制至少一个点 ⇒ 单词键 `t('submit')` / `$t('foo')`
// / `tc('a.b')` / `$te(...)` 全部逃逸——新增这类键而漏定义时守卫不报，渲染裸键。
// 改为 `(?:\.[\w]+)*`（点分段可为 0）+ 覆盖 t/tc/te 与 $ 前缀；仍排除 ${} 动态拼接。
const KEY_RE = /\b\$?t(?:c|e)?\(\s*['"]([a-zA-Z][\w]*(?:\.[\w]+)*)['"]/g

describe('i18n 键完整性静态守卫', () => {
  const zhKeys = flattenKeys(zhCN)
  const enKeys = flattenKeys(enUS)

  it('源码中引用的所有 t() 字面量键在 zh-CN / en-US 均已定义', () => {
    const missingZh: string[] = []
    const missingEn: string[] = []
    for (const fp of walk(SRC)) {
      const txt = fs.readFileSync(fp, 'utf8')
      const rel = path.relative(SRC, fp).replace(/\\/g, '/')
      // b275 AK-1：在"剔注释、保字符串"的等长掩码上跑——注释里的示例 `t('k')`
      // （emailRecipients.ts:69 的反例文档）不是源码调用，旧判据靠"必须含点"才侥幸排除，
      // 放宽后必须改用真正的注释掩码，不能靠键形状猜。
      const code = muteComments(txt)
      let m: RegExpExecArray | null
      KEY_RE.lastIndex = 0
      while ((m = KEY_RE.exec(code))) {
        const key = m[1]
        // 跳过"故意测试缺失键"的自检用例引用（其值本身就是被断言不存在的键）。
        if (!zhKeys.has(key)) missingZh.push(`${key}  <-  ${rel}`)
        if (!enKeys.has(key)) missingEn.push(`${key}  <-  ${rel}`)
      }
    }
    const report =
      `缺失 zh-CN(${missingZh.length}):\n${missingZh.join('\n')}\n` +
      `缺失 en-US(${missingEn.length}):\n${missingEn.join('\n')}`
    expect(missingZh.length + missingEn.length, report).toBe(0)
  })

  it('zh-CN 与 en-US 叶子键集合完全一致（防语言包漂移）', () => {
    // 采集器只在 zh-CN 下跑，若某键仅存在于 zh-CN，则切到 en-US 会渲染裸键——静态双向断言堵住这类漂移。
    const onlyZh = [...zhKeys].filter((k) => !enKeys.has(k)).sort()
    const onlyEn = [...enKeys].filter((k) => !zhKeys.has(k)).sort()
    const report = `仅 zh-CN(${onlyZh.length}): ${onlyZh.join(', ')}\n仅 en-US(${onlyEn.length}): ${onlyEn.join(', ')}`
    expect(onlyZh.length + onlyEn.length, report).toBe(0)
  })

  // b275 AK-1：可证伪夹具——旧正则（强制点分、只认 t/tc）对这些键全部返回空 ⇒
  // "守卫绿"是假绿。这里直接断言 KEY_RE 的采集结果，任一形态退化都会红。
  it('KEY_RE 采集面：单词键 / $t / tc / $te 必须命中，${} 动态键不命中', () => {
    const sample = [
      "t('submit')",
      '$t("cancel")',
      "tc('a.b')",
      '$te("foo.bar")',
      "t('nested.deep.key')",
      't(`dynamic.${suffix}`)',
      't(getKey())'
    ].join('\n')
    const found: string[] = []
    KEY_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = KEY_RE.exec(sample))) found.push(m[1])
    expect(found.sort()).toEqual(['a.b', 'cancel', 'foo.bar', 'nested.deep.key', 'submit'].sort())
  })

  // b347：位置插值禁新增——文案占位必须是命名参数（{name}/{count}…），禁止 {0}/{1}。
  // 立案：位置占位与数组实参（t('k', [x])）是"活着的违规面"——当前能渲染，但任何一处
  // 被改成命名传参（维护者不知道文案是 {0}）就整键静默渲染裸 {0}；且双语言要同步漂移
  // 28+ 行。b347 已把 tenant/scimGroup 命名空间 12 调用点 + 双语言文案全部迁命名参数，
  // 此锁防回潮（vue-i18n legacy:false 下两种风格并存无任何编译/运行时告警）。
  it('语言包文案禁止位置占位 {0}/{1}（必须命名参数）', () => {
    const positional = /\{\d+\}/
    const offenders: string[] = []
    const scan = (obj: unknown, prefix: string) => {
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
          scan(v, prefix ? `${prefix}.${k}` : k)
        }
      } else if (typeof obj === 'string' && positional.test(obj)) {
        offenders.push(`${prefix}: ${obj}`)
      }
    }
    scan(zhCN, 'zh-CN')
    scan(enUS, 'en-US')
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  // b423：**双语命名占位符必须对等**（补齐后端已有的同一条判据）。
  //
  // 立案：后端 `common/i18n.rs` 的 `placeholder_problems` 早已把
  // "④ 双语占位符集合不等 ⇒ 中文正常、英文带字面量（或反之），只在切换语言时暴露"
  // 列为硬判据；前端这边只有"键集对等"与"禁位置占位"，**没有**占位符对等。
  // 缺口是真实的：`t('k', { count })` 只要有一侧文案写成 `{total}`（或干脆忘了写），
  // 另一侧就会渲染出少一个数字的句子——键在、值也在、vue-i18n 不报警、只有切换到
  // 那个语言的人看得见。这正是"同一判据只在半边落地"的同类漏网。
  //
  // 口径两条：
  // - **字面量消息豁免**：`{'...'}` 是 vue-i18n 的 linked-message 字面量，里面的
  //   `{{name}}` 是**给人看的占位示例**（如"支持 {{variable}} 占位，点击插入"），
  //   不参与插值。不豁免就会把它判成"英文多一个占位符"（本轮真机手工核对的那一条）。
  // - **采集面下限**：两侧都有值的键必须 >= 1000，否则语言包 import 塌成 {} 时
  //   "零处不一致"会读成通过（本仓扫描器同一条纪律）。
  it('双语命名占位符集合必须对等（字面量消息豁免）', () => {
    const flat = (obj: unknown, prefix = '', out = new Map<string, string>()) => {
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const k of Object.keys(obj as Record<string, unknown>)) {
          flat((obj as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k, out)
        }
      } else if (typeof obj === 'string') {
        out.set(prefix, obj)
      }
      return out
    }
    // 去掉 `{'...'}` 字面量段后再抽占位符（`''` 是字面量里的转义单引号）
    const placeholders = (text: string): string[] => {
      const stripped = text.replace(/\{'(?:[^']|'')*'\}/g, '')
      return [...stripped.matchAll(/\{([a-zA-Z_$][\w$]*)\}/g)].map((m) => m[1]).sort()
    }

    const zh = flat(zhCN)
    const en = flat(enUS)
    const offenders: string[] = []
    let compared = 0
    for (const [key, zhText] of zh) {
      const enText = en.get(key)
      if (enText === undefined) continue
      compared += 1
      const a = placeholders(zhText).join(',')
      const b = placeholders(enText).join(',')
      if (a !== b) offenders.push(`${key}  zh:[${a}]  en:[${b}]`)
    }
    expect(compared, '采集面异常：双语共有键数过少（语言包未加载？）').toBeGreaterThanOrEqual(1000)
    expect(offenders, offenders.join('\n')).toEqual([])
  })
})
