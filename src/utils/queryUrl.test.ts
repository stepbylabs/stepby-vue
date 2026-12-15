import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildUrlQuery, hasOwnUrlQuery, hasUrlQueryValue, readUrlQueryInto, readUrlQueryScalar } from './queryUrl'

describe('buildUrlQuery：查询条件 → URL query 的唯一口径', () => {
  it('非原始值不同步（真机缺陷形状：addDateRange 注入的 params 曾被写成 [object Object]）', () => {
    const q = buildUrlQuery({ pageNum: 1, userName: 'alice', params: { beginTime: '2024-01-01' } })
    expect(q).toEqual({ pageNum: '1', userName: 'alice' })
    expect(q.params).toBeUndefined()
  })

  it('空值不写：undefined / null / 空串', () => {
    const q = buildUrlQuery({ a: undefined, b: null, c: '', d: 0, e: false })
    expect(q).toEqual({ d: '0', e: 'false' })
  })

  it('既有非查询键保留（页签等页面状态），查询键以当前值为准', () => {
    const q = buildUrlQuery({ pageNum: 2 }, { tab: 'basic', pageNum: '1' })
    expect(q).toEqual({ tab: 'basic', pageNum: '2' })
  })

  it('既有空值键不留进 URL', () => {
    const q = buildUrlQuery({ pageNum: 1 }, { tab: '', carry: null })
    expect(q).toEqual({ pageNum: '1' })
  })

  it('既有非标量键也不搬：数组与对象不得被折成 a,b / [object Object]', () => {
    const q = buildUrlQuery(
      { pageNum: 1 },
      { tab: 'basic', tags: ['a', 'b'], params: { beginTime: '2024-01-01' }, bad: Number.NaN }
    )
    expect(q).toEqual({ tab: 'basic', pageNum: '1' })
  })

  it('字符串化：数字与布尔按字面量写', () => {
    const q = buildUrlQuery({ pageNum: 3, pageSize: 20, onlyMine: true })
    expect(q).toEqual({ pageNum: '3', pageSize: '20', onlyMine: 'true' })
  })

  it('非有限数字不写：NaN / Infinity 不是可分享的筛选值', () => {
    const q = buildUrlQuery({
      pageNum: 1,
      deptId: Number.NaN,
      score: Number.POSITIVE_INFINITY,
      ratio: Number.NEGATIVE_INFINITY
    })
    expect(q).toEqual({ pageNum: '1' })
  })
})

/**
 * 取某个生产源码文件的原文（接线反查的输入）——与既有写侧反查同一把尺。
 */
function readSource(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), 'utf8')
}

/**
 * 取「某个具名函数体的源码」（剔块注释与行注释）。
 *
 * 写侧与读侧两条接线反查共用这一份（AGENTS ㉘：同一句纪律写两遍就有两个严格度）。
 * 取不到函数体（签名缺失 / 花括号不配平）一律返回 null 而**不是空串**——调用方必须
 * 能区分"这个文件里没有这个函数"与"函数体是空的"，把前者读成后者会让整段接线反查
 * 在改名之后静默失效（前言 ⑥「零捕获 ≠ PASS」）。
 */
function functionBodyOf(source: string, signature: string): string | null {
  const idx = source.indexOf(signature)
  if (idx < 0) return null
  const open = source.indexOf('{', idx)
  if (open < 0) return null
  let depth = 0
  let end = -1
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  if (end < 0) return null
  return source
    .slice(open, end + 1)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1')
}

/**
 * 接线反查（AGENTS ⑮：写了没接线 = 没写）：两条「查询条件写 URL」的路径都必须经
 * `buildUrlQuery`，否则"只修一处"会让另一处继续把 `[object Object]` 写进地址栏
 * ——这正是 b131 取证时用户页与 useCrudTable 两个严格度并存的形状。
 */
function syncUrlQueryUsesSharedBuilder(source: string): boolean {
  const body = functionBodyOf(source, 'function syncUrlQuery(')
  return !!body && body.includes('buildUrlQuery(')
}

