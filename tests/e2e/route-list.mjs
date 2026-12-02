/**
 * 全站路由清单（单一事实源）
 *
 * 为什么单独成文件：`collect-warnings.mjs`（11 类运行时信号采集）与 `a11y-full.mjs`
 * （全站无障碍巡检）此前各自内联了一份 57 条的路由表，后者注释写着"复制而不改原文件"。
 * 两份手抄清单必然漂移——往采集面加一条路由，无障碍巡检会**静默漏扫**（反向同理），
 * 而两边的汇总数字都正常，没人会发现覆盖面少了一页。
 *
 * 权威来源是后端 `getRouters` 组合结果（`/父目录path/子path`），不是手写猜测。
 * 静态猜测会命中 404 兜底页造成误报：例如 operlog 实为 `/system/log/operlog`，
 * backup/task 在 `/monitor` 下，about/help/changelog/shortcuts 在 `/tool` 下，
 * workbench 实为 `/workbench/index`。`/index` 与 `/user/profile/*` 为"隐藏但可直达"页，保留。
 *
 * 新增页面时**只改这里**；两套脚本都从本文件 import。
 */
export const ROUTES = [
  // 首页（隐藏但可直达）
  '/index',
  // 仪表盘 / 工作台
  '/dashboard',
  '/workbench/index',
  // 系统管理
  '/system/user',
  '/system/role',
  '/system/dept',
  '/system/menu',
  '/system/post',
  '/system/dict',
  // 字典数据页：静态隐藏路由 /system/dict-data/index/:dictId（带参可直达，轮2补捕）
  '/system/dict-data/index/1',
  '/system/config',
  '/system/notice',
  '/system/notice-center',
  '/system/file',
  // '/system/dashboard' 已移除（2026-10-02）：sys_menu 中不存在该路由，goto 必命中 404
  '/system/log/operlog',
  '/system/msg/channel',
  '/system/msg/template',
  '/system/msg/log',
  '/system/oauth/provider',
  '/system/oauth/client',
  '/system/report/index',
  '/system/report/sub',
  '/system/webHook/index',
  '/system/webHook/log',
  // 回收站（b437 补捕）：sys_menu 4210 是正式菜单页（component `system/recycle/index`，
  // perms `system:recycle:list` 发给 common），但清单里从来没登记 ⇒ a11y / 动作清单 /
  // 告警采集三套面都没扫过它。对账面报的是"缺口"，说明它是**真实页面而不是 404**。
  '/system/recycle',
  // 系统监控
  '/monitor/online',
  '/monitor/job',
  '/monitor/cache',
  '/monitor/audit-dashboard',
  '/monitor/ip-location',
  '/monitor/health',
  '/monitor/logininfor',
  '/monitor/logtail',
  '/monitor/observability',
  '/monitor/rateLimit',
  '/monitor/backup',
  '/monitor/task',
  '/monitor/frontendError',
  // API 令牌真实路由为 /tool/pat（sys_menu menu_id=3560 挂在 tool 目录下），2026-10-02 修正
  '/tool/pat',
  '/monitor/server',
  // 审批中心（2026-09-26 补捕：W-8 已办 / W-11 导出 / W-17 移动端 都落在此页，此前未纳入采集面）
  '/system/flow/todo',
  // 流程图设计器（b158 补捕）：`/system/flowDefinition` 是 sys_menu 的正式菜单页，此前只有
  // b157 的一次性探针，a11y / collect-warnings / action-inventory 三套共用清单都**看不见这一页**。
  // N-157-A 的常驻判据（main.mjs 功能 164）与这条路由同批落地——只补功能面不补清单，
  // 常驻覆盖仍然只有一页；只补清单不补功能面，这条链路的失败态仍然没有判据。
  '/system/flowDefinition',
  // —— b160 结清 N-159-B：b158 实测「从未被三套采集面扫过」的 10 页全部补入，
  // 对账面 knownMissing 同批清空（此后清单外页面由对账面直接判红，不再有"已登记缺口"缓冲）——
  '/system/tenant',
  '/system/log/auditChange',
  '/system/aiConfig',
  '/system/uploadConfig',
  '/system/dataRule',
  '/system/oauth/scimGroup',
  '/system/reportDataset',
  '/system/reportDashboard',
  '/monitor/aiHistory',
  '/monitor/alert',
  // 租户服务目录（b163 补捕）：菜单 3900/3627 挂在目录 3950（tenant-space）下，组件指向
  // system/tenant/{domain,nav}/index——**平台管理员的 getRouters 就有这两条**（b158 立项时
  // 把豁免理由写成"只出现在租户会话"是错的：差集当时就是从平台树展平的）。租户会话下
  // 目录 children=null 是设计内行为（system:tenant:domain: 在平台专属 perms 前缀清单，
  // sys_tenant_service.rs:104，防"菜单可见但请求一律 403"的假入口）。
  '/tenant-space/my-domain',
  '/tenant-space/my-nav',
  // 系统工具
  '/tool/build',
  '/tool/gen',
  '/tool/swagger',
  '/tool/http-debugger',
  '/tool/shortcuts',
  '/tool/help',
  '/tool/changelog',
  '/tool/about',
  // 报表看板与操作录制（b152 补捕：sys_menu 4130 / 4200 都是 `menu_type='C'`、`visible='0'`
  // 的正式菜单页，`/tool` 目录之下，本文件此前**从来没有这两条**——两页从建页起就在
  // a11y / collect-warnings / action-inventory 三套采集面之外，而 b152 恰好改了它们的
  // 失败态与删除闸（不是"为改动而加"，是补齐既有漏扫）。
  '/tool/reportBoard',
  '/tool/recording',
  // 个人中心（隐藏但可直达）
  '/user/profile/index',
  '/user/profile/msgPref',
  '/user/profile/oauth',
  '/user/profile/pat',
  '/user/profile/resetPwd',
  '/user/profile/totp',
  '/user/profile/userAvatar',
  '/user/profile/userInfo'
]

