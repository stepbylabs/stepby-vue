import defaultSettings from '@/settings'
import { useDark, useToggle } from '@vueuse/core'
import { applyDynamicTitle } from '@/utils/dynamicTitle'
import { handleThemeStyle, normalizeThemeColor } from '@/utils/theme'
import cache from '@/plugins/cache'
import { getItem, getJSON, removeItem, setItem } from '@/utils/webStorage'
import {
  LAYOUT_SETTING_KEY,
  normalizeLayoutSettings,
  persistLayoutSettings,
  type LayoutSettings
} from '@/utils/layoutSnapshot'
import { reportPersistUnavailable, reportPersistWrite } from '@/utils/persistResult'
import { DEFAULT_USER_PREFS, sanitizeUserPrefs, USER_PREFS_KEY, type UserPrefs } from '@/utils/userPrefs'
import {
  clearUserChosenSideTheme,
  DEFAULT_SIDE_THEME,
  hasUserChosenSideTheme,
  isSideThemeOption,
  markUserChoseSideTheme
} from '@/utils/sideTheme'

const isDark = useDark()
const toggleDark = useToggle(isDark)

const {
  showSettings,
  sideTheme,
  navType,
  tagsView,
  tagsViewPersist,
  tagsIcon,
  tagsViewStyle,
  fixedHeader,
  sidebarLogo,
  dynamicTitle,
  footerVisible,
  footerContent
} = defaultSettings

// 安全解析 localStorage，防止脏数据导致模块加载失败
// b150：字段形状与写出表由 `utils/layoutSnapshot` 单源给出（改造前三份快照实现各有
// 缺失字段，整体覆盖写会把用户那一项设置静默重置成出厂值）。
type SettingsStorage = LayoutSettings

// 存储读取一律走 `@/utils/webStorage`（b89 项 8）：`localStorage` 这个属性**本身**
// 在隐私模式/站点数据被禁时会抛 SecurityError，而原先外层那句 `try` 只包住了
// `JSON.parse`——读句柄那一步在 try 之内只是因为整段在模块顶层被 try 覆盖，
// 一旦有人把 `!localStorage` 当守卫（cache.ts 的原形状）就会漏。
// `getJSON` 自带"脏数据 → null 并清行"，`getItem` 自带"句柄坏了 → null"，都不抛。
// b150：**不抛不等于没坏**——隐私模式 / 站点数据被禁时读回来同样是 null，
// 而这一层随后就按出厂值建 store，屏幕上没有任何东西说"你的设置读不出来"。
// `reportPersistUnavailable` 只在存储**确实不可用**时开口（"没存过"保持安静，㊷①）。
const persistedLayout = getJSON<Partial<SettingsStorage>>(LAYOUT_SETTING_KEY)
if (!persistedLayout) reportPersistUnavailable(LAYOUT_SETTING_KEY)
// b503：存档是用户可改的外部输入，读回时逐字段过类型/值域。`theme` 与 `sideTheme`
// 只保证是字符串，具体色值与主题档位分别由 normalizeThemeColor / isSideThemeOption 收口。
const layoutDefaults: LayoutSettings = {
  theme: '',
  sideTheme,
  navType,
  tagsView,
  tagsViewPersist,
  tagsIcon,
  tagsViewStyle,
  fixedHeader,
  sidebarLogo,
  dynamicTitle,
  footerVisible
}
const storageSetting: SettingsStorage = normalizeLayoutSettings(persistedLayout, layoutDefaults)

// 用户偏好设置（独立存储 key，便于扩展）
// sanitizeUserPrefs / USER_PREFS_KEYS / UserPrefs / DEFAULT_USER_PREFS 已抽离至 @/utils/userPrefs
// （P2 修复：JSON.parse 后做字段白名单过滤，只保留 UserPrefs 已知字段，
//  防止 localStorage 被注入未知键污染 store 状态）。
const persistedPrefs = getJSON<Record<string, unknown>>(USER_PREFS_KEY)
if (!persistedPrefs) reportPersistUnavailable(USER_PREFS_KEY)
const userPrefs: Partial<UserPrefs> = sanitizeUserPrefs(persistedPrefs ?? {})

