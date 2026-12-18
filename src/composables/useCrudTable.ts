import {
  getCurrentScope,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
  type Ref,
  type ShallowRef
} from 'vue'
import modal from '@/plugins/modal'
import { download } from '@/utils/request'
import { buildUrlQuery, readUrlQueryInto } from '@/utils/queryUrl'
import { registerFilterContext } from '@/composables/useFilterSchemes'
import type { FilterSchemeQueryValue } from '@/types'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute, type RouteLocationNormalizedLoaded, type Router } from 'vue-router'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { createLatestGuard, type LatestGuard } from '@/composables/latestRequest'
import { useQueryUrlAuthority, type QueryUrlAuthorityHandle } from '@/composables/queryUrlAuthority'
import { focusFirstError } from '@/utils/formValidate'
import { applySortChange, type SortQueryTarget } from '@/utils/sortDirection'
import type { FormInstance } from 'element-plus'

/**
 * 空页回退：删掉末页最后一条后页码越界，列表会显示"暂无数据"而前面还有数据。
 * 返回应当请求的页码（只在"有数据但当前页为空"时回退，避免筛选无结果时白跑）。
 *
 * b132：带 `pageSize` 时**一次性收敛到末页**，不再逐页 -1。
 * 取证：深链 `?pageNum=9999` 在旧实现里每一轮只回退一页，用户会看到 9998 次
 * 连续列表请求（b131 让 URL 可分享之后这条路径更现实）；实测 3 条数据、
 * pageSize=10 时末页 = 1，旧实现要连发 9998 次才停。`total` 已知时末页可由
 * `ceil(total/pageSize)` 直接算出——那才是"有数据但当前页为空"的唯一确定的落点。
 * 不给 `pageSize` 的调用方（手写列表页沿用三参签名）保持原语义。
 */
export function pageAfterEmptyResult(
  pageNum: number | undefined,
  rowCount: number,
  total: number,
  pageSize?: number
): number {
  // b173：调用方的 queryParams.pageNum 在类型上可缺省（PageDomain 为可选键），运行时
  // 由分页器恒定保证有值——签名收宽 + ?? 1 在根上清偿 9 个调用点的同一形状，
  // 不必每处各自 `!` 断言。
  const page = pageNum ?? 1
  if (rowCount !== 0 || total <= 0 || page <= 1) return page
  const lastPage = pageSize && pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : page - 1
  return Math.min(page, lastPage)
}

/**
 * 前端切片分页的页码收敛：本地页码超过"仍存在的页数"时回到最后一页。
 *
 * 全量拉取后在前端 slice 分页的页面（如在线用户）删掉末页最后一条时，
 * 服务端分页的空页回退（pageAfterEmptyResult）看不见这种越界——行数仍非 0，
 * 只是不足以填满当前页；不收敛就会停在空页而前面还有数据。
 */
export function clampPageToRowCount(pageNum: number, rowCount: number, pageSize: number): number {
  const size = pageSize > 0 ? pageSize : 1
  const maxPage = Math.max(1, Math.ceil(rowCount / size))
  return pageNum > maxPage ? maxPage : pageNum
}

/**
 * 通用 CRUD 表格 composable
 * 抽取岗位/角色/字典/通知/参数/定时任务/备份等页面的共性逻辑
 *
 * 调用方自行定义 form / queryParams / rules（页面特有结构），
 * 通过本 composable 注入 API 和状态管理，返回可直接在模板使用的方法。
 *
 * 未保存守卫（UX-5）：handleAdd/handleUpdate 打开时快照表单；cancel 与
 * beforeDialogClose（页面 el-dialog 绑定 :before-close）在脏表单关闭前确认；
 * submitForm 成功后自动刷新基准。
 */
/**
 * b474：表单形状守卫（编译期契约）。
 *
 * 行类型 T（列表/详情 VO）与表单类型 F 形状互斥时（典型：SaveDto 的 `id?`/`enabled: string`
 * 与生成 VO 的 `id: number`/`enabled: string | null`/`lastFiredAt` 等互不赋值），详情回填
 * **必须**经过 `toForm` 转换，否则就是把 VO 冒充表单——页面侧此前只能写
 * `form.value = data as unknown as F` 双跳断言让编译器闭嘴。
 * TS 无法在单个接口内部表达「F ≠ T 时必填」，故以交叉守卫表达：T 不能整体充当 F 时
 * `toForm` 升级为必填（缺即编译错）；F 与 T 同形（绝大多数页面）时零约束。
 */
export type FormShapeGuard<T extends object, F extends object> = [T] extends [F] ? object : { toForm: (row: T) => F }

export interface UseCrudTableOptions<T extends object, Q extends CrudPageQuery, F extends object = T> {
  /** 列表查询 API */
  listApi: (params: Q) => Promise<unknown>
  /** 详情查询 API（可选：只读列表页不传 ⇒ 不暴露 handleUpdate，误调用时报错而非静默） */
  getApi?: (id: number | string) => Promise<unknown>
  /** 新增 API（可选：只读列表页不传 ⇒ 不暴露 handleAdd/handleUpdate/submitForm） */
  addApi?: (data: F) => Promise<unknown>
  /** 修改 API（可选：只读列表页不传 ⇒ 不暴露 handleAdd/handleUpdate/submitForm） */
  updateApi?: (data: F) => Promise<unknown>
  /** 删除 API（可选：只读页无删除能力时不传 ⇒ handleDelete 报错而非静默无动作） */
  deleteApi?: (ids: number | string | Array<number | string>) => Promise<unknown>
  /**
   * 主键字段名（如 'postId'）。b474 起契约收窄为 `keyof T & keyof F`：
   * 该键必须同时存在于行（删除取 id）与表单（submitForm 按 id 推断新增/修改的存量语义）。
   */
  idField: keyof T & keyof F
  /** 导出 URL（如 '/system/post/export'） */
  exportUrl?: string
  /**
   * 导出参数（可选，b372）：缺省 = 当前 `queryParams`。
   *
   * 页面若有**组合子感知不到的筛选状态**（典型是 `dateRange` 这种独立 ref，只在
   * `listApi` 包装里用 `addDateRange` 合并），必须在这里给出同一份参数——
   * 否则列表按日期筛、导出却是全量：用户筛完导出，拿到的是"没筛过的表"，
   * 而屏幕上两份数据的行数对不上却没有任何提示。返回对象原样交给 `download()`。
   */
  exportParams?: () => Record<string, unknown>
  /** 表单默认值工厂函数 */
  defaultForm: () => F
  /** 标题 i18n key（如 'post.title'） */
  titleKey: string
  /** 删除提示 i18n key（如 'post.tip.confirmDelete'；与 deleteApi 同时省略 = 该页无删除能力） */
  deleteTipKey?: string
  /**
   * 删除确认文案插值参数（可选）：缺省 = 既有契约 `{ ids: targetIds }`；
   * 提供时以返回值作为插值契约，支持 {name}/{count} 等非 ids 插值。
   * 入参统一为「待删除 id 数组」（单行删除时为单元素数组），便于按 count/names 派生。
   */
  deleteTipParams?: (ids: Array<number | string>) => Record<string, unknown>
  /** 查询参数 ref */
  queryParams: Ref<Q>
  /** 表单数据 ref */
  form: Ref<F>
  /**
   * 详情 VO → 表单形状转换器（b474）。
   *
   * F 与 T 同形时可省（VO 直接赋给表单 ref）；形状互斥时由 `FormShapeGuard`
   * 编译期强制提供。转换必须**逐字段构造** F（丢弃 VO 独有的展示列），
   * 并对可空列给出表单可用的落点（如 `enabled ?? '0'`）。
   */
  toForm?: (row: T) => F
  /** 表单组件 ref（用于 resetFields / validate） */
  formRef: Ref<FormInstance | null>
  /** 查询表单组件 ref（用于 resetFields） */
  queryRef: Ref<FormInstance | null>
  /**
   * 重置前置回调（可选）：resetQuery 最先执行，用于清空 composable 感知不到的
   * 页面级查询状态（如 dateRange 日期区间 ref）。批六十四新增。
   */
  onReset?: () => void
  /** 提交前的载荷改写（可选）：用于携带后端「显式清空」声明 `clearFields`
   * （见 `stepby-axum/src/common/clear_fields.rs`——缺省 = 保持现值，清空必须显式声明） */
  beforeSubmit?: (payload: F) => F
  /** 提交成功后的回调（可选，如刷新缓存） */
  onAfterSubmit?: () => void
  /** 删除成功后的回调（可选） */
  onAfterDelete?: () => void
  /**
   * 查询条件同步到 URL query（UX-6，默认 true）：刷新/分享链接后筛选条件不丢失。
   * 仅同步非空业务字段与分页参数；无路由上下文（单测环境）时自动降级为不同步。
   */
  syncQueryToUrl?: boolean
  /**
   * 是否启用可选排序（默认 false，存量页面行为零变化）。开启后导出
   * handleSortChange（el-table @sort-change 直接绑定），排序参数直接写入
   * queryParams（orderByColumn/isAsc 随请求自然透传后端 sort.rs 列白名单，
   * camel_to_snake 归一）。排序进入 queryParams 后自动获得：
   * URL 同步（syncQueryToUrl，刷新不丢排序）与 resetQuery 联动清排序。
   */
  supportsSort?: boolean
}