export default ROUTES

/**
 * —— 共享清单与后端菜单的对账（b159 收 N-158-A）——
 *
 * b158 实测：`getRouters` 返回 **60** 个真实页面，本清单只有 **59** 条 —— 差集 13，
 * 其中 10 页从建页起就没被 a11y / collect-warnings / action-inventory 任何一套扫过，
 * 而这件事**没有任何载体能量出来**（b157 的 N-157-A 只是这 10 页之一被偶然看见）。
 *
 * 这里放三样东西，全在清单自己的文件里（清单是唯一事实源，它的对账契约也在这里）：
 *  ① 纯函数 `flattenRouterPages` / `routeCoverageReport`：后端菜单树 ⇒ 页面路径集合，
 *     与本清单做归一化集合差。不写死任何后端形状之外的猜测。
 *  ② `ROUTE_COVERAGE_BASELINE`：差集的**上界**基线。每个成员都带一句"为什么可以暂时不在清单里"。
 *  ③ `coverageGateProblems`：棘轮判定（`--gate` 与 `--selftest` 共用同一份实现）——
 *     **新增缺口即红**（清单外多了一个谁都不认识的页面 = 三套采集面又瞎了一页），
 *     **结清不红**（knownMissing 里的页面补进了清单 ⇒ 提示从常量移除，减法永远允许），
 *     **豁免不计红**（差集里可解释的成员，逐条带理由）。
 *
 * 页面口径：`component` 是真实视图（不是 Layout / ParentView / InnerLink）的菜单节点；
 * 隐藏页也算页面（它们可直达），与 `hidden` 无关。
 */
const NON_PAGE_COMPONENTS = new Set(['Layout', 'ParentView', 'InnerLink'])

const normPath = (p) => String(p || '').replace(/^\/+|\/+$/g, '')

/**
 * 路径别名表：同一页面的两个路径在**归一化层**折叠（b164 收口对账豁免）。
 *
 * 此前 /dashboard/index（后端菜单真实页面）与 /dashboard（前端注册的父层路径）靠
 * exemptMissing + exemptExtra 两条**互指理由**人工解释——每次对账行都带着
 * 「缺口 1（豁免 1）」的常驻噪声，且两条理由互相引用（"见同一条理由"）。
 * 别名是归一化语义不是差集语义：归一后差集天然为空，豁免表不再为别名背书。
 * 新增别名时在此登记一行即可；对账两侧（后端页面 / 清单）都走 `canonicalPath`。
 */
export const PATH_ALIASES = {
  '/dashboard/index': '/dashboard'
}

/** 别名表运行时形态：键值两侧都按 normPath 归一（登记时可写带斜杠的自然形式，查表不靠运气） */
const CANONICAL_ALIASES = Object.fromEntries(Object.entries(PATH_ALIASES).map(([k, v]) => [normPath(k), normPath(v)]))

/** 对账比较两侧的唯一归一入口：先斜杠归一，再别名折叠 */
export function canonicalPath(p) {
  const n = normPath(p)
  return CANONICAL_ALIASES[n] || n
}

/** 后端 `getRouters` 的树 ⇒ 真实页面路径数组（保序，便于人读报告） */
export function flattenRouterPages(routers, parent = '') {
  const out = []
  for (const item of Array.isArray(routers) ? routers : []) {
    const full = parent ? `${parent}/${item.path}`.replace(/\/+/g, '/') : String(item.path || '')
    if (item.component && !NON_PAGE_COMPONENTS.has(item.component)) out.push(full)
    if (Array.isArray(item.children) && item.children.length > 0) {
      out.push(...flattenRouterPages(item.children, full))
    }
  }
  return out
}

