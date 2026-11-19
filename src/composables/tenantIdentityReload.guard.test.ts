/**
 * 静态守卫：平台代管「切换目标租户」必须驱动取数重载，防跨租户写错对象（b212）。
 *
 * ## 立案取证
 *
 * 平台自助页用下拉选"要代管哪个租户"，把 tenantId 作为隐式输入传给子组件取数。
 * 若身份变化与取数之间没有绑定（宿主无 @change / 无 :key，子组件无 watch(props.tenantId)），
 * 则切换后列表停在旧租户，而写操作（很多只按行主键、后端按行归属执行）作用在旧租户对象上，
 * 操作者自认在管理新租户 ⇒ **跨租户写错对象**（写侧事故，非单纯显示错位）。
 *
 * b198 已修 `tenant/nav`（下拉 @change="loadAll" + loadGuard）；其姊妹页 `tenant/domain`
 * 的宿主下拉没有 @change / :key、子组件 TenantDomainPanel 只 onMounted 取一次，
 * 切换后列表不重取 —— 同类遗漏（全局铁律第 3 条"修一处不是修一类"）。b212 修子组件自治：
 * watch(props.tenantId) + invalidate + loadList 内 latest guard。
 *
 * ## 判据（承诺面 + 派生双向）
 *
 * 对每条"身份→取数"承诺站点：宿主视图必须存在 `@change`（显式重载）或子组件传参带 `:key`
 * （强制重挂载）之一；**或**目标子组件存在 `watch(() => props.<identity>, ...)`（组件自治）。
 * 三者全无即红。nav（@change，合规）、domain（watch props，本轮修）都在面里，
 * TenantDomainDrawer（宿主 destroy-on-close，每次重挂载）作为合规反例不误报。
 *
 * 双向自检含：坏形状（三者皆无）点名、三种合规形状不误报、站点消失响亮失败、
 * 逐站点差异法活性（摘掉真实源码的绑定必须被抓）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

interface IdentityReloadSite {
  /** 持有目标租户下拉的宿主视图 */
  host: string
  /** 接收 tenantId 的子组件（组件自治 watch 落点）；宿主自身取数时可与 host 相同 */
  child: string
  /** 宿主下拉绑定的身份变量名 */
  hostIdentity: string
  /** 子组件接收身份的 prop 名（宿主自身取数时与 hostIdentity 相同） */
  childProp: string
  why: string
}

const SITES: IdentityReloadSite[] = [
  {
    host: 'src/views/system/tenant/nav/index.vue',
    child: 'src/views/system/tenant/nav/index.vue',
    hostIdentity: 'selectedTenantId',
    childProp: 'selectedTenantId',
    why: 'b198 已修：下拉 @change="loadAll" + loadGuard；作为合规反例钉住不回退'
  },
  {
    host: 'src/views/system/tenant/domain/index.vue',
    child: 'src/views/system/tenant/TenantDomainPanel.vue',
    hostIdentity: 'selectedTenantId',
    childProp: 'tenantId',
    why: 'b212：宿主下拉无 @change/:key，靠子组件 watch(props.tenantId) 重取'
  }
]

/** 去注释/字符串的非代码视图（保行号），避免注释里的示例被当真绑定 */
function codeView(src: string): string {
  const out: string[] = []
  let quote: string | null = null
  let esc = false
  let lc = false
  let bc = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (lc) {
      if (c === '\n') {
        lc = false
        out.push(c)
      }
      continue
    }
    if (bc) {
      if (c === '*' && n === '/') {
        bc = false
        i++
      } else if (c === '\n') out.push(c)
      continue
    }
    if (quote) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === quote) quote = null
      out.push(c)
      continue
    }
    if (c === '/' && n === '/') {
      lc = true
      i++
      continue
    }
    if (c === '/' && n === '*') {
      bc = true
      i++
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      out.push(c)
      continue
    }
    out.push(c)
  }
  return out.join('')
}

/**
 * 宿主侧是否有身份绑定：下拉 @change，或**子组件标签上**的 :key（强制重挂载）。
 * 不能宽泛匹配任意 `:key=`——列表 el-option 的 `:key="row.id"` 与身份切换无关，
 * b212 首版就因 domain/index.vue 的 el-option :key 误判成"宿主已绑定"而漏抓真缺陷。
 */
function hostBound(hostCode: string): boolean {
  if (/@change\s*=/.test(hostCode)) return true
  // PascalCase 组件标签（TenantDomainPanel 等）块内带 :key 才算强制重挂载绑定
  return /<[A-Z][\w-]*(?:"[^"]*"|'[^']*'|[^>])*?:key\s*=/.test(hostCode)
}

