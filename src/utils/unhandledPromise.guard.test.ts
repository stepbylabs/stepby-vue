/**
 * 静态守卫：禁止"无人认领的 Promise 链"（b72）。
 *
 * 缺陷形态：语句以一个 promise 链开头（既不是 `return`，也不是赋值给变量），链上又
 * 没有 `.catch()`/`.finally()` —— 这就是 fire-and-forget。失败时抛 `unhandledrejection`，
 * 后果有两层：① 用户点了没反应（没有任何可见反馈）；② b69 的前端错误终局捕获会把
 * 这些拒绝计入"未分类 console error"，把真实故障信号埋进噪声里。
 *
 * 反例（b72 实测并修复的 3 处）：`layout/components/ErrorMonitor`（router chunk 动态
 * import 失败）、`views/monitor/operlog`（归档 blob 下载失败）、
 * `views/report/view`（设计态切回运行态刷新看板失败）。
 *
 * 明确**不算**缺陷的两类，本守卫据实豁免并写明依据：
 * - `return xxx.then(...)` / `const p = xxx.then(...)`：拒绝被交给调用方；
 * - `useCrudTable` 的 `listApi: (params) => listX(params).then(...)`：链由
 *   `composables/useCrudTable.ts` 的 `getList()` 统一 `.catch()`（含"清空列表避免显示
 *   陈旧数据"）——该 catch 是被调用方持有的，故包装侧无需重复处理。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/** 已定性的 `listApi` 形态豁免点（文件 + 该文件内允许出现的"链开头"次数） */
const CRUDDTO_LIST_API_ALLOW = new Map<string, number>([
  ['src/views/system/dept/index.vue', 1],
  ['src/views/system/menu/index.vue', 1],
  ['src/views/system/file/index.vue', 1],
  ['src/views/system/notice-center/index.vue', 1]
])

/**
 * 自带拒绝收口的安全 callee（被调用方持有）/b193。
 *
 * 这些函数返回的 promise 在**其定义体内**已挂 `.catch()`/`.finally()`，把拒绝转成普通值
 * （如 401 重登对话框把"取消"映射成 `'cancel'`），因此调用方写 `foo().then(cb)` 无需重复
 * catch——链上根本不会流下 rejection，而 `cb` 是同步纯逻辑也不会抛。与 `CRUDDTO_LIST_API_ALLOW`
 * 同类（那边由 useCrudTable 的 getList 统一 catch），差别是这里由函数自身收口。
 *
 * **可证伪（防恒真白名单）**：登记项只有在源码里找到定义**且函数体内确有 catch/finally**
 * 时才生效；一旦被调用方删掉内部收口，主测试的存在性断言先红，调用点也不再豁免。
 */
const SELF_HANDLED_CALLEES = ['triggerReloginDialog']

/** 大括号配对提取函数体，判断登记的 callee 是否真的自带 catch/finally（否则不放行） */
function functionBodyHasCatch(text: string, name: string): boolean {
  const lines = text.split('\n')
  const defRe = new RegExp(`(?:function\\s+${name}\\s*\\(|(?:const|let|var)\\s+${name}\\s*=)`)
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue
    if (defRe.test(lines[i])) {
      start = i
      break
    }
  }
  if (start < 0) return false
  let depth = 0
  let body = ''
  for (let i = start; i < lines.length; i++) {
    body += lines[i] + '\n'
    for (const c of lines[i]) {
      if (c === '{') depth++
      else if (c === '}') depth--
    }
    if (depth <= 0 && i > start) break
  }
  return /\.(catch|finally)\(/.test(body)
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|vue)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p)
  }
  return out
}

