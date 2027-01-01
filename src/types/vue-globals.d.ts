/**
 * vue 全局注册面的**类型增强**（b151）。
 *
 * ## 为什么必须有这个文件
 *
 * `app.directive(...)` / `app.config.globalProperties.$modal = ...` / `svgicon.ts` 的
 * `app.component(...)` 三条注册通道，运行时都生效，但**类型层一无所知**：
 * `v-hasPermi`、`$modal`、`<QuestionFilled />` 在 `strictTemplates` 下各报一条"成员不存在"，
 * 而真实项目里这类注册名有 91 + 6 + 2 个。
 *
 * ## 为什么它必须是一个**模块**
 *
 * 这些接口只能靠 module augmentation 扩展。增强写在含顶层 `import`/`export` 的文件里才是增强；
 * 写在脚本（非模块）的 `.d.ts` 里，`declare module 'vue' { … }` 会被 TS 当成**环境模块声明**，
 * 它不合并、而是**整块顶替**真实 `vue` 模块。b151 之前的形态正是这样——
 * `src/types/global.d.ts` 里那句为了 `proxy: any` 的"增强"把整个 vue 类型面遮蔽成 any：
 * `import { ref } from 'vue'` 得到 any、pinia store 的 state 在 store 外得到 any、
 * 门禁里的 `vuetsc` 因此**结构性失明**（移除该块后同一条命令报出 1885 条错误）。
 * 由 `src/types/vueGlobals.guard.test.ts` 常驻钉住两件事：本文件必须是模块，
 * 且 `global.d.ts` 里不得再出现 `declare module 'vue'`。
 */
export {}

import type { Directive } from 'vue'
import type modal from '@/plugins/modal'
import type { formatZonedWallclock, parseTime } from '@/utils/stepby'

declare module 'vue' {
  /** `src/directive/index.ts` 的五个自定义指令 + `@vueuse/motion` 的 `v-motion` */
  interface GlobalDirectives {
    vHasRole: Directive
    vHasPermi: Directive
    vCopyText: Directive
    vWatermark: Directive
    vDesensitize: Directive
    vMotion: Directive
  }

  /** `installPlugins` / `main.ts` 注册的 globalProperties（成员由各自实现的类型反推，不手抄方法表） */
  interface ComponentCustomProperties {
    $modal: typeof modal
    parseTime: typeof parseTime
    /**
     * 时区感知的墙钟过滤器（b458）。
     *
     * 后端合法存在「别的时区的墙钟串」（`JobVo.nextValidTime` 按 `[scheduler].timezone`
     * 产出），而 `parseTime` 对空格串一律按**浏览器本地时区**解释 ⇒ 跨时区部署时
     * 静默偏 8 小时。模板必须能拿到按时区名解释的那一支。
     */
    formatZonedWallclock: typeof formatZonedWallclock
  }

  /**
   * 允许出现在**任意组件**上的原生 HTML 属性与 DOM 事件监听器。
   *
   * Vue 的组件属性检查只看组件自己声明的 props，落到根元素上的透传属性（fallthrough attrs）
   * 因此一律报 `TS2353`——`aria-label` 一处 414 条即为此类，而它们既是可访问性硬要求
   * （a11y 全站判据要读它），也是 `<el-input @keyup.enter>` 这类正常写法。
   *
   * ⚠ 这里**只登记 DOM 层**的属性与监听器，**不含** `onChange` / `onSelect` / `onConfirm`
   * 这类"看起来像组件事件"的名字：组件不 emit 却监听它，是 b110 立过的那类真缺陷
   * （`strictTemplates` 抓未注册组件与未知 prop 的价值正在于此），白名单一放宽就等于把判据关掉。
   *
   * 名单**逐条来自本轮实测**（`vue-tsc` 的 TS2353 名字计数），不是"HTML 规范里允许的都对上"：
   * 多写一条 = 多关掉一处未知属性检测，所以将来出现新名字时要先问"这是透传还是组件不 emit"。
   */
  interface ComponentCustomProps {
    id?: string
    title?: string
    rel?: string
    alt?: string
    role?: string
    tabindex?: number | string
    'aria-label'?: string
    'aria-hidden'?: boolean | 'true' | 'false'
    'aria-expanded'?: boolean | 'true' | 'false'
    // 折叠面板的可访问关系属性：`<el-button aria-controls>`（AI 面板 / 任务统计面板）、
    // `<el-icon aria-pressed>`（登录页暗色开关）。三者都落在组件根元素上，是 WAI-ARIA
    // 的标准状态属性，与 `aria-expanded` 同一族（少了它，辅助技术读不到"哪个按钮控制哪块区域"）。
    'aria-controls'?: string
    'aria-pressed'?: boolean | 'true' | 'false'
    'aria-current'?: string
    onClick?: (evt: MouseEvent) => void
    onKeyup?: (evt: KeyboardEvent) => void
    onKeydown?: (evt: KeyboardEvent) => void
    onSubmit?: (evt: SubmitEvent) => void
    onWheel?: (evt: WheelEvent) => void
    onBlur?: (evt: FocusEvent) => void
  }

