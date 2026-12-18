import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// ---- Mock collaborators so only the user store's own logic runs ----
const {
  api,
  auth,
  cacheSessionSet,
  setPwdChrType,
  clearAllApiCache,
  clearSearchPersistence,
  clearDashboardLayout,
  resetCaptureForLogout,
  elConfirm,
  elAlert,
  elClose,
  resetSessionRequestState,
  clearPendingHandoff,
  errorHubClear,
  resetFrontendErrorReporterSession,
  routerPush,
  i18nT,
  crossTab,
  collaborators
} = vi.hoisted(() => {
  const lockStore = { unlockScreen: vi.fn() }
  const notifStore = { init: vi.fn(), disconnect: vi.fn(), clearAll: vi.fn() }
  const permissionStore = { resetRoutes: vi.fn() }
  const dictStore = { cleanDict: vi.fn() }
  const tagsViewStore = { delAllViews: vi.fn() }
  const noticeStore = { clearAll: vi.fn() }
  const settingsStore = { resetUserPrefs: vi.fn(), resetLayoutSettings: vi.fn() }
  return {
    api: {
      login: vi.fn(),
      logout: vi.fn(),
      getInfo: vi.fn()
    },
    auth: { getToken: vi.fn(), setToken: vi.fn(), removeToken: vi.fn() },
    cacheSessionSet: vi.fn(),
    setPwdChrType: vi.fn(),
    resetPwdChrTypeForLogout: vi.fn(),
    clearAllApiCache: vi.fn(),
    clearSearchPersistence: vi.fn(),
    clearDashboardLayout: vi.fn(),
    resetCaptureForLogout: vi.fn(),
    elConfirm: vi.fn(() => Promise.resolve()),
    elAlert: vi.fn(() => Promise.resolve()),
    elClose: vi.fn(),
    // b618：会话边界统一收口请求层 401 对话框/队列/钳制提示状态
    resetSessionRequestState: vi.fn(),
    // b621：会话边界清理 OAuth 待绑定 handoff、问题监控列表与遥测缓冲
    clearPendingHandoff: vi.fn(),
    errorHubClear: vi.fn(),
    resetFrontendErrorReporterSession: vi.fn(),
    routerPush: vi.fn(),
    i18nT: vi.fn((k: string) => k),
    crossTab: { announceIdentityIfChanged: vi.fn(), announceSessionEnded: vi.fn() },
    collaborators: { lockStore, notifStore, permissionStore, dictStore, tagsViewStore, noticeStore, settingsStore }
  }
})

vi.mock('@/api/login', () => api)
vi.mock('@/utils/auth', () => auth)
// b618：user store 在会话边界调用请求层收口；不 mock 会把真实 axios 栈拖进本单测
vi.mock('@/utils/request', () => ({ resetSessionRequestState }))
vi.mock('@/utils/oauth', () => ({ clearPendingHandoff }))
vi.mock('@/utils/errorHub', () => ({ errorHub: { clear: errorHubClear } }))
vi.mock('@/utils/frontendErrorReporter', () => ({ resetFrontendErrorReporterSession }))
vi.mock('@/utils/crossTab', () => crossTab)
vi.mock('@/utils/passwordRule', () => ({
  setPwdChrType,
  resetPwdChrTypeForLogout: vi.fn()
}))
vi.mock('@/utils/apiCache', () => ({ clearAllApiCache }))
// b305：登出清理链的两个新成员（键族/会话态清理）与 clearAllApiCache 同一 mock 纪律
vi.mock('@/composables/useSearchPersistence', () => ({ clearAllSearchPersistence: clearSearchPersistence }))
vi.mock('@/utils/opRecordingCapture', () => ({ resetCaptureForLogout }))
vi.mock('@/views/dashboard/useDashboardLayout', () => ({ clearDashboardLayout }))
vi.mock('@/plugins/cache', () => ({ default: { session: { set: cacheSessionSet } } }))
vi.mock('element-plus', () => ({ ElMessageBox: { confirm: elConfirm, alert: elAlert, close: elClose } }))
vi.mock('@/router', () => ({ default: { push: routerPush } }))
vi.mock('@/i18n', () => ({ default: { global: { t: i18nT } } }))
vi.mock('@/assets/images/profile.webp', () => ({ default: '/default-avatar.png' }))

