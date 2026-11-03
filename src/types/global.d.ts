/* eslint-disable @typescript-eslint/no-explicit-any */
/** 模块类型声明 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

/** Vite 环境变量类型 */
interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string
  readonly VITE_APP_BASE_API: string
  readonly VITE_APP_ENV: string
  /** Service Worker 运行时缓存档：off（默认）| network-first（见 src/utils/swCache.ts） */
  readonly VITE_PWA_API_CACHE: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Vite 编译期全局常量（在 vite.config.ts 的 define 中注入） */
declare const __APP_VERSION__: string
declare const __BUILD_TIME__: string

// nprogress（第三方库未自带类型）
declare module 'nprogress' {
  export interface NProgressOptions {
    minimum?: number
    template?: string
    easing?: string
    speed?: number
    trickle?: boolean
    trickleSpeed?: number
    showSpinner?: boolean
    parent?: string
    barSelector?: string
  }

  export interface NProgress {
    start(): NProgress
    set(n: number): NProgress
    inc(amount?: number): NProgress
    done(force?: boolean): NProgress
    remove(): void
    configure(options: NProgressOptions): NProgress
    status: number | null
  }

  const nprogress: NProgress
  export default nprogress
}

// js-cookie（3.x 未正确暴露 .d.ts，需自定义声明以匹配实际 API）
declare module 'js-cookie' {
  export interface CookieAttributes {
    expires?: number | Date
    path?: string
    domain?: string
    secure?: boolean
    sameSite?: 'strict' | 'lax' | 'none'
    httpOnly?: boolean
  }
  const Cookies: {
    get(name?: string): string | undefined
    getJSON(name?: string): any
    set(name: string, value: string, attributes?: CookieAttributes): string
    remove(name: string, attributes?: CookieAttributes): void
    withAttributes(attributes: CookieAttributes): typeof Cookies
    withConverter(converter: {
      read: (value: string, name: string) => string
      write: (value: string, name: string) => string
    }): typeof Cookies
  }
  export default Cookies
}

// file-saver
declare module 'file-saver' {
  export interface FileSaverOptions {
    autoBOM?: boolean
  }
  export function saveAs(data: Blob | string, filename?: string, options?: FileSaverOptions): void
  export function saveAs(data: Blob | string, filename?: string, disableAutoBOM?: boolean): void
  export default saveAs
}

// js-beautify（2.x 未自带 .d.ts，且 @types/js-beautify 未安装）
declare module 'js-beautify' {
  /**
   * 只声明本仓真正消费的那三个入口：`build/index.vue` 用 `html` 把生成的
   * `html + script + css` 拼串格式化后再下载/预览。选项原样透传给库，这里不复制它的键表
   * （那是第二事实源，且本仓不按键读它）。
   */
  export interface Beautifier {
    html(code: string, options?: Record<string, unknown>): string
    js(code: string, options?: Record<string, unknown>): string
    css(code: string, options?: Record<string, unknown>): string
  }
  const beautifier: Beautifier
  export default beautifier
}

// sortablejs
declare module 'sortablejs' {
  /**
   * `onEnd` 回调收到的事件对象。字段逐个由 `node_modules/sortablejs/src/EventDispatcher.js`
   * 的赋值语句取证（本仓 sortablejs@1.15.7 **不带任何 .d.ts**，所以这份手写声明就是唯一类型）：
   * `evt.to = toEl || rootEl` / `evt.from = fromEl || rootEl` / `evt.item = targetEl || rootEl`
   * 三者恒有值；`oldIndex` / `newIndex` 在 'end' 这一路上由 `Sortable.js` 派发前先做
   * `if (newIndex == null || newIndex === -1) newIndex = oldIndex` 归一，因此取到的是数字而不是 null
   * ——这一点决定了三个 `splice(evt.oldIndex, 1)` 调用点不需要额外的空值分支。
   */
  export interface SortableEvent {
    oldIndex: number
    newIndex: number
    /** 拖拽**结束所在**的容器（跨容器投放时与 `from` 不同——构建器正是用这对值判「是不是新拖入」） */
    to: HTMLElement
    /** 拖拽**起点**容器 */
    from: HTMLElement
    /** 被拖动的元素 */
    item: HTMLElement
  }

  export interface SortableOptions {
    animation?: number
    easing?: string
    ghostClass?: string
    chosenClass?: string
    // 拖拽手柄的 CSS 选择器（sortablejs 的真实选项，`views/tool/gen/editTable.vue` 用它把
    // 拖拽限制在表头的 `.allowDrag` 上）。此前这份手写声明漏了它，于是调用点压了一条
    // `@ts-expect-error` 把**整行**的类型检查一起关掉——缺的是我们自己的声明，不是库的能力。
    handle?: string
    /**
     * 拖拽组：同一 `name` 的容器之间可以互相投放；`pull: 'clone'` 表示源列表只复制不移走
     * （表单构建器左侧组件面板正是靠它做到「反复拖入同一个模板」）。
     * 值域只定义在这一份里——vuedraggable 经 `$attrs` 转发同一个选项，那边只做类型包装，
     * 于是「同一句规则写两遍就有两个严格度」（AGENTS ㉘）不再有载体。
     */
    group?: string | { name?: string; pull?: boolean | 'clone'; put?: boolean | 'clone' }
    /** 是否允许列表内部换位（`false` = 只能被拖出去，不能拖动排序） */
    sort?: boolean
    /** 可拖拽子元素的 CSS 选择器 */
    draggable?: string
    /** 临时停用拖拽（仪表盘的非编辑态就是这一档） */
    disabled?: boolean
    onEnd?: (evt: SortableEvent) => void
  }

  export default class Sortable {
    static create(el: HTMLElement, options: SortableOptions): Sortable
    destroy(): void
    toArray(): string[]
    sort(order: string[]): void
  }
}

// vuedraggable —— 刻意**不**在这里声明（b151）。
// 库自带 `node_modules/vuedraggable/src/vuedraggable.d.ts`（4.1.0，`types` 字段指向它）。
// 而本文件是**脚本**（无顶层 import/export），在这里写 `declare module 'vuedraggable' { … }`
// 不是模块增强而是**环境模块声明**：它不合并，整块顶替库自带的那份 ⇒ 库真实的 props 契约
// （`list` / `modelValue` / `itemKey` / `clone` / `tag` / `move` / `componentData`）从类型层消失。
// 上一批给 `vue` 写过同形状的手抄桩，实测代价是 vuetsc 对整站 Vue 类型面失明（移除后报出 1885 条）。
// 库缺的那一半——经 `$attrs` 转发给 `Sortable.create()` 的选项与回调——现在写在**调用点**：
// 类型取自本文件里那份 `sortablejs` 声明（sortablejs 确实不带任何 .d.ts，手写声明是唯一类型来源），
// 见 `views/tool/build/index.vue::panelSortable` / `canvasSortable`、
// `views/tool/build/DraggableItem.vue::innerSortable`、`views/dashboard/index.vue::gridSortable`。
// 这条纪律由 `src/types/vueGlobals.guard.test.ts` 的遮蔽锁常驻把关（脚本文件 declare module
// 一个"TS 能解析到 .d.ts"的包 ⇒ 违规，真实树必须 0 处）。

// View Transitions API（浏览器实验性 API，TS DOM lib 默认未定义）
interface ViewTransition {
  finished: Promise<void>
  ready: Promise<void>
  updateCallbackDone: Promise<void>
  skipTransition(): void
}

interface Document {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransition
  /** 自定义标记：主题切换过渡进行中 */
  __themeTransitionInProgress?: boolean
}
