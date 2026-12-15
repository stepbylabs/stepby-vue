/**
 * `layout-setting` 的读写单一通道（b150）。
 *
 * ## 为什么需要它
 *
 * 改造前同一个快照有**三份**实现：`store/modules/settings.ts` 的 `persistLayoutSetting`、
 * `layout/components/Settings/index.vue` 的 `saveSetting`、`components/ThemeEditor/index.vue`
 * 的 `saveLayoutSetting`，三份字段集合互不相同——前者缺 `navType`，中者缺
 * `footerVisible`。这个键是**整体覆盖写**的：任何一份实现少写一个字段，就等于把用户那一项
 * 设置静默重置成出厂值（改一次主色 ⇒ 导航布局回到默认；在主题编辑器调一次颜色 ⇒ 页脚设置没了），
 * 而界面上什么都不会说。
 *
 * 同一句纪律写三遍就有三个严格度（AGENTS ㉘），所以这里收成一份表 + 两个函数，并且
 * **字段表与类型由编译期双向对账**（见文件末尾的 `_layout_table_*`）：新增设置项忘了进表，
 * 或者表里写了类型上没有的键，都直接编译失败，不依赖人记得、也不依赖测试被跑到。
 */
import cache from '@/plugins/cache'
import { reportPersistWrite } from '@/utils/persistResult'

/** 存储键（唯一出口，禁止在别处写字面量） */
export const LAYOUT_SETTING_KEY = 'layout-setting'

/**
 * 持久化的布局设置形状：读回与写出共用同一份类型。
 *
 * 刻意不含 `title`（页面标题，运行期由 dynamicTitle 派生）、`showSettings` 与
 * `footerContent`（构建期常量）、`userPrefs`（独立存储键 `user-prefs`，有自己的净化通道）。
 */
export interface LayoutSettings {
  theme: string
  sideTheme: string
  navType: number
  tagsView: boolean
  tagsViewPersist: boolean
  tagsIcon: boolean
  tagsViewStyle: string
  fixedHeader: boolean
  sidebarLogo: boolean
  dynamicTitle: boolean
  footerVisible: boolean
}

/** 持久化字段表：与上面的类型逐字对账，少一边就编译不过。 */
export const LAYOUT_SETTING_KEYS = [
  'theme',
  'sideTheme',
  'navType',
  'tagsView',
  'tagsViewPersist',
  'tagsIcon',
  'tagsViewStyle',
  'fixedHeader',
  'sidebarLogo',
  'dynamicTitle',
  'footerVisible'
] as const

type SnapshotKey = (typeof LAYOUT_SETTING_KEYS)[number]
type AssertNever<T> = [T] extends [never] ? true : never

// 两个方向都必须为空集：类型里有、表里没有 ⇒ 那一项永不持久化（刷新即回落默认）；
// 表里有、类型里没有 ⇒ 写出去一个没人读的字段（假功能）。
const _layout_table_matches_type: [
  AssertNever<Exclude<keyof LayoutSettings, SnapshotKey>>,
  AssertNever<Exclude<SnapshotKey, keyof LayoutSettings>>
] = [true, true]
void _layout_table_matches_type

/** 导航布局值域：1 纯左侧 / 2 混合 / 3 纯顶部 */
const NAV_TYPES = new Set<number>([1, 2, 3])

/** 标签页样式值域：card 卡片 / chrome 浏览器风格 */
const TAGS_VIEW_STYLES = new Set<string>(['card', 'chrome'])

function booleanOr(raw: unknown, fallback: boolean): boolean {
  return typeof raw === 'boolean' ? raw : fallback
}

/**
 * 读取侧归一（b503）。
 *
 * `layout-setting` 与 `user-prefs` 一样是用户可改的 localStorage：只做 `as Partial<>`
 * 断言会让 `"false"`、`0`、`"bogus"` 直接变成 store 里的"真"布尔 / 非法导航模式。
 * 后果不是抛错，而是更隐蔽的**状态与界面分叉**：用户明明关过标签页，刷新后又出现；
 * 存了 `navType: "2"`，布局按字符串比较全不命中，侧栏和顶栏都不渲染。
 *
 * 因此读回时逐字段过值域：布尔只收真实布尔，导航只收 1/2/3，标签样式只收
 * card/chrome；不合法一律回落调用方给出的出厂值。`theme`/`sideTheme` 不做值域
 * 判定，分别由 `normalizeThemeColor` 与 `isSideThemeOption` 收口（各自已有单一实现）。
 */