/**
 * useCrudTable 返回值公共部分：列表/查询/删除/导出/选中态等，
 * 只读接入页（未注入 getApi/addApi/updateApi）也可完整使用。
 */
export interface UseCrudTableReturn<T extends object> {
  dataList: ShallowRef<T[]>
  open: Ref<boolean>
  loading: Ref<boolean>
  submitLoading: Ref<boolean>
  exportLoading: Ref<boolean>
  beforeDialogClose: (done: () => void) => Promise<void>
  snapshotForm: ReturnType<typeof useUnsavedGuard>['snapshotForm']
  showSearch: Ref<boolean>
  ids: Ref<Array<string | number>>
  single: Ref<boolean>
  multiple: Ref<boolean>
  total: Ref<number>
  title: Ref<string>
  /**
   * 列表请求失败标记（UX：区分「加载失败」与「暂无数据」）：
   * getList 失败置 true、成功置 false；空态组件据此渲染「加载失败 + 重试」而非"暂无数据"。
   * 此前失败被 catch 静默吞成空列表，toast 消失后页面落回空态，两种状态在屏幕上同形。
   */
  loadError: Ref<boolean>
  /**
   * 列表请求守卫（b119 原语；b144 起对外暴露）。
   *
   * 页面若**绕过 getList** 自己取数（典型是「存在 running 任务时每 5s 静默轮询」），
   * 必须 `begin()` 拿票、并在每个落地处 `isCurrent(ticket)` 判票，且与列表共用**同一枚**：
   * 两个"最后一次"在这里问的是同一个问题（屏上这一页该显示哪一批行）。各拿一枚会让
   * 轮询的旧响应覆盖刚点的手动刷新结果，而形状锁按实例数看不见这种分裂。
   */
  listGuard: LatestGuard
  getList: () => void
  /** 空态「重试」入口：复用 getList（不复制请求逻辑），成功后 loadError 自动清除 */
  retryLoad: () => void
  cancel: () => Promise<void>
  reset: () => void
  handleQuery: () => void
  resetQuery: () => void
  handleSelectionChange: (selection: T[]) => void
  /**
   * 清空选择集（`ids` / `single` / `multiple` 三者同源，必须一起改）。
   *
   * 暴露给页面的理由：`getList` 已经在取数时自动清（b478），但页面若在**非取数**
   * 时机改变了"当前屏上的行"（例如本地切片分页换了页、或强退某行后该行已不在）
   * 也需要同一套清理。手写三行会与 `multiple` 的语义分叉（见函数文档）。
   */
  clearSelection: () => void
  handleSortChange: (p: { prop?: string | null; order?: string | null }) => void
  handleDelete: (row?: T) => void
  handleExport: (filename?: string) => void
}

/** 完整返回值：注入 getApi/addApi/updateApi 后额外暴露新增/修改/提交流程 */
export interface UseCrudTableFormReturn<T extends object> extends UseCrudTableReturn<T> {
  handleAdd: () => void
  handleUpdate: (row?: T) => void
  submitForm: () => void
}

/**
 * 页面定义的「干净查询默认值」快照（按 queryParams.value 对象身份 WeakMap 存储）。
 *
 * 批六十四真实缺陷修复（F137⑤ 全链实证）：AppMain 以 `route.fullPath` 为组件 key（P1 设计），
 * syncUrlQuery 把筛选值写入 URL 后页面**重挂载**，重挂载实例的 EP form-item `initialValue`
 * 即被 restoreQueryFromUrl 的回填值污染 ⇒ `resetFields()` 只会把筛选"重置回搜索值"，
 * 重置按钮在所有 URL 同步页面上是无效操作（35 个 useTemplateRef 页面同模式）。
 * 故快照必须在 URL 恢复**之前**捕获，重置语义 = 回到页面定义默认值，而非"回到挂载时的 URL 筛选"。
 */
const QUERY_DEFAULTS = new WeakMap<object, Record<string, unknown>>()

/**
 * 捕获干净默认值快照（对 params 容器键做独立浅拷贝）。
 *
 * params 容器（RuoYi 惯例的 `params[beginTime]` 日期范围载荷）是 addDateRange 的
 * **就地写入目标**（`search.params['beginTime'] = ...`，utils/stepby.ts）——快照若与
 * queryParams.value 共享该引用，运行期写入会同步污染快照，重置恢复即携带残留日期键。
 * 虽然当前调用图下 addDateRange 每次全量覆盖同键（range 空写 undefined，axios 序列化剔除）
 * 可自愈，但快照隔离是零成本的正确性前提，杜绝未来"只写不清"的新键踩坑。
 */
function snapshotQueryDefaults<Q extends object>(queryParams: Ref<Q>): Record<string, unknown> {
  const src = queryParams.value as unknown as Record<string, unknown>
  const snap: Record<string, unknown> = { ...src }
  if (src.params && typeof src.params === 'object' && !Array.isArray(src.params)) {
    snap.params = { ...(src.params as Record<string, unknown>) }
  }
  return snap
}

