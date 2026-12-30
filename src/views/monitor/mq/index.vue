<template>
  <div class="app-container">
    <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div class="rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] p-4">
        <div class="text-xs text-[var(--el-text-color-secondary)]">{{ t('mq.overview.enabled') }}</div>
        <div class="mt-1 flex items-center gap-2">
          <el-tag :type="overview.enabled ? 'success' : 'info'" size="small" disable-transitions>
            {{ overview.enabled ? t('mq.overview.on') : t('mq.overview.off') }}
          </el-tag>
          <span class="text-sm text-[var(--el-text-color-regular)]">{{ overview.provider }}</span>
        </div>
      </div>
      <div class="rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] p-4">
        <div class="text-xs text-[var(--el-text-color-secondary)]">{{ t('mq.overview.pending') }}</div>
        <div class="mt-1 text-2xl font-semibold">{{ overview.pending }}</div>
      </div>
      <div class="rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] p-4">
        <div class="text-xs text-[var(--el-text-color-secondary)]">{{ t('mq.overview.dead') }}</div>
        <div class="mt-1 text-2xl font-semibold" :class="overview.dead > 0 ? 'text-[var(--el-color-danger)]' : ''">
          {{ overview.dead }}
        </div>
      </div>
      <div class="rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] p-4">
        <div class="text-xs text-[var(--el-text-color-secondary)]">{{ t('mq.overview.published') }}</div>
        <div class="mt-1 text-2xl font-semibold">{{ overview.published }}</div>
      </div>
      <div class="rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color)] p-4">
        <div class="text-xs text-[var(--el-text-color-secondary)]">{{ t('mq.overview.oldestPendingAge') }}</div>
        <div class="mt-1 text-2xl font-semibold">
          {{ t('mq.overview.ageSeconds', { n: overview.oldestPendingAgeSeconds }) }}
        </div>
      </div>
    </div>

    <el-alert
      v-if="overviewLoadError"
      class="mb8"
      :title="t('mq.overview.loadFailed')"
      type="error"
      :closable="false"
      show-icon
    >
      <el-button size="small" class="mt8" :loading="overviewLoading" @click="loadOverview">
        {{ t('common.retry') }}
      </el-button>
    </el-alert>

    <el-form :inline="true" :model="queryParams" class="mb8">
      <el-form-item :label="t('mq.search.status')">
        <el-select
          v-model="queryParams.status"
          clearable
          class="w-[160px]"
          :placeholder="t('mq.search.statusPlaceholder')"
          @change="handleQuery"
        >
          <el-option :label="t('mq.status.pending')" value="pending" />
          <el-option :label="t('mq.status.dead')" value="dead" />
          <el-option :label="t('mq.status.published')" value="published" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('mq.search.eventType')">
        <el-input
          v-model="queryParams.eventType"
          clearable
          class="w-[240px]"
          :maxlength="100"
          :placeholder="t('mq.search.eventTypePlaceholder')"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item :label="t('mq.search.tenantId')">
        <el-input-number
          :model-value="queryParams.tenantId"
          :min="0"
          :controls="false"
          class="w-[140px]"
          :placeholder="t('mq.search.tenantIdPlaceholder')"
          @update:model-value="queryParams.tenantId = $event ?? undefined"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="loading" @click="handleQuery">{{ t('common.search') }}</el-button>
        <el-button :disabled="loading" @click="resetQuery">{{ t('common.reset') }}</el-button>
        <el-button :loading="overviewLoading" @click="refreshAll">{{ t('mq.overview.refresh') }}</el-button>
      </el-form-item>
      <el-form-item>
        <el-button
          v-hasPermi="['monitor:mq:replay']"
          type="warning"
          :disabled="!selectedIds.length || loading || replaying"
          :loading="replaying"
          @click="handleReplay"
        >
          {{ t('mq.replay.button', { n: selectedIds.length }) }}
        </el-button>
      </el-form-item>
    </el-form>

    <el-alert class="mb8" :title="t('mq.replay.hint')" type="info" :closable="false" show-icon />

    <el-table
      ref="tableRef"
      v-loading="loading"
      :data="rows"
      row-key="id"
      empty-text=" "
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="50" :selectable="isReplayable" />
      <el-table-column prop="id" :label="t('mq.table.id')" width="90" />
      <el-table-column :label="t('mq.table.eventId')" min-width="220">
        <template #default="{ row }">
          <span class="mono-ellipsis" :title="row.eventId">{{ row.eventId }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('mq.table.tenantId')" width="100" align="center">
        <template #default="{ row }">
          <span :title="row.tenantId === 0 ? t('mq.table.platformTenant') : ''">{{ row.tenantId }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="eventType" :label="t('mq.table.eventType')" min-width="180" />
      <el-table-column :label="t('mq.table.status')" width="110" align="center">
        <template #default="{ row }">
          <el-tag :type="statusTagType(row.status)" size="small" disable-transitions>
            {{ statusLabel(row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="attempts" :label="t('mq.table.attempts')" width="100" align="center" />
      <el-table-column :label="t('mq.table.nextRetryAt')" width="200">
        <template #default="{ row }">
          <span>{{ row.nextRetryAt ? parseTime(row.nextRetryAt) : '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('mq.table.lastError')" min-width="220">
        <template #default="{ row }">
          <el-tooltip v-if="row.lastError" :content="row.lastError" placement="top">
            <span class="mono-ellipsis">{{ row.lastError }}</span>
          </el-tooltip>
          <span v-else>{{ t('mq.table.noError') }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('mq.table.createdAt')" width="200">
        <template #default="{ row }">
          <span>{{ parseTime(row.createdAt) }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('mq.table.publishedAt')" width="200">
        <template #default="{ row }">
          <span>{{ row.publishedAt ? parseTime(row.publishedAt) : '—' }}</span>
        </template>
      </el-table-column>
      <template #empty>
        <div v-if="loadError" class="list-error" role="alert">
          {{ t('common.loadFailed') }}
          <el-button type="primary" link @click="getList">{{ t('common.retry') }}</el-button>
        </div>
        <el-empty v-else :image-size="60" :description="t('mq.table.empty')" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      :total="total"
      @pagination="handlePageChange"
    />

    <el-dialog v-model="resultVisible" :title="t('mq.replay.resultTitle')" width="640px">
      <el-alert
        :title="
          t('mq.replay.summary', { requested: result.requested, replayed: result.replayed, skipped: result.skipped })
        "
        :type="result.skipped ? 'warning' : 'success'"
        :closable="false"
        show-icon
      />
      <ul class="mt-3 space-y-2">
        <li v-for="item in result.items" :key="item.id" class="flex items-center gap-2 text-sm">
          <span class="font-mono">#{{ item.id }}</span>
          <el-tag :type="item.outcome === 'replayed' ? 'success' : 'info'" size="small" disable-transitions>
            {{ item.outcome === 'replayed' ? t('mq.replay.replayed') : t('mq.replay.skipped') }}
          </el-tag>
          <span v-if="item.reason" class="text-[var(--el-text-color-secondary)]">{{ item.reason }}</span>
        </li>
      </ul>
      <template #footer>
        <el-button type="primary" @click="resultVisible = false">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessageBox } from 'element-plus'
import {
  getMqOverview,
  listMqOutbox,
  replayMqOutbox,
  type MqOutboxRow,
  type MqOverview,
  type MqReplayReport
} from '@/api/monitor/mq'
import { parseTime } from '@/utils/stepby'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'

const { t } = useI18n()

const loading = ref(false)
const loadError = ref(false)
const rows = ref<MqOutboxRow[]>([])
const total = ref(0)
const selectedIds = ref<number[]>([])
const tableRef = useTemplateRef('tableRef')
const listGuard = createLatestGuard()

const overviewLoading = ref(false)
const overviewLoadError = ref(false)
const overviewGuard = createLatestGuard()
const overview = reactive<MqOverview>({
  enabled: false,
  provider: 'off',
  pending: 0,
  dead: 0,
  published: 0,
  oldestPendingAgeSeconds: 0
})

const replaying = ref(false)
const resultVisible = ref(false)
const result = reactive<MqReplayReport>({ requested: 0, replayed: 0, skipped: 0, items: [] })

const queryParams = reactive<{
  status: string
  eventType: string
  tenantId: number | undefined
  pageNum: number
  pageSize: number
}>({ status: '', eventType: '', tenantId: undefined, pageNum: 1, pageSize: 20 })

function isReplayable(row: MqOutboxRow): boolean {
  return row.status === 'dead'
}

function statusTagType(status: string): 'warning' | 'success' | 'danger' | 'info' {
  if (status === 'pending') return 'warning'
  if (status === 'published') return 'success'
  if (status === 'dead') return 'danger'
  return 'info'
}

function statusLabel(status: string): string {
  const key = `mq.status.${status}`
  return t(key) === key ? status : t(key)
}

function handleSelectionChange(selection: MqOutboxRow[]) {
  selectedIds.value = selection.map((r) => r.id)
}

async function loadOverview() {
  if (overviewLoading.value) return
  const ticket = overviewGuard.begin()
  overviewLoading.value = true
  overviewLoadError.value = false
  try {
    const res = await getMqOverview()
    if (!overviewGuard.isCurrent(ticket)) return
    const data = res.data
    if (data) {
      overview.enabled = data.enabled
      overview.provider = data.provider
      overview.pending = data.pending
      overview.dead = data.dead
      overview.published = data.published
      overview.oldestPendingAgeSeconds = data.oldestPendingAgeSeconds
    }
  } catch (e) {
    if (!overviewGuard.isCurrent(ticket)) return
    if (import.meta.env.DEV) console.warn('[mq] 概览加载失败', e)
    overviewLoadError.value = true
  } finally {
    if (overviewGuard.isCurrent(ticket)) overviewLoading.value = false
  }
}

async function getList() {
  if (loading.value) return
  const ticket = listGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const res = await listMqOutbox({
      status: queryParams.status || undefined,
      eventType: queryParams.eventType.trim() || undefined,
      tenantId: queryParams.tenantId === undefined ? undefined : queryParams.tenantId,
      pageNum: queryParams.pageNum,
      pageSize: queryParams.pageSize
    })
    if (!listGuard.isCurrent(ticket)) return
    rows.value = res.rows || []
    total.value = res.total || 0
    const nextPage = pageAfterEmptyResult(queryParams.pageNum, rows.value.length, total.value, queryParams.pageSize)
    if (nextPage !== queryParams.pageNum) {
      if (!listGuard.isCurrent(ticket)) return
      queryParams.pageNum = nextPage
      // 递归前先释放 loading 闸：getList 顶部的同步早退闸要求（b606）否则会自锁
      loading.value = false
      await getList()
      return
    }
  } catch (e) {
    if (!listGuard.isCurrent(ticket)) return
    if (import.meta.env.DEV) console.warn('[mq] 列表加载失败', e)
    rows.value = []
    total.value = 0
    loadError.value = true
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

function refreshAll() {
  loadOverview()
  getList()
}

function handleQuery() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
  queryParams.pageNum = 1
  getList()
}

function handlePageChange() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
  getList()
}

function resetQuery() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
  queryParams.status = ''
  queryParams.eventType = ''
  queryParams.tenantId = undefined
  queryParams.pageNum = 1
  getList()
}

async function handleReplay() {
  if (!selectedIds.value.length || replaying.value) return
  const ids = [...selectedIds.value]
  replaying.value = true
  try {
    await ElMessageBox.confirm(t('mq.replay.confirm', { n: ids.length }), t('mq.replay.confirmTitle'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel')
    })
    const res = await replayMqOutbox(ids)
    const report = res.data || { requested: 0, replayed: 0, skipped: 0, items: [] }
    result.requested = report.requested
    result.replayed = report.replayed
    result.skipped = report.skipped
    result.items = report.items || []
    resultVisible.value = true
    tableRef.value?.clearSelection()
    selectedIds.value = []
    refreshAll()
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[mq] 重放失败或已取消', e)
  } finally {
    replaying.value = false
  }
}

onMounted(() => {
  refreshAll()
})
</script>
