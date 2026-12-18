import router from '@/router'
import { ElMessageBox } from 'element-plus'
import { login, logout, getInfo } from '@/api/login'
import { getToken, setToken, removeToken } from '@/utils/auth'
import { isHttp, isEmpty } from '@/utils/validate'
import { clearAllApiCache } from '@/utils/apiCache'
import { purgeSessionSwCaches } from '@/utils/swCache'
import { clearAllSearchPersistence } from '@/composables/useSearchPersistence'
import { clearFilterSchemeCache } from '@/composables/useFilterSchemes'
import { resetCaptureForLogout } from '@/utils/opRecordingCapture'
import { clearDashboardLayout } from '@/views/dashboard/useDashboardLayout'
import { announceIdentityIfChanged, announceSessionEnded } from '@/utils/crossTab'
import { registerReloginHandler } from '@/utils/reloginHandler'
// b618：会话边界统一收口请求层模块级状态（旧 401 对话框/排队请求、每会话钳制提示）
import { resetSessionRequestState } from '@/utils/request'
import { clearPendingHandoff } from '@/utils/oauth'
import { errorHub } from '@/utils/errorHub'
import { resetFrontendErrorReporterSession } from '@/utils/frontendErrorReporter'
import useLockStore from '@/store/modules/lock'
import useSettingsStore from '@/store/modules/settings'
import usePermissionStore from '@/store/modules/permission'
import useDictStore from '@/store/modules/dict'
import useTagsViewStore from '@/store/modules/tagsView'
import useNotificationStore from '@/store/modules/notification'
import useNoticeStore from '@/store/modules/notice'
import useRecordingCommandStore from '@/store/modules/recordingCommand'
import defAva from '@/assets/images/profile.webp'
import i18n from '@/i18n'
import { resetPwdChrTypeForLogout, setPwdChrType } from '@/utils/passwordRule'

// b619：getInfo 内的强制改密 / 初始密码 / 密码过期提示属于"当前会话的一次提醒"。
// 放在模块级是因为这些提示框挂在 body 上，路由切换不会移除；登出/跨页签会话结束时
// 必须能按同一出口关闭并让迟到落定的确认失效（不得把新账号带去改密页）。
type PasswordPromptKind = 'force' | 'defaultPwd' | 'expired'
let sessionPromptEpoch = 0
let activePromptSeq = 0
let passwordPromptOpen = false

function closeSessionPasswordPrompt(): void {
  sessionPromptEpoch += 1
  if (!passwordPromptOpen) return
  passwordPromptOpen = false
  activePromptSeq += 1
  try {
    ElMessageBox.close()
  } catch {
    // 提示框已自行关闭 / 测试环境未提供 close：推进 epoch 已足以作废迟到确认
  }
}

function openSessionPasswordPrompt(kind: PasswordPromptKind, tokenAtStart: string | undefined): void {
  // 同一会话里 getInfo 可能再次执行（例如头像上传成功后刷新用户信息）：旧提示框还在时
  // 先关掉，避免同一提醒按调用次数叠框。
  if (passwordPromptOpen) {
    try {
      ElMessageBox.close()
    } catch {
      // ignore
    }
  }
  const epoch = sessionPromptEpoch
  const seq = ++activePromptSeq
  passwordPromptOpen = true
  const handle =
    kind === 'force'
      ? ElMessageBox.alert(i18n.global.t('user.forcePasswordChangeWarning'), i18n.global.t('user.securityTip'), {
          confirmButtonText: i18n.global.t('common.confirm'),
          type: 'warning',
          showClose: false
        })
      : ElMessageBox.confirm(
          i18n.global.t(kind === 'defaultPwd' ? 'user.initialPasswordWarning' : 'user.passwordExpiredWarning'),
          i18n.global.t('user.securityTip'),
          {
            confirmButtonText: i18n.global.t('common.confirm'),
            cancelButtonText: i18n.global.t('common.cancel'),
            type: 'warning'
          }
        )
  handle
    .then(() => {
      // 会话已结束/已切账号，或 prompt 打开期间令牌已变：旧框的确认不得驱动新会话导航
      if (epoch !== sessionPromptEpoch || getToken() !== tokenAtStart) return
      router.push({ name: 'Profile', params: { activeTab: 'resetPwd' } })
    })
    .catch(() => {})
    .finally(() => {
      if (seq === activePromptSeq) passwordPromptOpen = false
    })
}