/**
 * 捕获「页面定义的干净默认值」快照（b155 起对外暴露：不走组合子的手写页——
 * `views/system/user/index.vue`——同样需要"以 URL 为完整描述重读"时的复位基线，
 * 自己再抄一份默认值就是第二个事实源，改页面初始参数时必然漂）。
 */
export function captureQueryDefaults<Q extends object>(queryParams: Ref<Q>): void {
  QUERY_DEFAULTS.set(queryParams.value, snapshotQueryDefaults(queryParams))
}

/**
 * 将 queryParams 恢复为页面定义的干净默认值（快照缺失时为保守 no-op）。
 * 导出供本地 shadow resetQuery 的页面（RuoYi 式 `dateRange=[]; resetFields(); handleQuery()` 模式）
 * 在 `resetFields()` 之后调用——EP initialValue 已被污染，单靠它无法真正清空筛选。
 */
export function resetQueryDefaults<Q extends object>(queryParams: Ref<Q>): void {
  const target = queryParams.value as unknown as Record<string, unknown>
  const defaults = QUERY_DEFAULTS.get(target)
  if (!defaults) return
  // params 容器总是恢复快照时点态（独立拷贝）：运行期 addDateRange 就地写入的日期键、
  // 以及"运行期才出现的容器"都不得带入重置后的请求（防旧过滤残留）
  target.params = { ...((defaults.params as Record<string, unknown> | undefined) ?? {}) }
  // 清掉快照中不存在、但运行期被动态加入的键
  for (const k of Object.keys(target)) {
    if (!(k in defaults) && k !== 'params') target[k] = undefined
  }
  Object.assign(target, defaults)
}

/**
 * 默认导出文件名前缀：取 URL 的**倒数第二段**（实体名）而非末段。
 * `/system/post/export` → `post`（旧写法取末段得到 `export`，7 个页面导出物同名，
 * 下载目录里全是 `export_<ts>.xlsx`，用户无法分辨哪份是岗位哪份是角色）。
 */
function exportNamePrefix(url: string): string {
  const segs = url.split('/').filter(Boolean)
  if (segs.length === 0) return 'export'
  return segs.length >= 2 ? segs[segs.length - 2] : segs[0]
}

/**
 * 分页查询对象的最小契约（b151 #22）。
 *
 * 立的案：组合子在 `handleQuery` / 翻页 / 排序里**直接写** `queryParams.pageNum`，
 * 而类型参数原先只约束 `Q extends object` —— 于是这行写入在类型上是未声明的属性
 * （`vue-tsc` 报 TS2339）。改造前如果把这句改成 `(queryParams.value as any).pageNum = 1`
 * 就能"消掉报错"，但那等于把契约从类型面搬到注释面。
 * 这里把它做成**声明**：所有接入页的查询类型都 `extends PageDomain` 或自带这两个键，
 * 因此约束既不收紧也不放松任何页面的行为，只是把"这个组合子要求分页键"说清楚。
 */
export interface CrudPageQuery {
  pageNum?: number
  pageSize?: number
}

/**
 * 主键取值窄化（b151 #22）。
 *
 * `T[keyof T]` 是"整行所有字段类型"的联合，而 `idField` 的契约要求它指向一个 `string | number` 列。
 * 类型系统表达不了这个筛选（`K extends IdKeys<T>` 之后 `T[K]` 仍是抽象索引访问），
 * 所以这里用一次**运行时可判定**的窄化而不是 `as string | number`：
 * 断言只让类型闭嘴——调用方真把 `idField` 指到 `status: boolean` 这类列时，那串垃圾照样出网
 * （`getApi(true)` / `deleteApi([true])`，用户看到的是一条与操作无关的后端错误）。
 * 窄化后这种配置拿不到 id ⇒ 不发请求，并在 DEV 留下能指到字段名的告警。
 * 仓内 30 个接入页的主键列今天全是 `number | string`，因此真实链路行为零变化。
 *
 * 做成工厂而不是裸函数：告警要能点名**是哪个键**指错了，而 `idField` 是每个接入页各自的值；
 * 三个取值点各写一份告警文本就会有三个严格度（AGENTS ㉘），所以只在这里写一份。
 */
function makeIdPicker(idField: string | number | symbol): (value: unknown) => string | number | undefined {
  return (value: unknown): string | number | undefined => {
    if (typeof value === 'string' || typeof value === 'number') return value
    if (import.meta.env.DEV) {
      console.warn(`[useCrudTable] idField=${String(idField)} 的值不是 id 可用类型:`, typeof value)
    }
    return undefined
  }
}