/** 找出"以 promise 链开头的语句"且其后 15 行内没有 catch/finally 的位置 */
function findOrphanChains(text: string, selfHandled: Set<string> = new Set()): number[] {
  const lines = text.split('\n')
  const hits: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const s = raw.trim()
    if (!s || s.startsWith('//') || s.startsWith('*') || s.startsWith('/*')) continue
    if (!s.includes('.then(')) continue
    // 交给调用方处理（return / 赋值 / await 结果被使用）不算孤儿链
    if (/^(return|const|let|var|await)\b/.test(s)) continue
    // 对象属性箭头体：`listApi: (params) => listX(params).then(...)` 由 useCrudTable 收口
    if (/^[A-Za-z_$][\w$]*\s*:\s*(\(|async)/.test(raw.trimStart())) continue
    // 被调用方自带收口：`triggerReloginDialog().then(cb)` —— callee 定义体内已有 catch/finally
    const selfCall = /^([A-Za-z_$][\w$]*)\(\s*\)\.then\(/.exec(s)
    if (selfCall && selfHandled.has(selfCall[1])) continue
    // 语句需以"调用表达式"起头（标识符或 `void import(...)`），否则可能是链的中间行
    if (!/^(void\s+)?[A-Za-z_$@]/.test(s)) continue
    const window = lines.slice(i, i + 15).join('\n')
    if (window.includes('.catch(') || window.includes('.finally(')) continue
    hits.push(i + 1)
  }
  return hits
}

describe('未捕获 Promise 链静态守卫（b72）', () => {
  it('src 下不存在无人认领的 .then() 链', () => {
    const root = join(process.cwd(), 'src')
    const files = walk(root)
    expect(files.length, '扫描面必须非空（否则本守卫形同虚设）').toBeGreaterThan(100)

    // 被调用方自带收口的白名单必须在真树里逐个找到"定义 + catch/finally"，
    // 否则说明形态已变（如有人删掉 triggerReloginDialog 内部收口），登记本身要先红。
    const texts = files.map((abs) => ({
      rel: relative(process.cwd(), abs).replace(/\\/g, '/'),
      text: readFileSync(abs, 'utf-8')
    }))
    const selfHandled = new Set<string>()
    for (const name of SELF_HANDLED_CALLEES) {
      const owner = texts.find(({ text }) => functionBodyHasCatch(text, name))
      expect(
        owner,
        `登记的安全 callee ${name} 在 src 里找不到"定义体内有 catch/finally"，形态已变请重新定性`
      ).toBeDefined()
      selfHandled.add(name)
    }

    const violations: string[] = []
    for (const { rel, text } of texts) {
      const hits = findOrphanChains(text, selfHandled)
      if (hits.length === 0) continue
      const allowed = CRUDDTO_LIST_API_ALLOW.get(rel)
      if (allowed !== undefined && hits.length === allowed) continue
      for (const line of hits) violations.push(`${rel}:${line}`)
    }
    // 逐个豁免点也必须"数量吻合"：多一条说明新增了孤儿链，少一条说明形态变了需重新定性
    for (const [rel, count] of CRUDDTO_LIST_API_ALLOW) {
      const actual = findOrphanChains(readFileSync(join(process.cwd(), rel), 'utf-8')).length
      expect(actual, `${rel} 的 listApi 链形态发生变化，请重新定性后再更新豁免表`).toBe(count)
    }
    expect(violations, '发现新增的孤儿 Promise 链：' + violations.join(', ')).toEqual([])
  })

  it('守卫自身可证伪：孤儿链样例必须被识别', () => {
    expect(findOrphanChains('loadThings().then((r) => {\n  use(r)\n})\n')).toEqual([1])
    // 有 catch 的不算
    expect(findOrphanChains('loadThings().then((r) => r).catch(() => {})\n')).toEqual([])
    // return 给调用方的不算
    expect(findOrphanChains('  return loadThings().then((r) => r)\n')).toEqual([])
    // useCrudTable listApi 形态不算（由 getList 统一 catch）
    expect(findOrphanChains('  listApi: (params) => listDept(params).then((res) => res),\n')).toEqual([])
  })

  it('安全 callee 豁免可证伪：登记且真有收口才放行，形态变了必须重新报', () => {
    const callSite = 'triggerReloginDialog().then((d) => {\n  flush(d)\n})\n'
    // 未登记时：同样的调用点必须报（白名单不是恒真）
    expect(findOrphanChains(callSite)).toEqual([1])
    // 登记且定义体内真有 catch/finally：放行
    const withCatch = "function triggerReloginDialog() {\n  return p.catch(() => 'cancel').finally(cleanup)\n}\n"
    expect(functionBodyHasCatch(withCatch, 'triggerReloginDialog')).toBe(true)
    expect(findOrphanChains(callSite, new Set(['triggerReloginDialog']))).toEqual([])
    // 定义体内收口被删（形态变化）：functionBodyHasCatch 必须转 false ⇒ 主测试的存在性断言会先红
    const noCatch = 'function triggerReloginDialog() {\n  return p.then(map)\n}\n'
    expect(functionBodyHasCatch(noCatch, 'triggerReloginDialog')).toBe(false)
    // 白名单外的 callee 即使名字相近也不放行
    expect(
      findOrphanChains('otherDialog().then((d) => {\n  flush(d)\n})\n', new Set(['triggerReloginDialog']))
    ).toEqual([1])
  })
})
