<template>
  <div class="app-container" v-loading="loading">
    <!-- 顶栏：看板选择 + 模式切换 + 数据范围 -->
    <el-card shadow="hover" class="mb-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex items-center gap-2 text-base font-semibold">
          <el-icon><DataBoard /></el-icon>
          {{ t('reportBoard.title') }}
        </span>
        <el-tag type="info" size="small">{{ t('reportBoard.desc') }}</el-tag>

        <div class="flex-1" />

        <el-select
          v-model="activeId"
          :placeholder="t('reportBoard.selectBoard')"
          class="w-[200px]"
          clearable
          @change="onBoardChange"
          :aria-label="t('reportBoard.selectBoard')"
        >
          <el-option v-for="b in boards" :key="b.id" :value="b.id" :label="b.name" />
        </el-select>

        <el-button icon="Plus" :loading="creating" v-hasPermi="['tool:reportBoard:save']" @click="createBoard">
          {{ t('reportBoard.newBoard') }}
        </el-button>
        <el-button
          v-if="activeBoard"
          icon="Delete"
          type="danger"
          plain
          :loading="deletingBoard"
          v-hasPermi="['tool:reportBoard:save']"
          @click="removeBoard"
        >
          {{ t('reportBoard.deleteBoard') }}
        </el-button>

        <el-radio-group :model-value="range" size="small" @update:model-value="setRange" @change="onRangeChange">
          <el-radio-button value="7d">{{ t('reportBoard.range7d') }}</el-radio-button>
          <el-radio-button value="30d">{{ t('reportBoard.range30d') }}</el-radio-button>
        </el-radio-group>

        <el-button icon="Refresh" :loading="refreshing" @click="refreshUser">{{ t('reportBoard.refresh') }}</el-button>

        <el-switch
          :model-value="editing"
          :active-text="t('reportBoard.modeEdit')"
          :inactive-text="t('reportBoard.modeView')"
          :aria-label="t('reportBoard.modeToggle')"
          @update:model-value="setEditing"
          v-hasPermi="['tool:reportBoard:save']"
        />

        <template v-if="editing">
          <el-button type="primary" icon="Plus" :disabled="configUnreadable" @click="openAddDialog">
            {{ t('reportBoard.addCard') }}
          </el-button>
          <el-button
            type="success"
            icon="Check"
            :loading="loading"
            :disabled="!activeBoard || configUnreadable"
            @click="saveBoard"
          >
            {{ t('reportBoard.save') }}
          </el-button>
        </template>
      </div>
    </el-card>

    <!-- 初始加载失败是第三种状态：既不是"没有看板"也不是"看板为空"（b141） -->
    <el-alert
      v-if="pageLoadError"
      type="error"
      :closable="false"
      show-icon
      class="mb-2"
      :title="t('common.loadFailed')"
    >
      <el-button link type="primary" :loading="loading" @click="loadPage">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- 空态：无看板（只在加载成功后显示） -->
    <el-card v-else-if="!activeBoard" shadow="never">
      <el-empty :description="t('reportBoard.noBoard')" />
    </el-card>

    <!--
      配置「读不出来」是第三种状态（b157）：后端这一行的 config 列不是本服务写得出的内容
      （改库 / schema 演进 / 历史脏行）。它既不是"没有看板"也不是"看板没有卡片"——
      后两者的工作副本恰好也是空的，而这里的空是"没读出来"的空。
      此时保存会把库里原本还能救的配置覆盖成空布局（不可逆），所以只给重试与删除出口。
    -->
    <el-alert
      v-else-if="configUnreadable"
      type="error"
      :closable="false"
      show-icon
      class="mb-2"
      :title="t('reportBoard.configUnreadable')"
    >
      <p class="mb-2 text-sm">{{ t('reportBoard.configUnreadableHint') }}</p>
      <el-button link type="primary" :loading="loading" @click="loadPage">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- 卡片网格（Tailwind 2 列网格，尺寸由 config.size 控制 1x1/2x1/2x2） -->
    <div v-else-if="config.cards.length" class="grid grid-cols-2 gap-4 auto-rows-[240px]">
      <el-card
        v-for="c in config.cards"
        :key="c.id"
        shadow="hover"
        :class="sizeToGridClass(c.size)"
        class="board-card relative overflow-hidden"
      >
        <!-- 编辑模式：删除卡片按钮 -->
        <el-button
          v-if="editing"
          class="absolute right-2 top-2 z-10"
          link
          type="danger"
          icon="Delete"
          v-hasPermi="['tool:reportBoard:save']"
          :aria-label="t('reportBoard.deleteCard')"
          @click="deleteCard(c.id)"
        />
        <!-- 局部失败且从未成功过：失败占位（可重试；此时没有任何旧图可展示） -->
        <div
          v-if="failedSources.has(c.sourceKey) && !sourceLoadedAt.has(c.sourceKey)"
          class="h-full w-full flex items-center justify-center"
        >
          <el-empty :image-size="60" :description="t('reportBoard.dataLoadFail')">
            <el-button link type="primary" :disabled="refreshing" @click="refreshUser">
              {{ t('common.retry') }}
            </el-button>
          </el-empty>
        </div>
        <!-- 图表容器（ECharts，useChart 复用实例 + ResizeObserver 自适应） -->
        <div v-else :ref="(el) => setChartEl(c.id, el)" class="h-full w-full" />
        <!-- 失败但已有旧快照：旧图继续展示，徽标写明"几点的数据"（b109） -->
        <div
          v-if="failedSources.has(c.sourceKey) && sourceLoadedAt.has(c.sourceKey)"
          class="absolute left-2 top-2 z-10 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded bg-[var(--el-color-warning-light-9)] px-2 py-1 text-xs text-[var(--el-color-warning-dark-2)]"
        >
          <el-icon><Warning /></el-icon>
          <span class="truncate">{{ staleSnapshotText(c.sourceKey) }}</span>
          <el-button link type="primary" size="small" :disabled="refreshing" @click="refreshUser">
            {{ t('common.retry') }}
          </el-button>
        </div>
      </el-card>
    </div>

    <!-- 空态：看板无卡片 -->
    <el-card v-else shadow="never">
      <el-empty :description="t('reportBoard.empty')">
        <template #image>
          <el-icon :size="48" class="text-text-secondary"><DataAnalysis /></el-icon>
        </template>
        <el-button type="primary" v-hasPermi="['tool:reportBoard:save']" @click="openAddDialog">
          {{ t('reportBoard.addCard') }}
        </el-button>
        <p class="mt-2 text-sm text-text-secondary">{{ t('reportBoard.emptyHint') }}</p>
      </el-empty>
    </el-card>

    <!-- 添加卡片对话框（表单配置，非拖拽——大屏路线 v1） -->
    <el-dialog
      v-model="dialogVisible"
      :title="t('reportBoard.addCard')"
      :before-close="beforeAddClose"
      width="min(90%, 480px)"
    >
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="90px">
        <el-form-item :label="t('reportBoard.cardTitle')" prop="title" required>
          <el-input
            v-model="form.title"
            maxlength="64"
            :placeholder="t('reportBoard.cardTitlePlaceholder')"
            :aria-label="t('reportBoard.cardTitlePlaceholder')"
          />
        </el-form-item>
        <el-form-item :label="t('reportBoard.chartType')" prop="chartType" required>
          <el-radio-group :model-value="form.chartType" @update:model-value="setChartType">
            <el-radio-button value="line">{{ t('reportBoard.chartLine') }}</el-radio-button>
            <el-radio-button value="bar">{{ t('reportBoard.chartBar') }}</el-radio-button>
            <el-radio-button value="pie">{{ t('reportBoard.chartPie') }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('reportBoard.sourceKey')" prop="sourceKey" required>
          <el-select
            v-model="form.sourceKey"
            :placeholder="t('reportBoard.sourceKeyPlaceholder')"
            class="w-full"
            :aria-label="t('reportBoard.sourceKeyPlaceholder')"
          >
            <el-option v-for="s in sources" :key="s.sourceKey" :value="s.sourceKey" :label="s.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('reportBoard.size')" prop="sizeKey" required>
          <el-radio-group :model-value="form.sizeKey" @update:model-value="setSizeKey">
            <el-radio-button value="1x1">{{ t('reportBoard.sizeSmall') }}</el-radio-button>
            <el-radio-button value="2x1">{{ t('reportBoard.sizeWide') }}</el-radio-button>
            <el-radio-button value="2x2">{{ t('reportBoard.sizeLarge') }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancelAdd">{{ t('reportBoard.cancel') }}</el-button>
        <el-button type="primary" :loading="savingCard" @click="confirmAddCard">
          {{ t('reportBoard.confirm') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="ToolReportBoard">
import { DataBoard, DataAnalysis, Warning } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import type { ComponentPublicInstance } from 'vue'
import type { EChartsOption } from '@/utils/echarts'
import { formatClockTime } from '@/utils'
import { readCssVar, useChart } from '@/composables/useChart'
import useSettingsStore from '@/store/modules/settings'
import { createLatestGuard } from '@/composables/latestRequest'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import {
  addBoard,
  deleteBoard as deleteBoardApi,
  getSourceData,
  listBoards,
  listSources,
  updateBoard,
  type BoardVo,
  type ChartType,
  type ReportBoardConfig,
  type ReportCard,
  type SourceMeta,
  type SourcePoint,
  type SourceRange
} from '@/api/tool/reportBoard'
import { addCard, genCardId, parseConfig, removeCard, sizeToGridClass, validateConfig } from '@/utils/reportBoard'
import { writeBoolean, writeIf, writeReactiveField } from '@/utils/epModel'
import { validateForm } from '@/utils/formValidate'

const { t } = useI18n()
const settingsStore = useSettingsStore()

/** useChart：图表实例复用 + ResizeObserver 尺寸自适应 + 卸载清理 */
const { getChart, withDark } = useChart()

// ==================== 状态 ====================

const loading = ref(false)
/** 「新建看板」按钮自身的在途闸：确认框打开期间 `loading` 还没占住，连点会建出两块看板（b152） */
const creating = ref(false)
/**
 * 「删除看板」的在途闸（b152 F5）：**同步**占位，且必须排在 `await ElMessageBox.confirm` 之前。
 *
 * 与 `creating` 同一族：确认框打开期间标志还没置位，连点会弹两个框、各删一次；
 * 第二次删除服务端回 4xx，用户在一件已经做完的事情后面看到一条错误。
 */
const deletingBoard = ref(false)
/**
 * 「添加卡片」的在途闸（b366）：b152 只给「新建/删除看板」两处加了同步占位，
 * 本页的**添加卡片**与**保存配置**两个入口漏了同一形状。
 *
 * 添加卡片里 `await validateForm(...)` 是一个真实的异步窗口：连点两次会各自通过校验、
 * 各自 `addCard(...)`——两张同标题卡片的 id 不同（`genCardId`），`validateConfig` 不认为重复，
 * 于是看板里真的出现两张一模一样的卡片，用户只能手动删一张。
 */
const savingCard = ref(false)
/** 初始加载（数据源白名单 + 看板清单）失败：与"没有看板"是两种状态（b141） */
const pageLoadError = ref(false)
/** 看板清单（本人） */
const boards = ref<BoardVo[]>([])

/** 当前选中看板 ID */
const activeId = ref<number | null>(null)
/** 当前看板（选中项） */
const activeBoard = computed(() => boards.value.find((b: BoardVo) => b.id === activeId.value) ?? null)
/**
 * 当前看板的 config 列**读不出来**（b157）：后端给出 `null`，或客户端解析出的形状不是配置。
 *
 * 与 `config.cards.length === 0`（真的没有卡片）必须分开：前者的工作副本是"没读出来"的空，
 * 保存它等于把库里原本还能救的配置覆盖成空布局——那是默认值成为下一次不可逆写入的输入。
 * 取 computed 而不是 ref：这一件事**只由库里那一行的内容决定**，与工作副本、与切换看板的
 * 时机都无关；手写的标志位必然在某条路径上留下上一块看板的值（b109 的同一条纪律）。
 */
const configUnreadable = computed(() => {
  const board = activeBoard.value
  if (!board) return false
  return board.config === null || parseConfig(board.config) === null
})
/** 工作副本配置（编辑后需保存才持久化） */
const config = ref<ReportBoardConfig>({ cards: [] })
/** 数据源白名单（来自后端 /sources） */
const sources = ref<SourceMeta[]>([])
/** 时间范围 */
const range = ref<SourceRange>('7d')
// EP radio-group 写回是宽联合：只接受两个时间范围
const setRange = writeIf(range, (v): v is SourceRange => v === '7d' || v === '30d')
/** 查看 / 编辑模式 */
const editing = ref(false)
// EP switch 写回宽域 → boolean（越界丢弃；switch 实测会回弹）
const setEditing = writeBoolean(editing)
/** 数据缓存：sourceKey → 数据点（同一 sourceKey 的卡片共享一次请求） */
const dataMap = ref<Map<string, SourcePoint[]>>(new Map())
/** 加载失败的数据源（对应卡片显示局部失败占位或"陈旧快照"徽标） */
const failedSources = ref<Set<string>>(new Set())
/** 数据源快照时刻：sourceKey → 最近一次成功取数的毫秒时间戳（b109：陈旧必须说得出"几点的数据"） */
const sourceLoadedAt = ref<Map<string, number>>(new Map())
/** 刷新守卫：快速切换看板/范围时只让最后一次请求的结局生效（b119 单一实现） */
const refreshGuard = createLatestGuard()
/** 页面初始加载/重试票据：慢网下两次重试只有最后一次能写数据/失败态/loading */
const loadPageGuard = createLatestGuard()
/** 数据刷新的可见在途态（用户按钮 loading；换看板/换范围仍允许新请求作废旧请求） */
const refreshing = ref(false)

/** 添加卡片对话框 */
const dialogVisible = ref(false)
const form = reactive<{
  title: string
  chartType: ChartType
  sourceKey: string
  sizeKey: '1x1' | '2x1' | '2x2'
}>({ title: '', chartType: 'line', sourceKey: '', sizeKey: '1x1' })
const formRef = ref<FormInstance | null>(null)
// 红星号必须对应真实规则：required 属性在 EP 里只画星号，不拦提交（b229 F1 同族）。
// 文案复用既有错误键，不新增 i18n 词条；radio/select 的必填走 change 触发。
const formRules: FormRules = {
  title: [{ required: true, whitespace: true, message: () => t('reportBoard.errTitle'), trigger: 'blur' }],
  chartType: [{ required: true, message: () => t('reportBoard.chartType'), trigger: 'change' }],
  sourceKey: [{ required: true, message: () => t('reportBoard.errSource'), trigger: 'change' }],
  sizeKey: [{ required: true, message: () => t('reportBoard.size'), trigger: 'change' }]
}
// EP radio-group 写回是宽联合：三档图表 / 三档尺寸即全部值域
const setChartType = writeReactiveField(
  form,
  'chartType',
  (v): v is ChartType => v === 'line' || v === 'bar' || v === 'pie'
)
const setSizeKey = writeReactiveField(
  form,
  'sizeKey',
  (v): v is '1x1' | '2x1' | '2x2' => v === '1x1' || v === '2x1' || v === '2x2'
)
// 关闭语义（b135）：卡片参数填一半按 Esc / 点遮罩原先会静默丢弃
const { beforeClose: beforeAddClose, cancel: cancelAdd } = useDialogDirtyGuard(dialogVisible, form)

/** 图表容器元素缓存：卡片 id → DOM */
const chartEls = new Map<string, HTMLElement>()

function setChartEl(id: string, el: Element | ComponentPublicInstance | null): void {
  if (el instanceof HTMLElement) chartEls.set(id, el)
  else chartEls.delete(id)
}

// ==================== 数据加载 ====================

onMounted(loadPage)

// b219：buildOption 的 textColor=readCssVar('--el-text-color-primary') 与 withDark 的暗色配置
// 都在 setOption 那一刻取值并写死进 option（ECharts 非响应式）。切主题后必须复用内存中的
// dataMap 重绘，否则标题/坐标轴配色停留旧主题。与 server/index.vue 等页同口径。
watch(
  () => settingsStore.isDark,
  () => {
    if (config.value.cards.length) void renderCharts()
  }
)

/**
 * 页面初始加载：数据源白名单 + 看板清单，任一失败都算整页没读到。
 * 白名单是保存校验的唯一依据，缺失时"能看不能存"是假可用 ⇒ 两者同进同退（b141）。
 */
async function loadPage(): Promise<void> {
  // 同步单飞：重试按钮 / 初始挂载同拍重复触发只发一轮；loading 兼作整页遮罩
  if (loading.value) return
  const ticket = loadPageGuard.begin()
  loading.value = true
  pageLoadError.value = false
  try {
    // 数据源白名单（下拉与保存校验的唯一依据）
    const srcResp = await listSources()
    if (!loadPageGuard.isCurrent(ticket)) return
    // 看板清单，默认选中第一个
    const boardResp = await listBoards()
    if (!loadPageGuard.isCurrent(ticket)) return
    sources.value = srcResp.data ?? []
    boards.value = boardResp.data ?? []
    if (boards.value.length) {
      activeId.value = boards.value[0].id
      await onBoardChange()
    } else {
      activeId.value = null
      config.value = { cards: [] }
    }
  } catch (e) {
    if (!loadPageGuard.isCurrent(ticket)) return
    // 失败态必须与"没有看板"可区分：清掉半截数据（含白名单），整页交给失败提示 + 重试
    pageLoadError.value = true
    sources.value = []
    boards.value = []
    activeId.value = null
    config.value = { cards: [] }
    if (import.meta.env.DEV) console.error('[reportBoard] loadPage:', e)
  } finally {
    if (loadPageGuard.isCurrent(ticket)) loading.value = false
  }
}

/** 切换看板：加载该看板配置并刷新数据 */
async function onBoardChange(): Promise<void> {
  // 查询身份变了 ⇒ 旧快照必须先丢（否则新看板失败时屏上留着上一个看板的数据）
  resetSnapshots()
  if (!activeId.value) {
    config.value = { cards: [] }
    return
  }
  const board = activeBoard.value
  if (!board) return
  // 清单数据已含 config，直接取用（避免多一次详情请求）
  // 读不出来时工作副本只能是空的——`configUnreadable` 由同一行内容派生，页面在那里给出失败态（b157）
  config.value = parseConfig(board.config) ?? { cards: [] }
  if (configUnreadable.value) return
  await refreshData()
}

/** 切换时间范围：同样是"换了一个问题"，旧范围的快照不得冒充新范围的结果 */
function onRangeChange(): void {
  resetSnapshots()
  void refreshData()
}

/**
 * 查询身份变了（换看板 / 换时间范围）就必须丢弃旧快照：
 * 否则新看板/新范围取数失败时屏上留着的是**上一个看板或上一个范围**的数据，
 * 还挂着"陈旧"徽标，读报表的人会把旧结论当成新范围的结果（b109，同 b108 日志页）。
 */
function resetSnapshots(): void {
  // 票据前移 ⇒ 任何在飞的旧请求结局直接作废，不得在下一次取数之前回填旧数据
  refreshGuard.invalidate()
  // 旧刷新被作废后若新身份直接进入「配置读不出来」而不发新请求，按钮 loading 不得卡死
  refreshing.value = false
  dataMap.value = new Map()
  failedSources.value = new Set()
  sourceLoadedAt.value = new Map()
}

/** 拉取看板所有 sourceKey 的数据并渲染图表（同一 sourceKey 只请求一次） */
async function refreshData(): Promise<void> {
  const my = refreshGuard.begin()
  refreshing.value = true
  try {
    const cards: ReportCard[] = config.value.cards
    const keys: string[] = [...new Set<string>(cards.map((c: ReportCard) => c.sourceKey))]
    // 错误提示由 @/utils/request 响应拦截器 errorHub 统一弹出，此处记录失败源并区分"有无旧快照"
    const results = await Promise.all(
      keys.map(async (key: string): Promise<readonly [string, SourcePoint[], boolean]> => {
        try {
          const resp = await getSourceData(key, range.value)
          return [key, resp.data?.items ?? [], true]
        } catch {
          return [key, [], false]
        }
      })
    )
    // 后发先回：旧请求的结局一律丢弃（既不覆盖数据，也不改失败集合）
    if (!refreshGuard.isCurrent(my)) return
    const nextData = new Map<string, SourcePoint[]>(dataMap.value)
    const nextAt = new Map<string, number>(sourceLoadedAt.value)
    const nextFailed = new Set<string>()
    for (const [key, items, ok] of results) {
      if (ok) {
        nextData.set(key, items)
        nextAt.set(key, Date.now())
      } else {
        nextFailed.add(key)
        // 失败且从未成功过 ⇒ 没有旧图可留，清掉占位数据；有快照则保留旧值（旧图继续展示）
        if (!nextAt.has(key)) nextData.set(key, [])
      }
    }
    dataMap.value = nextData
    failedSources.value = nextFailed
    sourceLoadedAt.value = nextAt
    await renderCharts()
  } catch (e) {
    // 逐 sourceKey 的请求失败已在 map 内收口；这里兜住渲染等意外拒绝，避免从事件处理器逸出
    if (import.meta.env.DEV) console.error('[reportBoard] refreshData failed:', e)
  } finally {
    if (refreshGuard.isCurrent(my)) refreshing.value = false
  }
}

/** 用户触发的刷新/卡片重试：同一轮在途时同步忽略连点；换看板/换范围走 refreshData 允许取代旧轮 */
async function refreshUser(): Promise<void> {
  if (refreshing.value) return
  await refreshData()
}

onBeforeUnmount(() => {
  loadPageGuard.invalidate()
  refreshGuard.invalidate()
})

/** 卡片上的陈旧徽标文案（时刻取该数据源最近一次成功取数） */
function staleSnapshotText(key: string): string {
  return t('reportBoard.staleSnapshot', { time: formatClockTime(sourceLoadedAt.value.get(key) ?? null) })
}

// ==================== 图表渲染 ====================

/** 构建单卡片 ECharts 配置（line/bar 共用直角坐标系，pie 用扇区） */
function buildOption(card: ReportCard): EChartsOption {
  const items: SourcePoint[] = dataMap.value.get(card.sourceKey) ?? []
  const textColor = readCssVar('--el-text-color-primary', '#333')
  if (card.chartType === 'pie') {
    return {
      title: { text: card.title, left: 'center', textStyle: { fontSize: 13, color: textColor } },
      tooltip: { trigger: 'item' },
      legend: { bottom: 0, type: 'scroll' },
      series: [
        {
          type: 'pie',
          radius: ['30%', '58%'],
          center: ['50%', '48%'],
          data: items.map((i: SourcePoint) => ({ name: i.label, value: i.value }))
        }
      ]
    }
  }
  return {
    title: { text: card.title, left: 'center', textStyle: { fontSize: 13, color: textColor } },
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 16, top: 40, bottom: 28 },
    xAxis: { type: 'category', data: items.map((i: SourcePoint) => i.label), axisLabel: { rotate: 30 } },
    yAxis: { type: 'value' },
    series: [{ type: card.chartType, data: items.map((i: SourcePoint) => i.value), smooth: card.chartType === 'line' }]
  }
}

/** 逐卡片渲染图表（nextTick 等待 DOM 挂载；useChart 复用实例防内存泄漏） */
async function renderCharts(): Promise<void> {
  await nextTick()
  for (const card of config.value.cards) {
    const el = chartEls.get(card.id)
    if (!el) continue
    const chart = await getChart(el)
    if (chart) chart.setOption(withDark(chart, buildOption(card)), true)
  }
}

// ==================== 编辑操作 ====================

/** 打开添加卡片对话框（重置表单） */
function openAddDialog(): void {
  form.title = ''
  form.chartType = 'line'
  form.sourceKey = ''
  form.sizeKey = '1x1'
  formRef.value?.clearValidate()
  dialogVisible.value = true
}

/** 确认添加卡片：字段必填先由 EP 规则拦住（红字 + 聚焦），再走配置语义校验 */
async function confirmAddCard(): Promise<void> {
  // 同步闸必须排在 `await validateForm` 之前（b366）：闸位在校验之后等于没闸——
  // 两次点击都先进校验的异步窗口，各过各的，卡片就被加了两次。
  if (savingCard.value) return
  // 兜底判据与 rules 同口径：表单实例未挂载时仍拦住空标题/未选数据源。
  if (!form.title.trim() || !form.sourceKey) {
    ElMessage.warning(t(!form.title.trim() ? 'reportBoard.errTitle' : 'reportBoard.errSource'))
    return
  }
  savingCard.value = true
  try {
    if (formRef.value?.validate && !(await validateForm(formRef.value))) return

    const sizeMap: Record<string, { w: 1 | 2; h: 1 | 2 }> = {
      '1x1': { w: 1, h: 1 },
      '2x1': { w: 2, h: 1 },
      '2x2': { w: 2, h: 2 }
    }
    const newCard: ReportCard = {
      id: genCardId(),
      title: form.title.trim(),
      chartType: form.chartType,
      sourceKey: form.sourceKey,
      size: sizeMap[form.sizeKey]
    }
    const next = addCard(config.value.cards, newCard)
    const reason = validateConfig({ cards: next }, allowedKeys())
    if (reason) {
      ElMessage.warning(t(reasonToI18n(reason)))
      return
    }
    config.value = { cards: next }
    dialogVisible.value = false
    void refreshData()
  } finally {
    savingCard.value = false
  }
}

/** 删除卡片（编辑模式，工作副本内移除并重渲染） */
function deleteCard(id: string): void {
  config.value = { cards: removeCard(config.value.cards, id) }
  void refreshData()
}

/** 白名单 sourceKey 集合（来自 /sources；为空时回退已加载源，防误拒） */
function allowedKeys(): string[] {
  return sources.value.map((s: SourceMeta) => s.sourceKey)
}

/** 校验原因码 → i18n key */
function reasonToI18n(reason: string): string {
  switch (reason) {
    case 'count':
      return t('reportBoard.errCount', { max: 24 })
    case 'id':
      return t('reportBoard.errId')
    case 'title':
      return t('reportBoard.errTitle')
    case 'card':
      return t('reportBoard.errCard')
    case 'size':
      return t('reportBoard.errSize')
    default:
      return t('reportBoard.errSource')
  }
}

/** 保存看板（PUT config 全量覆盖；保存前做与后端一致的强校验） */
async function saveBoard(): Promise<void> {
  // 按钮的 `:disabled` 只是 UI 约定，函数才是安全边界（b133①）：配置读不出来时工作副本必然是
  // 空的，PUT 又刻意做成"提供 config 即全量覆盖"——放行一次点击就永久改掉库里还能救的那一列。
  if (!activeId.value || configUnreadable.value) return
  // b366：在途闸。连点两次会发两次全量覆盖 PUT（同载荷），并弹两条「保存成功」；
  // `loading` 兼作页面遮罩，判它再置位，闸覆盖整个请求窗口。
  if (loading.value) return
  const reason = validateConfig(config.value, allowedKeys())
  if (reason) {
    ElMessage.warning(t(reasonToI18n(reason)))
    return
  }
  loading.value = true
  try {
    await updateBoard(activeId.value, { config: config.value })
    ElMessage.success(t('reportBoard.saveSuccess'))
  } catch (e) {
    // 失败提示由 @/utils/request 拦截器统一弹出；此处只阻止拒绝逸出（async 事件处理器的拒绝会被全局 errorHandler 接管）
    if (import.meta.env.DEV) console.error('[reportBoard] saveBoard:', e)
  } finally {
    loading.value = false
  }
}

// ==================== 看板管理 ====================

/** 新建看板：弹窗输入名称 → POST → 选中新看板 */
async function createBoard(): Promise<void> {
  // 占闸先于 `await ElMessageBox.prompt`（b152）：确认框打开期间页面遮罩还没落下，
  // 连点会弹两个输入框、各建一块看板。这里用**只作用于该按钮**的 creating 挡住连点，
  // 不把整页 v-loading 压在正在输入的对话框下面。
  if (creating.value) return
  creating.value = true
  try {
    let name: string
    try {
      const { value } = await ElMessageBox.prompt(t('reportBoard.boardName'), t('reportBoard.newBoard'), {
        inputPattern: /^.{1,64}$/u,
        inputPlaceholder: t('reportBoard.boardNamePlaceholder'),
        inputErrorMessage: t('reportBoard.nameRequired')
      })
      name = value.trim()
    } catch {
      return // 取消/关闭：不产生副作用，也不得把拒绝逸出成全局错误
    }
    if (!name) {
      ElMessage.warning(t('reportBoard.nameRequired'))
      return
    }
    await postNewBoard(name)
  } finally {
    creating.value = false
  }
}

/** 新建看板的实际写入：整页遮罩由这一层持有，占闸必须是函数体第一件事 */
async function postNewBoard(name: string): Promise<void> {
  if (loading.value) return
  loading.value = true
  try {
    const resp = await addBoard({ name, config: { cards: [] } })
    const created = resp.data
    if (!created) {
      // 200 但没有看板载荷 ⇒ 本次创建结果未知，不得静默当成功（界面会停在旧状态）
      ElMessage.warning(t('reportBoard.createUnknown'))
      return
    }
    boards.value.unshift(created)
    activeId.value = created.id
    await onBoardChange()
  } catch (e) {
    if (import.meta.env.DEV) console.error('[reportBoard] createBoard:', e)
  } finally {
    loading.value = false
  }
}

/** 删除当前看板（二次确认） */
async function removeBoard(): Promise<void> {
  if (!activeId.value || deletingBoard.value) return
  // 占闸排在 confirm **之前**（b152 F5，与同页 `createBoard` 同一口径）：
  // 先等确认再占闸，等于让第二次点击也停在同一个 await 上，两个框都能走到删除。
  deletingBoard.value = true
  try {
    try {
      await ElMessageBox.confirm(t('reportBoard.confirmDeleteBoard'), t('reportBoard.deleteBoard'), {
        type: 'warning'
      })
    } catch {
      return // 取消：不产生副作用，也不得把拒绝逸出成全局错误
    }
    await deleteBoardApi(activeId.value)
    boards.value = boards.value.filter((b: BoardVo) => b.id !== activeId.value)
    activeId.value = boards.value.length ? boards.value[0].id : null
    await onBoardChange()
  } catch (e) {
    // 拦截器已提示；阻止拒绝逸出（async 事件处理器的拒绝会被全局 errorHandler 接管）
    if (import.meta.env.DEV) console.error('[reportBoard] removeBoard:', e)
  } finally {
    deletingBoard.value = false
  }
}
</script>

<style lang="scss" scoped>
.board-card {
  :deep(.el-card__body) {
    height: 100%;
    padding: 8px;
  }
}
</style>