/** 完整表单模式：三个表单 API 齐备时暴露 handleAdd/handleUpdate/submitForm */
export function useCrudTable<T extends object, Q extends CrudPageQuery = CrudPageQuery, F extends object = T>(
  options: UseCrudTableOptions<T, Q, F> &
    FormShapeGuard<T, F> & {
      getApi: (id: number | string) => Promise<unknown>
      addApi: (data: F) => Promise<unknown>
      updateApi: (data: F) => Promise<unknown>
    }
): UseCrudTableFormReturn<T>
/** 只读模式：未注入 getApi/addApi/updateApi 时按原样运行时不暴露新增/修改/提交流程 */
export function useCrudTable<T extends object, Q extends CrudPageQuery = CrudPageQuery, F extends object = T>(
  options: UseCrudTableOptions<T, Q, F> & FormShapeGuard<T, F>
): UseCrudTableReturn<T>
export function useCrudTable<T extends object, Q extends CrudPageQuery = CrudPageQuery, F extends object = T>(
  options: UseCrudTableOptions<T, Q, F> & FormShapeGuard<T, F>
) {
  const { t } = useI18n()
  const {
    listApi,
    getApi,
    addApi,
    updateApi,
    deleteApi,
    idField,
    exportUrl,
    exportParams,
    defaultForm,
    titleKey,
    deleteTipKey,
    queryParams,
    form,
    formRef,
    queryRef,
    beforeSubmit,
    onAfterSubmit,
    onAfterDelete,
    deleteTipParams,
    onReset,
    toForm,
    syncQueryToUrl = true,
    supportsSort = false
  } = options

  // 只读模式判定：getApi/addApi/updateApi 任一缺失即视为只读接入，
  // 新增/修改/提交流程不暴露（返回对象条件展开）且运行时给出可读错误
  const hasFormApis = !!(getApi && addApi && updateApi)

  /**
   * 缺能力统一反馈：四个流程入口都可能被"页面有按钮但没注入对应 API"击中。
   * 静默 return 时用户看到的是"点了没反应"，与按钮失灵同形（不得据此判通过），
   * 所以一律给出可读错误。
   */
  function reportMissingCapability(): void {
    modal.msgError(t('common.crudCapabilityMissing'))
  }

  // 主键取值窄化（见模块级 `makeIdPicker` 注释）：三个取值点共用这一份实现
  const pickId = makeIdPicker(idField)

  // 路由上下文（单测/无路由环境下降级为空，不影响 CRUD 主流程）
  const router: Router | null = (() => {
    try {
      return useRouter()
    } catch {
      return null
    }
  })()
  const route: RouteLocationNormalizedLoaded | null = (() => {
    try {
      return useRoute()
    } catch {
      return null
    }
  })()

  /**
   * 「这一页所对应的 URL 变了」的权威通道（b155）。在 setup 末尾赋值（要等默认值快照落位），
   * 但**声明**在这里：`syncUrlQuery` 要读它，而 `getList` 有可能在赋值之前就被页面调用，
   * `const` 的 TDZ 会把那种调用打成运行时错误——先声明后置值才有"还没接上"这个状态可判。
   */
  let authority: QueryUrlAuthorityHandle | null = null

  // ====== 响应式状态 ======
  const dataList = shallowRef<T[]>([])
  const open = ref(false)
  const loading = ref(true)
  const submitLoading = ref(false)
  const exportLoading = ref(false)
  const showSearch = ref(true)
  const ids = ref<Array<string | number>>([])
  const single = ref(true)
  const multiple = ref(true)
  const total = ref(0)
  const title = ref('')
  /**
   * 弹窗身份（b239）：`add` / `edit` / `null`（未登记）。
   *
   * 缺陷形状：`submitForm` 原先只看 `form[idField] != null` 推断新增还是修改。
   * 页面若在 `defaultForm` 里给 id 填了**占位值**（`recordingId: 0`），`0 != null` 成立
   * ⇒ 点「新增」提交时走 updateApi，带上一个不存在的 id，后端 404，用户根本建不出记录。
   * 判据打在"载荷里有没有 id"上，而"这次是新增还是修改"是**入口**决定的事实，两者不是一回事。
   *
   * 落法：本组合子自己的两个入口显式登记身份；`null` 表示弹窗不是经它们打开的
   * （存量自定义流程直接赋值表单再开弹窗），此时**保留**按 id 推断的旧语义——
   * 不给那些页面改行为，也就不存在"更新被降级成新增"的静默回归。
   */
  const formIntent = ref<'add' | 'edit' | null>(null)
  // 列表请求失败标记：失败置真 / 成功置假（供空态区分「加载失败」与「暂无数据」）
  const loadError = ref(false)

  // 请求版本守卫：防止并发请求时旧响应覆盖新数据（列表专用）
  const listGuard = createLatestGuard()
  // b185：详情身份守卫。取票 + 落地判票 + 新增作废，与手写页的 detailGuard 同构——
  // handleAdd 把表单重置成新模板后，旧详情响应后到会以「修改」身份把 A 的数据写回表单
  // 并打开弹窗，保存即改错对象（30+ 个 useCrudTable 消费页共用这一条链）。
  // b258：与 updateBusy（详情单飞闸）统一由 invalidateDetail() 收口——作废票与释放锁
  // 必须同时发生，否则在途点新增后再次点修改会被静默吞掉。
  const detailGuard = createLatestGuard()

  // 同步可重入闸（b105）：`validate()` 与 `modal.confirm()` 都是**异步**的，
  // 而 `submitLoading` 要到校验通过之后才置位 ⇒ 两者之间的窗口里第二次点击
  // 会各自再走一遍：提交发两次请求（新增两条记录），删除叠两个确认框（确认两次发两次 DELETE）。
  // 闸必须在函数入口**同步**置位（不能用响应式 ref —— DOM 更新要等下一个 tick），
  // 并在「校验失败 / 取消确认 / 请求失败」三条出口都释放。
  let submitBusy = false
  let deleteBusy = false

  // 未保存守卫（UX-5）：编辑弹窗脏表单关闭前确认
  const { snapshotForm, markSaved, confirmLeave } = useUnsavedGuard()

  // UX-5 补强（b73 轮 13 实证缺陷）：页面**自己覆写 handleAdd/handleUpdate** 时极易漏调
  // snapshotForm——快照停留在上一轮表单上，"打开新增、一个字没改、点关闭"就弹"尚未保存"
  // （角色管理/部门管理 真机复现）。守卫的正确基准应由挂载点统一维护，不该靠每个页面记得调用，
  // 因此这里在弹窗打开的下一帧自动补一次快照：
  //   · handleAdd 系（reset → open）：捕到的是重置后的干净表单；
  //   · 打开后再同步改默认值的页面（如部门新增把 parentId 设为父节点）：nextTick 在其后，捕到最终值；
  //   · handleUpdate 系（getApi 回填后才 open）：与显式 snapshotForm 同值，重复调用无害。
  watch(
    open,
    (visible: boolean) => {
      if (visible) nextTick(() => snapshotForm(form.value))
    },
    { flush: 'post' }
  )

  // ====== 方法 ======

  /**
   * 从 URL query 恢复查询条件（UX-6）：仅覆盖「当前查询对象已存在该键」且 URL 显式携带的值，
   * 避免把任意 URL 参数注入查询对象。
   *
   * b155：注入口径本身抽到 `utils/queryUrl::readUrlQueryInto`（与用户页手写那份共用，
   * 取两处中最严），本函数只保留"开关与容器"这一层。
   */
  function restoreQueryFromUrl(): void {
    if (!syncQueryToUrl || !route) return
    const q = route.query as Record<string, unknown>
    if (!q || Object.keys(q).length === 0) return
    readUrlQueryInto(queryParams.value as unknown as Record<string, unknown>, q)
  }

  /**
   * 以 URL 为**完整描述**重读查询条件（b155 权威通道的 apply 支）。
   *
   * "先恢复干净默认值"这一步不可省：只做注入会得到「URL 条件 ∪ 上次条件」的第三种筛选，
   * 既不是用户点开的深链、也不是他离开时那一屏——而冷加载同一个 URL 给出的是前者。
   * 判据（F162）钉的就是"第二跳 === 冷加载"这条等式。
   */
  function applyUrlAsAuthority(): void {
    // 排序键的清空由 resetQueryDefaults 负责：supportsSort 的页面在快照**之前**就把
    // orderByColumn / isAsc 补进查询对象（见 setup 尾部那段），所以它们本来就在默认快照里。
    resetQueryDefaults(queryParams)
    restoreQueryFromUrl()
  }

  /** 当前查询条件写入 URL（UX-6，replace 不污染历史栈） */
  function syncUrlQuery(): void {
    if (!syncQueryToUrl || !router || !route) return
    // b131：序列化口径抽到 `utils/queryUrl::buildUrlQuery`（用户页手写的那份此前漏了
    // 「非原始值不同步」这条，把 `params=[object Object]` 写进了地址栏）。行为不变：
    // KB-51 的既有键保留 + 批六十四的对象过滤都在那个纯函数里。
    const query = buildUrlQuery(
      queryParams.value as unknown as Record<string, unknown>,
      route.query as Record<string, unknown>
    )
    if (JSON.stringify(query) === JSON.stringify(route.query as Record<string, string>)) return
    // b155：先记名再写。权威通道靠这一步把"自己刚写出的那一份"认出来，
    // 否则每次 syncUrlQuery 的 replace 都会被自己读成一次外部深链 ⇒ 重读 + 再取数 ⇒ 自我循环。
    authority?.markWritten(query)
    router.replace({ query }).catch(() => {})
  }

  /** 查询列表 */
  function getList(): void {
    const ticket = listGuard.begin()
    syncUrlQuery()
    loading.value = true
    // b478：**取数即作废选择集**。
    //
    // 病根：`loading=true` 会让页面的 `<SkeletonTable v-if="loading">` 把 `<el-table v-else>`
    // 整个卸载，EP 卸载时**不发** `selection-change`（watcher 的 `clearSelection` 只在
    // setData 时跑，组件销毁不跑）⇒ `ids` 仍留着上一页的勾选，而屏上已无任何勾选。
    // 用户看到"没选中任何行"、批量删除按钮却是可用的（`multiple=false` 未被重置），
    // 点下去删的是**看不见的那几行**——`ids` 进 DELETE 的唯一来源就是这里。
    //
    // 为什么放在 `loading=true` 之后、请求之前：选择集描述的是"当前屏上的行"，
    // 一旦开始取新数据，那个前提就已经不成立了。放在响应落地处（`dataList.value = …`）
    // 会漏掉"请求失败"分支——失败时表格同样是空态，勾选同样不该留着。
    //
    // 与 `reserve-selection` 的关系：开该属性的页面（跨页选中集即载荷）不会因 data
    // 变化被 EP 清空，它们的选中集由页面自己按业务时机清（见 reserveSelection.guard.test.ts
    // 的已知清单）；本函数只负责**取数**这一个时机，两者不冲突——那 5 个页面的
    // `listApi` 都是"换一批行"语义，清空同样是正确的。
    clearSelection()
    // 排序参数（supportsSort 开启时）已直接写入 queryParams，随请求自然透传
    // 页面注入的 listApi 若同步抛错，也转成 rejected Promise 走同一失败/收尾链，
    // 避免 loading 永久为 true 且加载失败态不显示。
    let request: Promise<unknown>
    try {
      request = Promise.resolve(listApi(queryParams.value))
    } catch (e) {
      request = Promise.reject(e)
    }
    request
      .then((response) => {
        if (!listGuard.isCurrent(ticket)) return // discard stale response
        const resp = response as { rows: T[]; total: number }
        loadError.value = false
        let pageNum = Number((queryParams.value as { pageNum?: number }).pageNum ?? 1)
        // b432：后端把页码钳到 `MAX_PAGE_NUM`（1000）时回 `x-page-num-clamped`，
        // 拦截器把它挂到响应对象上。这里把 pageNum 纠回真实页——**不重发请求**：
        // 本次响应的 `rows` 本来就是边界页的数据，纠正后"页码 / 数据 / total"三者自洽；
        // 再发一次只会拿到同一份内容（`offset_of` 的判据是严格大于，第 1000 页不触发钳制）。
        // 不纠的话分页器写"第 2000 页"而表格是第 1000 页的数据，用户再点"下一页"仍是同一页。
        const clamped = (resp as { __pageNumClamped?: number }).__pageNumClamped
        // b484：只允许**向下**纠正。后端只会把越界页钳到更小的边界页；响应对象上若出现
        // 比当前页码更大的值（串了别的请求 / 代理改头），抬高页码会让"数据页 / 显示页"错位。
        if (typeof clamped === 'number' && clamped > 0 && clamped < pageNum) {
          ;(queryParams.value as unknown as { pageNum: number }).pageNum = clamped
          pageNum = clamped
        }
        // b132：带 pageSize 一次性收敛到末页（深链 pageNum=9999 不得变成上千次请求）
        let pageSize = Number((queryParams.value as { pageSize?: number }).pageSize ?? 10) || 10
        // b482：后端把 `pageSize` 钳到 `MAX_PAGE_SIZE`（100）时回 `x-page-size-clamped`，
        // 拦截器把它挂到响应对象上。这里把每页条数纠回真实值——**不重发请求**：
        // 本次响应的 `rows` 本来就是按实际条数取的，纠正后"每页条数 / 数据 / total"自洽。
        // 不纠的话分页器仍写"每页 1000 条"，用户会按这个数字估算自己看到的覆盖面。
        const clampedSize = (resp as { __pageSizeClamped?: number }).__pageSizeClamped
        const requestedSize = (resp as { __pageSizeRequested?: number }).__pageSizeRequested
        // b484：与 `Pagination` 的全局订阅同一条判据——钳制信号只能**收缩**每页条数，
        // 且若响应带了请求值，当前 queryParams.pageSize 必须仍是那个请求值（响应属于
        // 本次请求，而不是用户已经改过的另一次请求）。
        if (
          typeof clampedSize === 'number' &&
          clampedSize > 0 &&
          clampedSize < pageSize &&
          (typeof requestedSize !== 'number' || requestedSize === pageSize)
        ) {
          ;(queryParams.value as unknown as { pageSize: number }).pageSize = clampedSize
          pageSize = clampedSize
        }
        const nextPage = pageAfterEmptyResult(pageNum, resp.rows.length, resp.total, pageSize)
        if (nextPage !== pageNum) {
          ;(queryParams.value as unknown as { pageNum: number }).pageNum = nextPage
          getList()
          return
        }
        dataList.value = resp.rows
        total.value = resp.total
      })
      .catch((e) => {
        // 全局拦截器已弹 ElMessage.error；此处清空列表避免显示陈旧数据，
        // 并置失败标记让空态显示「加载失败 + 重试」（区别于"暂无数据"），
        // 同时在 DEV 模式记录详细错误便于排查。
        if (listGuard.isCurrent(ticket)) {
          loadError.value = true
          dataList.value = []
          total.value = 0
        }
        if (import.meta.env.DEV) console.error('[useCrudTable] getList:', e)
      })
      .finally(() => {
        // 空页回退会立刻发起新请求：旧请求的 finally 不得把新请求的 loading 关掉
        if (listGuard.isCurrent(ticket)) loading.value = false
      })
  }

  /** 空态「重试」入口：复用 getList，请求成功后 loadError 由 then 分支自动清除 */
  function retryLoad(): void {
    getList()
  }

  /** 取消按钮（UX-5：脏表单关闭前确认） */
  async function cancel(): Promise<void> {
    if (await confirmLeave(form.value)) {
      open.value = false
      reset()
    }
  }

  /** 弹窗 × / ESC / 遮罩关闭钩子：页面 el-dialog 绑定 :before-close="beforeDialogClose" */
  async function beforeDialogClose(done: () => void): Promise<void> {
    if (await confirmLeave(form.value)) {
      open.value = false
      reset()
      done()
    }
  }

  /** 表单重置 */
  function reset(): void {
    Object.assign(form.value, defaultForm())
    formRef.value?.resetFields()
    // b239：身份随表单一起归零——`handleAdd` / `handleUpdate` 各自在 reset 之后重新登记，
    // 不登记（自定义流程）时回落到"按 id 推断"的存量语义。
    formIntent.value = null
  }

  /** 搜索按钮操作 */
  function handleQuery(): void {
    queryParams.value.pageNum = 1
    getList()
  }

  /** 重置按钮操作（supportsSort 开启时连带清空排序，回退后端默认排序） */
  function resetQuery(): void {
    onReset?.()
    if (supportsSort) {
      const target = queryParams.value as unknown as Record<string, unknown>
      target['orderByColumn'] = undefined
      target['isAsc'] = undefined
    }
    queryRef.value?.resetFields()
    // 批六十四：EP initialValue 已被「URL 同步 + fullPath 重挂载」污染（见 QUERY_DEFAULTS），
    // resetFields 只会恢复到挂载时的 URL 筛选值——必须显式恢复干净默认快照
    resetQueryDefaults(queryParams)
    handleQuery()
  }

  /** 多选框选中数据 */
  function handleSelectionChange(selection: T[]): void {
    // `pickId` 而不是 `as string | number`：断言只让类型闭嘴，运行时把 `idField` 指错列时
    // 那串非 id 的值照样会进 `ids`、再进 DELETE；窄化后这一行不会进集合，并在 DEV 点名是哪个键。
    ids.value = selection
      .map((item) => pickId(item[idField]))
      .filter((key): key is string | number => key !== undefined)
    single.value = selection.length !== 1
    multiple.value = !selection.length
  }

  /**
   * 清空选择集（`ids` / `single` / `multiple` 三者同源，必须一起改）。
   *
   * 为什么需要独立函数而不是各调用点手写三行：`multiple` 是批量删除按钮的 `:disabled`
   * 绑定，`ids` 是 DELETE 的载荷。只清 `ids` 不清 `multiple` ⇒ 按钮仍可点、点下去载荷为空
   * （后端 400）；只清 `multiple` 不清 `ids` ⇒ 按钮禁用但载荷还留着旧主键（下次 enable
   * 就带出去）。三者是**同一个事实的三个投影**，收敛成一个函数才不会分叉。
   *
   * 调用时机：① 取数开始（见 `getList` 的注释）；② 删除成功后。
   * **不**在 `handleSelectionChange` 里调——那是 EP 回调，`selection` 就是新事实。
   */
  function clearSelection(): void {
    ids.value = []
    single.value = true
    multiple.value = true
  }

  /**
   * 排序触发事件（可选能力，需 supportsSort 开启；el-table @sort-change 直接绑定）：
   * ascending → asc，descending → desc，取消排序/非法输入 → 置 undefined（后端回退默认排序）。
   * 排序直接写入 queryParams（与存量手写页语义对齐），自动获得 URL 同步与 reset 联动。
   * 排序变化统一重置回第一页（表格排序行业惯例）。
   */
  function handleSortChange({ prop, order }: { prop?: string | null; order?: string | null }): void {
    if (!supportsSort) return
    // 方向裁定 + 页码归位（b317 F2）统一在 applySortChange：同列同向即取反、
    // 排序后 pageNum=1。此处不再单独重置，避免两处口径分裂（12 个手写页曾因此漏归位）。
    applySortChange(queryParams.value as unknown as SortQueryTarget, { prop, order }, 'short')
    getList()
  }

  /** 新增按钮操作（只读模式未注入表单 API 时给出可读错误，不静默） */
  function handleAdd(): void {
    if (!hasFormApis) {
      reportMissingCapability()
      return
    }
    // b185：切到「新增」身份，作废在飞的详情 GET——否则旧响应后到会把 A 的数据写进新模板，
    // 并以「修改」标题打开（写错对象）。必须在 reset 之前，确保旧 .then 的判票立即失效。
    // b258：同时释放该 GET 的互斥锁（票与锁统一由 invalidateDetail 收口），否则关掉新增
    // 弹窗后立刻点另一行「修改」会被 updateBusy 静默吞掉。
    invalidateDetail()
    reset()
    // b239：先 reset（会清身份）再登记"新增"——顺序反了等于没登记。
    formIntent.value = 'add'
    snapshotForm(form.value)
    open.value = true
    title.value = t('common.add') + t(titleKey)
  }

  /**
   * 修改按钮操作（只读模式未注入 getApi 时给出可读错误，不静默）
   *
   * 两道 b106 收口的护栏：
   * - **在途互斥**：详情 GET 期间重复点击直接忽略（旧实现每点一次就 reset 一次表单并再发一次
   *   GET；行内与工具栏两个入口都可达时最容易触发）；
   * - **缺数据不得开弹窗**：`data` 缺失 / 非对象（记录被并发删除、后端返回 `data: null`）时
   *   原实现把 `form.value` 置成 `undefined` 并打开弹窗，模板一读 `form.xxx` 整页崩——
   *   改为提示"详情加载失败"且不打开。
   */
  let updateBusy = false

  /**
   * b258：作废在飞的详情 GET 时，**同步**释放它的互斥锁。
   *
   * 旧实现里 detailGuard.invalidate()（作废票）与 updateBusy=false（释放锁）分了两家：
   * handleAdd 只调前者，后者要等那个已被作废、但可能 30s 才 settle 的 Promise `.finally`
   * 才释放 ⇒ 用户点「修改」→「新增」→ 立刻点另一行「修改」，第二次被 updateBusy 静默吞。
   * 两者描述的是同一件事（"详情 GET 在途"），必须同进同退：本函数就是那个唯一收口点。
   */
  function invalidateDetail(): void {
    detailGuard.invalidate()
    updateBusy = false
  }

  function handleUpdate(row?: T): void {
    if (!getApi) {
      reportMissingCapability()
      return
    }
    if (updateBusy) return
    // b258：先收口旧身份（作废旧票 + 释放旧锁），再置新锁、开新票——顺序反了会把
    // 刚置的新锁一起释放掉。
    invalidateDetail()
    reset()
    // 给了 row 就取这一行的 id，取不到（或该行为空）才回落到选中集合首项——与改造前语义一致；
    // 区别只在 `pickId` 是**运行时判定**，而 `as string | number` 是"我先假定它成立"。
    const targetId = row ? (pickId(row[idField]) ?? ids.value[0]) : ids.value[0]
    updateBusy = true
    // b185/b258：详情身份与列表分离——旧身份已由上面的 invalidateDetail() 统一作废，
    // 这里只开新票；落地处（含 finally）只认最新一张。
    const ticket = detailGuard.begin()
    // getApi 若同步抛错，也转成 rejected Promise 走统一 catch + finally 判票释放锁。
    let request: Promise<unknown>
    try {
      request = Promise.resolve(getApi(targetId))
    } catch (e) {
      request = Promise.reject(e)
    }
    request
      .then((response) => {
        if (!detailGuard.isCurrent(ticket)) return
        const resp = response as { data?: T } | null | undefined
        const data = resp?.data
        if (!data || typeof data !== 'object') {
          modal.msgError(t('common.loadDetailFailed'))
          return
        }
        // b474：F ≠ T（SaveDto/VO 形状互斥）时经页面提供的 toForm 逐字段转换回填，
        // 不再把 VO 冒充表单形状（页面侧 `as unknown as F` 双跳断言的根因收口点）。
        // F 与 T 同形时 toForm 缺省 = 直接赋值，行为零变化。
        form.value = toForm ? toForm(data) : (data as unknown as F)
        snapshotForm(form.value)
        // b239：详情落地即"修改"身份——不依赖详情里 id 的取值形态
        formIntent.value = 'edit'
        open.value = true
        title.value = t('common.edit') + t(titleKey)
      })
      .catch((e) => {
        // 全局拦截器已弹 ElMessage.error；DEV 模式记录详细错误便于排查
        if (import.meta.env.DEV) console.error('[useCrudTable] handleUpdate:', e)
      })
      .finally(() => {
        // b258：只释放**自己**那次的锁——createLatestGuard 第三条义务（finally 也要判票）。
        // 无条件置 false 会让一个已作废的旧 GET 在 settle 时误清新请求的锁，重新打开
        // "修改被静默吞掉"的窗口（与 .then 的 isCurrent 判据同源，不能只在落地处判）。
        if (detailGuard.isCurrent(ticket)) updateBusy = false
      })
  }

  /** 提交按钮（只读模式未注入新增/修改 API 时给出可读错误，不静默） */
  function submitForm(): void {
    if (!addApi || !updateApi) {
      reportMissingCapability()
      return
    }
    if (submitBusy) return
    const target = formRef.value
    if (!target) return
    submitBusy = true
    target.validate((valid: boolean) => {
      // UX：校验失败时滚动并聚焦第一个错误字段（长表单不必手动找红字）
      if (!valid) {
        submitBusy = false
        void focusFirstError(target)
        return
      }
      submitLoading.value = true
      try {
        const isUpdate = formIntent.value === 'edit' || (formIntent.value === null && form.value[idField] != null)
        const payload = beforeSubmit ? beforeSubmit(form.value) : form.value
        const api = isUpdate ? updateApi(payload) : addApi(payload)
        api
          .then(() => {
            modal.msgSuccess(isUpdate ? t('common.editSuccess') : t('common.addSuccess'))
            markSaved(form.value)
            open.value = false
            getList()
            onAfterSubmit?.()
          })
          .catch((e) => {
            // 全局拦截器已弹 ElMessage.error；保持弹窗打开让用户修改后重试，
            // DEV 模式记录详细错误便于排查
            if (import.meta.env.DEV) console.error('[useCrudTable] submitForm:', e)
          })
          .finally(() => {
            submitLoading.value = false
            submitBusy = false
          })
      } catch (e) {
        // beforeSubmit 等同步段抛错：闸与 loading 必须释放，否则表单永久不可提交
        submitLoading.value = false
        submitBusy = false
        throw e
      }
    })
  }

  /** 删除按钮操作（未注入删除能力时给出可读错误：静默无动作与"按钮失灵"同形） */
  function handleDelete(row?: T): void {
    if (!deleteApi || !deleteTipKey) {
      reportMissingCapability()
      return
    }
    // 同步闸：确认框渲染出来之前连点两下会叠两个确认框，各自确认后发两次 DELETE
    // （第二次对已删除行返回"不存在"——用户看到"删除成功"紧接着一条报错）
    if (deleteBusy) return
    deleteBusy = true
    // 同 handleUpdate：行内按钮取本行 id，工具栏按钮取选中集合；`pickId` 保证交给 deleteApi 的
    // 只会是 `string | number`（或它们的数组），而不是 `T[keyof T]` 联合里恰好撞上来的对象/布尔。
    const targetIds = row ? (pickId(row[idField]) ?? ids.value) : ids.value
    // 删除确认文案插值契约：缺省 = 既有 `{ ids: targetIds }`；
    // 提供 deleteTipParams 时由调用方决定插值参数（支持 {name}/{count} 等契约），
    // 入参统一为待删除 id 数组（单行删除为单元素数组）
    const tipValues = deleteTipParams
      ? deleteTipParams(Array.isArray(targetIds) ? targetIds : [targetIds])
      : { ids: targetIds }
    let confirmed: Promise<unknown>
    try {
      confirmed = Promise.resolve(modal.confirm(t(deleteTipKey, tipValues)))
    } catch (e) {
      // confirm 同步抛错同样必须释放 deleteBusy，否则删除按钮永久失灵。
      confirmed = Promise.reject(e)
    }
    confirmed
      .then(() => deleteApi(targetIds))
      .then(() => {
        getList()
        // 清除选中状态：避免删除后按钮 disabled 状态与已删除数据不一致
        clearSelection()
        modal.msgSuccess(t('common.deleteSuccess'))
        onAfterDelete?.()
      })
      .catch((e: unknown) => {
        // modal.confirm 取消会进入 catch（'cancel' 字符串），API 错误也会进入 catch。
        // 区分两者：cancel 时 e 为字符串 'cancel' / 'close'，API 错误为 Error 对象。
        // 仅 API 错误时在 DEV 模式记录日志（全局拦截器已弹提示）
        if (import.meta.env.DEV && e instanceof Error) {
          console.error('[useCrudTable] handleDelete:', e)
        }
      })
      .finally(() => {
        deleteBusy = false
      })
  }

  /** 导出按钮操作（UX-8：导出前提示"导出中"，完成后给成功反馈） */
  function exportRaw(filename?: unknown): void {
    if (!exportUrl || exportLoading.value) return
    // 先算参数再置在途态：页面提供的 `exportParams` 若同步抛错（访问了未初始化的
    // 页面状态），不能留下一个永远转圈、且因 `exportLoading` 为 true 而再也点不动的按钮。
    const params = exportParams ? exportParams() : { ...queryParams.value }
    exportLoading.value = true
    // 形参刻意取 unknown：模板里裸写 `@click="handleExport"` 时 Vue 会把 PointerEvent 送进第一个实参，
    // 而 el-button 的 click 载荷在类型上是宽松的，vue-tsc 拦不住。b73 实证：7 个页面
    // （post/role/config/dict/job/alert/webHook）因此把导出文件存成 `[object PointerEvent].txt`。
    // 只接受非空字符串覆写，其余一律走自动命名。
    const explicitName = typeof filename === 'string' && filename !== ''
    const name = explicitName ? (filename as string) : `${exportNamePrefix(exportUrl)}_${Date.now()}.xlsx`
    // 数据量较大时后端流式生成可能耗时数秒，先给"导出中"提示避免用户以为点了没反应
    const startedAt = Date.now()
    let notifyStart: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (exportLoading.value) modal.msgInfo(t('common.exporting'))
    }, 300)
    const finishExport = (): void => {
      if (notifyStart !== null) {
        clearTimeout(notifyStart)
        notifyStart = null
      }
      exportLoading.value = false
    }
    // b372：`exportParams` 缺省回落到当前查询对象；页面若把日期区间放在独立 ref 里，
    // 必须由它合并进来（见选项注释的立案）。参数在入口处已展开成新对象，避免下载
    // 改为异步后用户继续改筛选、请求体跟着变。
    // b422：页面**没有**指定名字时，优先用服务端 `download-filename`（本地化，如
    // 「操作日志.xlsx」）；页面显式覆写时以页面为准（`handleExport('x.xlsx')` 契约不变）。
    try {
      download(exportUrl, params, name, { preferServerName: !explicitName })
        .then((ok: boolean) => {
          // 仅在耗时较长（>800ms）时补成功反馈，短耗时直接下载即可，避免提示噪音。
          // `ok` 这一维不可省：`download()` 在四类失败上都会 resolve（旧签名 void ⇒ 这里
          // 无条件报成功 = "导出成功"与后端失败理由同屏，b146 立案本体）。
          if (ok && Date.now() - startedAt > 800) modal.msgSuccess(t('common.exportSuccess'))
        })
        .catch((e) => {
          if (import.meta.env.DEV) console.error('[useCrudTable] handleExport:', e)
        })
        .finally(finishExport)
    } catch (e) {
      // b513：与 useExport 同族——download 同步抛错不会返回 Promise，
      // 旧实现 exportLoading 永久为 true 且 300ms 后仍弹"导出中"。
      if (import.meta.env.DEV) console.error('[useCrudTable] handleExport:', e)
      finishExport()
    }
  }

  /**
   * 对外只暴露 `(filename?: string) => void` 契约（保持页面调用点的类型不变），
   * 实现按 unknown 收，模板裸绑送进来的事件在 exportRaw 内被拒收。
   */
  const handleExport: UseCrudTableReturn<T>['handleExport'] = exportRaw

  // UX-6：进入页面时先从 URL 恢复筛选条件（此后 getList 会持续回写 URL）。
  // supportsSort 开启时先保证排序键存在（页面可省略手写初始化），
  // 使 URL 恢复的「键存在」校验命中，刷新后排序不丢失。
  if (supportsSort) {
    const target = queryParams.value as unknown as Record<string, unknown>
    if (!('orderByColumn' in target)) target['orderByColumn'] = undefined
    if (!('isAsc' in target)) target['isAsc'] = undefined
  }
  // 批六十四：URL 恢复**前**捕获干净默认值（restoreQueryFromUrl 会把 URL 筛选值回填进
  // queryParams，此后 EP form-item 的 initialValue 即被污染——见 QUERY_DEFAULTS 注释）
  captureQueryDefaults(queryParams)
  restoreQueryFromUrl()

  // b155：接通「这一页的 URL 变了」的权威通道（缓存页深链第二跳的读取路径在这里，
  // 成因与三种结局见 composables/queryUrlAuthority.ts 的文件头）。
  // 只有开了 URL 同步、且路由上下文可用的页面才有这一跳——只读页/无路由环境（单测）
  // 保持 null，syncUrlQuery 里的 markWritten 自动降级为空操作。
  if (syncQueryToUrl && router && route) {
    authority = useQueryUrlAuthority({
      path: () => route.path,
      urlQuery: () => route.query as Record<string, unknown>,
      target: () => queryParams.value as unknown as Record<string, unknown>,
      applyFromUrl: applyUrlAsAuthority,
      reload: getList,
      republish: syncUrlQuery
    })
  }

  /**
   * b628：当前列表页可另存的标量筛选条件快照。
   *
   * 与 `syncUrlQuery` 共用同一口径（只收 string/number/boolean，丢弃空串/对象/分页），
   * 因此保存的筛选方案与地址栏分享的筛选状态一致，刷新/跨设备应用不会出现类型漂移。
   */
  function snapshotFilterQuery(): Record<string, FilterSchemeQueryValue> {
    const src = queryParams.value as unknown as Record<string, unknown>
    const defaults = QUERY_DEFAULTS.get(queryParams.value)
    const out: Record<string, FilterSchemeQueryValue> = {}
    for (const [k, v] of Object.entries(src)) {
      if (k === 'pageNum' || k === 'pageSize') continue
      if (k === '__proto__' || k === 'prototype' || k === 'constructor') continue
      const defaultValue = defaults && Object.prototype.hasOwnProperty.call(defaults, k) ? defaults[k] : undefined
      if (typeof v === 'string') {
        if (v.trim() !== '' && v !== defaultValue) out[k] = v
      } else if (typeof v === 'number') {
        if (Number.isFinite(v) && v !== defaultValue) out[k] = v
      } else if (typeof v === 'boolean') {
        if (v !== defaultValue) out[k] = v
      }
    }
    return out
  }

  /**
   * b628：应用筛选方案（先回页面默认值，再按白名单标量注入当前 query 对象并重查）。
   *
   * 只注入当前 queryParams 自有键，服务端返回的脏键/新增键不会进请求；分页固定回第 1 页。
   */
  function applyFilterScheme(query: Record<string, unknown>): void {
    if (!query || typeof query !== 'object' || Array.isArray(query)) return
    onReset?.()
    queryRef.value?.resetFields()
    resetQueryDefaults(queryParams)
    const target = queryParams.value as unknown as Record<string, unknown>
    const allowed: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(query)) {
      if (k === 'pageNum' || k === 'pageSize') continue
      if (k === '__proto__' || k === 'prototype' || k === 'constructor') continue
      if (!Object.prototype.hasOwnProperty.call(target, k)) continue
      if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
      allowed[k] = v
    }
    readUrlQueryInto(target, allowed)
    handleQuery()
  }

  // b628：把当前列表页上下文注册给全局筛选方案菜单。
  // keep-alive 缓存页离开时 onDeactivated 摘除上下文，回来时 onActivated 重新挂上，
  // 避免在 Dashboard 等非列表页仍显示上一个列表页的方案菜单。
  let disposeFilterContext: (() => void) | null = null
  function attachFilterContext(): void {
    if (disposeFilterContext || !route || !route.path) return
    disposeFilterContext = registerFilterContext({
      pageKey: route.path,
      snapshot: snapshotFilterQuery,
      hasActiveFilters: () => Object.keys(snapshotFilterQuery()).length > 0,
      apply: applyFilterScheme,
      reset: resetQuery
    })
  }
  function detachFilterContext(): void {
    disposeFilterContext?.()
    disposeFilterContext = null
  }
  if (getCurrentScope()) {
    onMounted(attachFilterContext)
    onActivated(attachFilterContext)
    onDeactivated(detachFilterContext)
    onScopeDispose(detachFilterContext)
  }

  // 只读模式（未注入 getApi/addApi/updateApi）不暴露新增/修改/提交流程
  return {
    // 状态
    dataList,
    open,
    loading,
    submitLoading,
    exportLoading,
    // 未保存守卫（UX-5）：页面 el-dialog 绑定 :before-close="beforeDialogClose"；
    // snapshotForm 供测试与自定义流程刷新脏检查基准
    beforeDialogClose,
    snapshotForm,
    showSearch,
    ids,
    single,
    multiple,
    total,
    title,
    loadError,
    // 方法
    getList,
    retryLoad,
    /**
     * 列表请求守卫（b119 原语，b144 起对外暴露）：页面若**绕过 getList** 自己取数
     * （典型是「有 running 任务时静默轮询」），必须 `begin()` 拿票、在每个落地处判票，
     * 且与列表共用**同一枚**——两个"最后一次"在这里是同一个问题（屏上这一页的行集）。
     * 各拿一枚会让轮询的旧响应覆盖手动刷新的新结果，而形状锁看不见这种分裂。
     */
    listGuard,
    cancel,
    reset,
    handleQuery,
    resetQuery,
    handleSelectionChange,
    clearSelection,
    handleSortChange,
    ...(hasFormApis ? { handleAdd, handleUpdate, submitForm } : {}),
    handleDelete,
    handleExport
  }
}