interface SettingsState {
  title: string
  theme: string
  sideTheme: string
  showSettings: boolean
  navType: number
  tagsView: boolean
  tagsViewPersist: boolean
  tagsViewStyle: string
  tagsIcon: boolean
  fixedHeader: boolean
  sidebarLogo: boolean
  dynamicTitle: boolean
  footerVisible: boolean
  footerContent: string
  /** 用户偏好设置 */
  userPrefs: UserPrefs
}

/** 默认快捷键映射 */
export const DEFAULT_HOTKEYS: Record<string, string> = {
  help: 'shift_slash',
  search: 'ctrl_k',
  fullscreen: 'ctrl_shift_f',
  lockScreen: 'ctrl_shift_l',
  toggleDark: 'ctrl_shift_d',
  settings: 'ctrl_shift_s',
  toggleSidebar: 'ctrl_shift_comma',
  cycleTheme: 'alt_t'
}

// 系统暗色模式监听器（单例，模块加载时初始化）
let systemDarkUnwatch: (() => void) | null = null

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches === true
  } catch {
    return false
  }
}

function setupSystemDarkWatcher(store: { userPrefs: UserPrefs; isDark: boolean; theme: string }) {
  if (systemDarkUnwatch) systemDarkUnwatch()
  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  const handler = (e: MediaQueryListEvent | MediaQueryList) => {
    if (!store.userPrefs.followSystemDark) return
    const wantDark = e.matches
    if (store.isDark !== wantDark) {
      // toggleDark(value) 设置指定值（非反转），会自动更新 isDark ref
      toggleDark(wantDark)
      nextTick(() => {
        handleThemeStyle(store.theme)
      })
    }
  }
  // 初始触发一次
  handler(mql)
  // 监听变化
  const listener = (e: MediaQueryListEvent) => handler(e)
  mql.addEventListener('change', listener)
  systemDarkUnwatch = () => mql.removeEventListener('change', listener)
}

/** 允许通过 changeSetting 修改的 key 白名单（防止任意 key 注入污染 store） */
const ALLOWED_SETTING_KEYS = new Set<keyof SettingsState>([
  'title',
  'theme',
  'sideTheme',
  'showSettings',
  'navType',
  'tagsView',
  'tagsViewPersist',
  'tagsViewStyle',
  'tagsIcon',
  'fixedHeader',
  'sidebarLogo',
  'dynamicTitle',
  'footerVisible',
  'footerContent'
])