vi.mock('@/store/modules/lock', () => ({
  default: () => collaborators.lockStore,
  useLockStore: () => collaborators.lockStore
}))
vi.mock('@/store/modules/notification', () => ({
  default: () => collaborators.notifStore,
  useNotificationStore: () => collaborators.notifStore
}))
vi.mock('@/store/modules/permission', () => ({
  default: () => collaborators.permissionStore,
  usePermissionStore: () => collaborators.permissionStore
}))
// b326：登出清理链新增 settings store 的偏好复位（user-prefs 全局单键跨账号串配置）
vi.mock('@/store/modules/settings', () => ({
  default: () => collaborators.settingsStore,
  useSettingsStore: () => collaborators.settingsStore
}))
vi.mock('@/store/modules/dict', () => ({
  default: () => collaborators.dictStore,
  useDictStore: () => collaborators.dictStore
}))
vi.mock('@/store/modules/tagsView', () => ({
  default: () => collaborators.tagsViewStore,
  useTagsViewStore: () => collaborators.tagsViewStore
}))
vi.mock('@/store/modules/notice', () => ({
  default: () => collaborators.noticeStore,
  useNoticeStore: () => collaborators.noticeStore
}))

import useUserStore from './user'

function flush() {
  return new Promise((r) => setTimeout(r, 0))
}

