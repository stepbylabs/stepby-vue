import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

// `DEFAULT_SETTINGS` 必须住在 vi.hoisted 里：mock 工厂在**第一个 import 求值时**就要跑，
// 而本文件顶部有静态 import（layoutSnapshot / sideTheme 都会拉起 @/settings）。写成普通
// top-level const 的话，谁在文件顶部新加一条 import 就撞 TDZ（b150 实测红在
// "Cannot access 'DEFAULT_SETTINGS' before initialization"）。
const { DEFAULT_SETTINGS } = vi.hoisted(() => ({
  DEFAULT_SETTINGS: {
    title: 'App',
    sideTheme: 'theme-auto',
    showSettings: true,
    navType: 1,
    tagsView: true,
    tagsViewPersist: false,
    tagsIcon: false,
    tagsViewStyle: 'card',
    fixedHeader: true,
    sidebarLogo: true,
    dynamicTitle: false,
    footerVisible: false,
    footerContent: 'Footer'
  }
}))

vi.mock('@/settings', () => ({ default: { ...DEFAULT_SETTINGS } }))

// darkRef + toggleDark are shared across re-imports (the mock factory closes over them).
// darkRef must be a real reactive Vue ref so the Pinia `isDark` getter tracks it.
const { holder, toggleDark } = vi.hoisted(() => ({
  holder: { darkRef: { value: false } as { value: boolean } },
  toggleDark: vi.fn((val?: boolean) => {
    holder.darkRef.value = val === undefined ? !holder.darkRef.value : val
  })
}))
vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  holder.darkRef = ref(false) as unknown as { value: boolean }
  toggleDark.mockImplementation((val?: boolean) => {
    holder.darkRef.value = val === undefined ? !holder.darkRef.value : val
  })
  return { useDark: () => holder.darkRef, useToggle: () => toggleDark }
})

const { applyDynamicTitle, handleThemeStyle, cacheMock, matchMediaMock } = vi.hoisted(() => {
  const stored: Record<string, string> = {}
  return {
    applyDynamicTitle: vi.fn(),
    handleThemeStyle: vi.fn(),
    cacheMock: {
      local: {
        _store: stored,
        set: vi.fn((k: string, v: string) => {
          stored[k] = v
        }),
        setJSON: vi.fn((k: string, v: unknown) => {
          stored[k] = JSON.stringify(v)
          // 与生产实现同形：写入成功返回 true（b141 起 updateUserPrefs 消费该结果）
          return true
        }),
        // b326 resetUserPrefs 要真删存档（不只是复位内存），与生产 cache.local.remove 同形
        remove: vi.fn((k: string) => {
          delete stored[k]
        }),
        get: vi.fn((k: string) => (k in stored ? stored[k] : null))
      }
    },
    matchMediaMock: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  }
})

vi.mock('@/utils/dynamicTitle', () => ({ applyDynamicTitle }))
// handleThemeStyle 保持可断言；normalizeThemeColor / DEFAULT_PRIMARY_COLOR 走**真实实现**——
// 它们是写点收口的判据对象，mock 掉就等于让「清空/脏存档必须回落」这条用例失去约束（做空断言）。
vi.mock('@/utils/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/theme')>()
  return { ...actual, handleThemeStyle }
})
vi.mock('@/plugins/cache', () => ({ default: cacheMock }))
// b150：persistLayoutSetting 现在经 `utils/layoutSnapshot` → `utils/persistResult` 这条唯一出口，
// 写不进时由出口取文案并经 errorHub 留痕。这里接管两者，避免把整套 i18n/element-plus 拉进本文件
// 的模块图（本用例判的是快照形状与结局，不是文案解析；措辞与去重由 persistResult 那两个文件判）。
vi.mock('@/i18n', () => ({ default: { global: { t: (key: string) => key } } }))
const { errorHubMock } = vi.hoisted(() => ({ errorHubMock: { report: vi.fn() } }))
vi.mock('@/utils/errorHub', () => ({ errorHub: errorHubMock }))

import { LAYOUT_SETTING_KEY, LAYOUT_SETTING_KEYS } from '@/utils/layoutSnapshot'
import { hasUserChosenSideTheme } from '@/utils/sideTheme'
import { DEFAULT_USER_PREFS } from '@/utils/userPrefs'