const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => ({
    title: '',
    // theme 与 sideTheme 同为"存档值必须过值域"（b150 立给 sideTheme 的那条纪律的第二处：
    // 存档是用户可改的外部输入，脏值算出的 NaN 色阶会让全站主色系整片失效）
    theme: normalizeThemeColor(storageSetting.theme),
    // 批八十六 N-1：存档值必须过值域。`sideTheme` 最终写进 CSS 类名
    // （`Sidebar/index.vue` 的 `:class="sideTheme"`），一个被注入的怪串等于往 DOM 里
    // 塞一个未知类；不在合法集合内一律回落出厂缺省（fail-safe：宁可不换肤）。
    sideTheme: isSideThemeOption(storageSetting.sideTheme) ? storageSetting.sideTheme : DEFAULT_SIDE_THEME,
    showSettings: showSettings,
    navType: storageSetting.navType,
    tagsView: storageSetting.tagsView,
    tagsViewPersist: storageSetting.tagsViewPersist,
    tagsIcon: storageSetting.tagsIcon,
    tagsViewStyle: storageSetting.tagsViewStyle,
    fixedHeader: storageSetting.fixedHeader,
    sidebarLogo: storageSetting.sidebarLogo,
    dynamicTitle: storageSetting.dynamicTitle,
    footerVisible: storageSetting.footerVisible,
    footerContent: footerContent,
    userPrefs: (() => {
      // b173：DEFAULT_USER_PREFS 补全每个键，运行时 merged 恒为完整 UserPrefs；
      // 但 TS 对「全量 spread Partial」的结果推成每键 | undefined，把谎言传遍所有消费者
      // （UserPrefsDialog 的 el-input-number 绑定即由此报 number|undefined）。断言收回真相。
      const merged = { ...DEFAULT_USER_PREFS, ...userPrefs } as UserPrefs
      // 真机核查存量迁移：followSystemDark 旧默认为 false，系统暗色下亮色页面会被
      // 国产浏览器夜间模式强制反色（vivo 实锤大片异常蓝背景）。存档中 followSystemDark
      // 为 false 且用户从未显式设置过（无标记）→ 升级为新默认 true；显式设置过的尊重选择。
      // 取不到存储时 `getItem` 回 null ⇒ hasArchive=false ⇒ 什么都不改（fail-safe，不抛）。
      const hasArchive = !!getItem(USER_PREFS_KEY)
      const userExplicit = getItem('stepby_fsd_user_set') === '1'
      if (hasArchive && !userExplicit && merged.followSystemDark === false) {
        merged.followSystemDark = true
      }
      return merged
    })()
  }),
  getters: {
    /** 当前是否为暗色模式（响应式 getter，跟随 useDark() 的 ref 变化） */
    isDark: (): boolean => isDark.value
  },
  actions: {
    // 修改布局设置
    changeSetting(data: { key: string; value: unknown }) {
      const { key, value } = data
      // 白名单校验：仅允许预定义的 setting key 被修改，防止任意 key 注入污染 store
      if (ALLOWED_SETTING_KEYS.has(key as keyof SettingsState)) {
        const k = key as keyof SettingsState
        // sideTheme 走专用通道：除赋值外还要做值域校验与"用户显式选择"打标记
        //（真旋钮的优先级判据，见 `setUserSideTheme`），不得在这里另写一份语义
        if (k === 'sideTheme') {
          this.setUserSideTheme(value)
          return
        }
        if (k === 'theme') {
          // 主色的**写点收口**：EP 色板「清空」emit `null`，任何入口（色板 / 快捷键 /
          // 未来的平台下发）都不得把 null 写进 store——`hexToRgb` 会对它算出 NaN 色阶
          // 并持久化 null（单一实现见 utils/theme.ts::normalizeThemeColor）。
          this.theme = normalizeThemeColor(typeof value === 'string' ? value : null)
          // P2 修复：主色变更时实时应用主题样式（修复此前快捷键改主题"换色不全"）。
          // sideTheme 不在此列——它在上面走专用通道并已 return，`setUserSideTheme`
          // 自己负责重涂，这里再判一次就是"同一件事两处各写一份"。
          handleThemeStyle(this.theme)
        } else {
          // 经 ALLOWED_SETTING_KEYS 白名单收窄后，key 必然是 SettingsState 的已知属性，
          // 用类型化索引赋值去除 `as any`，保留类型安全与响应式更新
          // 经 ALLOWED_SETTING_KEYS 白名单收窄后，key 必然是 SettingsState 的已知属性。
          // 联合 key 的索引赋值在 TS 中目标类型会被推断为 never，故先桥接到
          // Record<keyof SettingsState, unknown> 再赋值（value 为 unknown，类型安全，无需 as any）。
          ;(this as SettingsState as Record<keyof SettingsState, unknown>)[k] = value
        }
        // P2 修复：写回 localStorage，保证刷新后不丢失（与 Settings 抽屉 saveSetting 行为一致）
        this.persistLayoutSetting()
      } else {
        if (import.meta.env.DEV) console.warn('[settings] Unknown setting key:', key)
      }
    },
    // 持久化布局设置：写出走 `utils/layoutSnapshot` 的唯一通道（字段表与读回侧同源，
    // b150 之前这里是第三份手写快照）。返回值是存储通道的真实结局，调用方据此决定提示。
    persistLayoutSetting(): boolean {
      return persistLayoutSettings(this.$state)
    },
    // 设置网页标题
    setTitle(title: string) {
      this.title = title
      // b124：值由 store 传入，util 不再反向 import store（原循环依赖）
      applyDynamicTitle({ dynamicTitle: this.dynamicTitle, title })
    },
    /**
     * 用户显式选择侧边栏主题（设置抽屉卡片 / 主题编辑器单选的唯一入口）。
     *
     * 与直接 `changeSetting({ key: 'sideTheme' })` 的区别是它同时做三件事：
     * 值域校验、落盘、以及**打"用户选过"标记**。标记是真旋钮优先级链的关键：
     * 平台参数 `sys.index.sideTheme` 只作为"用户没选过时的缺省"，
     * 用户选过之后必须永久尊重用户，否则平台改一次就把所有人的选择洗掉。
     */
    setUserSideTheme(value: unknown): boolean {
      if (!isSideThemeOption(value)) {
        if (import.meta.env.DEV) console.warn('[settings] Illegal sideTheme:', value)
        return false
      }
      this.sideTheme = value
      handleThemeStyle(this.theme)
      this.persistLayoutSetting()
      markUserChoseSideTheme()
      return true
    },
    /**
     * 应用平台/租户下发的侧边栏主题缺省（批八十六 N-1 让 `sys.index.sideTheme` 成真旋钮）。
     *
     * 三条判据顺序即语义：① 用户显式选过 ⇒ 不动（尊重个人选择）；② 值不在前端值域 ⇒ 不动
     * （后端已有值域闸门，这里是**边界防御**：万一存量库里还留着历史脏值，
     * 也不能把未知串写进类名）；③ 其余照用。
     *
     * 刻意**不**写 localStorage：平台缺省不是用户的选择，写进去就等于把它冻成
     * "用户显式选择"，下次平台再改就再也不生效了。
     */
    applyPlatformSideTheme(raw: unknown): boolean {
      if (hasUserChosenSideTheme()) return false
      if (!isSideThemeOption(raw)) return false
      if (this.sideTheme === raw) return true
      this.sideTheme = raw
      handleThemeStyle(this.theme)
      return true
    },
    // 切换暗黑模式
    toggleTheme() {
      // 用户手动切换 = 显式接管主题：退出"跟随系统暗色"。
      // 否则 followSystemDark=true 时，整页刷新后 setupSystemDarkWatcher 的初始
      // handler 会按系统偏好强制回切，覆盖用户的手动选择（2026-10-02 M11 根因）。
      if (this.userPrefs.followSystemDark) {
        this.updateUserPrefs({ followSystemDark: false })
      }
      // useDark() 返回的 isDark 是响应式 ref，toggleDark() 内部会反转其值
      // 不能手动设置 this.isDark（会导致双重反转）
      toggleDark()
      nextTick(() => {
        handleThemeStyle(this.theme)
      })
    },
    // 更新用户偏好设置；返回 false = 只在本会话生效、没有落盘（b141）
    updateUserPrefs(prefs: Partial<UserPrefs>): boolean {
      // b503：写方向也必须过字段级消毒。读方向已清洗存档，但调用方仍可能把表单/接口
      // 的宽类型值塞进来（Element Plus 的 `$event` 是 string|number|boolean|undefined），
      // 直接展开会把 `"false"` 当布尔、把 `"abc"` 当数字写进 store，下一次启动又被读回来。
      const incoming = sanitizeUserPrefs(prefs)
      this.userPrefs = { ...this.userPrefs, ...incoming }
      // 存储不可用 / 配额满时 setJSON 返回 false（b126 口径）。这条链有 9 个消费点
      // （偏好对话框、主题编辑器、列偏好、任务页、用户页、设置抽屉、toggleTheme…），
      // 逐个记得判返回值正是本批立过的失效形状（AGENTS ㉘：同一句纪律写九遍就有九个严格度），
      // 所以结局在 store 这一层就经唯一出口说一句，返回值仍给需要分支的调用方。
      const outcome = reportPersistWrite(USER_PREFS_KEY, cache.local.setJSON(USER_PREFS_KEY, this.userPrefs))
      // 存量迁移配套：用户显式设置过 followSystemDark 后写标记，此后升级迁移不再触碰该值。
      // 判据取**消毒后**的 incoming：调用方传 `'false'` 这类脏值时既不能改状态，也不能
      // 被误记成"用户显式选择过"。
      if (incoming.followSystemDark !== undefined) {
        // 写不进（配额满/隐私模式）不阻断本次切换——只是下次升级仍会被默认值碰一次
        setItem('stepby_fsd_user_set', '1')
        // 如果切换了 followSystemDark，重新注册监听
        if (incoming.followSystemDark) {
          setupSystemDarkWatcher(this)
        } else if (systemDarkUnwatch) {
          systemDarkUnwatch()
          systemDarkUnwatch = null
        }
      }
      return outcome === 'ok'
    },
    /**
     * b326：登出/切号时把用户偏好复位到出厂默认并清除存档。
     *
     * `USER_PREFS_KEY` 是不含 uid 的全局单键，而 `userPrefs` 是模块级 const（首次 import
     * 时读一次 localStorage，之后整个 SPA 生命周期不再重载）。不清则账号 B 会沿用账号 A
     * 的列显隐 / 水印 / 密度 / 时区 / 快捷键（b305 search-persist 同族的漏网），而且它是
     * 会话绑定态——按 b305 已确立的「会话边界清除」口径处置，不做按 uid 分键的大改造。
     *
     * 同时清 `stepby_fsd_user_set` 标记（否则迁移逻辑以为用户显式设置过 followSystemDark）
     * 并摘掉系统暗色监听（残留 watcher 会拿旧 state 回写）。
     */
    resetUserPrefs(): void {
      this.userPrefs = { ...DEFAULT_USER_PREFS }
      cache.local.remove(USER_PREFS_KEY)
      removeItem('stepby_fsd_user_set')
      if (systemDarkUnwatch) {
        systemDarkUnwatch()
        systemDarkUnwatch = null
      }
    },
    /**
     * b333（b326 同族孪生漏网）：登出/切号时把布局设置复位到出厂默认并清除存档。
     *
     * `LAYOUT_SETTING_KEY` 与 `USER_PREFS_KEY` 在 b305 台账里被**并列**判为
     * "设计上的跨账号 UI 偏好"，b326 已推翻 user-prefs 那一半（模块级 const 断面
     * 不清则同 SPA 切号沿用旧值），本 action 把同一个判决补到 layout-setting：
     * `storageSetting` 同为模块级 const（首次 import 读一次、SPA 生命周期不重载），
     * state() 的 11 项（theme/navType/tagsView/fixedHeader/footerVisible…）全从它初始化。
     * 只删存档无效——必须同时把内存 state 复位，故这里两断面都做。
     */
    resetLayoutSettings(): void {
      // theme 出厂值由 normalizeThemeColor(undefined) 给出（与 state() 无存档时同口径）
      this.theme = normalizeThemeColor(undefined)
      this.sideTheme = DEFAULT_SIDE_THEME
      this.showSettings = showSettings
      this.navType = navType
      this.tagsView = tagsView
      this.tagsViewPersist = tagsViewPersist
      this.tagsIcon = tagsIcon
      this.tagsViewStyle = tagsViewStyle
      this.fixedHeader = fixedHeader
      this.sidebarLogo = sidebarLogo
      this.dynamicTitle = dynamicTitle
      this.footerVisible = footerVisible
      cache.local.remove(LAYOUT_SETTING_KEY)
      // b344：sideTheme 的"用户显式选过"标记是**独立全局键**，不随 layout-setting
      // 一起删。留着它会让下一个账号登录后 `applyPlatformSideTheme` 永久返回 false，
      // 平台刚下发的新缺省对这个人完全无效（死旋钮复辟）。
      clearUserChosenSideTheme()
      // b616：会话边界必须把上一账号留在 DOM 上的主题态一并清掉。App.vue 只在整页
      // mount 时跑一次 handleThemeStyle，SPA 登出→登录不重挂载；只复位 store 与存档时，
      // `--el-color-primary*` 等内联 CSS 变量仍是 A 的自定义主色，useDark 的 class 也可能
      // 停留在 A 手动切换的暗色上（登录页/B 账号继承）。按复位后的默认偏好
      // （followSystemDark=true 时跟随系统、否则亮色）同步 useDark，并在 class 更新后
      // 用新主色重新生成整套色阶，保证 DOM 与 store 缺省一致。
      const wantDark = DEFAULT_USER_PREFS.followSystemDark ? systemPrefersDark() : false
      toggleDark(wantDark)
      nextTick(() => {
        handleThemeStyle(this.theme)
      })
    },
    // 初始化系统暗色模式监听（在 App.vue 或 layout onMounted 调用）
    initSystemDarkWatcher() {
      if (this.userPrefs.followSystemDark) {
        setupSystemDarkWatcher(this)
      }
    }
  }
})

export default useSettingsStore