interface UserState {
  token: string | undefined
  id: string | number
  name: string
  nickName: string
  avatar: string
  roles: string[]
  permissions: string[]
  /** 多租户 Phase 3：当前登录用户所属租户 ID（0 = 平台租户；用于平台/租户分层视图判定） */
  tenantId: number
  /**
   * 主部门名称（工作台「所属部门」的唯一数据来源）。
   *
   * 后端随 `getInfo` 一次下发（无部门 / 部门读取失败 ⇒ 缺省）；缺省落 `''`，
   * 由展示层回落到 `workbench.noDept` 文案 —— 与各 `showXxx` 同一套 fail-safe。
   */
  deptName: string
  /**
   * 业务列表页是否显示「所属租户」归属列
   *
   * 后端按 `[ui].show_tenant_column` 结合操作者租户上下文算好后随 `getInfo` 下发：
   * `auto`（默认）= 仅平台操作者可见 = 历史行为；`always` = 均可见；`never` = 均隐藏。
   * 默认 `false`（fail-safe：未取到用户信息时宁可不显示）。
   */
  showTenantColumn: boolean
  /**
   * 业务列表页是否显示「按租户筛选」入口
   *
   * 后端按 `[ui].tenant_filter` 结合操作者租户上下文算好后随 `getInfo` 下发：
   * `off`（默认）= 不提供入口 = 历史行为；`platform` = 仅平台操作者；`always` = 均可见。
   * 默认 `false`（fail-safe：未取到用户信息时宁可不显示）。
   */
  showTenantFilter: boolean
  /**
   * 用户管理页是否显示「匿名化（GDPR）」入口。
   *
   * 后端按能力位 `privacy.user_erasure` 结合操作者租户上下文算好后随 `getInfo` 下发：
   * `off`（默认）或非平台操作者 = 不提供入口 = 历史行为。
   * 默认 `false`（fail-safe：未取到用户信息时宁可不显示）。
   */
  showUserErasure: boolean
  /**
   * 个人中心是否显示「通行密钥（Passkey）」页签。
   *
   * 后端按能力位 `auth.webauthn`（与 WebAuthn 端点守卫**同一判据**）算好后随 `getInfo` 下发：
   * `off`（默认）= 隐藏页签 = 历史行为（关闭态端点一律 404，显示即假入口）。
   * 默认 `false`（fail-safe：未取到用户信息时宁可不显示）。
   */
  showPasskey: boolean
  /**
   * 个人中心是否显示「API 访问令牌（PAT）」页签。
   *
   * 后端按 `[pat].enabled` 算好后随 `getInfo` 下发：关闭态 PAT 自助端点失去意义
   * （鉴权层对 ybt_ 令牌一律 401），显示即假入口。
   * 默认 `false`（fail-safe：未取到用户信息时宁可不显示）。
   */
  showPat: boolean
  /**
   * 个人中心是否显示「已授权应用（SSO Grants）」页签。
   *
   * 后端按 `[sso].enabled` 算好后随 `getInfo` 下发：SSO 关闭时 OIDC 端点不注册。
   * 默认 `false`（fail-safe）。
   */
  showSsoGrants: boolean
  /**
   * 角色管理是否显示「字段权限」按钮。
   *
   * 后端按 fieldperm 开关链（平台 sys_config 开关 + 租户能力位，与矩阵接口守卫同源）
   * 算好后随 `getInfo` 下发。默认 `false`（fail-safe）。
   */
  showFieldPerm: boolean
  /**
   * B4 强制改密（路由守卫拦截依据）。
   *
   * 后端按强改开关 `sys.user.forceFirstLoginChangePwd`（默认 false）+（初始密码未改 ||
   * 密码过期）算好后随 `getInfo` 下发，前端只消费不推断。`false`/缺省 = 零行为变化。
   * 为 true 时路由守卫仅放行个人资料页（改密），改密成功后旧 token 失效强制重登，
   * 重登后 getInfo 标志已清除 → 自然放行（闭环无需额外状态清理）。
   */
  mustChangePassword: boolean
}