describe('两条写 URL 路径都必须经 buildUrlQuery（接线反查 + 可证伪）', () => {
  const read = readSource

  it('useCrudTable.syncUrlQuery 走公共实现', () => {
    expect(syncUrlQueryUsesSharedBuilder(read('src/composables/useCrudTable.ts'))).toBe(true)
  })

  it('用户页手写的 syncUrlQuery 走公共实现（b131 缺陷发生地）', () => {
    expect(syncUrlQueryUsesSharedBuilder(read('src/views/system/user/index.vue'))).toBe(true)
  })

  it('反证：修复前的形状（只 String(v) 遍历、不调公共实现）必须判否', () => {
    const before = `function syncUrlQuery() {
  if (!router) return
  const src = queryParams.value
  const q = {}
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || v === null || v === '') continue
    q[k] = String(v)
  }
  router.replace({ query: q }).catch(() => {})
}`
    expect(syncUrlQueryUsesSharedBuilder(before)).toBe(false)
  })

  it('反证：只在注释里提到 buildUrlQuery 不算接线', () => {
    const commented = `function syncUrlQuery() {
  // 之后应该改走 buildUrlQuery(...)
  router.replace({ query: {} }).catch(() => {})
}`
    expect(syncUrlQueryUsesSharedBuilder(commented)).toBe(false)
  })
})

describe('两条写 URL 路径都必须先记名再写（authority 的 skip 支依赖这一步）', () => {
  /**
   * 顺序也是判据（前言 ⑨ 的同族）：`markWritten` 排在 `router.replace` **之后**时，
   * replace 触发的那次路由变化先被本通道读成"外部深链"，于是自写自读 ⇒ 每跳多打一枪。
   * 摘掉记名与"记晚了"两种坏形状必须由同一条反查分开抓住。
   */
  function writesAfterMarking(body: string | null): boolean {
    if (body === null) return false
    const mark = body.indexOf('markWritten(')
    const replace = body.indexOf('router.replace(')
    return mark >= 0 && replace >= 0 && mark < replace
  }

  it('useCrudTable.syncUrlQuery：记名早于 replace', () => {
    expect(
      writesAfterMarking(functionBodyOf(readSource('src/composables/useCrudTable.ts'), 'function syncUrlQuery('))
    ).toBe(true)
  })

  it('用户页 syncUrlQuery：记名早于 replace（手写页与组合子共用同一份纪律）', () => {
    expect(
      writesAfterMarking(functionBodyOf(readSource('src/views/system/user/index.vue'), 'function syncUrlQuery'))
    ).toBe(true)
  })

  it('反证：先 replace 后记名（顺序写反）必须判否', () => {
    const reversed = `function syncUrlQuery() {
  router.replace({ query }).catch(() => {})
  authority?.markWritten(query)
}`
    expect(writesAfterMarking(functionBodyOf(reversed, 'function syncUrlQuery'))).toBe(false)
  })

  it('反证：完全不记名（自写被读成外部深链的原始形状）必须判否', () => {
    const unmarked = `function syncUrlQuery() {
  const query = buildUrlQuery(src, route.query)
  router.replace({ query }).catch(() => {})
}`
    expect(writesAfterMarking(functionBodyOf(unmarked, 'function syncUrlQuery'))).toBe(false)
  })

  /**
   * 「以 URL 为完整描述重读」= 先恢复干净默认值、再注入（顺序缺一半就得到第三种筛选）。
   * 这一条是盘上变异 D 逼出来的：摘掉 `resetQueryDefaults` 之后 50 条用例**照常全绿**，
   * 因为权威通道的组件级用例自带假的 `applyFromUrl`，看不见 useCrudTable 里那句真的复位
   * ——"实现接上了但行为退回去"必须由这条静态腿承重（前言 66(c)：接线反查要计数、要判顺序）。
   */
  function resetsBeforeInjecting(body: string | null): boolean {
    if (body === null) return false
    const reset = body.indexOf('resetQueryDefaults(')
    const inject = Math.max(body.indexOf('readUrlQueryInto('), body.indexOf('restoreQueryFromUrl()'))
    return reset >= 0 && inject >= 0 && reset < inject
  }

  it('useCrudTable.applyUrlAsAuthority：先复位再注入', () => {
    expect(
      resetsBeforeInjecting(
        functionBodyOf(readSource('src/composables/useCrudTable.ts'), 'function applyUrlAsAuthority(')
      )
    ).toBe(true)
  })

  it('用户页 restoreFromLocation：先复位再注入（手写页同一条纪律）', () => {
    expect(
      resetsBeforeInjecting(
        functionBodyOf(readSource('src/views/system/user/index.vue'), 'function restoreFromLocation(')
      )
    ).toBe(true)
  })

  it('反证：只注入不复位（第三种筛选的原始形状）必须判否', () => {
    const noReset = `function applyUrlAsAuthority() {
  restoreQueryFromUrl()
}`
    expect(resetsBeforeInjecting(functionBodyOf(noReset, 'function applyUrlAsAuthority('))).toBe(false)
  })

  it('反证：复位排在注入之后同样判否', () => {
    const late = `function applyUrlAsAuthority() {
  restoreQueryFromUrl()
  resetQueryDefaults(queryParams)
}`
    expect(resetsBeforeInjecting(functionBodyOf(late, 'function applyUrlAsAuthority('))).toBe(false)
  })
})