async function loadSettingsStore() {
  setActivePinia(createPinia())
  vi.resetModules()
  const mod = await import('./settings')
  return mod.default()
}

/**
 * 落盘判据：通道现在走 `cache.local.setJSON`（b150 之前 store 用 `set(key, JSON.stringify())`），
 * 所以"写没写"必须两条 API 一起数。只数其中一条的话，那三条 `not.toHaveBeenCalled()` 会在
 * 实现换 API 之后**恒成立**——结构性打不中的负控制比没判更坏，它看起来在保护（AGENTS ⑥/⑬）。
 */
function layoutWrites(): number {
  const hit = (calls: unknown[][]) => calls.filter((c) => c[0] === LAYOUT_SETTING_KEY).length
  return hit(cacheMock.local.set.mock.calls) + hit(cacheMock.local.setJSON.mock.calls)
}

/** 存储里真实的布局快照（判内容，不判哪个 API 被调——API 名是实现细节） */
function persistedLayout(): Record<string, unknown> {
  return JSON.parse(cacheMock.local._store[LAYOUT_SETTING_KEY]) as Record<string, unknown>
}

describe('store/modules/settings', () => {
  beforeEach(() => {
    localStorage.clear()
    holder.darkRef.value = false
    toggleDark.mockClear()
    applyDynamicTitle.mockClear()
    handleThemeStyle.mockClear()
    cacheMock.local.set.mockClear()
    cacheMock.local.setJSON.mockClear()
    cacheMock.local.remove.mockClear()
    // 用例里可能把结局改成 false（写不进那一支），每条用例都要拿回"能写进去"的默认桩
    cacheMock.local.setJSON.mockImplementation((key: string, value: unknown) => {
      cacheMock.local._store[key] = JSON.stringify(value)
      return true
    })
    for (const k of Object.keys(cacheMock.local._store)) delete cacheMock.local._store[k]
    vi.stubGlobal('matchMedia', matchMediaMock)
    matchMediaMock.mockImplementation(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('initializes from defaultSettings when no localStorage layout-setting', async () => {
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#409EFF')
    expect(store.sideTheme).toBe('theme-auto')
    expect(store.navType).toBe(1)
    expect(store.tagsView).toBe(true)
    expect(store.tagsViewPersist).toBe(false)
    expect(store.footerContent).toBe('Footer')
    expect(store.userPrefs).toEqual(DEFAULT_USER_PREFS)
  })

  it('applies persisted layout-setting overrides on load', async () => {
    localStorage.setItem(
      'layout-setting',
      JSON.stringify({ theme: '#ff0000', navType: 3, tagsView: false, fixedHeader: false, sideTheme: 'theme-dark' })
    )
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#ff0000')
    expect(store.navType).toBe(3)
    expect(store.tagsView).toBe(false)
    expect(store.fixedHeader).toBe(false)
    expect(store.sideTheme).toBe('theme-dark')
  })

  it('layout-setting 脏值逐字段回落：布尔只认真布尔、导航/标签样式只认值域内值', async () => {
    localStorage.setItem(
      'layout-setting',
      JSON.stringify({
        navType: 0,
        tagsView: 0,
        tagsViewPersist: 'true',
        tagsIcon: 1,
        tagsViewStyle: 'bogus',
        fixedHeader: 'false',
        sidebarLogo: null,
        dynamicTitle: 'yes',
        footerVisible: '0'
      })
    )
    const store = await loadSettingsStore()
    // navType 只允许 1/2/3；0 是历史脏值，必须回落默认 1
    expect(store.navType).toBe(DEFAULT_SETTINGS.navType)
    expect(store.tagsView).toBe(DEFAULT_SETTINGS.tagsView)
    expect(store.tagsViewPersist).toBe(DEFAULT_SETTINGS.tagsViewPersist)
    expect(store.tagsIcon).toBe(DEFAULT_SETTINGS.tagsIcon)
    expect(store.tagsViewStyle).toBe(DEFAULT_SETTINGS.tagsViewStyle)
    expect(store.fixedHeader).toBe(DEFAULT_SETTINGS.fixedHeader)
    expect(store.sidebarLogo).toBe(DEFAULT_SETTINGS.sidebarLogo)
    expect(store.dynamicTitle).toBe(DEFAULT_SETTINGS.dynamicTitle)
    expect(store.footerVisible).toBe(DEFAULT_SETTINGS.footerVisible)
  })

  it('merges persisted user-prefs over defaults and drops unknown/dirty keys', async () => {
    localStorage.setItem(
      'user-prefs',
      JSON.stringify({
        autoRefreshInterval: 50,
        mobileTableCards: 'true',
        defaultPageSize: 50,
        hackerInjected: 'x'
      })
    )
    const store = await loadSettingsStore()
    expect(store.userPrefs.autoRefreshInterval).toBe(50)
    // b503：字段级消毒——字符串 "true" 不得被当成布尔写入运行时
    expect(store.userPrefs.mobileTableCards).toBe(DEFAULT_USER_PREFS.mobileTableCards)
    // 已清退的死旋钮不再进入 store
    expect((store.userPrefs as Record<string, unknown>).defaultPageSize).toBeUndefined()
    expect((store.userPrefs as Record<string, unknown>).hackerInjected).toBeUndefined()
  })

  // b326：登出/切号必须把 user-prefs 复位到出厂默认并清存档——该键不含 uid，
  // 而 userPrefs 是模块级 const（切号不重载），不清则账号 B 沿用账号 A 的偏好。
  it('resetUserPrefs restores defaults, drops persisted prefs and the fsd-set marker', async () => {
    localStorage.setItem(
      'user-prefs',
      JSON.stringify({ autoRefreshInterval: 50, tableDensity: 'compact', watermarkEnabled: true })
    )
    localStorage.setItem('stepby_fsd_user_set', '1')
    const store = await loadSettingsStore()
    expect(store.userPrefs.autoRefreshInterval).toBe(50)
    expect(store.userPrefs.tableDensity).toBe('compact')

    store.resetUserPrefs()

    expect(store.userPrefs.autoRefreshInterval).toBe(DEFAULT_USER_PREFS.autoRefreshInterval)
    expect(store.userPrefs.tableDensity).toBe(DEFAULT_USER_PREFS.tableDensity)
    expect(store.userPrefs.watermarkEnabled).toBe(DEFAULT_USER_PREFS.watermarkEnabled)
    expect(cacheMock.local.remove).toHaveBeenCalledWith('user-prefs')
    expect(localStorage.getItem('stepby_fsd_user_set')).toBeNull()
  })

  // b333：layout-setting 是 user-prefs 的孪生全局单键——b305 把两者并列判为
  // "设计内跨账号偏好"，b326 已推翻 user-prefs 那一半；这里钉住 layout-setting
  // 同样必须在会话边界做内存复位 + 删存档（只删存档无效：storageSetting 模块级
  // const 仍握旧断面，下次 state() 又从它初始化）。
  it('resetLayoutSettings restores layout defaults and drops the persisted layout', async () => {
    localStorage.setItem(
      'layout-setting',
      JSON.stringify({
        theme: '#123456',
        sideTheme: 'theme-dark',
        navType: 2,
        tagsView: false,
        tagsViewPersist: true,
        tagsIcon: true,
        tagsViewStyle: 'chrome',
        fixedHeader: false,
        sidebarLogo: false,
        dynamicTitle: true,
        footerVisible: true
      })
    )
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#123456')
    expect(store.navType).toBe(2)
    expect(store.tagsView).toBe(false)
    expect(store.fixedHeader).toBe(false)

    store.resetLayoutSettings()

    expect(store.theme).toBe('#409EFF')
    expect(store.sideTheme).toBe(DEFAULT_SETTINGS.sideTheme)
    expect(store.navType).toBe(DEFAULT_SETTINGS.navType)
    expect(store.tagsView).toBe(DEFAULT_SETTINGS.tagsView)
    expect(store.tagsViewPersist).toBe(DEFAULT_SETTINGS.tagsViewPersist)
    expect(store.tagsIcon).toBe(DEFAULT_SETTINGS.tagsIcon)
    expect(store.tagsViewStyle).toBe(DEFAULT_SETTINGS.tagsViewStyle)
    expect(store.fixedHeader).toBe(DEFAULT_SETTINGS.fixedHeader)
    expect(store.sidebarLogo).toBe(DEFAULT_SETTINGS.sidebarLogo)
    expect(store.dynamicTitle).toBe(DEFAULT_SETTINGS.dynamicTitle)
    expect(store.footerVisible).toBe(DEFAULT_SETTINGS.footerVisible)
    expect(cacheMock.local.remove).toHaveBeenCalledWith('layout-setting')
  })

  it('b616 resetLayoutSettings 同步 DOM 主题态：系统亮色下清掉上一账号暗色类并重涂出厂主色', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ theme: '#123456' }))
    holder.darkRef.value = true
    const store = await loadSettingsStore()
    toggleDark.mockClear()
    handleThemeStyle.mockClear()

    store.resetLayoutSettings()

    expect(toggleDark).toHaveBeenCalledWith(false)
    expect(store.isDark).toBe(false)
    await nextTick()
    expect(handleThemeStyle).toHaveBeenCalledWith('#409EFF')
  })

  it('b616 resetLayoutSettings 按默认跟随系统偏好同步 useDark：系统暗色时切换为暗色并重涂色阶', async () => {
    matchMediaMock.mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
    const store = await loadSettingsStore()
    holder.darkRef.value = false
    toggleDark.mockClear()
    handleThemeStyle.mockClear()

    store.resetLayoutSettings()

    expect(toggleDark).toHaveBeenCalledWith(true)
    expect(store.isDark).toBe(true)
    await nextTick()
    expect(handleThemeStyle).toHaveBeenCalledWith('#409EFF')
  })

  it('survives corrupt layout-setting JSON by falling back to defaults', async () => {
    localStorage.setItem('layout-setting', '{ this is not json')
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#409EFF')
  })

  it('changeSetting updates an allowed key, applies theme style and persists', async () => {
    const store = await loadSettingsStore()
    store.changeSetting({ key: 'theme', value: '#123456' })
    expect(store.theme).toBe('#123456')
    expect(handleThemeStyle).toHaveBeenCalledWith('#123456')
    const persisted = JSON.parse(cacheMock.local._store['layout-setting'])
    expect(persisted.theme).toBe('#123456')
  })

  it('色板「清空」经 changeSetting 也必须回落出厂主色（null 不得进 store / 存档）', async () => {
    const store = await loadSettingsStore()
    handleThemeStyle.mockClear()
    store.changeSetting({ key: 'theme', value: null })
    expect(store.theme).toBe('#409EFF')
    expect(handleThemeStyle).toHaveBeenCalledWith('#409EFF')
    expect(persistedLayout().theme, '存档里不得留下 null').toBe('#409EFF')
  })

  it('脏存档的 theme 在加载时回落：非 #rrggbb / #rgb 的串不得进 store', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ theme: 'javascript:alert(1)' }))
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#409EFF')
  })

  it('changeSetting on a non-theme key does not call handleThemeStyle but still persists', async () => {
    const store = await loadSettingsStore()
    handleThemeStyle.mockClear()
    store.changeSetting({ key: 'tagsView', value: false })
    expect(store.tagsView).toBe(false)
    expect(handleThemeStyle).not.toHaveBeenCalled()
    expect(persistedLayout().tagsView).toBe(false)
    expect(layoutWrites(), '非主题键也必须落盘一次').toBe(1)
  })

  it('changeSetting ignores unknown keys (no state mutation / no persist)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = await loadSettingsStore()
    cacheMock.local.set.mockClear()
    store.changeSetting({ key: 'evilProto', value: 'boom' })
    // 判「这个键根本没被创建」而不是「它的值是 undefined」：后者对
    // `state.evilProto = undefined` 这种"键存在、值为空"的写法同样成立（前言 ⑧ 的同一族）。
    expect('evilProto' in store, '未知键不得写进 store').toBe(false)
    expect(layoutWrites(), '未知键不得触发任何落盘').toBe(0)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('persistLayoutSetting writes exactly the field table — every key with a real value', async () => {
    const store = await loadSettingsStore()
    // b150 立的案：改造前三份手写快照字段集互不相同（store 这份**缺 navType**、
    // Settings 那份缺 footerVisible），而该键是整体覆盖写 ⇒ 在设置抽屉改一次主色就把
    // 导航布局静默重置回默认。所以下面这三条都必须是**由字段表派生**的判定，
    // 不是手抄一份"应该有哪些键"的清单（手抄那份正是把这个缺陷签成期望的载体——
    // 原用例列的十项里就没有 navType）。
    store.persistLayoutSetting()
    const persisted = JSON.parse(cacheMock.local._store['layout-setting'])

    // 现值经 `Object.entries` 取：`store.$state` 与 Pinia 的 `PiniaCustomStateProperties` 是交叉类型，
    // 断言成 `Record<string, unknown>` 会被 TS 判"两个类型没有足够重叠"（TS2352），
    // 而 `Object.entries` 本来就是库里对"任意对象"取键值的合法出口 ⇒ 不必写 `as unknown as`。
    const live = new Map(Object.entries(store.$state))
    // ① 键集 === 表（两侧都少一边就红：少写 = 静默重置，多写 = 没人读的字段的假功能）
    expect(Object.keys(persisted).sort()).toEqual([...LAYOUT_SETTING_KEYS].sort())
    // ② 每一项都带着 store 的真实值，不是 undefined（undefined 会被 JSON.stringify
    //    整个丢掉 ⇒ 与"少写一个字段"同一结局，所以这一条与 ① 不是重复判定）
    for (const key of LAYOUT_SETTING_KEYS) {
      expect(persisted[key], `${key} 必须落盘`).toEqual(live.get(key))
      expect(persisted[key], `${key} 不得是 undefined`).toBeDefined()
    }
    // ③ 正控：表里确实有当年被漏掉的那一项（否则 ①② 可以同时成立于"表本身就少一项"）
    expect(LAYOUT_SETTING_KEYS).toContain('navType')
    expect(LAYOUT_SETTING_KEYS).toContain('footerVisible')
    expect(LAYOUT_SETTING_KEYS.length).toBeGreaterThanOrEqual(11)
    // ④ 不持久化的项确实没写出去（title/showSettings/footerContent 是运行期或构建期值，
    //    userPrefs 有自己的键）
    for (const key of ['title', 'showSettings', 'footerContent', 'userPrefs']) {
      expect(persisted, `${key} 不得进布局快照`).not.toHaveProperty(key)
    }
  })

  it('persistLayoutSetting 把存储结局原样返回：写不进 ⇒ false 且留痕一条', async () => {
    const store = await loadSettingsStore()
    errorHubMock.report.mockClear()
    cacheMock.local.setJSON.mockReturnValueOnce(false)
    expect(store.persistLayoutSetting()).toBe(false)
    expect(errorHubMock.report).toHaveBeenCalledTimes(1)
    expect(errorHubMock.report).toHaveBeenCalledWith('warning', 'other', 'persist.writeFailed')
    // 对照组：写成功不得提示（否则每次保存都多一条无关告警）
    errorHubMock.report.mockClear()
    expect(store.persistLayoutSetting()).toBe(true)
    expect(errorHubMock.report).not.toHaveBeenCalled()
  })

  it('changeSetting 与 setUserSideTheme 都经同一通道写出完整快照', async () => {
    const store = await loadSettingsStore()
    store.changeSetting({ key: 'navType', value: 3 })
    let persisted = JSON.parse(cacheMock.local._store['layout-setting'])
    expect(persisted.navType).toBe(3)
    expect(Object.keys(persisted).sort()).toEqual([...LAYOUT_SETTING_KEYS].sort())

    cacheMock.local.setJSON.mockClear()
    expect(store.setUserSideTheme('theme-dark')).toBe(true)
    persisted = JSON.parse(cacheMock.local._store['layout-setting'])
    expect(persisted.sideTheme).toBe('theme-dark')
    // 用户显式选过侧栏主题 ⇒ 必须留下标记（平台旋钮的优先级链靠它，b86 N-1）。
    // 判据取通道自己的读函数，不手抄那个存储键名。
    expect(hasUserChosenSideTheme()).toBe(true)
  })

  it('setTitle stores title and refreshes the dynamic document title', async () => {
    const store = await loadSettingsStore()
    store.setTitle('Hello')
    expect(store.title).toBe('Hello')
    expect(applyDynamicTitle).toHaveBeenCalledTimes(1)
    // b124：值由 store 传入（util 不再反向 import store）——传什么必须可断言
    expect(applyDynamicTitle).toHaveBeenCalledWith({ dynamicTitle: store.dynamicTitle, title: 'Hello' })
  })

  it('toggleTheme flips dark mode and reapplies theme style on nextTick', async () => {
    const store = await loadSettingsStore()
    expect(store.isDark).toBe(false)
    store.toggleTheme()
    expect(toggleDark).toHaveBeenCalled()
    expect(store.isDark).toBe(true)
    await nextTick()
    expect(handleThemeStyle).toHaveBeenCalledWith(store.theme)
  })

  it('updateUserPrefs merges and persists; followSystemDark=true registers the watcher', async () => {
    const store = await loadSettingsStore()
    expect(store.updateUserPrefs({ autoRefreshInterval: 25, followSystemDark: true })).toBe(true)
    expect(store.userPrefs.autoRefreshInterval).toBe(25)
    expect(store.userPrefs.followSystemDark).toBe(true)
    expect(cacheMock.local.setJSON).toHaveBeenCalledWith('user-prefs', store.userPrefs)
    expect(matchMediaMock).toHaveBeenCalledWith('(prefers-color-scheme: dark)')
  })

  it('updateUserPrefs 写方向也做字段级消毒：宽类型脏值不得进入 store 或落盘', async () => {
    const store = await loadSettingsStore()
    const before = store.userPrefs.mobileTableCards
    expect(
      store.updateUserPrefs({
        mobileTableCards: 'true',
        autoRefreshInterval: '60',
        tableDensity: 'wide',
        sessionTimeout: Number.NaN
      } as unknown as Partial<typeof store.userPrefs>)
    ).toBe(true)

    expect(store.userPrefs.mobileTableCards).toBe(before)
    expect(store.userPrefs.autoRefreshInterval).toBe(DEFAULT_USER_PREFS.autoRefreshInterval)
    expect(store.userPrefs.tableDensity).toBe(DEFAULT_USER_PREFS.tableDensity)
    expect(store.userPrefs.sessionTimeout).toBe(DEFAULT_USER_PREFS.sessionTimeout)
    const persisted = JSON.parse(cacheMock.local._store['user-prefs']) as Record<string, unknown>
    expect(persisted.mobileTableCards).toBe(before)
    expect(persisted.autoRefreshInterval).toBe(DEFAULT_USER_PREFS.autoRefreshInterval)
    expect(persisted.tableDensity).toBe(DEFAULT_USER_PREFS.tableDensity)
  })

  it('updateUserPrefs 落盘失败返回 false：内存值仍生效（本次会话可用），但明确表示没保存', async () => {
    cacheMock.local.setJSON.mockReturnValueOnce(false)
    const store = await loadSettingsStore()

    expect(store.updateUserPrefs({ autoRefreshInterval: 50 })).toBe(false)
    expect(store.userPrefs.autoRefreshInterval).toBe(50)
    expect(cacheMock.local.setJSON).toHaveBeenCalledTimes(1)
  })

  /**
   * b150 收口：结局必须在 store 这一层经唯一出口说一句。
   *
   * 立在案上的不是"返回值没传"而是"没人接住它"：`updateUserPrefs` 有 9 个消费点，
   * 其中 8 个直接把布尔丢掉（ThemeEditor、Navbar、Settings 抽屉、useColumnPreferences、
   * useTableColumns、task 页、user 页、toggleTheme 自调）。只在返回值上锁 = 锁在
   * "下一个调用点会不会记得判"上，而那正是 AGENTS ㉘ 说的"同一句纪律写九遍就有九个严格度"。
   */
  it('updateUserPrefs 写不进必须经唯一出口说一句（不靠 9 个调用点各自记得判返回值）', async () => {
    const store = await loadSettingsStore()
    errorHubMock.report.mockClear()
    cacheMock.local.setJSON.mockReturnValueOnce(false)

    expect(store.updateUserPrefs({ autoRefreshInterval: 50 })).toBe(false)
    expect(errorHubMock.report).toHaveBeenCalledTimes(1)
    // i18n 在本文件被 mock 成"键名原样返回"，所以这里判的是**经过了出口**而不是措辞
    // （措辞与去重由 utils/persistResult.test.ts 判）
    expect(errorHubMock.report).toHaveBeenCalledWith('warning', 'other', 'persist.writeFailed')
  })

  it('对照组：updateUserPrefs 写成功不得提示（否则每改一次偏好就多一条无关告警）', async () => {
    const store = await loadSettingsStore()
    errorHubMock.report.mockClear()

    expect(store.updateUserPrefs({ autoRefreshInterval: 50 })).toBe(true)
    expect(errorHubMock.report, '写成功时一条都不许说').not.toHaveBeenCalled()
  })

  /**
   * 读侧折叠（b150）：`getJSON` 在"从没存过"与"读不出来"两种情况下都回 null，
   * 而这一层随后按出厂值建 store —— 隐私模式下的用户看到的是"我的设置全被重置了"，
   * 界面上没有任何东西说这是读失败（㊷①：失败与没有必须可分）。
   * 判据取 `storageAvailable` 而不是"读到了 null"：后者分不清这两件事。
   */
  it('存储读不出来时，建 store 必须点名"读不出上次保存的设置"，而不是静默按出厂值显示', async () => {
    // 与真机同形：Safari 隐私模式 / Chrome「阻止站点数据」下 setItem 直接抛 SecurityError
    const probe = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('SecurityError', 'NotAllowedError')
    })
    try {
      errorHubMock.report.mockClear()
      const store = await loadSettingsStore()
      // 坏了也不能抛穿：默认值照常可用（这条防的是"加提示把整页取数链炸掉"）
      expect(store.theme).toBe('#409EFF')
      expect(store.userPrefs).toEqual(DEFAULT_USER_PREFS)

      const sentences = errorHubMock.report.mock.calls.map((call) => call[2])
      expect(sentences, '存储不可用必须说一句读失败').toContain('persist.readFailed')
      // 两个键各说一句：布局与偏好是两件不同的事，合并成一句就不知道坏的是哪个
      expect(sentences.filter((s) => s === 'persist.readFailed')).toHaveLength(2)
    } finally {
      probe.mockRestore()
    }
  })

  it('对照组：存储可用但从没存过时不得提示（"没设置过"不是故障）', async () => {
    errorHubMock.report.mockClear()
    const store = await loadSettingsStore()
    expect(store.theme).toBe('#409EFF')
    expect(errorHubMock.report, '首次访问的用户不该被告知"设置读不出来"').not.toHaveBeenCalled()
  })

  it('updateUserPrefs with followSystemDark=false unregisters an existing watcher', async () => {
    const removeEventListener = vi.fn()
    matchMediaMock.mockImplementation(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener
    }))
    const store = await loadSettingsStore()
    store.updateUserPrefs({ followSystemDark: true })
    store.updateUserPrefs({ followSystemDark: false })
    expect(store.userPrefs.followSystemDark).toBe(false)
    // second call to updateUserPrefs must tear down the previously registered listener
    expect(removeEventListener).toHaveBeenCalled()
  })

  it('initSystemDarkWatcher registers by default (followSystemDark=true) and respects explicit disable', async () => {
    matchMediaMock.mockClear()
    const store = await loadSettingsStore()
    store.initSystemDarkWatcher()
    // 真机核查修复：默认跟随系统暗色（页面自适配，避免国产浏览器夜间模式强制反色）
    expect(store.userPrefs.followSystemDark).toBe(true)
    expect(matchMediaMock).toHaveBeenCalled()

    store.updateUserPrefs({ followSystemDark: false })
    matchMediaMock.mockClear()
    store.initSystemDarkWatcher()
    expect(matchMediaMock).not.toHaveBeenCalled()
  })

  // ==================== 批八十六 N-1：sys.index.sideTheme 真旋钮 ====================

  it('setUserSideTheme 收合法值：落值、落盘、并打「用户显式选择」标记', async () => {
    const store = await loadSettingsStore()
    cacheMock.local.set.mockClear()
    expect(store.setUserSideTheme('theme-dark')).toBe(true)
    expect(store.sideTheme).toBe('theme-dark')
    expect(localStorage.getItem('stepby_sidetheme_user_set')).toBe('1')
    expect(persistedLayout().sideTheme).toBe('theme-dark')
    expect(layoutWrites(), '合法值必须落盘').toBeGreaterThan(0)
    expect(handleThemeStyle).toHaveBeenCalled()
  })

  it('setUserSideTheme 拒非法值：状态、存档、标记三者都不许动（不写未知类名）', async () => {
    const store = await loadSettingsStore()
    const before = store.sideTheme
    cacheMock.local.set.mockClear()
    for (const bad of ['skin-blue', 'theme-auto ', 'Theme-dark', '', 'javascript:alert(1)']) {
      expect(store.setUserSideTheme(bad)).toBe(false)
    }
    expect(store.sideTheme).toBe(before)
    expect(localStorage.getItem('stepby_sidetheme_user_set')).toBeNull()
    expect(layoutWrites(), '非法值不得写存档（未知类名一旦落盘就进 DOM）').toBe(0)
  })

  it('changeSetting(sideTheme) 经同一通道：绕过标记就没有"尊重用户选择"这回事', async () => {
    const store = await loadSettingsStore()
    store.changeSetting({ key: 'sideTheme', value: 'theme-light' })
    expect(store.sideTheme).toBe('theme-light')
    expect(localStorage.getItem('stepby_sidetheme_user_set')).toBe('1')
  })

  it('applyPlatformSideTheme 在用户从未选择过时生效，且刻意不写存档', async () => {
    const store = await loadSettingsStore()
    cacheMock.local.set.mockClear()
    expect(store.applyPlatformSideTheme('theme-dark')).toBe(true)
    expect(store.sideTheme).toBe('theme-dark')
    // 平台缺省不是用户的选择：写进存档就等于把它冻成"用户显式选择"，
    // 之后平台再改就永远不生效（这条是"假旋钮复活"的唯一机械判据）
    expect(layoutWrites(), '平台缺省不得写进用户存档').toBe(0)
    expect(localStorage.getItem('stepby_sidetheme_user_set')).toBeNull()
  })

  it('applyPlatformSideTheme 在用户显式选过之后一律无效', async () => {
    const store = await loadSettingsStore()
    store.setUserSideTheme('theme-light')
    expect(store.applyPlatformSideTheme('theme-dark')).toBe(false)
    expect(store.sideTheme).toBe('theme-light')
  })

  it('b344：resetLayoutSettings 清除显式选择标记，让下一个账号重新吃平台缺省', async () => {
    const store = await loadSettingsStore()
    expect(store.setUserSideTheme('theme-light')).toBe(true)
    expect(hasUserChosenSideTheme()).toBe(true)

    store.resetLayoutSettings()

    expect(hasUserChosenSideTheme()).toBe(false)
    expect(store.applyPlatformSideTheme('theme-dark')).toBe(true)
    expect(store.sideTheme).toBe('theme-dark')
  })

  it('applyPlatformSideTheme 对值域外的下发值不生效（边界防御，含历史脏值）', async () => {
    const store = await loadSettingsStore()
    const before = store.sideTheme
    for (const bad of ['skin-blue', 'Theme-Auto', 'theme-dark ', null, undefined, 42, { x: 1 }]) {
      expect(store.applyPlatformSideTheme(bad)).toBe(false)
      expect(store.sideTheme).toBe(before)
    }
    // 正控：合法值必须真能落上（否则上面五条可以是"永远返回 false"的实现）
    expect(store.applyPlatformSideTheme('theme-light')).toBe(true)
    expect(store.sideTheme).toBe('theme-light')
  })

  it('存档里被注入未知 sideTheme 时回落出厂缺省（不写进类名）', async () => {
    localStorage.setItem('layout-setting', JSON.stringify({ sideTheme: 'evil-class' }))
    const store = await loadSettingsStore()
    expect(store.sideTheme).toBe(DEFAULT_SETTINGS.sideTheme)
  })
})