const useUserStore = defineStore('user', {
  state: (): UserState => ({
    token: getToken(),
    id: '',
    name: '',
    nickName: '',
    avatar: '',
    roles: [],
    permissions: [],
    tenantId: 0,
    deptName: '',
    showTenantColumn: false,
    showTenantFilter: false,
    showUserErasure: false,
    showPasskey: false,
    showPat: false,
    showSsoGrants: false,
    showFieldPerm: false,
    mustChangePassword: false
  }),
  actions: {
    // 登录
    // P0-4 修复：`totpCode` 必须透传（否则 TOTP 二次验证永远无法完成，详见 `api/login.ts`）
    async login(userInfo: { username: string; password: string; code: string; uuid: string; totpCode?: string }) {
      const username = userInfo.username.trim()
      const { password, code, uuid, totpCode } = userInfo
      const res = await login(username, password, code, uuid, totpCode)
      // P2 修复: 不再 try/catch 吞错。request.ts 拦截器已统一弹错误提示，
      // 此处让错误向上抛出，使 login.vue 的 .catch() 能正确触发（重置 loading、刷新验证码）
      this.applyLoginToken(res.token)
    },
    /**
     * 登录成功后的令牌落地（密码登录与 WebAuthn / Passkey 登录共用同一套后置动作）。
     *
     * 各登录方式（密码 / passkey）只负责拿到 token，此后的写 token、解锁锁屏、
     * 初始化 WebSocket 通知均在此收敛，避免多套登录链路各自实现而漂移。
     */
    applyLoginToken(token: string) {
      // b115：登录成功即清掉 SW 层可能与"上一个凭据"绑定的缓存。
      // 与内存层 `clearAllApiCache()` 同一条纪律（换账号不得看到上一账号的数据），
      // 区别只是这一层住在浏览器进程里，store 的清理摸不到它。
      void purgeSessionSwCaches()
      setToken(token)
      this.token = token
      useLockStore().unlockScreen()
      // b351：会话级密码复杂度档位随会话终结（跨账号残留窗口 → B 按弱档校验）
      resetPwdChrTypeForLogout()
      // P2 修复: 登录成功后立即初始化 WebSocket 通知连接。main.ts 挂载时的 init() 因无 token 早退，
      // 必须在此 token 已写入后再触发，否则不刷新页面则实时通知/铃铛角标不生效。
      useNotificationStore().init()
    },
    // 获取用户信息
    async getInfo() {
      const tokenAtStart = getToken()
      const res = await getInfo()
      // b616：请求在途期间若已登出/切换账号，旧响应不得再写用户态（否则旧 roles/权限/身份
      // 会覆盖新会话或回流到已登出的 store，配合路由就绪位还可能带出上一账号菜单）。
      // 令牌未变（含单测里稳定返回空串的桩）才落库。
      if (getToken() !== tokenAtStart) return res
      // b274（W-2）：`user`/`roles`/`permissions` 是 200 分支的必要契约——此前 `res.user`
      // 未判空，契约漂移时 `user.avatar` 直接 TypeError（守卫兜底落到通用 /500，
      // 无精确诊断）。按契约 fail-fast：缺字段即明确报错，由守卫归一处理。
      const user = res.user
      if (!user || typeof user !== 'object') {
        throw new Error('[getInfo] 响应缺少 user 字段（契约漂移）')
      }
      const permissions = Array.isArray(res.permissions) ? res.permissions : []
      let avatar = user.avatar || ''
      if (!isHttp(avatar)) {
        if (isEmpty(avatar)) {
          // 头像为空 → 使用本地默认头像
          avatar = defAva
        } else {
          // 防御历史脏数据：DB 中 avatar 已带 baseURL 前缀时不再重复拼接（避免 /dev-api/dev-api/...）
          const baseApi = import.meta.env.VITE_APP_BASE_API as string
          if (baseApi && avatar.startsWith(baseApi)) {
            // 已带前缀，保持原值
          } else {
            avatar = baseApi + avatar
          }
        }
      }
      if (res.roles && res.roles.length > 0) {
        // 验证返回的roles是否是一个非空数组
        this.roles = res.roles
        this.permissions = permissions
      } else {
        this.roles = ['ROLE_DEFAULT']
        // b619：无角色分支必须同步清空权限，不能保留 getInfo 再次调用前的旧 permissions
        // （否则"无角色"与"仍有权限"同时成立，前端按钮/路由权限判定会放行陈旧权限）
        this.permissions = []
      }
      this.id = user.userId || ''
      // b122：身份确定后通知其他标签页。换账号时令牌 Cookie 是共享的，另一个标签页
      // 若不重载就会拿着新令牌按旧账号的 roles/permissions 继续渲染（跨身份数据混用）。
      // 同 id 时 announce 内部不写盘，冷加载不会反复打扰其他标签页。
      announceIdentityIfChanged(String(this.id))
      this.name = user.userName || ''
      this.nickName = user.nickName || ''
      this.avatar = avatar
      // 多租户 Phase 3：租户归属随 getInfo 一次带回（0 = 平台租户）
      this.tenantId = Number(user.tenantId ?? 0)
      // 主部门名：与 user/roles 同一次 getInfo 下发（后端已按 dept_id 查回），
      // 缺字段视为无部门（fail-safe ⇒ 展示层回落"未分配部门"）
      this.deptName = res.deptName || ''
      // 归属列展示开关：后端已按 [ui].show_tenant_column + 操作者租户算好，
      // 此处只做落库（缺字段视为 false，fail-safe）
      this.showTenantColumn = res.showTenantColumn === true
      // 「按租户筛选」入口开关：同样由后端算好，前端只落库（缺字段视为 false，fail-safe）
      this.showTenantFilter = res.showTenantFilter === true
      // 「匿名化（GDPR）」入口开关：由后端按能力位 privacy.user_erasure + 平台归属算好，
      // 前端只落库（缺字段视为 false，fail-safe ⇒ 默认不显示入口）
      this.showUserErasure = res.showUserErasure === true
      // 「通行密钥（Passkey）」页签开关：由后端按能力位 auth.webauthn 算好（与端点守卫同一判据），
      // 前端只落库（缺字段视为 false，fail-safe ⇒ 默认不显示页签、不探测端点）
      this.showPasskey = res.showPasskey === true
      // 「API 访问令牌（PAT）」页签开关：由后端按 [pat].enabled 算好，前端只落库
      // （缺字段视为 false，fail-safe ⇒ 默认不显示页签）
      this.showPat = res.showPat === true
      // 「已授权应用（SSO Grants）」页签开关：由后端按 [sso].enabled 算好，前端只落库
      this.showSsoGrants = res.showSsoGrants === true
      // 「字段权限」按钮开关：由后端按 fieldperm 开关链（与矩阵接口守卫同源）算好，前端只落库
      this.showFieldPerm = res.showFieldPerm === true
      // B4 强制改密标志：后端按强改开关 +（初始密码未改 || 密码过期）算好下发，
      // 前端只落库（缺字段视为 false，fail-safe ⇒ 开关关闭时零行为变化）
      this.mustChangePassword = res.mustChangePassword === true
      // 密码字符规则的会话落库只有 `setPwdChrType` 这一条来路（它同时推进内存镜像并消费写入结局）；
      // 这里再写一次就是第二份无人消费结局的写入点。
      setPwdChrType(res.pwdChrtype || '0')
      /* B4 强制改密：开关开启时不可跳过（区别于下方软提示 confirm），只引导到改密页 */
      if (this.mustChangePassword) {
        openSessionPasswordPrompt('force', tokenAtStart)
      } else {
        /* 初始密码提示（开关未开启时的软提示，保持历史行为） */
        if (res.isDefaultModifyPwd) {
          openSessionPasswordPrompt('defaultPwd', tokenAtStart)
        } else if (res.isPasswordExpired) {
          /* 过期密码提示 */
          openSessionPasswordPrompt('expired', tokenAtStart)
        }
      }
      return res
      // P2 修复: 不再 try/catch 吞错。request.ts 拦截器已统一弹错误提示，
      // 此处让错误向上抛出，使 permission.ts 的 catch 能正确触发（跳转登录页）
    },
    // 退出系统
    // 使用 finally 块确保无论登出请求成功失败都清理本地 token 和状态，
    // 避免 logOut 失败导致 token 未清理的死锁问题（P0-61）
    async logOut(reason: 'logout' | 'expired' = 'logout') {
      try {
        await logout()
      } catch {
        // 忽略登出请求错误，继续清理本地状态
      } finally {
        this.clearLocalSession()
        // b122：会话结束必须让同浏览器的其他标签页知道。令牌在 Cookie 里，
        // 它的变化不触发 storage 事件——没有这条显式广播，另一个标签页会带着
        // "已登录"的界面继续用被吊销的令牌发请求，直到各自撞上 401 才被动收场。
        announceSessionEnded(reason)
      }
    },
    /**
     * 纯本地会话收尾（b122 从 logOut 的 finally 抽出）。
     *
     * 两个消费方：`logOut()`（远程登出 + 本地收尾 + 广播）与跨标签页的
     * `session-ended` 处理器（对方已经删了令牌，再发一次远程登出只会换来 401）。
     * 合在一处是为了让"登出要清哪些东西"永远只有一份清单——拆成两份时，
     * 新增一项清理（比如将来某个缓存）必然有一边漏掉。
     */
    clearLocalSession() {
      // P0 修复: 登出时主动断开 WebSocket 连接并清理通知状态
      // 否则 WS 会继续用旧 token 重连（失败循环），且通知列表/未读数会残留到下次登录
      const notifStore = useNotificationStore()
      notifStore.disconnect()
      notifStore.clearAll()
      // P0 修复: 清理通知公告共享状态（顶部列表 + 未读数 + 已读 ID）
      useNoticeStore().clearAll()
      // 录制快捷命令是个人数据：清空并推进 epoch，防止在途请求把上个账号的命令写回
      useRecordingCommandStore().clearLocal()
      // 清理动态路由，防止权限泄漏（P0-60）
      usePermissionStore().resetRoutes()
      // b343：锁屏态必须一并解除——锁屏守卫（permission.ts）排在登录白名单**之前**，
      // isLock 残留时任何 goLogin 都会被弹回 /lock：跨页签 session-ended（本函数是
      // 它的唯一清理出口）走到这里时 token 已清，锁屏页的解锁接口必然 401，
      // 用户卡死在锁屏页。本页登出同走此出口，登出后停在锁屏页同样不合理。
      useLockStore().unlockScreen()
      // b619：密码类提示框属于上一会话，必须随会话结束关闭并作废迟到确认
      closeSessionPasswordPrompt()
      // b618：旧 401 对话框/排队请求按会话结束收口，每会话一次的分页钳制提示复位；
      // 放在本地态清理链内，跨页签 session-ended 与远程登出共用同一份清理清单。
      resetSessionRequestState()
      // b621：待绑定 OAuth handoff 是跨会话一次性凭据，会话结束必须丢弃；
      // 问题监控列表与遥测缓冲同属当前登录者，残留会把上个账号的错误带给下个账号
      clearPendingHandoff()
      errorHub.clear()
      resetFrontendErrorReporterSession()
      this.token = ''
      this.roles = []
      this.permissions = []
      // 清理用户信息
      this.id = ''
      this.name = ''
      this.nickName = ''
      this.avatar = ''
      // 多租户 Phase 3：清理租户归属，避免切换账号后残留（P0-60 同类权限泄漏问题）
      this.tenantId = 0
      // 部门名同样属于"上一个账号"的信息，切换账号后不得残留
      this.deptName = ''
      this.showTenantColumn = false
      this.showTenantFilter = false
      this.showUserErasure = false
      this.showPasskey = false
      this.showPat = false
      this.showSsoGrants = false
      this.showFieldPerm = false
      // b619：强制改密标志是上一账号的授权态，残留会让下个账号在路由守卫里被带去改密页
      this.mustChangePassword = false
      // 清理字典缓存
      useDictStore().cleanDict()
      // 清理全局共享数据 API 缓存（部门树 / 菜单树 / 配置参数等）
      // 防止切换账号后看到上一个账号权限范围内的数据
      clearAllApiCache()
      // b305：搜索条件持久化键不含 uid（search-persist:{pageKey}）——不清则下个账号
      // 打开同页自动恢复上一个账号的筛选条件（跨账号操作上下文泄漏）
      clearAllSearchPersistence()
      // b628：个人筛选方案是服务端按账号隔离的数据，本地会话缓存必须随登出清空，
      // 防止下一个账号在列表页菜单里看到上个账号的方案名。
      clearFilterSchemeCache()
      // b326：user-prefs 同样是不含 uid 的全局单键，且 settings store 的 userPrefs 是
      // 模块级 const（切号不重载）——不清则账号 B 沿用 A 的列显隐/水印/密度/时区/快捷键
      useSettingsStore().resetUserPrefs()
      // b333：layout-setting 与 user-prefs 在 b305 被并列判为"设计内跨账号偏好"，
      // b326 推翻了 user-prefs 那一半（模块级 const 内存断面），这里补齐 layout-setting
      // 的孪生副本——否则账号 B 继承 A 的主题/导航/标签页/固定头部等 11 项布局设置
      useSettingsStore().resetLayoutSettings()
      // b332：仪表盘布局也是不含 uid 的全局单键（dashboard-layout）——不清则下个
      // 账号进入仪表盘读到上个账号的卡片顺序/显隐（b305/b326 同族漏网）
      clearDashboardLayout()
      // b305：录制开关是会话绑定态（recordingId 归属发起账号）——残留会让下个账号
      // 看到上个账号的"在录"徽标（后续请求 403/404，界面错乱）
      resetCaptureForLogout()
      // b115：SW 的 Cache Storage 是这条纪律的第二个断面——它跨刷新、跨会话存活，
      // 旧规则连 `no-store` 的 API 响应与受鉴权的上传预览图都存了（见 utils/swCache.ts）
      void purgeSessionSwCaches()
      // 清理 tagsView
      useTagsViewStore().delAllViews()
      removeToken()
    }
  }
})

// b124：把登出动作注入 request 的 401 对话框（反向依赖会让 user -> api/login -> request -> user 成环）
registerReloginHandler(() => useUserStore().logOut())

export default useUserStore