describe('readUrlQueryInto：URL query → 查询条件的唯一口径（b155 读侧并轨）', () => {
  /** 一个典型的列表页查询对象（含对象容器与数值键） */
  const fresh = () => ({ pageNum: 1, pageSize: 10, userName: '', deptId: 0, params: {} as Record<string, string> })

  it('只覆盖查询对象里已存在的键：任意 URL 参数不得进请求', () => {
    const target = fresh()
    const n = readUrlQueryInto(target, { userName: 'alice', evil: '<script>', token: 'abc' })
    expect(target.userName).toBe('alice')
    expect((target as Record<string, unknown>).evil).toBeUndefined()
    expect((target as Record<string, unknown>).token).toBeUndefined()
    expect(n).toBe(1)
  })

  it('数值键只在往返无损时注入：007 / 1e99 / 100 位串必须被拒', () => {
    const tooLong = '1'.repeat(100)
    for (const bad of ['007', '1e99', tooLong, 'abc']) {
      const target = fresh()
      expect(readUrlQueryInto(target, { deptId: bad })).toBe(0)
      expect(target.deptId).toBe(0)
    }
    // 对照组（AGENTS 前端归一规范 §2：「为安全把合法值也挡掉」同样是缺陷）：
    // 0 / 负数 / 小数都往返无损，必须**照常注入**——正常深链与刷新恢复不受影响。
    for (const okValue of ['0', '-3', '1.5', '42', ' 42 ']) {
      const target = fresh()
      expect(readUrlQueryInto(target, { deptId: okValue })).toBe(1)
      expect(target.deptId).toBe(Number(okValue))
    }
  })

  it('对照组：宽松的那一份（只判 !Number.isNaN(Number(v))）恰好放行 IEEE754 折出的 1.11e+99', () => {
    // 这一支不是"给旧实现补测试"，而是钉住**并轨方向取最严**这件事本身：
    // b73 轮 16 的闸门在组合子里，用户页手写的那一份绕过了它，两处的差别只在畸形值上显形。
    const tooLong = '1'.repeat(100)
    const loose = (v: unknown): number => (!Number.isNaN(Number(v)) ? Number(v) : 0)
    const shared = fresh()
    readUrlQueryInto(shared, { deptId: tooLong })
    expect(shared.deptId).toBe(0)
    // 宽松那份"洗白"出来的正是那个 IEEE754 折叠值（不抛错，所以旧判据看不见它）
    expect(loose(tooLong)).toBe(Number(tooLong))
    expect(Number.isSafeInteger(loose(tooLong))).toBe(false)
  })

  it('pageNum / pageSize 走 toPositiveInt：0 / 负数 / 小数 / 畸形一律不注入', () => {
    for (const bad of ['0', '-1', '1.5', 'abc', '1e3']) {
      const target = fresh()
      expect(readUrlQueryInto(target, { pageNum: bad })).toBe(0)
      expect(target.pageNum).toBe(1)
    }
    const target = fresh()
    expect(readUrlQueryInto(target, { pageSize: '50' })).toBe(1)
    expect(target.pageSize).toBe(50)
  })

  it('对象容器键（params）不接受字符串注入：防 [object Object] 腐化', () => {
    const target = fresh()
    expect(readUrlQueryInto(target, { params: 'x' })).toBe(0)
    expect(typeof target.params).toBe('object')
  })

  it('空值不注入："URL 里没写"不等于"筛选成空"（清空由 resetQueryDefaults 表达）', () => {
    const target = fresh()
    target.userName = 'alice'
    expect(readUrlQueryInto(target, { userName: '' })).toBe(0)
    expect(target.userName).toBe('alice')
    expect(readUrlQueryInto(target, { userName: null, deptId: undefined })).toBe(0)
  })

  it('0 与 false 是"带了"（不得与缺失同形——Number(null)===0 一族）', () => {
    const target = { status: 1, deleted: true } as Record<string, unknown>
    expect(readUrlQueryInto(target, { status: '0', deleted: 'false' })).toBe(2)
    expect(target.status).toBe(0)
    // false 必须回填成布尔：写侧把 boolean 写成 'false'，读侧若留下字符串，
    // 就是 queryParams 的声明类型与运行时值分叉（b505）。
    expect(target.deleted).toBe(false)
  })

  it('布尔键只接受 true / false：其它字面量不注入，原值不被改写', () => {
    for (const bad of ['1', '0', 'yes', 'TRUE', 'False']) {
      const target = { enabled: true } as Record<string, unknown>
      expect(readUrlQueryInto(target, { enabled: bad })).toBe(0)
      expect(target.enabled).toBe(true)
    }
    const target = { enabled: false } as Record<string, unknown>
    expect(readUrlQueryInto(target, { enabled: 'true' })).toBe(1)
    expect(target.enabled).toBe(true)
  })

  it('重复键解析成数组时不得塞进字符串字段：只接受标量', () => {
    const target = fresh()
    expect(readUrlQueryInto(target, { userName: ['alice', 'bob'] })).toBe(0)
    expect(target.userName).toBe('')
    expect(readUrlQueryInto(target, { userName: { evil: 'x' } })).toBe(0)
    expect(target.userName).toBe('')
  })

  it('数值字段同样拒绝数组与对象：不能靠 Number([1]) 把重复键洗成 1', () => {
    const target = fresh()
    expect(readUrlQueryInto(target, { deptId: ['1', '2'] })).toBe(0)
    expect(target.deptId).toBe(0)
    expect(readUrlQueryInto(target, { deptId: { value: 1 } })).toBe(0)
    expect(target.deptId).toBe(0)
  })

  it('字符串字段接受数字/布尔标量时显式转成字符串，保持声明类型', () => {
    const target = fresh()
    expect(readUrlQueryInto(target, { userName: 42 })).toBe(1)
    expect(target.userName).toBe('42')
    expect(readUrlQueryInto(target, { userName: false })).toBe(1)
    expect(target.userName).toBe('false')
  })

  it('返回注入键数：一条都不认识时必须是 0（"没注入"与"注入成功"不可同形）', () => {
    expect(readUrlQueryInto(fresh(), { notAQueryKey: 'x' })).toBe(0)
    expect(readUrlQueryInto(fresh(), {})).toBe(0)
  })

  it('与 buildUrlQuery 往返闭合：页面自己写出的 URL 必然读回来一模一样', () => {
    // 这是"正常深链不受该判据影响"的**可证伪**形态：写侧产出的每个键值对，读侧都必须接受。
    const src = { pageNum: 2, pageSize: 10, userName: '张三', status: 0, onlyMine: false }
    const url = buildUrlQuery(src)
    const target: Record<string, unknown> = {
      pageNum: 1,
      pageSize: 10,
      userName: '',
      status: 1,
      onlyMine: true
    }
    const n = readUrlQueryInto(target, url)
    expect(n).toBe(5)
    expect(target).toEqual({ pageNum: 2, pageSize: 10, userName: '张三', status: 0, onlyMine: false })
  })

  it('只认自有键：继承的 toString / constructor 不是本页查询条件', () => {
    const target: Record<string, unknown> = { userName: '' }
    expect(readUrlQueryInto(target, { toString: 'x', constructor: 'y' })).toBe(0)
    expect(Object.prototype.hasOwnProperty.call(target, 'toString')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(target, 'constructor')).toBe(false)
  })

  it('原型键不得改写查询对象原型（localStorage / URL 都可被用户改）', () => {
    const target: Record<string, unknown> = { userName: '' }
    const before = Object.getPrototypeOf(target)
    const evil = JSON.parse('{"__proto__":{"polluted":true},"prototype":{"x":1}}') as Record<string, unknown>
    expect(readUrlQueryInto(target, evil)).toBe(0)
    expect(Object.getPrototypeOf(target)).toBe(before)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('写侧不搬原型键：已有 URL 与查询对象里的危险键都丢弃', () => {
    const src = JSON.parse('{"__proto__":{"polluted":true},"userName":"alice"}') as Record<string, unknown>
    const existing = JSON.parse('{"constructor":"x","tab":"basic"}') as Record<string, unknown>
    expect(buildUrlQuery(src, existing)).toEqual({ tab: 'basic', userName: 'alice' })
  })
})

describe('readUrlQueryScalar：页面级单值读取只接受标量', () => {
  it('字符串/有限数字/布尔转字符串；空串视为未提供', () => {
    expect(readUrlQueryScalar('alice')).toBe('alice')
    expect(readUrlQueryScalar(42)).toBe('42')
    expect(readUrlQueryScalar(false)).toBe('false')
    expect(readUrlQueryScalar('')).toBeUndefined()
  })

  it('重复键数组、对象、null、NaN 一律 undefined（不得折成 a,b / [object Object]）', () => {
    expect(readUrlQueryScalar(['a', 'b'])).toBeUndefined()
    expect(readUrlQueryScalar({ value: 'x' })).toBeUndefined()
    expect(readUrlQueryScalar(null)).toBeUndefined()
    expect(readUrlQueryScalar(Number.NaN)).toBeUndefined()
  })
})

describe('hasUrlQueryValue：标记型 query 只认单个非空标量', () => {
  it('标量（含 "0"/false）算带了，空串/数组/对象算没带', () => {
    expect(hasUrlQueryValue('1')).toBe(true)
    expect(hasUrlQueryValue('0')).toBe(true)
    expect(hasUrlQueryValue(0)).toBe(true)
    expect(hasUrlQueryValue(false)).toBe(true)
    expect(hasUrlQueryValue('')).toBe(false)
    expect(hasUrlQueryValue(['a', 'b'])).toBe(false)
    expect(hasUrlQueryValue({ value: 'x' })).toBe(false)
    expect(hasUrlQueryValue(undefined)).toBe(false)
    expect(hasUrlQueryValue(null)).toBe(false)
  })
})

describe('hasOwnUrlQuery：深链优先级与权威通道共用的同一个谓词', () => {
  const target = () => ({ pageNum: 1, userName: '' })

  it('带的键全不是本页认识的 ⇒ false（此时才允许回落跨会话记忆）', () => {
    expect(hasOwnUrlQuery(target(), { from: 'mail', id: '7' })).toBe(false)
  })

  it('空值键不算"带了"：?userName= 不得压过用户的记忆', () => {
    expect(hasOwnUrlQuery(target(), { userName: '' })).toBe(false)
    expect(hasOwnUrlQuery(target(), { userName: undefined, pageNum: null })).toBe(false)
  })

  it('0 算"带了"（与缺失不同形）', () => {
    expect(hasOwnUrlQuery({ status: 1 } as Record<string, unknown>, { status: '0' })).toBe(true)
    expect(hasOwnUrlQuery(target(), { pageNum: '2' })).toBe(true)
  })

  it('键存在但不可注入时不算"带了"：畸形页码 / 重复键不得压过保存搜索', () => {
    expect(hasOwnUrlQuery(target(), { pageNum: 'abc' })).toBe(false)
    expect(hasOwnUrlQuery(target(), { pageNum: ['1', '2'] })).toBe(false)
    expect(hasOwnUrlQuery(target(), { userName: ['a', 'b'] })).toBe(false)
    expect(hasOwnUrlQuery({ params: {} } as Record<string, unknown>, { params: 'x' })).toBe(false)
  })

  it('布尔键：可往返的 true / false 算"带了"，其它字面量不算', () => {
    expect(hasOwnUrlQuery({ enabled: true }, { enabled: 'false' })).toBe(true)
    expect(hasOwnUrlQuery({ enabled: true }, { enabled: 'yes' })).toBe(false)
  })

  it('继承属性不算"本页认识"：toString / 原型键不得触发 apply', () => {
    const inherited = Object.create({ inherited: 'old' }) as Record<string, unknown>
    expect(hasOwnUrlQuery(inherited, { inherited: 'new' })).toBe(false)
    const evil = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
    expect(hasOwnUrlQuery({}, evil)).toBe(false)
  })

  it('接线反查：判定"这一次带的键是不是本页认识的"只有一份实现', () => {
    // 深链优先级（用户页 restoreFromLocation）与权威通道（queryUrlAuthority react）问的是
    // 同一个问题；两处各写一份就有两个严格度，而漂移的后果是"第二跳"与"首次进页"给出不同筛选。
    const authority = readSource('src/composables/queryUrlAuthority.ts')
    const body = functionBodyOf(authority, 'function react(): void')
    expect(body, '权威通道的 react 取不到函数体 ⇒ 改名后这把反查会静默失效').toContain('hasOwnUrlQuery(')
    const userPage = functionBodyOf(readSource('src/views/system/user/index.vue'), 'function restoreFromLocation(')
    expect(userPage, '用户页 restoreFromLocation 取不到函数体 ⇒ 同上').toContain('hasOwnUrlQuery(')
    // 两处都不得自带第二份"键是否属于本页"的判断（`k in target` 只允许住在 utils/queryUrl.ts）
    expect(body).not.toContain('in hooks.target()')
    expect(userPage).not.toContain('Object.keys(urlQuery).length > 0')
    // 本地保存的筛选条件与 URL 共用同一把锁：Object.assign 会复活已下线字段和原型键
    expect(userPage).not.toContain('Object.assign(queryParams.value, savedQuery.value)')
  })
})

describe('两条读 URL 路径都必须经 readUrlQueryInto（接线反查 + 可证伪）', () => {
  it('useCrudTable.restoreQueryFromUrl 走公共实现', () => {
    const body = functionBodyOf(readSource('src/composables/useCrudTable.ts'), 'function restoreQueryFromUrl(')
    expect(body).not.toBeNull()
    expect(body).toContain('readUrlQueryInto(')
  })

  it('用户页 restoreFromLocation 走公共实现（b155 缺陷发生地）', () => {
    const body = functionBodyOf(readSource('src/views/system/user/index.vue'), 'function restoreFromLocation(')
    expect(body).not.toBeNull()
    expect(body).toContain('readUrlQueryInto(')
  })

  it('页面级单值读取也接标量闸：operlog 不得 String(数组)，profile 不得把数组当页签名', () => {
    const operlog = functionBodyOf(readSource('src/views/monitor/operlog/index.vue'), 'function applyRouteQuery(')
    expect(operlog).not.toBeNull()
    expect(operlog).toContain('readUrlQueryScalar(q.businessType)')
    expect(operlog).not.toContain('String(q.businessType)')
    expect(readSource('src/views/system/user/profile/index.vue')).toContain('readUrlQueryScalar(route.query.activeTab)')
  })

  it('剩余页面级读取同尺：oauthlogin/401/tour/gen/recording 不直读 query', () => {
    expect(readSource('src/views/oauthlogin.vue')).toContain('readUrlQueryScalar(route.query.redirect)')
    expect(readSource('src/views/oauthlogin.vue')).not.toContain('route.query.redirect as string')
    expect(readSource('src/views/error/401.vue')).toContain('hasUrlQueryValue(route.query.noGoBack)')
    expect(readSource('src/layout/index.vue')).toContain('hasUrlQueryValue(route.query.tour)')
    expect(readSource('src/views/tool/gen/index.vue')).toContain('readUrlQueryScalar(route.query.t)')
    expect(readSource('src/views/tool/recording/index.vue')).toContain('readUrlQueryScalar(route.query.recordingId)')
    const editTable = readSource('src/views/tool/gen/editTable.vue')
    expect(editTable).toContain('pageNum: readUrlQueryScalar(route.query.pageNum)')
    expect(editTable).not.toContain('query: { t: Date.now(), pageNum: route.query.pageNum }')
    const login = readSource('src/views/login.vue')
    expect(login).toContain('redirect.value = readUrlQueryScalar(newRoute.query.redirect)')
    expect(login).not.toContain('as string | undefined')
  })

  it('反证：修复前用户页的形状（手写循环 + 只判 !Number.isNaN）必须判否', () => {
    const before = `function restoreFromLocation() {
  const urlQuery = route.query as Record<string, unknown>
  for (const [k, v] of Object.entries(urlQuery)) {
    if (!(k in queryParams.value)) continue
    const current = (queryParams.value as Record<string, unknown>)[k]
    ;(queryParams.value as Record<string, unknown>)[k] =
      typeof current === 'number' && !Number.isNaN(Number(v)) ? Number(v) : v
  }
}`
    const body = functionBodyOf(before, 'function restoreFromLocation(')
    expect(body).not.toBeNull()
    expect(body).not.toContain('readUrlQueryInto(')
  })

  it('反证：只在注释里提到 readUrlQueryInto 不算接线', () => {
    const commented = `function restoreFromLocation() {
  // 之后应该改走 readUrlQueryInto(...)
  Object.assign(queryParams.value, route.query)
}`
    expect(functionBodyOf(commented, 'function restoreFromLocation(')).not.toContain('readUrlQueryInto(')
  })

  it('反证：签名不存在时必须返回 null（不得把"取不到函数体"当成空体放行）', () => {
    expect(functionBodyOf('const a = 1', 'function restoreFromLocation(')).toBeNull()
    // 花括号不配平（函数体被截断）同样取不到 ⇒ null，而不是"匹配到文件尾"
    expect(functionBodyOf('function broken() { readUrlQueryInto(', 'function broken(')).toBeNull()
  })

  it('两处接线都真的 import 了公共实现（函数体内的名字必须是导入绑定，不是本地同名）', () => {
    const importLine = (rel: string) =>
      readSource(rel)
        .split('\n')
        .find((l) => l.includes("from '@/utils/queryUrl'") || l.includes('from "@/utils/queryUrl"')) ?? ''
    expect(importLine('src/composables/useCrudTable.ts')).toContain('readUrlQueryInto')
    expect(importLine('src/views/system/user/index.vue')).toContain('readUrlQueryInto')
  })
})