  /**
   * `src/components/SvgIcon/svgicon.ts` 的 `elementIcons` 登记表（92 个）。
   *
   * 名单与实现同源由守卫逐名对账（漏登记在运行时是**空白图标**，在类型层是下面这些报错，
   * 两边必须是同一集合，否则等于第二事实源）。
   */
  interface GlobalComponents {
    ArrowDown: typeof import('@element-plus/icons-vue').ArrowDown
    ArrowLeft: typeof import('@element-plus/icons-vue').ArrowLeft
    ArrowRight: typeof import('@element-plus/icons-vue').ArrowRight
    ArrowUp: typeof import('@element-plus/icons-vue').ArrowUp
    Back: typeof import('@element-plus/icons-vue').Back
    Bell: typeof import('@element-plus/icons-vue').Bell
    Calendar: typeof import('@element-plus/icons-vue').Calendar
    CaretRight: typeof import('@element-plus/icons-vue').CaretRight
    ChatDotRound: typeof import('@element-plus/icons-vue').ChatDotRound
    ChatLineSquare: typeof import('@element-plus/icons-vue').ChatLineSquare
    Check: typeof import('@element-plus/icons-vue').Check
    CircleCheck: typeof import('@element-plus/icons-vue').CircleCheck
    CircleClose: typeof import('@element-plus/icons-vue').CircleClose
    CirclePlus: typeof import('@element-plus/icons-vue').CirclePlus
    Clock: typeof import('@element-plus/icons-vue').Clock
    Close: typeof import('@element-plus/icons-vue').Close
    Cloudy: typeof import('@element-plus/icons-vue').Cloudy
    Coin: typeof import('@element-plus/icons-vue').Coin
    Collection: typeof import('@element-plus/icons-vue').Collection
    Connection: typeof import('@element-plus/icons-vue').Connection
    CopyDocument: typeof import('@element-plus/icons-vue').CopyDocument
    Cpu: typeof import('@element-plus/icons-vue').Cpu
    DArrowLeft: typeof import('@element-plus/icons-vue').DArrowLeft
    DArrowRight: typeof import('@element-plus/icons-vue').DArrowRight
    DataAnalysis: typeof import('@element-plus/icons-vue').DataAnalysis
    DataBoard: typeof import('@element-plus/icons-vue').DataBoard
    DataLine: typeof import('@element-plus/icons-vue').DataLine
    Delete: typeof import('@element-plus/icons-vue').Delete
    Document: typeof import('@element-plus/icons-vue').Document
    DocumentAdd: typeof import('@element-plus/icons-vue').DocumentAdd
    DocumentCopy: typeof import('@element-plus/icons-vue').DocumentCopy
    Download: typeof import('@element-plus/icons-vue').Download
    Edit: typeof import('@element-plus/icons-vue').Edit
    Files: typeof import('@element-plus/icons-vue').Files
    Filter: typeof import('@element-plus/icons-vue').Filter
    Finished: typeof import('@element-plus/icons-vue').Finished
    Folder: typeof import('@element-plus/icons-vue').Folder
    FolderOpened: typeof import('@element-plus/icons-vue').FolderOpened
    FullScreen: typeof import('@element-plus/icons-vue').FullScreen
    Grid: typeof import('@element-plus/icons-vue').Grid
    Hide: typeof import('@element-plus/icons-vue').Hide
    Histogram: typeof import('@element-plus/icons-vue').Histogram
    HomeFilled: typeof import('@element-plus/icons-vue').HomeFilled
    InfoFilled: typeof import('@element-plus/icons-vue').InfoFilled
    Key: typeof import('@element-plus/icons-vue').Key
    Lightning: typeof import('@element-plus/icons-vue').Lightning
    Link: typeof import('@element-plus/icons-vue').Link
    List: typeof import('@element-plus/icons-vue').List
    Loading: typeof import('@element-plus/icons-vue').Loading
    Lock: typeof import('@element-plus/icons-vue').Lock
    MagicStick: typeof import('@element-plus/icons-vue').MagicStick
    Menu: typeof import('@element-plus/icons-vue').Menu
    Message: typeof import('@element-plus/icons-vue').Message
    Minus: typeof import('@element-plus/icons-vue').Minus
    Money: typeof import('@element-plus/icons-vue').Money
    Monitor: typeof import('@element-plus/icons-vue').Monitor
    Odometer: typeof import('@element-plus/icons-vue').Odometer
    OfficeBuilding: typeof import('@element-plus/icons-vue').OfficeBuilding
    Operation: typeof import('@element-plus/icons-vue').Operation
    PictureFilled: typeof import('@element-plus/icons-vue').PictureFilled
    PieChart: typeof import('@element-plus/icons-vue').PieChart
    Plus: typeof import('@element-plus/icons-vue').Plus
    Pointer: typeof import('@element-plus/icons-vue').Pointer
    Position: typeof import('@element-plus/icons-vue').Position
    Printer: typeof import('@element-plus/icons-vue').Printer
    Promotion: typeof import('@element-plus/icons-vue').Promotion
    QuestionFilled: typeof import('@element-plus/icons-vue').QuestionFilled
    Rank: typeof import('@element-plus/icons-vue').Rank
    Reading: typeof import('@element-plus/icons-vue').Reading
    Refresh: typeof import('@element-plus/icons-vue').Refresh
    RefreshLeft: typeof import('@element-plus/icons-vue').RefreshLeft
    RefreshRight: typeof import('@element-plus/icons-vue').RefreshRight
    Remove: typeof import('@element-plus/icons-vue').Remove
    RemoveFilled: typeof import('@element-plus/icons-vue').RemoveFilled
    Right: typeof import('@element-plus/icons-vue').Right
    ScaleToOriginal: typeof import('@element-plus/icons-vue').ScaleToOriginal
    Search: typeof import('@element-plus/icons-vue').Search
    Select: typeof import('@element-plus/icons-vue').Select
    Setting: typeof import('@element-plus/icons-vue').Setting
    Share: typeof import('@element-plus/icons-vue').Share
    Sort: typeof import('@element-plus/icons-vue').Sort
    Star: typeof import('@element-plus/icons-vue').Star
    StarFilled: typeof import('@element-plus/icons-vue').StarFilled
    Switch: typeof import('@element-plus/icons-vue').Switch
    Timer: typeof import('@element-plus/icons-vue').Timer
    Top: typeof import('@element-plus/icons-vue').Top
    TrendCharts: typeof import('@element-plus/icons-vue').TrendCharts
    Unlock: typeof import('@element-plus/icons-vue').Unlock
    Upload: typeof import('@element-plus/icons-vue').Upload
    UploadFilled: typeof import('@element-plus/icons-vue').UploadFilled
    User: typeof import('@element-plus/icons-vue').User
    UserFilled: typeof import('@element-plus/icons-vue').UserFilled
    VideoCamera: typeof import('@element-plus/icons-vue').VideoCamera
    VideoPause: typeof import('@element-plus/icons-vue').VideoPause
    VideoPlay: typeof import('@element-plus/icons-vue').VideoPlay
    View: typeof import('@element-plus/icons-vue').View
    Warning: typeof import('@element-plus/icons-vue').Warning
    WarningFilled: typeof import('@element-plus/icons-vue').WarningFilled
  }
}
