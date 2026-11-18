<template>
  <div class="p-4" v-loading="loading">
    <!-- 顶栏：大屏选择 + 模式切换 + 全屏 -->
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <el-select
        v-model="selectedId"
        :placeholder="t('rp.pickDashboard')"
        class="w-64"
        filterable
        :aria-label="t('rp.pickDashboard')"
      >
        <el-option v-for="d in dashboards" :key="d.dashboardId" :value="d.dashboardId" :label="d.dashboardName" />
      </el-select>
      <el-radio-group :key="`mode-${modeEpoch}`" :model-value="mode" @change="onModeChange">
        <el-radio-button value="view">{{ t('rp.modeView') }}</el-radio-button>
        <el-radio-button v-if="canEdit" value="design">{{ t('rp.modeDesign') }}</el-radio-button>
      </el-radio-group>
      <el-button v-if="mode === 'view' && selectedId" icon="FullScreen" plain @click="toggleFullscreenView">
        {{ t('rp.fullscreen') }}
      </el-button>
      <el-button v-if="mode === 'view' && selectedId" icon="Refresh" plain @click="refreshAll()">
        {{ t('common.refresh') }}
      </el-button>
      <!-- G-01 M3：自动刷新间隔（0=关闭） -->
      <el-select v-if="mode === 'view' && selectedId" v-model="refreshInterval" class="w-28">
        <el-option :value="0" :label="t('rp.refreshOff')" />
        <el-option :value="10" :label="t('rp.refresh10s')" />
        <el-option :value="30" :label="t('rp.refresh30s')" />
        <el-option :value="60" :label="t('rp.refresh60s')" />
      </el-select>
      <!-- G-01 M3：PDF 导出 = 打印对话框（另存 PDF）；print 样式仅保留画布 -->
      <el-button v-if="mode === 'view' && selectedId" icon="Printer" plain @click="exportPdf">
        {{ t('rp.exportPdf') }}
      </el-button>
    </div>

    <el-alert v-if="loadError" class="mb-2" type="error" :closable="false" show-icon :title="t('common.loadFailed')">
      <el-button link type="primary" @click="refreshAll()">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- 设计态：复用设计器画布（仅编辑权限可见） -->
    <Designer v-if="mode === 'design' && canEdit" ref="designerRef" />

    <!-- 运行态：只读渲染 -->
    <template v-else>
      <div v-if="selectedId" ref="boardRef" class="report-board bg-[var(--el-bg-color)] p-2">
        <el-row :gutter="12">
          <el-col v-for="c in charts" :key="c.chartId" :span="c.span" class="mb-3">
            <ChartCard :key="`${c.chartId}-${reloadTick}`" :chart="c" />
          </el-col>
        </el-row>
        <el-empty v-if="charts.length === 0" :description="t('rp.boardEmpty')" />
      </div>
      <el-empty v-else :description="t('rp.pickDashboardFirst')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getDashboard, listDashboard, type ReportDashboard } from '@/api/report'
import { parseLayout } from '@/views/report/designer/canvasLayout'
import ChartCard from '../components/ChartCard.vue'
import Designer from '../designer/index.vue'
import { checkPermi } from '@/utils/permission'
import { confirmAction } from '@/utils/confirm'
import { toggleFullscreen } from '@/utils/fullscreen'
import { createLatestGuard } from '@/composables/latestRequest'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import modal from '@/plugins/modal'

const { t } = useI18n()

const dashboards = ref<ReportDashboard[]>([])
const selectedId = ref<number>()
const charts = ref<ReturnType<typeof parseLayout>['charts']>([])
const mode = ref<'view' | 'design'>('view')
/** 手动刷新键：重建卡片触发数据重拉 */
const reloadTick = ref(0)
const boardRef = ref<HTMLElement>()
const loading = ref(false)
const loadError = ref(false)
/** 设计态是写面入口：只有编辑权限才显示，避免"菜单可见但点了保存 403" */
const canEdit = computed(() => checkPermi(['report:dashboard:edit']))

// b197：列表与刷新是两条独立时间线。
// - 列表：refreshAll / 切回 view / 自动刷新都会拉列表，旧响应若晚到会执行下方"选中项不在
//   列表里就清空"的逻辑，把用户刚在下拉里选中的看板 C 抹掉（C 可能是刚建的、不在旧快照里），
//   watch(selectedId) 随即把 charts 清空 ⇒ 用户看到空白画布。用 listGuard 只让最后一票落地。
// - 刷新：refreshAll 的 finally 会把 loading 关掉；旧的一次刷新晚到时不能关掉新刷新的 loading。
const listGuard = createLatestGuard()
const refreshGuard = createLatestGuard()

