<template>
  <div class="p-4" v-loading="loadingDashboards || loadingLayout">
    <!-- 工具栏：选择大屏 / 新建 / 保存 -->
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <el-select
        :key="`dash-${selectEpoch}`"
        :model-value="selectedId"
        :placeholder="t('rp.pickDashboard')"
        class="w-64"
        filterable
        :aria-label="t('rp.pickDashboard')"
        @change="requestSelect"
      >
        <el-option v-for="d in dashboards" :key="d.dashboardId" :value="d.dashboardId" :label="d.dashboardName" />
      </el-select>
      <el-button v-hasPermi="['report:dashboard:edit']" icon="Plus" type="primary" plain @click="openCreate">
        {{ t('common.add') }}
      </el-button>
      <el-button
        v-hasPermi="['report:dashboard:remove']"
        icon="Delete"
        plain
        :disabled="!selectedId"
        :loading="removing"
        @click="handleRemove"
      >
        {{ t('common.delete') }}
      </el-button>
      <el-divider direction="vertical" />
      <!-- 添加图表 -->
      <el-select v-model="newChartType" class="w-32" :placeholder="t('rp.chartType')" :aria-label="t('rp.chartType')">
        <el-option v-for="ct in CHART_TYPES" :key="ct" :value="ct" :label="ct" />
      </el-select>
      <el-select
        v-model="newChartDataset"
        class="w-56"
        filterable
        :placeholder="t('rp.pickDataset')"
        :aria-label="t('rp.pickDataset')"
      >
        <el-option v-for="ds in datasets" :key="ds.datasetId" :value="ds.datasetId" :label="ds.datasetName" />
      </el-select>
      <el-button
        v-hasPermi="['report:dashboard:edit']"
        icon="CirclePlus"
        type="primary"
        :disabled="!newChartDataset"
        @click="handleAddChart"
      >
        {{ t('rp.addChart') }}
      </el-button>
      <el-button
        v-hasPermi="['report:dashboard:edit']"
        icon="Check"
        type="success"
        :loading="saving"
        :disabled="!selectedId"
        @click="handleSave"
      >
        {{ t('common.save') }}
      </el-button>
    </div>

    <el-alert
      v-if="dashboardsError"
      class="mb-2"
      type="error"
      :closable="false"
      show-icon
      :title="t('common.loadFailed')"
    >
      <el-button link type="primary" @click="loadDashboards()">{{ t('common.retry') }}</el-button>
    </el-alert>
    <el-alert
      v-if="datasetsError"
      class="mb-2"
      type="error"
      :closable="false"
      show-icon
      :title="t('common.loadFailed')"
    >
      <el-button link type="primary" @click="loadDatasets()">{{ t('common.retry') }}</el-button>
    </el-alert>
    <el-alert
      v-if="datasetsTruncated"
      class="mb-2"
      type="warning"
      :closable="false"
      show-icon
      :title="t('common.optionsTruncated', { count: datasets.length, total: datasetsTotal })"
      data-test="datasets-truncated"
    />
    <el-alert v-if="layoutError" class="mb-2" type="error" :closable="false" show-icon :title="t('common.loadFailed')">
      <el-button link type="primary" @click="selectedId && loadLayout(selectedId)">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- 画布：栅格卡片（span 档位 + 上移/下移/删除 + 属性面板） -->
    <el-row :gutter="12">
      <el-col v-for="c in charts" :key="c.chartId" :span="c.span" class="mb-3">
        <ChartCard :chart="c">
          <template #tools>
            <template v-if="canEdit">
              <el-button
                link
                icon="ArrowUp"
                :aria-label="t('rp.moveUp')"
                @click="charts = moveChart(charts, c.chartId, -1)"
              />
              <el-button
                link
                icon="ArrowDown"
                :aria-label="t('rp.moveDown')"
                @click="charts = moveChart(charts, c.chartId, 1)"
              />
              <el-button
                link
                :icon="`FullScreen`"
                :title="`${t('rp.span')}=${c.span}`"
                :aria-label="`${t('rp.span')}=${c.span}`"
                @click="charts = cycleSpan(charts, c.chartId)"
              />
              <el-button link icon="Setting" :aria-label="t('rp.chartSetting')" @click="selectedChartId = c.chartId" />
              <el-button
                link
                type="danger"
                icon="Delete"
                :aria-label="t('common.delete')"
                @click="charts = removeChart(charts, c.chartId)"
              />
            </template>
          </template>
        </ChartCard>
      </el-col>
    </el-row>
    <el-empty v-if="charts.length === 0" :description="t('rp.canvasEmpty')" />

    <!-- 属性面板（选中卡片） -->
    <el-drawer v-model="propOpen" :title="t('rp.chartProps')" size="min(90%, 360px)">
      <el-form v-if="editing" label-width="90px" size="small">
        <el-alert
          v-if="editingColumnsError"
          :title="t('rp.fieldOptionsFailed')"
          type="error"
          :closable="false"
          show-icon
          class="mb-2"
        >
          <el-button link type="primary" @click="loadEditingColumns">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-form-item v-if="editingParams.length > 0" :label="t('rp.chartParams')">
          <div class="w-full">
            <div v-for="p in editingParams" :key="p.name" class="mb-2 flex items-center gap-2" :data-param="p.name">
              <span class="w-32 shrink-0 truncate text-xs" :title="p.name">
                {{ p.name }}
                <span v-if="p.required" class="text-[var(--el-color-danger)]">*</span>
              </span>
              <el-input
                :model-value="paramDraft(p.name)"
                :placeholder="p.type"
                :aria-label="p.name"
                @update:model-value="(v: string) => (paramDrafts[p.name] = v)"
                @change="(v: string) => setChartParam(p.name, v, p.type)"
              />
            </div>
            <div v-if="missingRequiredParams.length > 0" class="text-xs text-[var(--el-color-warning)]">
              {{ t('rp.chartParamMissing') }}: {{ missingRequiredParams.join(t('common.listSeparator')) }}
            </div>
          </div>
        </el-form-item>
        <el-form-item :label="t('rp.chartTitle')">
          <el-input v-model="editing.title" maxlength="64" />
        </el-form-item>
        <el-form-item :label="t('rp.span')">
          <el-select v-model="editing.span">
            <el-option v-for="s in CHART_SPAN_STEPS" :key="s" :value="s" :label="`${s}/24`" />
          </el-select>
        </el-form-item>
        <template v-if="['bar', 'line'].includes(editing.chartType)">
          <el-form-item label="X">
            <el-select v-model="editing.xField" clearable filterable>
              <el-option v-for="col in editingColumns" :key="col" :value="col" :label="col" />
            </el-select>
          </el-form-item>
          <el-form-item label="Y">
            <el-select v-model="editing.yField" clearable filterable>
              <el-option v-for="col in editingColumns" :key="col" :value="col" :label="col" />
            </el-select>
          </el-form-item>
        </template>
        <template v-else-if="editing.chartType === 'pie'">
          <el-form-item :label="t('rp.nameField')">
            <el-select v-model="editing.nameField" clearable filterable>
              <el-option v-for="col in editingColumns" :key="col" :value="col" :label="col" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('rp.valueField')">
            <el-select v-model="editing.valueField" clearable filterable>
              <el-option v-for="col in editingColumns" :key="col" :value="col" :label="col" />
            </el-select>
          </el-form-item>
        </template>
        <template v-else-if="['gauge', 'stat'].includes(editing.chartType)">
          <el-form-item :label="t('rp.valueField')">
            <el-select v-model="editing.valueField" clearable filterable>
              <el-option v-for="col in editingColumns" :key="col" :value="col" :label="col" />
            </el-select>
          </el-form-item>
        </template>
      </el-form>
    </el-drawer>

    <!-- 新建大屏 -->
    <el-dialog
      v-model="createOpen"
      :title="t('rp.newDashboard')"
      width="min(90%, 420px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeClose"
    >
      <el-form ref="createFormRef" :model="createForm" :rules="createRules" label-width="90px">
        <el-form-item :label="t('rp.dashboardCode')" prop="dashboardCode" required>
          <el-input v-model="createForm.dashboardCode" maxlength="64" />
        </el-form-item>
        <el-form-item :label="t('rp.dashboardName')" prop="dashboardName" required>
          <el-input v-model="createForm.dashboardName" maxlength="128" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="creating" @click="handleCreate">
          {{ t('common.confirm') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  getDashboard,
  listDashboard,
  listDataset,
  removeDashboard,
  saveDashboard,
  type ChartType,
  type DashboardChart,
  type ReportDashboard
} from '@/api/report'
import {
  appendChart,
  cycleSpan,
  moveChart,
  parseLayout,
  removeChart,
  CHART_SPAN_STEPS,
  CHART_TYPES
} from './canvasLayout'
import ChartCard from '../components/ChartCard.vue'
import { checkPermi } from '@/utils/permission'
import { confirmAction } from '@/utils/confirm'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { fetchAllPages } from '@/utils/paging'
import { createLatestGuard } from '@/composables/latestRequest'
import { coerceParamValue, paramFieldsOf } from '../params'
import modal from '@/plugins/modal'
import type { FormInstance, FormRules } from 'element-plus'
import { validateForm } from '@/utils/formValidate'

const { t } = useI18n()

/** 写面按能力拆键：编辑（新增/保存/布局）与删除是两个独立授权。 */
const canEdit = computed(() => checkPermi(['report:dashboard:edit']))
const canRemove = computed(() => checkPermi(['report:dashboard:remove']))

const dashboards = ref<ReportDashboard[]>([])
const datasets = ref<{ datasetId: number; datasetName: string; paramsSchema?: unknown }[]>([])
const selectedId = ref<number>()
const charts = ref<DashboardChart[]>([])
const selectedChartId = ref<string>()
const saving = ref(false)
const removing = ref(false)
const createOpen = ref(false)
const creating = ref(false)
const newChartType = ref<ChartType>('bar')
const newChartDataset = ref<number>()
const loadingDashboards = ref(false)
const loadingDatasets = ref(false)
const loadingLayout = ref(false)
const dashboardsError = ref(false)
const datasetsError = ref(false)
const datasetsTotal = ref(0)
const datasetsTruncated = ref(false)
const layoutError = ref(false)
/** 选中卡片编辑副本（属性面板直接改副本，确认即生效——简化交互：改即生效） */
const editing = computed<DashboardChart | undefined>(() =>
  charts.value.find((c: DashboardChart) => c.chartId === selectedChartId.value)
)
/** 属性面板列下拉：从该卡片数据集试跑取列（缓存） */
const editingColumns = ref<string[]>([])
/** 字段候选读取失败（b141）：空下拉必须可区分"数据集真的没有字段" */
const editingColumnsError = ref(false)
/** 列探测的竞态票据（b224）：改参数会连发探测，先发后到不得覆盖当前列集合 */
const columnsGuard = createLatestGuard()
// b611：列表/数据集重试与新建/删除后的重载、以及快速切换大屏的重试都可能并发；
// 旧轮的成功/失败/finally 一律不得覆盖或提前关掉新轮。
const dashboardsGuard = createLatestGuard()
const datasetsGuard = createLatestGuard()
const layoutGuard = createLatestGuard()

const createForm = ref({ dashboardCode: '', dashboardName: '' })
const createFormRef = ref<FormInstance | null>(null)
const createRules: FormRules = {
  dashboardCode: [{ required: true, whitespace: true, message: () => t('rp.codeNameRequired'), trigger: 'blur' }],
  dashboardName: [{ required: true, whitespace: true, message: () => t('rp.codeNameRequired'), trigger: 'blur' }]
}

// b113：未保存改动保护。设计器是"改即生效"的内存态——加卡片/排序/改字段/调宽度都不落库，
// 只有点保存才写。改造前切大屏、切模式、离开页面三条路径都静默丢改动。
const selectEpoch = ref(0)
const savedSnapshot = ref('')

function snapshotOf(id: number | undefined, list: DashboardChart[]): string {
  return JSON.stringify({ dashboardId: id ?? null, charts: list })
}

/** 与"最近一次落库/加载"的快照比对；只有编辑权限下的已选大屏才可能脏 */
const isDirty = computed(
  () => canEdit.value && !!selectedId.value && savedSnapshot.value !== snapshotOf(selectedId.value, charts.value)
)

useUnsavedChangesGuard(
  () => isDirty.value,
  () => t('rp.unsavedLeaveConfirm')
)

// 暴露成函数而不是 ComputedRef：外层（运行/设计模式切换）要在卸载前问一句"有没有未保存改动"，
// 函数签名让调用点拿到的是**当下布尔值**（ref 在模板 ref 上被自动解包，类型却仍是 ComputedRef）
defineExpose({ hasUnsavedChanges: (): boolean => isDirty.value })

const propOpen = computed({
  get: () => !!editing.value,
  set: (v: boolean) => {
    if (!v) selectedChartId.value = undefined
  }
})

async function loadDashboards(): Promise<boolean> {
  const ticket = dashboardsGuard.begin()
  loadingDashboards.value = true
  try {
    const res = await listDashboard()
    if (!dashboardsGuard.isCurrent(ticket)) return false
    dashboards.value = res.rows ?? []
    if (selectedId.value && !dashboards.value.some((d: ReportDashboard) => d.dashboardId === selectedId.value)) {
      selectedId.value = undefined
    }
    dashboardsError.value = false
    return true
  } catch {
    if (!dashboardsGuard.isCurrent(ticket)) return false
    // 保留旧列表；错误条由模板常驻显示，空列表时也能看到重试入口
    dashboardsError.value = true
    return false
  } finally {
    if (dashboardsGuard.isCurrent(ticket)) loadingDashboards.value = false
  }
}

async function loadDatasets(): Promise<boolean> {
  const ticket = datasetsGuard.begin()
  loadingDatasets.value = true
  try {
    // b134：后端把 pageSize 钳到 100；按 total 拉齐全集，超硬上限则如实标记截断
    const ds = await fetchAllPages((pageNum, pageSize) => listDataset({ pageNum, pageSize }))
    if (!datasetsGuard.isCurrent(ticket)) return false
    datasets.value = ds.rows.map((d) => ({
      datasetId: d.datasetId,
      datasetName: d.datasetName,
      // b224：属性面板要按 params_schema 渲染参数输入；此前只留 id/name，
      // 参数化数据集在选中后连"缺哪个参数"都显示不出来
      paramsSchema: d.paramsSchema
    }))
    datasetsTotal.value = ds.total
    datasetsTruncated.value = ds.truncated
    datasetsError.value = false
    return true
  } catch {
    if (!datasetsGuard.isCurrent(ticket)) return false
    datasetsError.value = true
    return false
  } finally {
    if (datasetsGuard.isCurrent(ticket)) loadingDatasets.value = false
  }
}

async function loadLayout(id: number): Promise<boolean> {
  const ticket = layoutGuard.begin()
  loadingLayout.value = true
  try {
    const res = await getDashboard(id)
    // 快速切换大屏（或连点重试同一大屏）时，先发的请求可能后到：过期响应不得覆盖当前画布
    if (!layoutGuard.isCurrent(ticket) || selectedId.value !== id) return false
    charts.value = parseLayout(res.data?.layoutJson).charts
    savedSnapshot.value = snapshotOf(id, charts.value)
    layoutError.value = false
    await loadEditingColumns()
    if (!layoutGuard.isCurrent(ticket) || selectedId.value !== id) return false
    return true
  } catch {
    // 失败时清空画布：保留上一屏的卡片会让用户以为当前看板已加载成功
    if (layoutGuard.isCurrent(ticket) && selectedId.value === id) {
      charts.value = []
      // 屏上已无内容 ⇒ 与"库里有什么"的差异不是用户改动，不得在切走时弹"未保存"（假警报）
      savedSnapshot.value = snapshotOf(id, charts.value)
      layoutError.value = true
    }
    return false
  } finally {
    if (layoutGuard.isCurrent(ticket)) loadingLayout.value = false
  }
}

async function loadEditingColumns(): Promise<void> {
  editingColumnsError.value = false
  const chart = editing.value
  if (!chart) {
    columnsGuard.invalidate()
    editingColumns.value = []
    return
  }
  // 必填参数没填全时探测必然 400：直接不打扰后端，把"缺哪几个参数"交给参数区的提示
  //（否则属性面板同时挂一条"字段候选读取失败"，看起来像数据集坏了）
  if (missingRequiredParams.value.length > 0) {
    columnsGuard.invalidate()
    editingColumns.value = []
    return
  }
  // b224：连改两个参数会并发两条探测，先发的后到会把列集合写回旧参数的结果
  const ticket = columnsGuard.begin()
  try {
    const res = await import('@/api/report').then((m) =>
      m.previewDataset({ datasetId: chart.datasetId, params: chart.params ?? {} })
    )
    if (!columnsGuard.isCurrent(ticket)) return
    editingColumns.value = res.data?.columns ?? []
  } catch (e) {
    if (!columnsGuard.isCurrent(ticket)) return
    // 下拉为空不得冒充"这个数据集没有字段"：失败态在属性面板内可见且可重试（b141）
    editingColumns.value = []
    editingColumnsError.value = true
    if (import.meta.env.DEV) console.warn('[report/designer] 加载图表列失败:', e)
  }
}

/** 属性面板参数输入行（来自所选数据集的 params_schema；解析/保留参数过滤见 `../params`） */
const editingParams = computed(() =>
  paramFieldsOf(datasets.value.find((d) => d.datasetId === editing.value?.datasetId)?.paramsSchema)
)

/** 必填参数是否还没填（保存时后端也会拦，这里提前给出可行动提示） */
const missingRequiredParams = computed(() =>
  editingParams.value
    .filter((p) => p.required)
    .filter((p) => {
      const v = editing.value?.params?.[p.name]
      return v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
    })
    .map((p) => p.name)
)

/** 参数输入草稿（受控输入的即时值）：只在 `change`（失焦/回车）时归型提交，
 * 否则输入 `1.` / `1e` 这类中间态会被逐键转数字打断 */
const paramDrafts = ref<Record<string, string>>({})

/** 输入框显示值：草稿优先，其次是图表已存的参数 */
function paramDraft(name: string): string {
  const draft = paramDrafts.value[name]
  if (draft !== undefined) return draft
  const saved = editing.value?.params?.[name]
  return saved === undefined ? '' : String(saved)
}

/** 写回一个参数值：按 schema 归型（number 转数字），清空即删除该键 */
function setChartParam(name: string, raw: string, type: string): void {
  const chart = editing.value
  if (!chart) return
  const params: Record<string, string | number | boolean> = { ...(chart.params ?? {}) }
  const value = coerceParamValue(raw, type)
  if (value === undefined) {
    delete params[name]
  } else {
    params[name] = value
  }
  chart.params = Object.keys(params).length > 0 ? params : undefined
  // 参数变了 ⇒ 列集合可能变（如 SELECT *），必须重探；属性面板的字段下拉跟着刷新
  void loadEditingColumns()
}

watch(selectedId, (id: number | undefined) => {
  if (id) {
    void loadLayout(id)
  } else {
    // b611：清空选择时作废在飞布局请求，避免其迟到响应把空画布重新写回旧内容/旧 loading
    layoutGuard.invalidate()
    loadingLayout.value = false
    charts.value = []
    layoutError.value = false
    savedSnapshot.value = ''
  }
})

/**
 * 切换大屏（受控 + 确认）：脏了先问，取消则把下拉复位到当前大屏。
 * 这里刻意不用 `v-model`——它会在确认框还开着的时候就把 selectedId 换掉，
 * watcher 随即加载另一块看板，用户的未保存改动在"还没回答"时就已经没了。
 */
async function requestSelect(id?: number): Promise<void> {
  if (id === selectedId.value) return
  if (id == null) {
    selectEpoch.value++ // 受控下拉复位（无清除按钮，防御性分支）
    return
  }
  if (isDirty.value && !(await confirmAction(t('rp.unsavedSwitchConfirm')))) {
    selectEpoch.value++ // 重建下拉让其显示值回到 selectedId
    return
  }
  selectedId.value = id
}
watch(editing, () => {
  // 换卡片 = 换一组参数：草稿必须清空，否则上一张图未提交的输入会显示在下一张图上
  paramDrafts.value = {}
  void loadEditingColumns()
})
// 数据集列表可能晚于画布到达：schema 到手后重探一次（首次探测时按"无 schema"放过，
// 参数化数据集会拿到 400；这里补上参数后重新取列，避免属性面板一直空着）
watch(editingParams, () => {
  if (editing.value) void loadEditingColumns()
})
watch(canEdit, (v: boolean) => {
  if (!v) selectedChartId.value = undefined
})

/** 关闭语义（b135）：填一半按 Esc / 点遮罩原先会静默丢弃 */
const { beforeClose, cancel } = useDialogDirtyGuard(createOpen, createForm)

function openCreate() {
  if (!canEdit.value) return
  createForm.value = {
    dashboardCode: `board_${Date.now()}`,
    dashboardName: t('rp.newDashboardDefaultName')
  }
  createFormRef.value?.clearValidate()
  createOpen.value = true
}

async function handleCreate() {
  // b140（项8 C2）：占闸必须早于任何 await。原先 `creating` 排在"未保存改动确认"之后，
  // 连点会弹出两个确认框、各自确认后各建一张大屏（`:loading` 在第一次点击时还是 false）。
  if (!canEdit.value || creating.value) return
  creating.value = true
  try {
    // 单测/无表单实例时的兜底仍按同一必填判据拦住，不让缺 ref 变成"跳过校验"。
    if (!createForm.value.dashboardCode.trim() || !createForm.value.dashboardName.trim()) {
      modal.msgWarning(t('rp.codeNameRequired'))
      return
    }
    if (createFormRef.value?.validate && !(await validateForm(createFormRef.value))) return
    // 新建后会切到新大屏：脏了必须先问，否则当前画布的未保存改动被静默丢弃
    if (isDirty.value && !(await confirmAction(t('rp.unsavedSwitchConfirm')))) return
    const res = await saveDashboard({
      dashboardCode: createForm.value.dashboardCode,
      dashboardName: createForm.value.dashboardName,
      layoutJson: { schemaVersion: 2, charts: [] },
      status: '0'
    })
    createOpen.value = false
    await loadDashboards()
    selectedId.value = res.data?.dashboardId
    modal.msgSuccess(t('common.operationSuccess'))
  } catch (e) {
    // 失败不关对话框、不弹成功；接口错误由拦截器提示
    if (import.meta.env.DEV) console.error('[report/designer] 新建大屏失败:', e)
  } finally {
    creating.value = false
  }
}

async function handleRemove() {
  // b140（项8 C2）：删除是不可逆动作，占闸同样必须早于确认框的 await
  // （连点会弹两个确认框，各自确认后各发一次删除）
  if (!canRemove.value || !selectedId.value || removing.value) return
  removing.value = true
  try {
    if (!(await confirmAction(t('rp.removeDashboardConfirm')))) return
    await removeDashboard(String(selectedId.value))
    selectedId.value = undefined
    charts.value = []
    savedSnapshot.value = ''
    await loadDashboards()
    modal.msgSuccess(t('common.operationSuccess'))
  } catch (e) {
    if (import.meta.env.DEV) console.error('[report/designer] 删除大屏失败:', e)
  } finally {
    removing.value = false
  }
}

function handleAddChart() {
  if (!canEdit.value || !newChartDataset.value) return
  charts.value = appendChart(charts.value, {
    chartType: newChartType.value,
    datasetId: newChartDataset.value,
    title: t('rp.newChartDefaultName'),
    span: 12
  })
  selectedChartId.value = charts.value[charts.value.length - 1].chartId
}

async function handleSave() {
  if (!canEdit.value || !selectedId.value) return
  // b476：同步读闸——`:loading="saving"` 要等下一次渲染，同帧双击会各发一次 saveDashboard
  // （第二次覆盖第一次，且两次都成功时快照与真实落库值可能错位）。先读后置位堵住。
  if (saving.value) return
  const current = dashboards.value.find((d: ReportDashboard) => d.dashboardId === selectedId.value)
  if (!current) return
  saving.value = true
  // 快照必须在**发请求前**取：await 期间用户仍可继续改，成功后再取会把没发出去的改动记成"已保存"
  const sentSnapshot = snapshotOf(selectedId.value, charts.value)
  try {
    await saveDashboard({
      dashboardId: current.dashboardId,
      dashboardCode: current.dashboardCode,
      dashboardName: current.dashboardName,
      layoutJson: { schemaVersion: 2, charts: charts.value },
      status: current.status ?? '0'
    })
    // 落库成功才把快照推平：失败时仍算脏（否则用户以为已保存，离开时不再提示）
    savedSnapshot.value = sentSnapshot
    modal.msgSuccess(t('common.operationSuccess'))
  } catch (e) {
    if (import.meta.env.DEV) console.error('[report/designer] 保存大屏失败:', e)
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await Promise.all([loadDatasets(), loadDashboards()])
})
</script>