/** 页面集合 vs 清单集合的归一化差集（missing = 后端有清单没有；extra = 清单有后端没有）。
 * 两侧都走 `canonicalPath`（斜杠归一 + 别名折叠）——同一页面的别名路径不制造假差集。 */
export function routeCoverageReport(pages, routes) {
  const routeSet = new Set(routes.map(canonicalPath))
  const pageSet = new Set(pages.map(canonicalPath))
  const missing = pages.filter((p) => !routeSet.has(canonicalPath(p)))
  const extra = routes.filter((r) => !pageSet.has(canonicalPath(r)))
  return { missing, extra }
}

export const ROUTE_COVERAGE_BASELINE = {
  /**
   * 后端有、清单没有，且**可以暂时没有**的页面：逐条带理由，缺理由=不是豁免。
   * b164 收口清零：最后一条 `/dashboard/index`（父层别名）改由 `PATH_ALIASES` 在
   * 归一化层折叠（别名是归一化语义，不是差集语义）——对账缺口 1→0，豁免表空。
   */
  exemptMissing: {},
  /**
   * 已知缺口的**上界**：b160 结清 N-159-B——原 10 页（tenant / auditChange / aiConfig /
   * uploadConfig / dataRule / scimGroup / reportDataset / reportDashboard / aiHistory / alert）
   * 已全部补进本清单，此数组**清空**。此后任何清单外页面都是"新增缺口"，由对账面直接判红；
   * 未来若再出现有意暂缓的页面，必须在这里逐条带理由登记，不得静默。
   */
  knownMissing: [],
  /** 清单有、后端菜单没有：全部是刻意保留的"隐藏但可直达/带参/别名"条目，逐条带理由。
   *  b164 起删除 `/dashboard` 条目：别名折叠后后端页面集合含 /dashboard（父层路径
   *  与真实页面在归一化层同键），它不再是"冗余"。冗余 12→11。 */
  exemptExtra: {
    '/index': '隐藏但可直达的首页（本文件头注"隐藏但可直达，保留"）',
    '/system/dict-data/index/1': '带参静态隐藏路由（轮 2 补捕的字典数据页）',
    '/monitor/server': '未挂菜单的服务监控页，直达可达',
    '/user/profile/index': '隐藏个人中心（可直达）',
    '/user/profile/msgPref': '隐藏个人中心子页',
    '/user/profile/oauth': '隐藏个人中心子页',
    '/user/profile/pat': '隐藏个人中心子页',
    '/user/profile/resetPwd': '隐藏个人中心子页',
    '/user/profile/totp': '隐藏个人中心子页',
    '/user/profile/userAvatar': '隐藏个人中心子页',
    '/user/profile/userInfo': '隐藏个人中心子页'
  }
}

/**
 * 豁免查找：键与路径都归一化后比对，且**理由必须是非空文本**——
 * 空理由的"豁免"不是豁免（第一次自检就抓到：键带前导斜杠、查找用归一化键 ⇒ 永远查不中，
 * "豁免不计红"两条当场红；归一化必须发生在**比较的两边**，不是一边）。
 */
export function exemptReasonOf(map, path) {
  const k = normPath(path)
  for (const [key, reason] of Object.entries(map || {})) {
    if (normPath(key) === k && String(reason).trim().length > 0) return reason
  }
  return null
}

/**
 * 棘轮判定（`--gate` 与 `--selftest` 共用；纯函数）。
 * 返回的四个数组都可能是空；`newMissing` / `newExtra` 非空 ⇒ 门禁红，
 * `closedMissing` / `closedExtra` 非空 ⇒ 只打 ℹ（结清是好事，常量该跟上）。
 */
export function coverageGateProblems(report, baseline = ROUTE_COVERAGE_BASELINE) {
  const knownMissing = new Set((baseline.knownMissing || []).map(normPath))
  const newMissing = report.missing.filter(
    (p) => !exemptReasonOf(baseline.exemptMissing || {}, p) && !knownMissing.has(normPath(p))
  )
  const closedMissing = (baseline.knownMissing || []).filter(
    (p) => !report.missing.some((m) => normPath(m) === normPath(p))
  )
  const newExtra = report.extra.filter((p) => !exemptReasonOf(baseline.exemptExtra || {}, p))
  const closedExtra = Object.keys(baseline.exemptExtra || {}).filter(
    (p) => !report.extra.some((m) => normPath(m) === normPath(p))
  )
  return { newMissing, newExtra, closedMissing, closedExtra }
}