async function loadDashboards(): Promise<boolean> {
  const ticket = listGuard.begin()
  // 身份快照：下拉选择会经 watch(selectedId) 另起 loadSelected，并不会走本守卫的 begin()。
  // 若列表在途时用户手动选了 C（可能是刚建、不在旧列表里的看板），仅凭 listGuard 判不出
  // "选择已变"——必须记下发起时的选中项，返回后只在它没变时才做"不在列表则清空"的对账。
  const selectionAtStart = selectedId.value
  try {
    const res = await listDashboard()
    if (!listGuard.isCurrent(ticket)) return false
    dashboards.value = res.rows ?? []
    if (selectedId.value === selectionAtStart) {
      if (selectedId.value && !dashboards.value.some((d: ReportDashboard) => d.dashboardId === selectedId.value)) {
        selectedId.value = undefined
      }
      if (!selectedId.value && dashboards.value.length > 0) {
        selectedId.value = dashboards.value[0].dashboardId
      }
    }
    loadError.value = false
    return true
  } catch {
    if (!listGuard.isCurrent(ticket)) return false
    loadError.value = true
    return false
  }
}

async function loadSelected(id: number): Promise<boolean> {
  try {
    const res = await getDashboard(id)
    // 用户可能已切到另一块看板：过期响应不得覆盖当前画布
    if (selectedId.value !== id) return false
    charts.value = parseLayout(res.data?.layoutJson).charts
    loadError.value = false
    return true
  } catch {
    // 失败不得显示上一块看板的旧卡片（页面会骗人）
    if (selectedId.value === id) {
      charts.value = []
      loadError.value = true
    }
    return false
  }
}

/** 列表 + 当前布局一次性刷新；内部已捕获，事件处理器不会逸出拒绝。 */
async function refreshAll(): Promise<boolean> {
  const ticket = refreshGuard.begin()
  loading.value = true
  try {
    const ok = await loadDashboards()
    if (!ok) return false
    if (selectedId.value) {
      const layoutOk = await loadSelected(selectedId.value)
      if (refreshGuard.isCurrent(ticket) && layoutOk) reloadTick.value++
      return layoutOk
    }
    if (refreshGuard.isCurrent(ticket)) reloadTick.value++
    return true
  } finally {
    if (refreshGuard.isCurrent(ticket)) loading.value = false
  }
}

watch(selectedId, (id: number | undefined) => {
  if (id) void loadSelected(id)
  else charts.value = []
})

async function toggleFullscreenView(): Promise<void> {
  const el = boardRef.value
  if (!el) return
  // b112：全屏通道统一走 utils/fullscreen（拒绝/不支持都折算成 false），失败可见
  const ok = await toggleFullscreen(el)
  if (!ok) modal.msgWarning(t('common.fullscreenFail'))
}

onMounted(() => void refreshAll())

// ==================== b113：模式切换的未保存改动保护 ====================
// 设计器是内存态画布（改即生效、只有「保存」才落库），而切回运行态会 `v-if` 直接卸载它。
// 受控 + 确认：取消时重建 radio-group 让显示值回到当前模式（`:model-value` 未变不会自动复位）。
const designerRef = ref<{ hasUnsavedChanges: () => boolean }>()
const modeEpoch = ref(0)

async function onModeChange(next: unknown): Promise<void> {
  // EP radio-group 的 change 值域是宽联合：本页只有两个合法模式
  if (next !== 'view' && next !== 'design') return
  if (next === mode.value) return
  if (next === 'view' && designerRef.value?.hasUnsavedChanges()) {
    if (!(await confirmAction(t('rp.unsavedDiscardConfirm')))) {
      modeEpoch.value++
      return
    }
  }
  mode.value = next
}

// 从设计态切回运行态时刷新布局；无编辑权限时强制回运行态（不渲染写面）
watch(mode, (m: 'view' | 'design') => {
  if (m === 'design') {
    if (!canEdit.value) mode.value = 'view'
    return
  }
  void refreshAll()
})

// ==================== G-01 M3：自动刷新（b113 收敛到 useVisiblePolling） ====================
// 此前是本页手写的递归 setTimeout：只在**排期那一刻**看 document.hidden ⇒ 隐藏期间照常轮询，
// 而"隐藏时改间隔"会让它永远不再启动（没有任何 visibilitychange 监听能叫醒它）。
// 统一实现后：隐藏即停、可见立即补一次、在途不叠加，间隔 0 = 关闭。
const refreshInterval = ref(0)
const poller = useVisiblePolling(
  () => {
    reloadTick.value++ // 重建卡片 → ChartCard onMounted 重拉数据
  },
  () => refreshInterval.value * 1000
)

watch(refreshInterval, () => poller.start())
onBeforeUnmount(() => poller.stop())

// ==================== G-01 M3：PDF 导出（打印对话框另存 PDF） ====================
function exportPdf(): void {
  window.print()
}
</script>

<!-- 样式豁免：打印场景需隐藏导航/工具栏并平铺画布（visibility 方案保留 echarts canvas），
     属「打印专项」全局级联，scoped 无法覆盖兄弟节点——限定 .report-board 作用域 -->
<style>
@media print {
  body * {
    visibility: hidden;
  }
  .report-board,
  .report-board * {
    visibility: visible;
  }
  .report-board {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
}
</style>
