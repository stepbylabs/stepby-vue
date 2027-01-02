<template>
  <div class="app-container">
    <!-- 输入卡 -->
    <el-card shadow="never" class="mb-3">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">{{ t('aiPanel.title') }}</span>
          <el-button
            link
            type="primary"
            :aria-expanded="showTables"
            aria-controls="ai-panel-tables-card"
            @click="showTables = !showTables"
          >
            {{ t('aiPanel.toggleTables') }}
          </el-button>
        </div>
      </template>

      <el-input
        v-model="question"
        type="textarea"
        :rows="3"
        :maxlength="500"
        show-word-limit
        :placeholder="t('aiPanel.placeholder')"
        :aria-label="t('aiPanel.placeholder')"
        @keydown.ctrl.enter.prevent="ask"
      />

      <!-- 快捷模板（UX v5-D：降低输入门槛） -->
      <div class="mt-2 flex flex-wrap gap-2">
        <!-- el-tag 渲染成 span：不可聚焦，补 role/tabindex/键盘激活三件（可访问名取标签自身文本） -->
        <el-tag
          v-for="tpl in templates"
          :key="tpl"
          class="cursor-pointer"
          effect="plain"
          role="button"
          tabindex="0"
          @click="question = tpl"
          @keydown.enter.prevent="question = tpl"
          @keydown.space.prevent="question = tpl"
        >
          {{ tpl }}
        </el-tag>
      </div>

      <!-- b701：本人常用问题收藏（sys_user_pref.extra.aiFavorites，跨设备同步） -->
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <span class="text-xs text-text-secondary">{{ t('aiPanel.favoritesTitle') }}</span>
        <el-tag
          v-for="fav in favorites"
          :key="fav.id"
          class="cursor-pointer"
          type="success"
          effect="plain"
          closable
          role="button"
          tabindex="0"
          @click="question = fav.question"
          @keydown.enter.prevent="question = fav.question"
          @keydown.space.prevent="question = fav.question"
          @close="removeFavorite(fav)"
        >
          {{ fav.question }}
        </el-tag>
        <span v-if="favoritesLoadError" class="text-xs text-danger">
          {{ t('aiPanel.favoritesLoadFail') }}
        </span>
        <span v-else-if="favorites.length === 0 && !favoritesLoading" class="text-xs text-text-secondary">
          {{ t('aiPanel.favoritesEmpty') }}
        </span>
        <el-button v-if="favoritesLoadError" link type="primary" size="small" @click="loadFavorites">
          {{ t('common.retry') }}
        </el-button>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-3">
        <el-button
          type="primary"
          icon="Promotion"
          :loading="loading"
          :disabled="!question.trim() || aiBusy"
          v-hasPermi="['ai:chat']"
          @click="ask"
        >
          {{ t('aiPanel.ask') }}
        </el-button>
        <el-button v-if="streamingActive" type="danger" plain icon="VideoPause" @click="stopStream">
          {{ t('aiPanel.stopStream') }}
        </el-button>
        <el-button
          icon="Star"
          :loading="favoriteSaving"
          :disabled="!question.trim() || aiBusy || isCurrentFavorited"
          @click="favoriteCurrent"
        >
          {{ isCurrentFavorited ? t('aiPanel.favorited') : t('aiPanel.favorite') }}
        </el-button>
        <span class="text-xs text-text-secondary">{{ t('aiPanel.hint') }}</span>
      </div>

      <!-- b701（R6-X1）：多轮追问（携带本会话最近 3 轮 Q&A 上下文；可随时显式开启新对话） -->
      <div class="mt-2 flex flex-wrap items-center gap-3">
        <span class="text-xs text-text-secondary">{{ t('aiPanel.multiTurn') }}</span>
        <el-switch
          :model-value="multiTurn"
          :disabled="aiBusy"
          :aria-label="t('aiPanel.multiTurn')"
          @update:model-value="onMultiTurnChange"
        />
        <el-button link type="primary" size="small" :disabled="aiBusy || !conversationId" @click="startNewConversation">
          {{ t('aiPanel.newConversation') }}
        </el-button>
        <span v-if="multiTurn && conversationId" class="text-xs text-text-secondary">
          {{ t('aiPanel.multiTurnHint') }}
        </span>
      </div>

      <!-- b702（R6-X2）：SSE 流式输出（默认开启；关闭后走原 /ai/chat 非流式链路） -->
      <div class="mt-2 flex flex-wrap items-center gap-3">
        <span class="text-xs text-text-secondary">{{ t('aiPanel.stream') }}</span>
        <el-switch
          :model-value="streamEnabled"
          :disabled="aiBusy"
          :aria-label="t('aiPanel.stream')"
          @update:model-value="onStreamChange"
        />
        <span class="text-xs text-text-secondary">{{ t('aiPanel.streamHint') }}</span>
      </div>
    </el-card>

    <!-- 白名单表范围（可折叠）：v-if 收起时整块不在文档里，aria-expanded=false 已表达"无受控区可见"；
         展开时 id 与表头按钮的 aria-controls 对齐（v-show 常驻的结构才谈得上"关联收起的 DOM"） -->
    <el-card v-if="showTables" id="ai-panel-tables-card" shadow="never" class="mb-3">
      <template #header>
        <span class="font-medium">{{ t('aiPanel.tablesTitle') }}</span>
      </template>
      <el-skeleton v-if="tablesLoading" :rows="3" animated />
      <template v-else>
        <div v-for="t in tables" :key="t.table" class="mb-2">
          <el-tag effect="dark" size="small" class="mr-2">{{ t.table }}</el-tag>
          <span class="text-xs text-text-secondary">
            {{ t.columns.map((c) => c.name).join(', ') }}
          </span>
        </div>
        <el-empty
          v-if="tables.length === 0"
          :description="tablesLoadError ? t('aiPanel.tablesLoadFail') : t('aiPanel.noTables')"
        >
          <el-button v-if="tablesLoadError" link type="primary" @click="loadTables">
            {{ t('common.retry') }}
          </el-button>
        </el-empty>
      </template>
    </el-card>

    <!-- 错误/降级提示（UX v5-D：AI 不可用/无权限时明确反馈，禁止裸 500） -->
    <el-alert
      v-if="errorMsg"
      :title="errorMsg"
      type="warning"
      :closable="true"
      show-icon
      class="mb-3"
      @close="errorMsg = ''"
    />

    <!-- b702：流式进度与增量预览（终态 result 后由结果卡接管并清空预览） -->
    <el-card v-if="streamEnabled && (loading || streamPreview || streamNotice)" shadow="never" class="mb-3">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">{{ t('aiPanel.streamTitle') }}</span>
          <el-tag v-if="streamStageLabel" size="small" type="info">{{ streamStageLabel }}</el-tag>
        </div>
      </template>
      <el-alert v-if="streamNotice" :title="streamNotice" type="info" :closable="false" class="mb-2" />
      <pre class="stream-block">{{ streamPreview || t('aiPanel.streamWaiting') }}</pre>
    </el-card>

    <!-- 结果卡 -->
    <el-card v-if="result" shadow="never">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">{{ t('aiPanel.resultTitle') }}</span>
          <div class="flex items-center gap-2">
            <el-tag size="small" type="info">{{ t('aiPanel.rowCount', { n: result.rowCount }) }}</el-tag>
            <el-tag v-if="result.tokenUsage" size="small" type="warning">
              {{ t('aiPanel.tokenUsage', result.tokenUsage) }}
            </el-tag>
            <el-button link type="primary" icon="Download" @click="exportCsv">
              {{ t('aiPanel.exportCsv') }}
            </el-button>
          </div>
        </div>
      </template>

      <!-- SQL（引用来源：让用户看到 AI 生成了什么、查了哪些表） -->
      <div class="mb-3">
        <div class="text-xs text-text-secondary mb-1">
          {{ t('aiPanel.generatedSql') }}
          <el-tag v-for="tb in result.tables" :key="tb" size="small" class="ml-1">{{ tb }}</el-tag>
        </div>
        <pre class="sql-block">{{ result.sql }}</pre>
      </div>

      <!-- AI 文本回答 -->
      <el-alert v-if="result.answer" :title="result.answer" type="info" :closable="false" class="mb-3" />

      <!-- 表格 / 图表视图切换（b701 R6-X1：可画数据自动推荐图表类型，也保留表格与导出 CSV） -->
      <div v-if="result.columns.length > 0 && result.rows.length > 0" class="mb-2 flex flex-wrap items-center gap-2">
        <el-button-group>
          <el-button size="small" :type="resultView === 'table' ? 'primary' : 'default'" @click="resultView = 'table'">
            {{ t('aiPanel.chartTable') }}
          </el-button>
          <el-button
            size="small"
            :type="resultView === 'chart' ? 'primary' : 'default'"
            :disabled="!chartAvailable"
            @click="resultView = 'chart'"
          >
            {{ t('aiPanel.chartView') }}
          </el-button>
        </el-button-group>
        <el-button-group v-if="chartAvailable && resultView === 'chart'">
          <el-button
            v-for="ct in chartTypeOptions"
            :key="ct"
            size="small"
            :type="chartType === ct ? 'primary' : 'default'"
            @click="chartType = ct"
          >
            {{ t(`aiPanel.chartType.${ct}`) }}
          </el-button>
        </el-button-group>
        <el-tag v-if="chartSuggestion" size="small" type="info" effect="plain">
          {{ t('aiPanel.chartRecommended', { type: t(`aiPanel.chartType.${chartSuggestion.type}`) }) }}
        </el-tag>
      </div>

      <!-- 数据表格（动态列） -->
      <el-table v-if="resultView === 'table' || !chartAvailable" :data="result.rows" border stripe max-height="480">
        <el-table-column
          v-for="col in result.columns"
          :key="col"
          :prop="col"
          :label="col"
          min-width="120"
          show-overflow-tooltip
        />
      </el-table>
      <AiResultChart v-else :columns="result.columns" :rows="result.rows" :type="chartType" />
      <el-empty v-if="result.columns.length > 0 && result.rows.length === 0" :description="t('aiPanel.emptyResult')" />
    </el-card>

    <!-- 查询历史（AI-02：本人历史，列表+删除；重放端点下批） -->
    <el-card shadow="never" class="mt-3">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">
            {{ t('aiPanel.historyTitle') }}
            <!-- b339：卡片只取最近 20 条且此前没有任何说明，用户翻不到更早记录会误以为历史被清空 -->
            <span class="ml-2 text-xs font-normal text-text-secondary">{{ t('aiPanel.historyRecent') }}</span>
          </span>
          <div class="flex items-center gap-2">
            <el-button
              v-if="checkPermi(['monitor:aiHistory:list'])"
              link
              type="primary"
              @click="router.push('/monitor/aiHistory')"
            >
              {{ t('aiPanel.historyViewAll') }}
            </el-button>
            <el-button link type="primary" icon="Refresh" @click="loadHistory">
              {{ t('common.refresh') }}
            </el-button>
          </div>
        </div>
      </template>
      <!-- 成功过再失败：旧行保留但标注"是几点的数据"，不让它看起来像刚刷过（b108） -->
      <el-alert
        v-if="historyLoadError && historyRows.length > 0"
        class="mb-2"
        type="warning"
        :closable="false"
        show-icon
        :title="historyStaleHint"
      />
      <el-table :data="historyRows" border stripe max-height="320" v-loading="historyLoading">
        <el-table-column prop="createTime" :label="t('aiPanel.history.time')" width="170">
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="question" :label="t('aiPanel.history.question')" min-width="180" show-overflow-tooltip />
        <el-table-column prop="rowsCount" :label="t('aiPanel.history.rows')" width="90" align="center" />
        <el-table-column :label="t('aiPanel.history.status')" width="90" align="center">
          <template #default="scope">
            <el-tag :type="scope.row.success ? 'success' : 'danger'" size="small">
              {{ scope.row.success ? t('aiPanel.history.ok') : t('aiPanel.history.failed') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="140" align="center">
          <template #default="scope">
            <el-button
              link
              type="primary"
              :disabled="!scope.row.success || aiBusy"
              @click="replay(scope.row as HistoryItem)"
            >
              {{ t('aiPanel.history.replay') }}
            </el-button>
            <el-button
              link
              type="danger"
              :loading="removingHistoryIds.includes(scope.row.id)"
              @click="removeHistory(scope.row.id)"
            >
              {{ t('common.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-empty
        v-if="historyRows.length === 0 && !historyLoading"
        :description="historyLoadError ? t('aiPanel.history.loadFail') : t('aiPanel.history.empty')"
      >
        <el-button v-if="historyLoadError" link type="primary" @click="loadHistory">
          {{ t('common.retry') }}
        </el-button>
      </el-empty>
    </el-card>
  </div>
</template>

<script setup lang="ts" name="AiPanel">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import {
  aiChat,
  aiChatStream,
  aiTables,
  deleteAiFavorite,
  listAiFavorites,
  saveAiFavorite,
  type AiFavorite,
  type AiChatResult
} from '@/api/ai/chat'
import { isAbortError } from '@/utils/aiStream'
import request from '@/utils/request'
import { formatClockTime } from '@/utils'
import { csvEscape } from '@/utils/csv'
import { saveBlob } from '@/utils/saveBlob'
import { confirmAction } from '@/utils/confirm'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useWidgetLoad } from '@/composables/useWidgetLoad'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRouter } from 'vue-router'
import { checkPermi } from '@/utils/permission'
import { inferAiChart, type AiChartType } from '@/utils/aiChart'

// ECharts 按需加载：只有结果可画且用户处于图表视图时才拉取图表组件，避免拖慢 AI 面板首屏包体
const AiResultChart = defineAsyncComponent(() => import('./AiResultChart.vue'))

interface ChatResult {
  answer: string
  sql: string
  tables: string[]
  columns: string[]
  rows: Array<Record<string, unknown>>
  rowCount: number
  tokenUsage?: { promptTokens: number; completionTokens: number; totalTokens: number }
  conversationId?: string
}

interface AiChatResp {
  code: number
  msg?: string
  data?: ChatResult
}

interface AiTablesResp {
  code: number
  msg?: string
  data?: Array<{ table: string; columns: Array<{ name: string; type: string }> }>
}

const { t } = useI18n()
const router = useRouter()
const question = ref('')
const loading = ref(false)
const errorMsg = ref('')
const result = ref<ChatResult | null>(null)

// b701（R6-X1）：多轮会话与结果图表视图
const multiTurn = ref(true)
const conversationId = ref('')
// b702（R6-X2）：SSE 流式输出（默认开启，可切回非流式）
const streamEnabled = ref(true)
const streamStage = ref('')
const streamPreview = ref('')
const streamNotice = ref('')
const streamAbortController = ref<AbortController | null>(null)
// b704：组件销毁（关闭页签/路由卸载）时取消在途请求；不取消的话流式连接会继续占用
// 后端推理并发许可、消耗 token 并写回已卸载组件触发无用历史请求。
let disposed = false
let inflightAbort: AbortController | null = null
const STREAM_PREVIEW_MAX_CHARS = 20000
const streamingActive = computed(() => loading.value && streamEnabled.value && streamAbortController.value !== null)
const streamStageLabel = computed(() => {
  if (!streamStage.value) return ''
  if (
    ['loading_context', 'generating', 'validating', 'rewriting', 'executing', 'finalizing'].includes(streamStage.value)
  ) {
    return t(`aiPanel.streamStage.${streamStage.value}`)
  }
  return streamStage.value
})
function onStreamChange(value: string | number | boolean): void {
  streamEnabled.value = value === true
}
function stopStream(): void {
  streamAbortController.value?.abort()
}
/** 清空流式过程态（预览/提示/阶段）；取消时由调用方保留预览并单独写停止提示。 */
function clearStreamView(): void {
  streamStage.value = ''
  streamPreview.value = ''
  streamNotice.value = ''
}
const resultView = ref<'table' | 'chart'>('table')
const chartType = ref<AiChartType>('bar')
const chartTypeOptions: AiChartType[] = ['bar', 'line', 'pie']
const chartSuggestion = computed(() => {
  if (!result.value) return null
  return inferAiChart(result.value.columns, result.value.rows)
})
const chartAvailable = computed(() => chartSuggestion.value !== null)

/** 创建本对话的会话 ID（后端只接受 ASCII 字母/数字/-/_ 且 ≤64 字符）。 */
function createConversationId(): string {
  const cryptoObj = globalThis.crypto as Crypto | undefined
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `conv_${cryptoObj.randomUUID().replace(/-/g, '')}`
  }
  return `conv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

function startNewConversation(): void {
  if (aiBusy.value) return
  conversationId.value = ''
  result.value = null
  errorMsg.value = ''
  question.value = ''
  // 新对话与 replay 都是结果区写入口：与 ask 同口径清掉上一次流式预览/停止提示，避免残留卡片伴随新结果出现
  clearStreamView()
}

/** ask/replay 共用同一结果归一与图表推荐入口（避免两条赋值路径形状漂移）。 */
function applyResult(data: ChatResult): void {
  const normalized: ChatResult = {
    answer: data.answer ?? '',
    sql: data.sql ?? '',
    tables: data.tables ?? [],
    columns: data.columns ?? [],
    rows: data.rows ?? [],
    rowCount: data.rowCount ?? 0,
    tokenUsage: data.tokenUsage ?? undefined,
    conversationId: data.conversationId ?? undefined
  }
  result.value = normalized
  const suggestion = inferAiChart(normalized.columns, normalized.rows)
  chartType.value = suggestion?.type ?? 'bar'
  // 可画数据默认展示推荐图表；不可画（如仅 1 行/无维度/无指标）保持表格
  resultView.value = suggestion && normalized.rows.length > 0 ? 'chart' : 'table'
}

function onMultiTurnChange(value: string | number | boolean): void {
  multiTurn.value = value === true
}

watch(multiTurn, (enabled: boolean) => {
  // 关闭多轮 = 结束当前会话；再次开启从新会话开始，避免携带旧上下文造成混淆
  if (!enabled) conversationId.value = ''
})

// b701：本人 AI 常用问题收藏
const favorites = ref<AiFavorite[]>([])
const favoritesLoading = ref(false)
const favoritesLoadError = ref(false)
const favoriteSaving = ref(false)
const removingFavoriteIds = ref<string[]>([])
const isCurrentFavorited = computed(() => {
  const q = question.value.trim()
  return q !== '' && favorites.value.some((f) => f.question === q)
})

// b706：收藏列表的唯一权威来源是服务端每次变更响应携带的完整列表（与导出预设面板同口径）。
// 旧实现保存/删除成功后忽略响应再发一次 GET，而 loadFavorites 的单飞闸会把这次刷新
// 直接吞掉（首屏 GET 未返回时点收藏 ⇒ 后端已落库，界面永远看不到新收藏）；且变更与
// 在途 GET 无先后仲裁，迟到的旧列表会覆盖新列表。这里用共享原语 createLatestGuard 给
// 列表读取发票，变更成功/卸载即 invalidate 作废在途 GET；多次收藏/删除串行排队，
// 保证响应按服务端写入顺序应用。
const favoritesLoadGuard = createLatestGuard()
let favoritesMutationChain: Promise<void> = Promise.resolve()

function favoritesListFromResponse(resp: unknown): AiFavorite[] | null {
  const r = resp as { code?: number; data?: unknown } | null | undefined
  if (r?.code !== 200 || !Array.isArray(r?.data)) return null
  return r.data as AiFavorite[]
}

function applyMutationFavorites(list: AiFavorite[]): void {
  favoritesLoadGuard.invalidate()
  favoritesLoading.value = false
  favoritesLoadError.value = false
  favorites.value = list
}

function invalidateFavoritesOnUnmount(): void {
  favoritesLoadGuard.invalidate()
  favoritesLoading.value = false
}

function enqueueFavoritesMutation(action: () => Promise<void>): Promise<void> {
  const run = favoritesMutationChain.then(action, action)
  favoritesMutationChain = run.catch(() => undefined)
  return run
}

async function loadFavorites(): Promise<void> {
  const ticket = favoritesLoadGuard.begin()
  favoritesLoading.value = true
  favoritesLoadError.value = false
  try {
    const resp = (await listAiFavorites()) as unknown
    if (disposed || !favoritesLoadGuard.isCurrent(ticket)) return
    const list = favoritesListFromResponse(resp)
    if (list) {
      favorites.value = list
    } else if ((resp as { code?: number } | null | undefined)?.code === 200) {
      // 兼容 data 缺省的历史响应形状（后端当前契约始终返回数组）
      const data = (resp as { data?: unknown }).data
      if (data === undefined) favorites.value = []
      else favoritesLoadError.value = true
    } else {
      favoritesLoadError.value = true
    }
  } catch (e) {
    if (!disposed && favoritesLoadGuard.isCurrent(ticket)) {
      favoritesLoadError.value = true
    }
    if (import.meta.env.DEV) console.warn('[aiPanel] loadFavorites failed:', e)
  } finally {
    if (!disposed && favoritesLoadGuard.isCurrent(ticket)) {
      favoritesLoading.value = false
    }
  }
}

async function favoriteCurrent(): Promise<void> {
  const q = question.value.trim()
  if (!q || favoriteSaving.value || isCurrentFavorited.value) return
  favoriteSaving.value = true
  try {
    await enqueueFavoritesMutation(async () => {
      if (disposed) return
      const resp = await saveAiFavorite(q)
      if (disposed) return
      const list = favoritesListFromResponse(resp)
      if (!list) throw new Error('invalid saveAiFavorite response')
      applyMutationFavorites(list)
    })
  } catch (e) {
    if (disposed) return
    if (import.meta.env.DEV) console.error('[aiPanel] favoriteCurrent failed:', e)
    ElMessage.error(t('aiPanel.favoriteFailed'))
  } finally {
    favoriteSaving.value = false
  }
}

async function removeFavorite(fav: AiFavorite): Promise<void> {
  if (removingFavoriteIds.value.includes(fav.id)) return
  removingFavoriteIds.value = [...removingFavoriteIds.value, fav.id]
  try {
    await enqueueFavoritesMutation(async () => {
      if (disposed) return
      const resp = await deleteAiFavorite(fav.id)
      if (disposed) return
      const list = favoritesListFromResponse(resp)
      if (!list) throw new Error('invalid deleteAiFavorite response')
      applyMutationFavorites(list)
    })
  } catch (e) {
    if (disposed) return
    if (import.meta.env.DEV) console.error('[aiPanel] removeFavorite failed:', e)
    ElMessage.error(t('aiPanel.favoriteRemoveFailed'))
    // 404 等失败可能意味着列表已过期，回源刷新一次
    void loadFavorites()
  } finally {
    removingFavoriteIds.value = removingFavoriteIds.value.filter((id) => id !== fav.id)
  }
}

const tables = ref<Array<{ table: string; columns: Array<{ name: string }> }>>([])
const tablesLoading = ref(false)
const showTables = ref(false)

// AI-02：查询历史（本人）
interface HistoryItem {
  id: number
  question: string
  sql: string
  tables: string
  rowsCount: number
  durationMs: number
  success: boolean
  errorMsg?: string
  createTime: string
}
// 历史是辅助信息，但"取数失败"不得伪装成"没有历史"（b107）：失败态给文案 + 重试
const {
  data: historyRows,
  loading: historyLoading,
  loadError: historyLoadError,
  lastSuccessAt: historyLastSuccessAt,
  load: loadHistory
} = useWidgetLoad<HistoryItem[]>(async () => {
  const res = await request({
    url: '/system/ai/history',
    method: 'get',
    params: { page: 1, size: 20 }
  })
  const d = (res as { data?: unknown }).data ?? res
  return ((d as { items?: HistoryItem[] }).items ?? []) as HistoryItem[]
}, [])

// 陈旧提示必须说得出"屏上是几点的数据"（b108）
const historyStaleHint = computed(() =>
  t('common.staleDataHintAt', { time: formatClockTime(historyLastSuccessAt.value) })
)

const { runningIds: removingHistoryIds, guarded: guardHistoryRemove } = useRowActionGuard<number>()

async function removeHistory(id: number) {
  // 历史行是用户可见数据的物理删除：先确认，取消不是错误（confirmAction 折叠成 false）。
  // 闸必须包住"确认 + 删除"全程：否则确认后请求在途时再点一次会重新弹框并重复 DELETE。
  await guardHistoryRemove(
    id,
    () => confirmAction(t('aiPanel.history.confirmRemove')),
    async () => {
      try {
        await request({ url: `/system/ai/history/${id}`, method: 'delete' })
        historyRows.value = historyRows.value.filter((r: HistoryItem) => r.id !== id)
      } catch (e) {
        if (import.meta.env.DEV) console.error('[aiPanel] removeHistory failed:', e)
      }
    }
  )
}

// AI-02 决策 2：重放本人历史（历史 SQL 重新走服务端守卫 + 受控执行）
const replaying = ref(false)
// b324 跨写者互斥闸：ask / replay 任一在飞即为 busy（见 ask() 与 replay() 开头的判据）
const aiBusy = computed(() => loading.value || replaying.value)
async function replay(row: HistoryItem) {
  if (aiBusy.value) return
  replaying.value = true
  // b348：进入态清理与 ask() 同口径——replay 成功后旧错误横幅若仍挂着，
  // 页面会同时说"出错了"和"这是结果"
  errorMsg.value = ''
  clearStreamView()
  const requestAbort = new AbortController()
  inflightAbort = requestAbort
  try {
    const resp = (await request({
      url: '/ai/replay',
      method: 'post',
      data: { historyId: row.id },
      signal: requestAbort.signal
    })) as unknown as AiChatResp
    if (disposed || requestAbort.signal.aborted) return
    if (resp.code === 200 && resp.data) {
      // b274（W-1）：与 ask() 分支同口径的字段归一——此前原样赋值 resp.data，
      // 契约漂移（老历史记录缺 rows/columns）时模板直接 .length 抛 TypeError
      // 卸整页、exportCsv 同炸；两条赋值路径形状必须一致。
      applyResult(resp.data)
      // 重放记录由后端以 conversation_id='' 落库，不进入任何多轮上下文；
      // 清空当前会话 ID，下一次追问从新会话开始，避免上下文仍是重放前的那串。
      conversationId.value = ''
      loadHistory()
    } else {
      errorMsg.value = resp.msg || t('aiPanel.history.replayFailed')
    }
  } catch (e) {
    if (disposed || requestAbort.signal.aborted) return
    if (import.meta.env.DEV) console.error('[aiPanel] replay failed:', e)
  } finally {
    if (inflightAbort === requestAbort) inflightAbort = null
    replaying.value = false
  }
}

// 快捷模板（引导首次使用；命中实际数据形态）
const templates = computed(() => [t('aiPanel.tpl1'), t('aiPanel.tpl2'), t('aiPanel.tpl3')])

// 白名单表范围（懒加载：展开时才拉）；失败不得显示成"没有可选表"（b107）
const tablesLoadError = ref(false)
async function loadTables(): Promise<void> {
  if (tablesLoading.value) return
  tablesLoading.value = true
  tablesLoadError.value = false
  try {
    const resp = (await aiTables()) as unknown as AiTablesResp
    tables.value = resp?.data ?? []
  } catch (e) {
    tablesLoadError.value = true
    if (import.meta.env.DEV) console.warn('[aiPanel] loadTables failed:', e)
  } finally {
    tablesLoading.value = false
  }
}

watch(showTables, (v: boolean) => {
  if (v && tables.value.length === 0 && !tablesLoading.value) void loadTables()
})

async function ask() {
  const q = question.value.trim()
  // b324 跨写者互斥：ask 与 replay 写同一个结果区（result/errorMsg），且都会刷新历史
  // ——ask 进行中不得 replay（旧结果被 replay 覆盖）、replay 进行中不得 ask（同族反向）。
  // 此前两个闸各自独立（loading/replaying），互不禁用 ⇒ 双写竞态。
  if (!q || loading.value || aiBusy.value) return
  loading.value = true
  errorMsg.value = ''
  result.value = null
  clearStreamView()
  // b701：多轮开启时为本次对话惰性生成稳定 conversationId，并随每次提问回传；
  // 关闭多轮则只发单轮请求（不携带 conversationId）。
  const useMultiTurn = multiTurn.value
  if (useMultiTurn && !conversationId.value) {
    conversationId.value = createConversationId()
  }
  const cid = useMultiTurn ? conversationId.value : ''
  const payload = {
    question: q,
    ...(cid ? { conversationId: cid } : {})
  }
  const requestAbort = new AbortController()
  inflightAbort = requestAbort
  let controller: AbortController | null = null
  try {
    if (streamEnabled.value) {
      controller = requestAbort
      streamAbortController.value = controller
      const active = () => streamAbortController.value === controller && !controller!.signal.aborted
      const streamed: AiChatResult = await aiChatStream(
        payload,
        {
          onStage: (stage) => {
            if (!active()) return
            streamStage.value = stage
          },
          onDelta: (text) => {
            if (!active()) return
            const next = streamPreview.value + text
            streamPreview.value =
              next.length > STREAM_PREVIEW_MAX_CHARS ? next.slice(0, STREAM_PREVIEW_MAX_CHARS) : next
          }
        },
        controller.signal
      )
      if (disposed || controller.signal.aborted) return
      streamAbortController.value = null
      applyResult(streamed)
      if (useMultiTurn && streamed.conversationId) {
        conversationId.value = streamed.conversationId
      }
      clearStreamView()
    } else {
      const resp = (await aiChat(payload, requestAbort.signal)) as unknown as AiChatResp
      if (disposed || requestAbort.signal.aborted) return
      if (resp?.code === 200 && resp?.data) {
        applyResult(resp.data)
        if (useMultiTurn && resp.data.conversationId) {
          conversationId.value = resp.data.conversationId
        }
      } else {
        errorMsg.value = resp?.msg || t('aiPanel.askFailed')
      }
    }
  } catch (e) {
    if (disposed) return
    if (controller?.signal.aborted || isAbortError(e)) {
      // 用户主动停止：保留已收到的预览文本，不作为失败提示；后端已断开上游并归还许可
      streamStage.value = ''
      streamNotice.value = t('aiPanel.streamStopped')
    } else if (streamEnabled.value) {
      const err = e as { code?: string; message?: string }
      const msg =
        err?.code === 'incomplete' || err?.code === 'protocol'
          ? t('aiPanel.streamInterrupted')
          : err?.message || String(e)
      errorMsg.value = msg.slice(0, 200) || t('aiPanel.askFailed')
      streamStage.value = ''
    } else {
      // request 拦截器对业务错误会弹 ElMessage；此处捕获网络层/未弹层错误
      const msg = e instanceof Error ? e.message : String(e)
      errorMsg.value = msg.slice(0, 200) || t('aiPanel.askFailed')
    }
  } finally {
    if (inflightAbort === requestAbort) inflightAbort = null
    streamAbortController.value = null
    loading.value = false
    // b309：历史必须在**请求结束之后**刷新。此前是在 aiChat 之前调 loadHistory，
    // 读到的是"这次提问写入历史"之前的快照 ⇒ 刚问完的一条永远不在列表里，
    // 用户以为没记录、再问一遍（失败记录同样会入库，所以成功/失败都刷）。
    // b704：卸载取消后的收尾不得再发一次无人消费的历史请求。
    if (!disposed) loadHistory()
  }
}

/** 前端导出 CSV（结果已在内存，无需再走后端；转义走 utils/csv 的公式注入防护） */
function exportCsv() {
  if (!result.value || result.value.columns.length === 0) return
  const lines = [result.value.columns.map(csvEscape).join(',')]
  for (const row of result.value.rows) {
    lines.push(result.value.columns.map((c: string) => csvEscape((row as Record<string, unknown>)?.[c])).join(','))
  }
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  // 保存走 utils/saveBlob：原先手搓 anchor 且同步 revokeObjectURL（Safari/Firefox 上会拿到 0 字节），
  // 抛错时还会把异常穿给点击处理器让 ErrorBoundary 接管整页
  if (!saveBlob(blob, `ai_result_${Date.now()}.csv`)) {
    ElMessage.error(t('common.downloadError'))
  }
}
onMounted(() => {
  // AI-02：面板加载即拉本人历史（失败静默，历史为辅助信息）
  loadHistory()
  // b701：加载本人常用问题收藏（失败给行内重试，不阻塞提问）
  void loadFavorites()
})
onBeforeUnmount(() => {
  disposed = true
  // b706：作废在途收藏列表读取，卸载后迟到响应不得再写组件状态
  invalidateFavoritesOnUnmount()
  // b704：终止在途查询（流式与非流式同一入口），释放前端连接与后端推理并发许可。
  streamAbortController.value?.abort()
  inflightAbort?.abort()
  inflightAbort = null
})
</script>

<style scoped>
.text-danger {
  color: var(--el-color-danger);
}
.sql-block {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 10px 12px;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
.stream-block {
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
  padding: 10px 12px;
  margin: 0;
  max-height: 240px;
  overflow: auto;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