export function normalizeLayoutSettings(raw: unknown, defaults: LayoutSettings): LayoutSettings {
  const source: Record<string, unknown> =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

  return {
    theme: typeof source.theme === 'string' ? source.theme : defaults.theme,
    sideTheme: typeof source.sideTheme === 'string' ? source.sideTheme : defaults.sideTheme,
    navType:
      typeof source.navType === 'number' && Number.isInteger(source.navType) && NAV_TYPES.has(source.navType)
        ? source.navType
        : defaults.navType,
    tagsView: booleanOr(source.tagsView, defaults.tagsView),
    tagsViewPersist: booleanOr(source.tagsViewPersist, defaults.tagsViewPersist),
    tagsIcon: booleanOr(source.tagsIcon, defaults.tagsIcon),
    tagsViewStyle:
      typeof source.tagsViewStyle === 'string' && TAGS_VIEW_STYLES.has(source.tagsViewStyle)
        ? source.tagsViewStyle
        : defaults.tagsViewStyle,
    fixedHeader: booleanOr(source.fixedHeader, defaults.fixedHeader),
    sidebarLogo: booleanOr(source.sidebarLogo, defaults.sidebarLogo),
    dynamicTitle: booleanOr(source.dynamicTitle, defaults.dynamicTitle),
    footerVisible: booleanOr(source.footerVisible, defaults.footerVisible)
  }
}

/**
 * 由当前状态求快照对象（纯函数：单测可以直接喂真实形状）。
 *
 * 入参刻意取**完整**的 `LayoutSettings` 而不是 `Partial`：少一个字段就是本文件立的那个案
 * （整体覆盖写把缺的那项静默重置成出厂值）。让"调用方拿不出这一项"在编译期就失败，
 * 比在运行期悄悄写出一个 `undefined`（`JSON.stringify` 会把该键整个丢掉）强。
 */
export function buildLayoutSnapshot(state: LayoutSettings): LayoutSettings {
  const out = {} as LayoutSettings
  // 逐键读写必须经由**同一个泛型参数**配对：直接写 `out[key] = state[key]`（key 是键的联合）时，
  // TS 无法证明"这个键配这个值"，写入目标会收成各值类型的交集 = `never`。
  // 表与类型的双向对账在文件上面那条编译期断言里，所以这里少一项就编译不过。
  const copy = <K extends SnapshotKey>(key: K) => {
    out[key] = state[key]
  }
  for (const key of LAYOUT_SETTING_KEYS) copy(key)
  return out
}

/**
 * 写快照。**返回存储通道的真实结局**（`webStorage` 在配额满 / 隐私模式 / 句柄不可用时
 * 返回 false 而不抛错，b89）；调用方必须消费它——把"写不进"显示成"已保存"是比缺功能
 * 更坏的假成功（AGENTS ㊷①）。
 */
export function writeLayoutSnapshot(state: LayoutSettings): boolean {
  return cache.local.setJSON(LAYOUT_SETTING_KEY, buildLayoutSnapshot(state))
}

/**
 * 写快照并把"写不进"变成可见结局（三条通道共用这一个出口）。
 *
 * 返回值仍然给调用方：需要分支提示的页面自己判，不需要提示的页面至少获得留痕。
 * 措辞、会话内去重、聚合弹窗都交给 `utils/persistResult`（b126 ⑤ 立的唯一出口）——
 * 这里若再补一句自己的 `errorHub.report(...)`，同一次失败就有两种措辞、两套去重
 * （AGENTS ㉘：同一句纪律写两遍就有两个严格度；b125 ⑤：同一次失败只许一条提示）。
 */
export function persistLayoutSettings(state: LayoutSettings): boolean {
  return reportPersistWrite(LAYOUT_SETTING_KEY, writeLayoutSnapshot(state)) === 'ok'
}
