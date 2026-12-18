/**
 * b611 静态守卫：异步加载器/权限树竞态的判票与暂存落地形态。
 *
 * 这些缺陷都很容易在后续"小重构"里退回去：把 pending 暂存改回直接写响应式树、
 * 把支路 loader 的票据判断删掉、或给重试按钮加回无单飞的 async 函数。守卫逐条钉住
 * 关键形状，行为回归分别由 designerPage / healthPage / ipLocationPage / authRolePage /
 * oauthSsoRetry / logtailLoadFiles / jobLogInit 测试兜底。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (rel: string) => readFileSync(join(root, rel), 'utf-8')
const bodyOf = (src: string, startNeedle: string): string => {
  const start = src.indexOf(startNeedle)
  expect(start, `未找到函数起点：${startNeedle}`).toBeGreaterThanOrEqual(0)
  let depth = 0
  let started = false
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') {
      depth++
      started = true
    } else if (src[i] === '}') {
      depth--
      if (started && depth === 0) return src.slice(start, i + 1)
    }
  }
  throw new Error(`函数体未闭合：${startNeedle}`)
}

describe('b611 守卫：权限/数据范围树旧票不得覆盖新弹窗', () => {
  const role = read('src/views/system/role/index.vue')
  const menu = read('src/views/system/menu/index.vue')

  it('role：三个树加载器只写 pending，不直接写 menuOptions/deptOptions', () => {
    expect(role).toContain('let pendingMenuOptions')
    expect(role).toContain('let pendingDeptOptions')
    for (const [fn, reactive] of [
      ['async function getMenuTreeselect()', 'menuOptions'],
      ['async function getRoleMenuTreeselect(roleId: number)', 'menuOptions'],
      ['async function getDeptTree(roleId: number)', 'deptOptions']
    ] as const) {
      const body = bodyOf(role, fn)
      expect(body, `${fn} 不得直接写响应式 ${reactive}.value`).not.toMatch(new RegExp(`${reactive}\\.value\\s*=`))
      expect(body).toContain('pending')
    }
    expect(role).toMatch(
      /if \(!\(await getMenuTreeselect\(\)\)\) return[\s\S]{0,120}isCurrent\(ticket\)[\s\S]{0,120}menuOptions\.value = pendingMenuOptions/
    )
    expect(role).toMatch(/isCurrent\(ticket\)[\s\S]{0,200}menuOptions\.value = pendingMenuOptions/)
    expect(role).toMatch(/isCurrent\(ticket\)[\s\S]{0,200}deptOptions\.value = pendingDeptOptions/)
  })

  it('menu：父菜单树只写 pending；添加/修改都先判票再落地并拒绝旧票错误提示', () => {
    expect(menu).toContain('let pendingMenuTree')
    const treeBody = bodyOf(menu, 'function getTreeselect()')
    expect(treeBody).not.toMatch(/menuOptions\.value\s*(=|\.push)/)
    expect(treeBody).toContain('pendingMenuTree =')
    const addCount = (menu.match(/menuOptions\.value = pendingMenuTree/g) || []).length
    expect(addCount, 'handleAdd 与 handleUpdate 两个入口都要判票后落地').toBe(2)
    expect(menu).toMatch(
      /if \(!\(await getTreeselect\(\)\)\) \{[\s\S]{0,120}isCurrent\(ticket\)[\s\S]{0,180}menuOptions\.value = pendingMenuTree/
    )
  })
})

describe('b611 守卫：支路/重试加载器带票据、同步单飞或判票', () => {
  it('health：loadMetrics/loadDbPool 接受主链路票据并判活后才写状态', () => {
    const src = read('src/views/monitor/health/index.vue')
    for (const fn of ['async function loadMetrics(ticket: number)', 'async function loadDbPool(ticket: number)']) {
      const body = bodyOf(src, fn)
      expect(body, `${fn} 缺少票据判活`).toContain('healthGuard.isCurrent(ticket)')
    }
    expect(src).toContain('loadMetrics(ticket)')
    expect(src).toContain('loadDbPool(ticket)')
  })

  it('ip-location：状态/配置各自票据判活，刷新轮被接管时不得抢报结局', () => {
    const src = read('src/views/monitor/ip-location/index.vue')
    expect(src).toContain('loadStatus(ticket: number = statusGuard.begin())')
    expect(src).toContain('loadConfig(ticket: number = configGuard.begin())')
    expect(bodyOf(src, 'async function loadStatus')).toContain('statusGuard.isCurrent(ticket)')
    expect(bodyOf(src, 'async function loadConfig')).toContain('configGuard.isCurrent(ticket)')
    const refresh = bodyOf(src, 'async function handleRefresh()')
    expect(refresh).toContain('statusGuard.isCurrent(statusTicket)')
    expect(refresh).toContain('configGuard.isCurrent(configTicket)')
  })

  it('report/designer：列表/数据集/布局三处重试与切换均判票，清空选择作废在飞布局', () => {
    const src = read('src/views/report/designer/index.vue')
    expect(src).toContain('const dashboardsGuard = createLatestGuard()')
    expect(src).toContain('const datasetsGuard = createLatestGuard()')
    expect(src).toContain('const layoutGuard = createLatestGuard()')
    expect(bodyOf(src, 'async function loadDashboards()')).toContain('dashboardsGuard.isCurrent(ticket)')
    expect(bodyOf(src, 'async function loadDatasets()')).toContain('datasetsGuard.isCurrent(ticket)')
    const layout = bodyOf(src, 'async function loadLayout(id: number)')
    expect(layout).toContain('layoutGuard.isCurrent(ticket)')
    expect(layout).toContain('selectedId.value !== id')
    expect(src).toMatch(/layoutGuard\.invalidate\(\)[\s\S]{0,160}loadingLayout\.value = false/)
  })

  it('job/log：initPage 同步单飞、失败/空负载结束骨架态且回落 loading', () => {
    const src = read('src/views/monitor/job/log.vue')
    const init = bodyOf(src, 'async function initPage()')
    expect(init).toMatch(/if \(loading\.value\) return/)
    expect(init).toContain('initGuard.begin()')
    const clears = init.match(/loading\.value = false/g) || []
    expect(clears.length, '空负载分支 + catch 分支都必须结束骨架态').toBeGreaterThanOrEqual(2)
  })

  it('logtail：loadFiles 同步单飞 + filesGuard 判票，旧失败不得覆盖新列表', () => {
    const src = read('src/views/monitor/logtail/index.vue')
    const body = bodyOf(src, 'async function loadFiles()')
    expect(body).toMatch(/if \(filesLoading\.value\) return/)
    expect(body).toContain('const ticket = filesGuard.begin()')
    const checks = body.match(/filesGuard\.isCurrent\(ticket\)/g) || []
    expect(checks.length).toBeGreaterThanOrEqual(3)
  })

  it('oauth/ssoGrants/authRole：重试入口同步单飞且带 latest 判票', () => {
    for (const rel of [
      'src/views/system/user/profile/oauth.vue',
      'src/views/system/user/profile/ssoGrants.vue',
      'src/views/system/user/authRole.vue'
    ]) {
      const src = read(rel)
      expect(src, `${rel} 缺少 createLatestGuard`).toContain('createLatestGuard')
      expect(src, `${rel} 缺少同步单飞闸`).toMatch(/if \(loading\.value\) return/)
      expect(src, `${rel} 缺少判票`).toContain('loadGuard.isCurrent(ticket)')
    }
  })
})
