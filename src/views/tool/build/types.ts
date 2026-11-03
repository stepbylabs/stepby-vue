/**
 * 表单构建器（tool/build）共享类型
 *
 * 背景：构建器节点/表单配置由用户拖拽动态生成，历史上统一标为 `any`，
 * 丢失全部类型安全（F-3）。此处给出「最小结构化类型」：只约束构建器确有读写的字段，
 * 其余未知字段通过索引签名放行 —— 既恢复 IDE 补全与拼写纠错，
 * 又不与运行时动态行为冲突（不夸大断言、不引入虚构字段）。
 *
 * 说明（live-editing contract）：`activeData` 由父组件以**整对象**持有并向下传递，
 * 子组件 RightPanel 直接 `v-model` 就地修改其字段（低代码场景的既有且有意设计，
 * 见 AGENTS.md `vue/no-mutating-props` 豁免登记）。因此这里只做「只读形状约束」，
 * 不改写为 emit 单向数据流 —— 单字段 emit 与父组件 188 处整对象引用天然冲突。
 */

/** 正则校验项（activeData.regList 元素） */
export interface BuildNodeRegItem {
  pattern: string
  message: string
}

/**
 * 值域档：这些键在属性面板上由 `el-radio-group` 给出，**可选值就是面板上那几个按钮**。
 *
 * 为什么把档位写成 `const` 数组而不是只写联合类型：EP 的 radio-group 声明的载荷是
 * `string | number | boolean`（宽到能塞进任何值），而存档值只接受这几个字面量。
 * 类型与「写入时的那次判定」必须同源——数组是事实，联合类型由它派生，
 * 于是「面板加了个按钮但忘了进数组」与「数组里多一档但类型没改」都过不了编译。
 */
export const NODE_SIZE_OPTIONS = ['large', 'default', 'small'] as const
export const LABEL_POSITION_OPTIONS = ['left', 'right', 'top'] as const
export const ALIGN_OPTIONS = ['top', 'middle', 'bottom'] as const
export const JUSTIFY_OPTIONS = ['start', 'center', 'end', 'space-around', 'space-between'] as const
export const OPTION_TYPE_OPTIONS = ['default', 'button'] as const
export const LIST_TYPE_OPTIONS = ['text', 'picture', 'picture-card'] as const
export const DATA_TYPE_OPTIONS = ['dynamic', 'static'] as const
export const CONTROLS_POSITION_OPTIONS = ['', 'right'] as const

/**
 * 选项 / 可编辑树的节点。
 *
 * 下拉、单选、多选把 `options` 当扁平列表用（`{label, value}`），级联选择把它当树用
 * （`el-tree node-key="id"` + 增删父/子节点），所以同一个数组有两种形状——
 * 这里把两种都声明出来，`id` 与 `children` 只在树那一路出现。
 */
export type TreeNodeData = {
  /** 树节点键：`el-tree` 按它定位，TreeNodeDialog 提交时由全局 id 计数器给出 */
  id?: string | number
  label?: string
  /** 选项取值：可以是数字（配置表默认 1/2）、字符串，或被用户改写后的任意形态 */
  value?: unknown
  children?: TreeNodeData[]
  [key: string]: unknown
}

/**
 * 构建器节点数据的**具名声明**（不含索引签名）。
 *
 * 逐个声明的键 = **配置表（utils/generator/config.js）播种过的** ∪ **属性面板
 * （RightPanel.vue）真读写的**，两边的并集都在这里；其余动态键由下面 `BuildNodeData`
 * 的索引签名放行。
 *
 * 为什么索引签名不写在同一份里：`Omit<T, K>` 取的是 `keyof T`，而带字符串索引签名的接口
 * 其 `keyof` 被 `string` 吸收，`Exclude<string | number, 'formId'>` 仍是 `string | number`
 * ——`Pick` 因此只剩索引签名，**全部具名声明被折叠成 `unknown`**（b151 由
 * 单文件 tsc 探针实测（台账 b151 §4）：读 `label` 当场报
 * `Type 'unknown' is not assignable to type 'string | undefined'`）。拆两份之后，
 * `CanvasNodeData` / `PaletteComponent` 做减法的对象是具名那一份，索引签名再交回去，
 * 两者才各说各的事。
 *
 * 为什么不能只留索引签名：`unknown` 在模板里一旦经过 `v-if="x !== undefined"` 收窄就变成
 * `{}`，于是 60 多个绑定点全部报 TS2322/TS2339（b151 实测 RightPanel 一个文件 82 条），
 * 而这些报错的成因各不相同——「面板能改但生成器不读」这件事恰恰被这片噪声盖住了。
 * 声明之后，读侧有了真实形状，写侧的窄域字段（下面的 `*_OPTIONS`）由 `activeValue.ts`
 * 的归一出口守住，域外载荷一律不写入。
 */