/** 子组件是否自治：watch(() => props.<identity>, ...) */
function childAutonomous(childCode: string, identity: string): boolean {
  return new RegExp('watch\\s*\\(\\s*\\(\\)\\s*=>\\s*props\\.' + identity.replace(/\$/g, '\\$') + '\\s*,').test(
    childCode
  )
}

/** 纯函数：判一个站点（真实树与合成夹具共用） */
export function auditIdentityReload(site: IdentityReloadSite, read: (rel: string) => string): string[] {
  const out: string[] = []
  const hostCode = read(site.host)
  if (!new RegExp('v-model\\s*=\\s*"' + site.hostIdentity + '"').test(hostCode)) {
    out.push(`${site.host}: 找不到目标租户下拉 ${site.hostIdentity}（承诺站点消失，本轮不作数）`)
  }
  const bound = hostBound(hostCode)
  // 只有宿主未绑定时才需要子组件自治——此时读不到子组件源码才是真"判据输入坏"
  if (!bound) {
    const childCode = read(site.child)
    if (!childCode.trim()) {
      out.push(`${site.child}: 子组件源码为空（判据输入坏）`)
    } else if (!childAutonomous(childCode, site.childProp)) {
      out.push(
        `${site.host}→${site.child}: 切换目标租户（${site.hostIdentity}）无 @change/:key 也无 ` +
          `watch(props.${site.childProp}) ⇒ 列表停旧租户、写操作落旧对象（跨租户写错对象）`
      )
    }
  }
  return out
}

describe('平台代管目标租户切换必须重载取数（b212）', () => {
  const realRead = (rel: string) => codeView(readFileSync(resolve(VUE_ROOT, rel), 'utf8'))

  it('① 承诺面：site 与子组件文件必须存在', () => {
    expect(SITES.length).toBeGreaterThanOrEqual(2)
    for (const s of SITES) {
      expect(existsSync(resolve(VUE_ROOT, s.host)), `${s.host} 必须存在`).toBe(true)
      expect(existsSync(resolve(VUE_ROOT, s.child)), `${s.child} 必须存在`).toBe(true)
    }
    console.warn(`[tenantIdentityReloadGuard] 承诺站点 ${SITES.length} 个`)
  })

  it('② 真实树：每站点有身份绑定（@change/:key/watch props），0 违规', () => {
    const violations = SITES.flatMap((s) => auditIdentityReload(s, realRead))
    expect(violations, `身份切换重载违规：\n${violations.join('\n')}`).toEqual([])
  })

  it('③ 合成双向：三种合规形状不误报、坏形状点名、站点消失响亮失败', () => {
    const site: IdentityReloadSite = {
      host: 'host.vue',
      child: 'child.vue',
      hostIdentity: 'selectedTenantId',
      childProp: 'selectedTenantId',
      why: 'test'
    }
    const read =
      (h: string, c: string): ((rel: string) => string) =>
      (rel) =>
        rel === 'host.vue' ? h : rel === 'child.vue' ? c : ''
    const sel = '<el-select v-model="selectedTenantId" />'
    // 合规①：宿主 @change
    expect(auditIdentityReload(site, read(sel + '<X @change="loadAll" />', ''))).toEqual([])
    // 合规②：宿主 :key
    expect(auditIdentityReload(site, read(sel + '<X :key="selectedTenantId" />', ''))).toEqual([])
    // 合规③：子组件自治 watch(props.tenantId)
    expect(
      auditIdentityReload({ ...site, childProp: 'tenantId' }, read(sel, 'watch(() => props.tenantId, () => reload())'))
    ).toEqual([])
    // 坏①：三者皆无
    expect(
      auditIdentityReload(site, read(sel + '<X :tenant-id="selectedTenantId" />', 'onMounted(load)')).join()
    ).toContain('无 @change/:key 也无')
    // 站点消失
    expect(auditIdentityReload(site, read('<div />', 'onMounted(load)')).join()).toContain('承诺站点消失')
  })

  it('④ 差异法活性：摘掉 domain 子组件的 watch 必须被抓（判据不得恒绿）', () => {
    const domain = SITES.find((s) => s.child.includes('TenantDomainPanel'))!
    const hostCode = codeView(readFileSync(resolve(VUE_ROOT, domain.host), 'utf8'))
    // 宿主本无 @change/:key，摘掉子组件 watch 后必须判红
    const brokenChild = 'const listGuard = createLatestGuard()\nonMounted(loadList)'
    const probe = (rel: string) => (rel === domain.host ? hostCode : rel === domain.child ? brokenChild : '')
    const violations = auditIdentityReload(domain, probe)
    expect(
      violations.some((m) => m.includes('跨租户写错对象')),
      `摘掉 watch 未被抓：${violations}`
    ).toBe(true)
  })
})