describe('store/modules/user', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    auth.getToken.mockReturnValue('')
    api.login.mockReset()
    api.logout.mockReset()
    api.getInfo.mockReset()
    auth.setToken.mockClear()
    auth.removeToken.mockClear()
    cacheSessionSet.mockClear()
    setPwdChrType.mockClear()
    clearAllApiCache.mockClear()
    elConfirm.mockClear().mockImplementation(() => Promise.resolve())
    elAlert.mockClear().mockImplementation(() => Promise.resolve())
    elClose.mockClear()
    resetSessionRequestState.mockClear()
    clearPendingHandoff.mockClear()
    errorHubClear.mockClear()
    resetFrontendErrorReporterSession.mockClear()
    routerPush.mockClear()
    collaborators.lockStore.unlockScreen.mockClear()
    collaborators.notifStore.init.mockClear()
    collaborators.notifStore.disconnect.mockClear()
    collaborators.notifStore.clearAll.mockClear()
    collaborators.permissionStore.resetRoutes.mockClear()
    collaborators.dictStore.cleanDict.mockClear()
    collaborators.tagsViewStore.delAllViews.mockClear()
    collaborators.noticeStore.clearAll.mockClear()
    collaborators.settingsStore.resetUserPrefs.mockClear()
    collaborators.settingsStore.resetLayoutSettings.mockClear()
    crossTab.announceIdentityIfChanged.mockClear()
    crossTab.announceSessionEnded.mockClear()
    vi.stubEnv('VITE_APP_BASE_API', '/dev-api')
  })

  it('token state is seeded from getToken() at store creation', () => {
    auth.getToken.mockReturnValue('seed-token')
    const store = useUserStore()
    expect(store.token).toBe('seed-token')
  })

  it('login trims username, dispatches api, persists token, unlocks screen and inits notifications', async () => {
    api.login.mockResolvedValue({ token: 'abc123' })
    const store = useUserStore()
    await store.login({ username: '  admin  ', password: 'pw', code: '9', uuid: 'u1' })
    // P0-4：第 5 个参数是 totpCode（本次未提供 ⇒ undefined；见下一条用例）
    expect(api.login).toHaveBeenCalledWith('admin', 'pw', '9', 'u1', undefined)
    expect(auth.setToken).toHaveBeenCalledWith('abc123')
    expect(store.token).toBe('abc123')
    expect(collaborators.lockStore.unlockScreen).toHaveBeenCalled()
    expect(collaborators.notifStore.init).toHaveBeenCalled()
  })

  // P0-4 回归（第十八批）：TOTP 第二步必须把 `totpCode` 透传到 api.login，
  // 否则后端恒返回 1003（且该码不弹 Toast）⇒ 用户"点了登录没反应"。
  it('login forwards totpCode to api.login (TOTP 二次验证链路)', async () => {
    api.login.mockResolvedValue({ token: 'totp-token' })
    const store = useUserStore()
    await store.login({ username: 'admin', password: 'pw', code: '9', uuid: 'u1', totpCode: '123456' })
    expect(api.login).toHaveBeenCalledWith('admin', 'pw', '9', 'u1', '123456')
    expect(store.token).toBe('totp-token')
  })

  it('login rejects upward when the api call fails (no silent swallow)', async () => {
    api.login.mockRejectedValue(new Error('bad creds'))
    const store = useUserStore()
    await expect(store.login({ username: 'a', password: 'b', code: 'c', uuid: 'd' })).rejects.toThrow('bad creds')
    expect(auth.setToken).not.toHaveBeenCalled()
  })

  it('getInfo stores non-empty roles + permissions and returns res', async () => {
    api.getInfo.mockResolvedValue({
      user: { userId: 7, userName: 'bob', nickName: 'Bobby', avatar: '' },
      roles: ['admin'],
      permissions: ['a:b'],
      pwdChrtype: '2'
    })
    const store = useUserStore()
    const res = await store.getInfo()
    expect(res.permissions).toEqual(['a:b'])
    expect(store.roles).toEqual(['admin'])
    expect(store.permissions).toEqual(['a:b'])
    expect(store.id).toBe(7)
    expect(store.name).toBe('bob')
    expect(store.nickName).toBe('Bobby')
    // empty avatar -> local default asset
    expect(store.avatar).toBe('/default-avatar.png')
    // 会话键 `pwdChrtype` 只有 `setPwdChrType` 一条来路（它会消费写入结局）；
    // store 自己再写一次 = 第二份没人接住结局的写入点 ⇒ 必须 0 次
    expect(cacheSessionSet).not.toHaveBeenCalled()
    expect(setPwdChrType).toHaveBeenCalledWith('2')
  })

  it('b616 getInfo 在途令牌变化：旧响应直接丢弃，不写用户态也不广播身份', async () => {
    let releaseInfo!: (value: unknown) => void
    api.getInfo.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseInfo = resolve
      })
    )
    auth.getToken.mockReturnValue('old-token')
    const store = useUserStore()
    const pending = store.getInfo()
    auth.getToken.mockReturnValue('new-token')
    releaseInfo({
      user: { userId: 7, userName: 'old-user', nickName: 'Old' },
      roles: ['admin'],
      permissions: ['a:b']
    })
    const res = await pending
    expect(res.roles).toEqual(['admin'])
    expect(store.roles).toEqual([])
    expect(store.permissions).toEqual([])
    expect(store.id).toBe('')
    expect(crossTab.announceIdentityIfChanged).not.toHaveBeenCalled()
  })

  // b174：主部门名随 getInfo 一次下发（工作台「所属部门」的唯一数据来源——此前后端
  // 从未下发该字段，而前端一直在读 `userStore.deptName`，有部门的用户也恒显示"未分配部门"）。
  // 缺字段 ⇒ ''（fail-safe，展示层回落 noDept 文案）；登出必须清（切换账号不得残留）
  it('getInfo stores deptName and clearLocalSession wipes it', async () => {
    const store = useUserStore()
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], deptName: '研发部门' })
    await store.getInfo()
    expect(store.deptName).toBe('研发部门')

    // 无部门的用户 / 后端未下发 ⇒ 空串而不是 undefined（模板里不得渲染出 "undefined"）
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'] })
    await store.getInfo()
    expect(store.deptName).toBe('')

    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], deptName: '研发部门' })
    await store.getInfo()
    await store.logOut()
    expect(store.deptName, '登出不得把上一个账号的部门留给下一个账号').toBe('')
  })

  // 多租户 Phase 3 / F-6：[ui].show_tenant_column 的展示决策由后端算好下发，
  // store 只做落库；缺字段必须视为 false（fail-safe，宁可不显示归属列）
  it('getInfo maps showTenantColumn from the server decision (missing -> false)', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showTenantColumn: true })
    const store = useUserStore()
    await store.getInfo()
    expect(store.showTenantColumn).toBe(true)

    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'] })
    await store.getInfo()
    expect(store.showTenantColumn).toBe(false)

    // 非布尔真值不得被当成 true（严格 === true）
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showTenantColumn: 'true' })
    await store.getInfo()
    expect(store.showTenantColumn).toBe(false)
  })

  // 多租户 Phase 3：[ui].tenant_filter 的「按租户筛选」入口同样由后端算好下发，
  // store 只做落库；缺字段必须视为 false（fail-safe，宁可不显示入口）
  it('getInfo maps showTenantFilter from the server decision (missing -> false)', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showTenantFilter: true })
    const store = useUserStore()
    await store.getInfo()
    expect(store.showTenantFilter).toBe(true)

    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'] })
    await store.getInfo()
    expect(store.showTenantFilter).toBe(false)

    // 非布尔真值不得被当成 true（严格 === true）
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showTenantFilter: 1 })
    await store.getInfo()
    expect(store.showTenantFilter).toBe(false)
  })

  // GDPR 用户匿名化：能力位 privacy.user_erasure + 平台归属由后端算好后随 getInfo 下发，
  // store 只做落库；缺字段必须视为 false（fail-safe，宁可不显示入口），
  // 并断言 reset 会清理它（避免切换账号后残留入口）
  it('getInfo maps showUserErasure from the server decision (missing -> false) and reset clears it', async () => {
    const store = useUserStore()
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showUserErasure: true })
    await store.getInfo()
    expect(store.showUserErasure).toBe(true)

    // reset 必须清理（否则切换账号后仍显示"匿名化"入口）
    await store.logOut()
    expect(store.showUserErasure).toBe(false)

    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'] })
    await store.getInfo()
    expect(store.showUserErasure).toBe(false)

    // 非布尔真值不得被当成 true（严格 === true）
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showUserErasure: 'yes' })
    await store.getInfo()
    expect(store.showUserErasure).toBe(false)
  })

  // 通行密钥（Passkey）：能力位 auth.webauthn 由后端算好后随 getInfo 下发，
  // store 只做落库；缺字段必须视为 false（fail-safe ⇒ 不显示页签、不探测端点），
  // 并断言 reset 会清理它（避免切换账号后残留页签）
  it('getInfo maps showPasskey from the server decision (missing -> false) and reset clears it', async () => {
    const store = useUserStore()
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showPasskey: true })
    await store.getInfo()
    expect(store.showPasskey).toBe(true)

    // reset 必须清理（否则切换账号后仍显示通行密钥页签 ⇒ 端点 404 假入口）
    await store.logOut()
    expect(store.showPasskey).toBe(false)

    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'] })
    await store.getInfo()
    expect(store.showPasskey).toBe(false)

    // 非布尔真值不得被当成 true（严格 === true）
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], showPasskey: 1 })
    await store.getInfo()
    expect(store.showPasskey).toBe(false)
  })

  it('getInfo falls back to ROLE_DEFAULT when roles empty (and skips permissions)', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: [], permissions: undefined })
    const store = useUserStore()
    await store.getInfo()
    expect(store.roles).toEqual(['ROLE_DEFAULT'])
    expect(store.permissions).toEqual([])
    expect(store.id).toBe('')
    expect(store.name).toBe('')
    // no pwdChrtype -> default '0'（同样只经 setPwdChrType 落库，store 不自行写会话键）
    expect(cacheSessionSet).not.toHaveBeenCalled()
    expect(setPwdChrType).toHaveBeenCalledWith('0')
  })

  it('b619 无角色分支必须清空已有权限（不得保留上一次 getInfo 的 permissions）', async () => {
    api.getInfo.mockResolvedValue({ user: { userId: 7 }, roles: ['admin'], permissions: ['system:user:list'] })
    const store = useUserStore()
    await store.getInfo()
    expect(store.permissions).toEqual(['system:user:list'])

    api.getInfo.mockResolvedValue({ user: { userId: 7 }, roles: [], permissions: ['system:user:list'] })
    await store.getInfo()
    expect(store.roles).toEqual(['ROLE_DEFAULT'])
    expect(store.permissions, '无角色时旧权限必须归零，否则前端按钮判定放行陈旧权限').toEqual([])
  })

  it('getInfo keeps an absolute http avatar untouched', async () => {
    api.getInfo.mockResolvedValue({
      user: { avatar: 'https://cdn/x.png' },
      roles: ['r']
    })
    const store = useUserStore()
    await store.getInfo()
    expect(store.avatar).toBe('https://cdn/x.png')
  })

  it('getInfo does not double-prefix an avatar that already carries baseApi', async () => {
    api.getInfo.mockResolvedValue({ user: { avatar: '/dev-api/uploads/pic.png' }, roles: ['r'] })
    const store = useUserStore()
    await store.getInfo()
    expect(store.avatar).toBe('/dev-api/uploads/pic.png')
  })

  it('getInfo prefixes a relative avatar with baseApi', async () => {
    api.getInfo.mockResolvedValue({ user: { avatar: '/uploads/pic.png' }, roles: ['r'] })
    const store = useUserStore()
    await store.getInfo()
    expect(store.avatar).toBe('/dev-api/uploads/pic.png')
  })

  it('getInfo prompts for initial-password change and routes to reset on confirm', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], isDefaultModifyPwd: true })
    const store = useUserStore()
    await store.getInfo()
    expect(elConfirm).toHaveBeenCalled()
    await flush()
    expect(routerPush).toHaveBeenCalledWith({ name: 'Profile', params: { activeTab: 'resetPwd' } })
  })

  it('getInfo warns on expired password only when initial-password flag is false', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], isDefaultModifyPwd: false, isPasswordExpired: true })
    const store = useUserStore()
    await store.getInfo()
    expect(elConfirm).toHaveBeenCalledTimes(1)
    await flush()
    expect(routerPush).toHaveBeenCalledWith({ name: 'Profile', params: { activeTab: 'resetPwd' } })
  })

  it('getInfo shows no prompt when password is fine', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], isDefaultModifyPwd: false, isPasswordExpired: false })
    const store = useUserStore()
    await store.getInfo()
    expect(elConfirm).not.toHaveBeenCalled()
    expect(elAlert).not.toHaveBeenCalled()
  })

  it('b619 getInfo 强制改密走 alert 并在确认后跳改密页', async () => {
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], mustChangePassword: true })
    const store = useUserStore()
    await store.getInfo()
    expect(elAlert).toHaveBeenCalledTimes(1)
    expect(elConfirm).not.toHaveBeenCalled()
    await flush()
    expect(routerPush).toHaveBeenCalledWith({ name: 'Profile', params: { activeTab: 'resetPwd' } })
    expect(store.mustChangePassword).toBe(true)
  })

  it('b619 会话结束会关闭仍打开的改密提示、复位 mustChangePassword 且迟到确认不再导航', async () => {
    let resolveAlert!: () => void
    elAlert.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveAlert = resolve
      })
    )
    api.getInfo.mockResolvedValue({ user: {}, roles: ['r'], mustChangePassword: true })
    const store = useUserStore()
    await store.getInfo()
    expect(store.mustChangePassword).toBe(true)
    expect(elAlert).toHaveBeenCalledTimes(1)

    store.clearLocalSession()
    expect(store.mustChangePassword, '登出必须清掉上一账号的强制改密标志').toBe(false)
    expect(elClose, '仍打开的密码类提示框必须随会话结束关闭').toHaveBeenCalledTimes(1)

    // 即使旧对话框迟到 resolve（真实环境 close 会 reject，这里模拟最坏情况），也不得驱动新会话导航
    resolveAlert()
    await flush()
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('getInfo rejects upward when the api call fails', async () => {
    api.getInfo.mockRejectedValue(new Error('401'))
    const store = useUserStore()
    await expect(store.getInfo()).rejects.toThrow('401')
  })

  it('logOut clears all session state even when the api succeeds', async () => {
    api.logout.mockResolvedValue({})
    const store = useUserStore()
    Object.assign(store, {
      token: 't',
      roles: ['admin'],
      permissions: ['p'],
      id: 3,
      name: 'n',
      nickName: 'nn',
      avatar: 'a',
      mustChangePassword: true
    })
    await store.logOut()
    expect(api.logout).toHaveBeenCalled()
    expect(collaborators.notifStore.disconnect).toHaveBeenCalled()
    expect(collaborators.notifStore.clearAll).toHaveBeenCalled()
    expect(collaborators.noticeStore.clearAll).toHaveBeenCalled()
    expect(collaborators.permissionStore.resetRoutes).toHaveBeenCalled()
    expect(collaborators.dictStore.cleanDict).toHaveBeenCalled()
    expect(clearAllApiCache).toHaveBeenCalled()
    // b305：登出清理链的两个新成员——搜索条件键族（键不含 uid，跨账号泄漏）与
    // 会话绑定录制态（残留则下个账号看到旧账号"在录"徽标）
    expect(clearSearchPersistence).toHaveBeenCalled()
    // b326：user-prefs 全局单键不含 uid，切号不复位则账号 B 沿用 A 的列显隐/水印/密度
    expect(collaborators.settingsStore.resetUserPrefs).toHaveBeenCalled()
    // b333：layout-setting 是 user-prefs 的孪生全局单键，同样必须在会话边界复位
    expect(collaborators.settingsStore.resetLayoutSettings).toHaveBeenCalled()
    // b332：dashboard-layout 也是无 uid 全局单键，不清则下个账号看到上个账号的卡片布局
    expect(clearDashboardLayout).toHaveBeenCalled()
    expect(resetCaptureForLogout).toHaveBeenCalled()
    expect(collaborators.tagsViewStore.delAllViews).toHaveBeenCalled()
    // b618：远程登出同样要收口请求层 401 对话框/队列与每会话钳制提示
    expect(resetSessionRequestState).toHaveBeenCalledTimes(1)
    // b621：待绑定 OAuth handoff、问题监控列表与遥测缓冲都不得跨账号残留
    expect(clearPendingHandoff).toHaveBeenCalledTimes(1)
    expect(errorHubClear).toHaveBeenCalledTimes(1)
    expect(resetFrontendErrorReporterSession).toHaveBeenCalledTimes(1)
    expect(auth.removeToken).toHaveBeenCalled()
    expect(store.token).toBe('')
    expect(store.roles).toEqual([])
    expect(store.permissions).toEqual([])
    expect(store.id).toBe('')
    expect(store.name).toBe('')
    expect(store.nickName).toBe('')
    expect(store.avatar).toBe('')
    expect(store.mustChangePassword, 'b619 强制改密标志属于上一账号授权态，登出必须清除').toBe(false)
  })

  it('logOut still cleans up when the logout api rejects', async () => {
    api.logout.mockRejectedValue(new Error('network'))
    const store = useUserStore()
    store.token = 'keep'
    await store.logOut()
    expect(store.token).toBe('')
    expect(auth.removeToken).toHaveBeenCalled()
    expect(collaborators.permissionStore.resetRoutes).toHaveBeenCalled()
  })

  // b122：会话结束必须让同浏览器的其他标签页知道（令牌在 Cookie 里，不触发 storage 事件）
  it('logOut 广播会话结束，并透传 reason（到期 ≠ 主动登出）', async () => {
    api.logout.mockResolvedValue({})
    const store = useUserStore()
    await store.logOut()
    expect(crossTab.announceSessionEnded).toHaveBeenLastCalledWith('logout')
    await store.logOut('expired')
    expect(crossTab.announceSessionEnded).toHaveBeenLastCalledWith('expired')
    expect(crossTab.announceSessionEnded).toHaveBeenCalledTimes(2)
  })

  // b122：跨标签页收到 session-ended 时只做本地收尾——对方已删令牌，再发远程登出只会 401
  it('clearLocalSession 只清本地：不发远程 logout、不广播，且解除锁屏（b343）', async () => {
    const store = useUserStore()
    store.token = 't'
    store.roles = ['admin']
    store.clearLocalSession()
    expect(api.logout).not.toHaveBeenCalled()
    expect(auth.removeToken).toHaveBeenCalled()
    expect(crossTab.announceSessionEnded).not.toHaveBeenCalled()
    expect(store.token).toBe('')
    expect(store.roles).toEqual([])
    expect(collaborators.permissionStore.resetRoutes).toHaveBeenCalled()
    // b343：锁屏守卫排在登录白名单之前，isLock 残留时跨页签 session-ended 的 goLogin
    // 会被弹回 /lock（token 已清 ⇒ 解锁接口 401 ⇒ 卡死在锁屏页）。变异：删掉
    // clearLocalSession 里的 unlockScreen 调用，本断言红。
    expect(collaborators.lockStore.unlockScreen).toHaveBeenCalled()
    // b618：跨页签 session-ended 的纯本地收尾也走同一份清理清单（请求层 401 流程收口）
    expect(resetSessionRequestState).toHaveBeenCalledTimes(1)
    expect(clearPendingHandoff).toHaveBeenCalledTimes(1)
    expect(errorHubClear).toHaveBeenCalledTimes(1)
    expect(resetFrontendErrorReporterSession).toHaveBeenCalledTimes(1)
  })

  // b122：getInfo 拿到身份后广播（换账号时其他标签页据此重载）
  it('getInfo 广播身份（userId 字符串化）', async () => {
    api.getInfo.mockResolvedValue({ user: { userId: 7 }, roles: ['r'] })
    const store = useUserStore()
    await store.getInfo()
    expect(crossTab.announceIdentityIfChanged).toHaveBeenCalledWith('7')
  })
})