export interface BuildNodeDeclared {
  /** 节点唯一 id（新增/复制节点时递增分配） */
  formId?: number
  /** 渲染键（drawingList 内部排序/去重用） */
  renderKey?: number
  /** Element Plus 组件标签，如 el-input / el-select */
  tag?: string
  /** 组件中文名（右侧面板标题展示） */
  componentName?: string
  /** 组件图标名 */
  tagIcon?: string
  /** 布局类型（rowFormItem / colFormItem） */
  layout?: string
  /** 是否在右侧面板展示这棵节点树 */
  layoutTree?: boolean
  /** 是否允许在面板里换组件类型 */
  changeTag?: boolean
  /** 文档链接 */
  document?: string
  /** 子节点（rowFormItem 嵌套） */
  children?: BuildNodeData[]

  /** 绑定字段名（v-model） */
  vModel?: string
  /** 显示标题 */
  label?: string
  /** 占位文案 */
  placeholder?: string
  /** 范围端点的占位文案（日期/时间范围） */
  'start-placeholder'?: string
  'end-placeholder'?: string
  /** 栅格宽度（1-24） */
  span?: number
  /** 表单项 label 宽度（px；配置表用 `null` 表示「跟随全局」） */
  labelWidth?: number | null
  /** 栅格间距（rowFormItem） */
  gutter?: number
  /** 组件自身样式（目前只有 width） */
  style?: { width?: string }
  /** 组件尺寸档 */
  size?: (typeof NODE_SIZE_OPTIONS)[number]
  /** 行容器对齐方式 */
  justify?: (typeof JUSTIFY_OPTIONS)[number]
  align?: (typeof ALIGN_OPTIONS)[number]

  /** 是否必填（透传 el-form-item required） */
  required?: boolean
  disabled?: boolean
  readonly?: boolean
  /** 文本类控件的 type（text / textarea / password / date / daterange / primary …） */
  type?: string
  /** 正则校验列表 */
  regList?: BuildNodeRegItem[]
  /**
   * 默认值：值域**就是** `utils/generator/render.js` 声明的 `modelValue` 接受域
   * （文本 / 数字 / 开关 / 日期 / 多选数组 / 级联对象），再加上 `null`。
   *
   * 此前这里是 `unknown`，配合 render 组件没有声明 prop，两侧各自"看不清"：
   * 画布项的默认值既能被写成任何形状，也不会有任何一处检查它能不能被控件接住。
   *
   * `null` 不是多余的一档：`config.js` 的组件模板就把「未设置默认值」写成 `null`，
   * 而 `setTimeValue` / `colorFormatChange` 在改日期类型、改颜色格式时也必须把它清空——
   * 只允许 `undefined` 会让这三处写入各报一条 TS2322，于是"清空"这件事在类型层没有合法表达。
   */
  defaultValue?: string | number | boolean | Date | unknown[] | Record<string, unknown> | null

  // —— 输入类 ——
  clearable?: boolean
  maxlength?: string | number | null
  'show-word-limit'?: boolean
  'show-password'?: boolean
  prepend?: string
  append?: string
  'prefix-icon'?: string
  'suffix-icon'?: string
  autosize?: { minRows?: number; maxRows?: number }
  min?: number
  max?: number
  step?: number
  precision?: number
  'step-strictly'?: boolean
  'controls-position'?: (typeof CONTROLS_POSITION_OPTIONS)[number]

  // —— 选择类 ——
  options?: TreeNodeData[]
  optionType?: (typeof OPTION_TYPE_OPTIONS)[number]
  multiple?: boolean
  filterable?: boolean
  border?: boolean
  separator?: string
  /** 级联的字段映射：`el-cascader` 的 props 是「props 里再套一层 props」 */
  props?: { props?: { multiple?: boolean } }
  'show-all-levels'?: boolean
  /** 静态/动态数据源（只有 static 那一路把 options 当可编辑树） */
  dataType?: (typeof DATA_TYPE_OPTIONS)[number]
  labelKey?: string
  valueKey?: string
  childrenKey?: string

  // —— 开关 / 评分 / 滑块 ——
  'active-text'?: string
  'inactive-text'?: string
  'active-color'?: string | null
  'inactive-color'?: string | null
  'active-value'?: string | number | boolean
  'inactive-value'?: string | number | boolean
  'allow-half'?: boolean
  'show-text'?: boolean
  'show-score'?: boolean
  'show-stops'?: boolean
  range?: boolean
  'is-range'?: boolean

  // —— 日期 / 时间 / 颜色 ——
  format?: string
  'value-format'?: string
  'range-separator'?: string
  'color-format'?: string
  'show-alpha'?: boolean
  /**
   * 旧版 Vue2 表单设计器遗留的可选项：`config.js` 不播种它，属性面板只在它已存在时才显示这一项，
   * 生成器（html.js）按同样的条件把它写回代码。保留声明——手工导入的配置里带着它时，
   * 这条通道是通的；本仓的组件模板不产生它。
   */
  'picker-options'?: { selectableRange?: string }

  // —— 上传 ——
  action?: string
  accept?: string
  name?: string
  'auto-upload'?: boolean
  'list-type'?: (typeof LIST_TYPE_OPTIONS)[number]
  showTip?: boolean
  tip?: string
  buttonText?: string
  fileSize?: number
  sizeUnit?: string
  icon?: string
}

/**
 * 构建器节点数据 = 上面的具名声明 + 「未知动态键由索引签名放行」。
 * 这是面板与画布两侧共用的那一份；要做必填收窄请从 `BuildNodeDeclared` 出发。
 */
export interface BuildNodeData extends BuildNodeDeclared {
  [key: string]: unknown
}

/**
 * 画布上的节点 = `BuildNodeData` + 「已分配定位键 `formId`」这一条事实。
 *
 * 组件模板（config.js 的三个数组）里还没有 formId，节点被加进画布时才由 `idGlobal` 分配；
 * 而画布上的每一次定位（高亮 / 复制 / 删除 / `findIndex(formId === activeId)`）都以它为准。
 *
 * 用 `Omit` 而不是直接交叉：`BuildNodeDeclared['formId']` 是可选的，与 `{ formId: number }`
 * 相交后仍读成 `number | undefined`（b151 实测 drawingDefault 的默认节点就是这样），于是这条
 * 声明等于没声明——必填性必须先把可选的那一份摘掉。末尾再并回一次索引签名，
 * 是为了让画布节点仍然接得住用户拖出来的任意动态键（`Omit` 的减法只针对具名那一份）。
 */
export type CanvasNodeData = Omit<BuildNodeDeclared, 'formId'> & { formId: number } & {
  [key: string]: unknown
}

/**
 * 左侧「组件面板」里的一个可拖拽模板 = 节点形状 + 「名称与图标必有」这一条事实。
 *
 * 为什么这两键可以写成必填而不算夸大断言：`utils/generator/config.js` 的三个面板数组共
 * **19 个条目**（inputComponents 4 / selectComponents 13 / layoutComponents 2），逐条按括号深度
 * 解析后**每一个**都在对象体第一层直接写了 `label` 与 `tagIcon`（b151 按括号深度逐条解析实测：缺 label 0 / 缺 tagIcon 0，台账 b151 §4）。而右侧面板的组件类型下拉
 * 正是拿这两键渲染每一行（`:key` / `:label` / `icon-class`），缺任何一个那一行就画不出来——
 * 把它们说成可选不是保守，是把渲染的必要条件说成可能不成立，于是 3 个绑定点各报一条
 * `string | undefined` 不匹配（b151 实测）。
 */
export type PaletteComponent = Omit<BuildNodeDeclared, 'label' | 'tagIcon'> & {
  label: string
  tagIcon: string
} & {
  [key: string]: unknown
}

/**
 * 表单整体配置（formConf）。
 *
 * 这里逐个声明的键，都是 `FormPropsPanel.vue` 与 `RightPanel.vue` **真读写**的那些：
 * 只留索引签名时，`formConf.formRe`（拼错）与 `formConf.size`（值域外）一样能编译通过，
 * 「配置面板上写了但生成器不认」的静默失效正是本仓反复立案的那一族（b139 `genPath`）。
 * 其余动态键仍由索引签名放行——本表不声称覆盖了全部。
 */
export interface BuildFormConf {
  /** 表单列宽（label-width） */
  span?: number
  /** `<el-form ref="…">` 的名字 */
  formRef?: string
  /** 表单数据对象名（`<el-form :model="…">`） */
  formModel?: string
  /** 校验规则对象名（`:rules="…"`） */
  formRules?: string
  /** 组件尺寸档：与 EP 的三档一致，不设第四种 */
  size?: (typeof NODE_SIZE_OPTIONS)[number]
  /** 标签位置档 */
  labelPosition?: (typeof LABEL_POSITION_OPTIONS)[number]
  /** 标签宽度（px）；`null` 是 EP 数字控件「清空」的真实产出，必须能容纳 */
  labelWidth?: number | null
  /** 栅格间隔（px） */
  gutter?: number | null
  /** 整表禁用 */
  disabled?: boolean
  /** 是否生成提交/重置按钮 */
  formBtns?: boolean
  /** 未聚焦时是否显示组件边框（画布样式，不进生成代码） */
  unFocusedComponentBorder?: boolean
  [key: string]: unknown
}

/**
 * 「生成代码」弹窗消费的载荷：表单配置（含动态键）+ 画布上的字段清单。
 *
 * `fields` 由 `AssembleFormData()` 从 `drawingList` 深拷贝而来，其余键即 `formConf` 的各项配置，
 * 因此这里必须与 `BuildFormConf` 取同一个索引签名口径，而不是借用 DOM 的 `FormData`（b151 之前的写法）。
 */
export type BuildFormData = BuildFormConf & {
  fields: BuildNodeData[]
}

/** 「生成代码」弹窗提交的载荷（文件名 + 导出形态），index.vue 与 CodeTypeDialog 共用同一份定义 */
export interface GenerateConf {
  type?: string
  fileName?: string
}

/** 树节点弹窗（TreeNodeDialog）提交的载荷：节点名称与取值 */
export type TreeNodeFormData = {
  /** 节点键：提交时由全局 id 计数器给出（见 TreeNodeDialog 的 handleConfirm） */
  id?: string | number
  label?: string
  /** 选项取值：`数据类型=number` 时按严格十进制解析后写成数字 */
  value?: string | number
}
