<template>
  <div class="app-container">
    <!-- 顶部统计卡片：慢请求 + 错误 + Redis -->
    <el-alert
      v-if="statsErrorBar"
      class="observability-error-bar mb-2"
      type="error"
      :closable="false"
      show-icon
      :title="t('common.loadFailed')"
    >
      <el-button link type="primary" @click="loadStats()">{{ t('common.retry') }}</el-button>
    </el-alert>
    <el-row :gutter="10" class="mb8" v-loading="statsLoading" :element-loading-text="t('observability.loading')">
      <el-col :xs="12" :sm="8" :md="4" v-for="card in statCards" :key="card.label" class="stat-col">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-label">{{ card.label }}</div>
          <div class="stat-value" :class="card.tone">{{ card.value }}</div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 共享态存储档位提示：local 档无 Redis，上方 Redis 专属指标显示「—」（服务端下发 storeKind 判定） -->
    <el-alert
      v-if="redis && !isRedisStore"
      :title="t('observability.storeKind.localHint')"
      type="info"
      :closable="false"
      show-icon
      class="mb8"
    />

    <el-tabs v-model="activeTab" class="observability-tabs">
      <!-- ===== 慢请求 / 慢 SQL ===== -->
      <el-tab-pane :label="t('observability.tab.slow')" name="slow">
        <el-row :gutter="10" class="mb8">
          <el-col :span="24">
            <el-button type="primary" plain icon="Refresh" @click="handleRefresh">
              {{ t('observability.refresh') }}
            </el-button>
            <el-button
              type="danger"
              plain
              icon="Delete"
              v-hasPermi="['monitor:slowSql:remove']"
              :loading="slowClearing"
              @click="handleClearSlow"
            >
              {{ t('observability.slow.clear') }}
            </el-button>
          </el-col>
        </el-row>

        <el-alert
          v-if="slowListErrorBar"
          class="observability-error-bar mb-2"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getSlowList()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-table v-loading="slowLoading" :data="slowList" class="mb8">
          <el-table-column :label="t('observability.slow.column.method')" align="center" prop="method" width="100">
            <template #default="scope">
              <el-tag :type="methodTagType(scope.row.method)" size="small">{{ scope.row.method }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('observability.slow.column.path')"
            align="center"
            prop="path"
            show-overflow-tooltip
          />
          <el-table-column :label="t('observability.slow.column.status')" align="center" prop="status" width="90" />
          <el-table-column :label="t('observability.slow.column.duration')" align="center" width="110">
            <template #default="scope">
              <span :class="{ 'text-danger': scope.row.durationMs >= 1000 }">
                {{ scope.row.durationMs }}{{ t('observability.slow.ms') }}
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('observability.slow.column.at')" align="center" prop="at" width="210" />
          <template #empty>
            <list-empty :load-error="slowListError" @retry="getSlowList" />
          </template>
        </el-table>

        <pagination
          v-show="slowTotal > 0"
          :total="slowTotal"
          v-model:page="slowQuery.pageNum"
          v-model:limit="slowQuery.pageSize"
          @pagination="getSlowList"
        />

        <!-- Top 慢接口 -->
        <el-card shadow="never" class="mt8">
          <template #header>
            {{ t('observability.slow.topTitle') }}
          </template>
          <el-alert
            v-if="slowStatsErrorBar"
            class="observability-error-bar mb-2"
            type="error"
            :closable="false"
            show-icon
            :title="t('common.loadFailed')"
          >
            <el-button link type="primary" @click="getSlowStats()">{{ t('common.retry') }}</el-button>
          </el-alert>
          <el-table v-loading="slowStatsLoading" :data="slowStats?.topPaths ?? []">
            <el-table-column
              :label="t('observability.slow.column.path')"
              align="center"
              prop="path"
              show-overflow-tooltip
            />
            <el-table-column :label="t('observability.slow.column.count')" align="center" prop="count" width="110" />
            <el-table-column :label="t('observability.slow.column.avg')" align="center" width="130">
              <template #default="scope">{{ scope.row.avgMs.toFixed(1) }}{{ t('observability.slow.ms') }}</template>
            </el-table-column>
            <el-table-column :label="t('observability.slow.column.max')" align="center" width="130">
              <template #default="scope">{{ scope.row.maxMs }}{{ t('observability.slow.ms') }}</template>
            </el-table-column>
            <template #empty>
              <list-empty :load-error="slowStatsError" @retry="getSlowStats" />
            </template>
          </el-table>
        </el-card>
      </el-tab-pane>

      <!-- ===== 错误聚合 ===== -->
      <el-tab-pane :label="t('observability.tab.error')" name="error">
        <el-form :model="errorQuery" :inline="true" class="mb8" @submit.prevent>
          <el-form-item :label="t('observability.error.searchModule')">
            <el-input
              v-model="errorQuery.module"
              :placeholder="t('observability.error.phModule')"
              clearable
              class="w-[220px]"
              @keyup.enter="handleErrorQuery"
              :aria-label="t('observability.error.phModule')"
            />
          </el-form-item>
          <el-form-item :label="t('observability.error.level')">
            <el-select
              :aria-label="t('observability.error.level')"
              v-model="errorQuery.level"
              :placeholder="t('observability.error.phLevel')"
              clearable
              class="w-[160px]"
            >
              <el-option label="ERROR" value="ERROR" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" icon="Search" @click="handleErrorQuery">
              {{ t('observability.search') }}
            </el-button>
            <el-button icon="Refresh" @click="handleErrorReset">{{ t('observability.reset') }}</el-button>
          </el-form-item>
          <el-form-item class="ml-auto">
            <el-button
              type="danger"
              plain
              icon="Delete"
              v-hasPermi="['monitor:slowSql:remove']"
              :loading="errorClearing"
              @click="handleClearError"
            >
              {{ t('observability.error.clear') }}
            </el-button>
          </el-form-item>
        </el-form>

        <el-alert
          v-if="errorListErrorBar"
          class="observability-error-bar mb-2"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getErrorList()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-table v-loading="errorLoading" :data="errorList" class="mb8">
          <el-table-column :label="t('observability.error.column.at')" align="center" prop="at" width="210" />
          <el-table-column :label="t('observability.error.column.level')" align="center" prop="level" width="100">
            <template #default="scope">
              <el-tag type="danger" size="small">{{ scope.row.level }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('observability.error.column.module')"
            align="center"
            prop="module"
            width="220"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('observability.error.column.requestId')"
            align="center"
            prop="requestId"
            width="200"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('observability.error.column.path')"
            align="center"
            prop="path"
            width="200"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('observability.error.column.message')"
            align="center"
            prop="message"
            show-overflow-tooltip
          />
          <template #empty>
            <list-empty :load-error="errorListError" @retry="getErrorList" />
          </template>
        </el-table>

        <pagination
          v-show="errorTotal > 0"
          :total="errorTotal"
          v-model:page="errorQuery.pageNum"
          v-model:limit="errorQuery.pageSize"
          @pagination="getErrorList"
        />

        <!-- 聚合汇总 -->
        <el-alert
          v-if="errorStatsErrorBar"
          class="observability-error-bar mb-2"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getErrorStats()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-row :gutter="10" class="mt8" v-loading="errorStatsLoading">
          <el-col :xs="24" :md="12">
            <el-card shadow="never" class="summary-card">
              <template #header>{{ t('observability.error.byModuleTitle') }}</template>
              <div v-for="bucket in errorStats?.byModule ?? []" :key="bucket.name" class="progress-row">
                <span class="progress-name" :title="bucket.name">{{ bucket.name }}</span>
                <el-progress :percentage="bucketPercent(bucket.count)" :stroke-width="10" class="progress-bar">
                  <span class="progress-count">{{ bucket.count }}</span>
                </el-progress>
              </div>
              <list-empty v-if="!errorStats?.byModule?.length" :load-error="errorStatsError" @retry="getErrorStats" />
            </el-card>
          </el-col>
          <el-col :xs="24" :md="12">
            <el-card shadow="never" class="summary-card">
              <template #header>{{ t('observability.error.byLevelTitle') }}</template>
              <div v-for="bucket in errorStats?.byLevel ?? []" :key="bucket.name" class="progress-row">
                <span class="progress-name">{{ bucket.name }}</span>
                <el-progress :percentage="bucketPercent(bucket.count)" :stroke-width="10" class="progress-bar">
                  <span class="progress-count">{{ bucket.count }}</span>
                </el-progress>
              </div>
              <list-empty v-if="!errorStats?.byLevel?.length" :load-error="errorStatsError" @retry="getErrorStats" />
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>

      <!-- ===== 链路追踪 ===== -->
      <el-tab-pane :label="t('observability.tab.trace')" name="trace">
        <el-form :model="traceQuery" :inline="true" class="mb8" @submit.prevent>
          <el-form-item :label="t('observability.trace.method')">
            <el-select
              v-model="traceQuery.method"
              clearable
              :aria-label="t('observability.trace.method')"
              :placeholder="t('observability.trace.phMethod')"
              style="width: 130px"
            >
              <el-option v-for="m in TRACE_METHODS" :key="m" :label="m" :value="m" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('observability.trace.column.path')">
            <el-input
              v-model="traceQuery.path"
              clearable
              :aria-label="t('observability.trace.column.path')"
              :placeholder="t('observability.trace.phPath')"
              style="width: 200px"
              @keyup.enter="handleTraceQuery"
            />
          </el-form-item>
          <el-form-item :label="t('observability.trace.column.requestId')">
            <el-input
              v-model="traceQuery.requestId"
              clearable
              :aria-label="t('observability.trace.column.requestId')"
              :placeholder="t('observability.trace.phRequestId')"
              style="width: 220px"
              @keyup.enter="handleTraceQuery"
            />
          </el-form-item>
          <el-form-item :label="t('observability.trace.minDuration')">
            <el-select
              v-model="traceQuery.minDurationMs"
              clearable
              :aria-label="t('observability.trace.minDuration')"
              :placeholder="t('observability.trace.phMinDuration')"
              style="width: 140px"
            >
              <el-option
                v-for="ms in TRACE_MIN_DURATIONS"
                :key="ms"
                :label="`${ms}${t('observability.slow.ms')}`"
                :value="ms"
              />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" plain icon="Search" @click="handleTraceQuery">
              {{ t('observability.search') }}
            </el-button>
            <el-button icon="Refresh" @click="handleTraceReset">{{ t('observability.reset') }}</el-button>
          </el-form-item>
        </el-form>

        <el-row :gutter="10" class="mb8">
          <el-col :span="24">
            <el-button plain icon="Refresh" :loading="traceLoading" @click="getTraceList()">
              {{ t('observability.refresh') }}
            </el-button>
            <el-button
              type="danger"
              plain
              icon="Delete"
              v-hasPermi="['monitor:slowSql:remove']"
              :loading="traceClearing"
              @click="handleClearTrace"
            >
              {{ t('observability.trace.clear') }}
            </el-button>
          </el-col>
        </el-row>

        <el-alert
          v-if="traceListErrorBar"
          class="observability-error-bar mb-2"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getTraceList()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-table v-loading="traceLoading" :data="traceList" class="mb8">
          <el-table-column :label="t('observability.trace.column.traceId')" min-width="180" show-overflow-tooltip>
            <template #default="scope">
              <span class="trace-id-text">{{ scope.row.traceId }}</span>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('observability.trace.column.requestId')"
            prop="requestId"
            min-width="180"
            show-overflow-tooltip
          />
          <el-table-column :label="t('observability.trace.column.method')" align="center" width="90">
            <template #default="scope">
              <el-tag :type="methodTagType(scope.row.method)" size="small">{{ scope.row.method }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('observability.trace.column.path')"
            prop="path"
            min-width="200"
            show-overflow-tooltip
          />
          <el-table-column :label="t('observability.trace.column.status')" align="center" width="80">
            <template #default="scope">
              <span :class="{ 'text-danger': scope.row.status >= 500 }">{{ scope.row.status }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('observability.trace.column.duration')" align="center" width="100">
            <template #default="scope">{{ scope.row.durationMs }}{{ t('observability.slow.ms') }}</template>
          </el-table-column>
          <el-table-column :label="t('observability.trace.column.startedAt')" align="center" width="210">
            <template #default="scope">{{ parseTime(scope.row.startedAt) || '-' }}</template>
          </el-table-column>
          <el-table-column :label="t('observability.trace.column.action')" align="center" width="100">
            <template #default="scope">
              <el-button link type="primary" @click="handleViewTrace(scope.row as TraceRecord)">
                {{ t('observability.trace.detail') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <list-empty :load-error="traceListError" @retry="getTraceList" />
          </template>
        </el-table>

        <pagination
          v-show="traceTotal > 0"
          :total="traceTotal"
          v-model:page="traceQuery.pageNum"
          v-model:limit="traceQuery.pageSize"
          @pagination="getTraceList"
        />

        <el-dialog
          v-model="traceDetailVisible"
          :title="t('observability.trace.detailTitle')"
          width="860px"
          append-to-body
        >
          <el-alert
            v-if="traceDetailError"
            class="observability-error-bar mb-2"
            type="error"
            :closable="false"
            show-icon
            :title="t('common.loadFailed')"
          >
            <el-button link type="primary" @click="retryTraceDetail">{{ t('common.retry') }}</el-button>
          </el-alert>
          <div v-loading="traceDetailLoading">
            <div v-if="traceDetail" class="trace-meta">
              <div>
                <span>{{ t('observability.trace.column.traceId') }}：</span>
                {{ traceDetail.traceId }}
              </div>
              <div>
                <span>{{ t('observability.trace.column.requestId') }}：</span>
                {{ traceDetail.requestId }}
              </div>
              <div>
                <span>{{ t('observability.trace.column.path') }}：</span>
                {{ traceDetail.method }} {{ traceDetail.path }}
              </div>
              <div>
                <span>{{ t('observability.trace.column.status') }}：</span>
                {{ traceDetail.status }} · {{ traceDetail.durationMs }}{{ t('observability.slow.ms') }} ·
                {{ parseTime(traceDetail.startedAt) || '-' }}
              </div>
            </div>
            <el-table v-if="traceDetail" :data="traceDetail.spans">
              <el-table-column :label="t('observability.trace.span.name')" min-width="130">
                <template #default="scope">
                  <span class="trace-span-name">{{ scope.row.name }}</span>
                  <el-tag size="small" type="info" class="ml8">{{ scope.row.kind }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('observability.trace.span.waterfall')" min-width="300">
                <template #default="scope">
                  <div class="trace-span-track">
                    <div
                      class="trace-span-bar"
                      :style="{
                        marginLeft: spanLeft(scope.row as TraceSpanRecord) + '%',
                        width: spanWidth(scope.row as TraceSpanRecord) + '%'
                      }"
                    />
                  </div>
                </template>
              </el-table-column>
              <el-table-column :label="t('observability.trace.span.timing')" align="right" width="170">
                <template #default="scope">
                  +{{ scope.row.startOffsetMs }}{{ t('observability.slow.ms') }} / {{ scope.row.durationMs
                  }}{{ t('observability.slow.ms') }}
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-dialog>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts" name="Observability">
import { formatFileSize } from '@/utils'
import { parseTime } from '@/utils/stepby'
import { computed, onMounted, reactive, ref } from 'vue'
import modal from '@/plugins/modal'
import { createLatestGuard } from '@/composables/latestRequest'
import type { TabPaneName } from 'element-plus'
import {
  listSlowSql,
  slowSqlStats,
  clearSlowSql,
  listErrorLog,
  errorLogStats,
  clearErrorLog,
  listTraces,
  getTraceDetail,
  clearTraces,
  redisStats,
  type ErrorEntry,
  type ErrorLogQueryParams,
  type ErrorStats,
  type TraceQueryParams,
  type TraceRecord,
  type TraceSpanRecord,
  type RedisStats,
  type SlowQueryParams,
  type SlowRequestRecord,
  type SlowStats
} from '@/api/monitor/observability'

const { t } = useI18n()

// ====== Tab 切换 ======
// 类型取 EP 的 TabPaneName（el-tabs 自持内部状态，守卫写回不回弹；值域由静态 name 封闭）
const activeTab = ref<TabPaneName>('slow')

// ====== 慢请求 ======
const slowList = ref<SlowRequestRecord[]>([])
const slowTotal = ref(0)
const slowLoading = ref(false)
const slowClearing = ref(false)
const slowListError = ref(false)
const slowStats = ref<SlowStats | null>(null)
const slowStatsLoading = ref(false)
const slowStatsError = ref(false)
const slowQuery = reactive<SlowQueryParams>({ pageNum: 1, pageSize: 10 })

/**
 * 五条取数链各一枚守卫（b144，与 CacheKeys/CacheStats 同族）。
 *
 * 两条列表链有**查询身份**（`slowQuery` / `errorQuery` 的分页与筛选）：连点翻页或改筛选后
 * 重查，先发的响应后到会把上一页的行集与总数画在当前筛选下——表格内容与筛选条件对不上，
 * 而"清空慢 SQL/错误日志"这类不可逆动作按的正是屏上看到的这批行。
 * 三条统计链（慢 SQL 统计 / 错误统计 / Redis）没有查询身份，但仍各拿一枚：`finally` 里
 * 关 loading 的必须是"这一次"的结局，否则旧响应会替新的一次加载撤掉骨架（重试按钮闪一下
 * 又回到旧数据，用户看不出屏幕不是新的）。
 */
const slowListGuard = createLatestGuard()
const slowStatsGuard = createLatestGuard()
const errorListGuard = createLatestGuard()
const errorStatsGuard = createLatestGuard()
const traceListGuard = createLatestGuard()
const traceDetailGuard = createLatestGuard()
const redisGuard = createLatestGuard()

function getSlowList(): Promise<boolean> {
  const ticket = slowListGuard.begin()
  slowLoading.value = true
  return listSlowSql({ ...slowQuery })
    .then((response) => {
      if (!slowListGuard.isCurrent(ticket)) return false
      slowList.value = response.rows
      slowTotal.value = response.total
      slowListError.value = false
      return true
    })
    .catch(() => {
      // 保留旧数据；空列表由 ListEmpty 显示「加载失败 + 重试」，非空由顶部错误条说明
      if (!slowListGuard.isCurrent(ticket)) return false
      slowListError.value = true
      return false
    })
    .finally(() => {
      if (slowListGuard.isCurrent(ticket)) slowLoading.value = false
    })
}

function getSlowStats(): Promise<boolean> {
  const ticket = slowStatsGuard.begin()
  slowStatsLoading.value = true
  return slowSqlStats()
    .then((response) => {
      if (!slowStatsGuard.isCurrent(ticket)) return false
      slowStats.value = response.data ?? null
      slowStatsError.value = false
      return true
    })
    .catch(() => {
      if (!slowStatsGuard.isCurrent(ticket)) return false
      slowStatsError.value = true
      return false
    })
    .finally(() => {
      if (slowStatsGuard.isCurrent(ticket)) slowStatsLoading.value = false
    })
}

function methodTagType(method: string): 'success' | 'primary' | 'warning' | 'danger' | 'info' {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'success'
    case 'POST':
      return 'primary'
    case 'PUT':
    case 'PATCH':
      return 'warning'
    case 'DELETE':
      return 'danger'
    default:
      return 'info'
  }
}

async function handleClearSlow(): Promise<void> {
  // 占闸必须是函数体第一件事（b152）：原先排在 `await modal.confirm` 之后，
  // 两次点击会各自弹一个确认框、各自清空一次（慢 SQL 表被清两遍，第二次是空表上的无害写，
  // 但操作日志里会留下两条"清空"事实，审计面失真）。
  if (slowClearing.value) return
  slowClearing.value = true
  try {
    await modal.confirm(t('observability.slow.confirmClear'))
  } catch {
    slowClearing.value = false
    return // 用户取消
  }
  try {
    await clearSlowSql()
    // 清空成功必须等取数也有结局：刷新失败时页面留旧数据 + 错误条，不得再弹“清空成功”
    const results = await Promise.all([getSlowList(), getSlowStats()])
    if (results.every(Boolean)) {
      modal.msgSuccess(t('observability.clearSuccess'))
    }
  } catch {
    // 清空失败：错误提示由请求拦截器统一负责；这里不弹“清空成功”
  } finally {
    slowClearing.value = false
  }
}

// ====== 错误聚合 ======
const errorList = ref<ErrorEntry[]>([])
const errorTotal = ref(0)
const errorLoading = ref(false)
const errorClearing = ref(false)
const errorListError = ref(false)
const errorStats = ref<ErrorStats | null>(null)
const errorStatsLoading = ref(false)
const errorStatsError = ref(false)
const errorQuery = reactive<ErrorLogQueryParams>({ module: undefined, level: undefined, pageNum: 1, pageSize: 10 })

function getErrorList(): Promise<boolean> {
  const ticket = errorListGuard.begin()
  errorLoading.value = true
  return listErrorLog({ ...errorQuery })
    .then((response) => {
      if (!errorListGuard.isCurrent(ticket)) return false
      errorList.value = response.rows
      errorTotal.value = response.total
      errorListError.value = false
      return true
    })
    .catch(() => {
      if (!errorListGuard.isCurrent(ticket)) return false
      errorListError.value = true
      return false
    })
    .finally(() => {
      if (errorListGuard.isCurrent(ticket)) errorLoading.value = false
    })
}

function getErrorStats(): Promise<boolean> {
  const ticket = errorStatsGuard.begin()
  errorStatsLoading.value = true
  return errorLogStats()
    .then((response) => {
      if (!errorStatsGuard.isCurrent(ticket)) return false
      errorStats.value = response.data ?? null
      errorStatsError.value = false
      return true
    })
    .catch(() => {
      if (!errorStatsGuard.isCurrent(ticket)) return false
      errorStatsError.value = true
      return false
    })
    .finally(() => {
      if (errorStatsGuard.isCurrent(ticket)) errorStatsLoading.value = false
    })
}

function handleErrorQuery(): void {
  errorQuery.pageNum = 1
  getErrorList()
}

function handleErrorReset(): void {
  errorQuery.module = undefined
  errorQuery.level = undefined
  errorQuery.pageNum = 1
  getErrorList()
}

async function handleClearError(): Promise<void> {
  // 同 handleClearSlow：同步早退占闸先于确认框，确认框期间第二次点击在这里就被挡住
  if (errorClearing.value) return
  errorClearing.value = true
  try {
    await modal.confirm(t('observability.error.confirmClear'))
  } catch {
    errorClearing.value = false
    return // 用户取消
  }
  try {
    await clearErrorLog()
    const results = await Promise.all([getErrorList(), getErrorStats()])
    if (results.every(Boolean)) {
      modal.msgSuccess(t('observability.clearSuccess'))
    }
  } catch {
    // 清空失败：错误提示由请求拦截器统一负责；这里不弹“清空成功”
  } finally {
    errorClearing.value = false
  }
}

/** 聚合桶百分比（相对该列表最大值），最小值给 2 以便空桶可见 */
function bucketPercent(count: number): number {
  const buckets = [...(errorStats.value?.byModule ?? []), ...(errorStats.value?.byLevel ?? [])]
  const max = Math.max(...buckets.map((b) => b.count), 0)
  if (max <= 0) return 0
  return Math.max(Math.round((count / max) * 100), 2)
}

// ====== 链路追踪 ======
const TRACE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
const TRACE_MIN_DURATIONS = [100, 300, 1000, 3000] as const
const traceList = ref<TraceRecord[]>([])
const traceTotal = ref(0)
const traceLoading = ref(false)
const traceClearing = ref(false)
const traceListError = ref(false)
const traceQuery = reactive<TraceQueryParams>({
  pageNum: 1,
  pageSize: 10,
  method: undefined,
  path: undefined,
  requestId: undefined,
  minDurationMs: undefined
})
const traceDetailVisible = ref(false)
const traceDetailLoading = ref(false)
const traceDetailError = ref(false)
const traceDetail = ref<TraceRecord | null>(null)
let activeTraceId = ''

function getTraceList(): Promise<boolean> {
  if (traceLoading.value) return Promise.resolve(false)
  const ticket = traceListGuard.begin()
  traceLoading.value = true
  // 空字符串不传给后端（避免被当成非空过滤条件）
  const params: TraceQueryParams = {
    pageNum: traceQuery.pageNum,
    pageSize: traceQuery.pageSize,
    method: traceQuery.method?.trim().toUpperCase() || undefined,
    path: traceQuery.path?.trim() || undefined,
    requestId: traceQuery.requestId?.trim() || undefined,
    minDurationMs: traceQuery.minDurationMs
  }
  return listTraces(params)
    .then((response) => {
      if (!traceListGuard.isCurrent(ticket)) return false
      traceList.value = response.rows
      traceTotal.value = response.total
      traceListError.value = false
      return true
    })
    .catch(() => {
      if (!traceListGuard.isCurrent(ticket)) return false
      traceListError.value = true
      return false
    })
    .finally(() => {
      if (traceListGuard.isCurrent(ticket)) traceLoading.value = false
    })
}

function handleTraceQuery(): void {
  traceQuery.pageNum = 1
  getTraceList()
}

function handleTraceReset(): void {
  traceQuery.method = undefined
  traceQuery.path = undefined
  traceQuery.requestId = undefined
  traceQuery.minDurationMs = undefined
  traceQuery.pageNum = 1
  getTraceList()
}

function loadTraceDetail(traceId: string): Promise<boolean> {
  const ticket = traceDetailGuard.begin()
  traceDetailLoading.value = true
  return getTraceDetail(traceId)
    .then((response) => {
      if (!traceDetailGuard.isCurrent(ticket)) return false
      if (response.data) traceDetail.value = response.data
      traceDetailError.value = false
      return true
    })
    .catch(() => {
      if (!traceDetailGuard.isCurrent(ticket)) return false
      traceDetailError.value = true
      return false
    })
    .finally(() => {
      if (traceDetailGuard.isCurrent(ticket)) traceDetailLoading.value = false
    })
}

function handleViewTrace(row: TraceRecord): void {
  activeTraceId = row.traceId
  traceDetail.value = row
  traceDetailError.value = false
  traceDetailVisible.value = true
  loadTraceDetail(row.traceId)
}

function retryTraceDetail(): void {
  if (activeTraceId) loadTraceDetail(activeTraceId)
}

async function handleClearTrace(): Promise<void> {
  if (traceClearing.value) return
  traceClearing.value = true
  try {
    await modal.confirm(t('observability.trace.confirmClear'))
  } catch {
    traceClearing.value = false
    return
  }
  try {
    await clearTraces()
    const ok = await getTraceList()
    if (ok) modal.msgSuccess(t('observability.clearSuccess'))
  } catch {
    // 错误提示由请求拦截器统一负责
  } finally {
    traceClearing.value = false
  }
}

/** span 在总时长中的起始百分比（防负值/超界） */
function spanLeft(span: TraceSpanRecord): number {
  const total = traceDetail.value?.durationMs ?? 0
  if (total <= 0) return 0
  return Math.min(100, Math.max(0, (span.startOffsetMs / total) * 100))
}

/** span 宽度百分比（至少 1%，且不超出右边界） */
function spanWidth(span: TraceSpanRecord): number {
  const total = traceDetail.value?.durationMs ?? 0
  if (total <= 0) return 100
  const left = spanLeft(span)
  if (left >= 100) return 0
  return Math.min(100 - left, Math.max(1, (span.durationMs / total) * 100))
}

// ====== Redis 指标 ======
const redis = ref<RedisStats | null>(null)
const redisLoading = ref(false)
const redisError = ref(false)

function getRedisStats(): Promise<boolean> {
  const ticket = redisGuard.begin()
  redisLoading.value = true
  return redisStats()
    .then((response) => {
      if (!redisGuard.isCurrent(ticket)) return false
      redis.value = response.data ?? null
      redisError.value = false
      return true
    })
    .catch(() => {
      if (!redisGuard.isCurrent(ticket)) return false
      redisError.value = true
      return false
    })
    .finally(() => {
      if (redisGuard.isCurrent(ticket)) redisLoading.value = false
    })
}

/** 解析 Redis INFO 数值字段：空串/非数字/负数视为「取不到」（不得伪装成 0，b510） */
function parseMetricNumber(raw: string | undefined): number | null {
  const text = (raw ?? '').trim()
  if (text === '') return null
  const n = Number(text)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** 格式化运行秒数为可读时长 */
function formatUptime(seconds: string | undefined): string {
  const s = parseMetricNumber(seconds)
  if (s === null) return '—'
  if (s === 0) return '0s'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return `${Math.floor(s)}s`
}

/** 键命中率（%）；任一计数缺失显示「—」而不是误导性的 0% */
const hitRate = computed(() => {
  const hits = parseMetricNumber(redis.value?.keyspaceHits)
  const misses = parseMetricNumber(redis.value?.keyspaceMisses)
  if (hits === null || misses === null) return '—'
  const total = hits + misses
  if (total <= 0) return '0%'
  return `${((hits / total) * 100).toFixed(1)}%`
})

/** 已连接客户端数：缺失显示「—」，合法 0 仍显示 0 */
function formatConnectedClients(raw: string | undefined): string {
  const n = parseMetricNumber(raw)
  return n === null ? '—' : String(n)
}

/** 共享态存储档位是否为 redis（服务端单点判定下发 storeKind；local 档无 Redis 指标） */
const isRedisStore = computed(() => redis.value?.storeKind === 'redis')

const statCards = computed(() => [
  { label: t('observability.stat.slowCount'), value: String(slowStats.value?.count ?? 0), tone: '' },
  {
    label: t('observability.stat.avgMs'),
    value: `${(slowStats.value?.avgMs ?? 0).toFixed(1)}${t('observability.slow.ms')}`,
    tone: ''
  },
  {
    label: t('observability.stat.maxMs'),
    value: `${slowStats.value?.maxMs ?? 0}${t('observability.slow.ms')}`,
    tone: ''
  },
  { label: t('observability.stat.over1s'), value: String(slowStats.value?.over1s ?? 0), tone: 'danger' },
  {
    label: t('observability.stat.thresholdMs'),
    value: `${slowStats.value?.thresholdMs ?? 0}${t('observability.slow.ms')}`,
    tone: ''
  },
  { label: t('observability.stat.errorTotal'), value: String(errorStats.value?.total ?? 0), tone: 'danger' },
  // Redis 专属指标：local 档（无 Redis）显示「—」而非误导性的 0s/0 B/0
  {
    label: t('observability.stat.uptime'),
    value: isRedisStore.value ? formatUptime(redis.value?.uptimeSeconds) : '—',
    tone: ''
  },
  {
    label: t('observability.stat.usedMemory'),
    value: isRedisStore.value ? formatFileSize(redis.value?.usedMemoryBytes) : '—',
    tone: ''
  },
  {
    label: t('observability.stat.connectedClients'),
    value: isRedisStore.value ? formatConnectedClients(redis.value?.connectedClients) : '—',
    tone: ''
  },
  { label: t('observability.stat.hitRate'), value: isRedisStore.value ? hitRate.value : '—', tone: '' }
])

// ====== 失败态（保留旧数据 + 持续可见的错误条；空列表走 ListEmpty 的重试） ======
const statsErrorBar = computed(() => slowStatsError.value || errorStatsError.value || redisError.value)
const statsLoading = computed(() => slowStatsLoading.value || errorStatsLoading.value || redisLoading.value)
const slowStatsErrorBar = computed(() => slowStatsError.value && (slowStats.value?.topPaths?.length ?? 0) > 0)
const errorStatsErrorBar = computed(
  () =>
    errorStatsError.value &&
    ((errorStats.value?.byModule?.length ?? 0) > 0 || (errorStats.value?.byLevel?.length ?? 0) > 0)
)
const slowListErrorBar = computed(() => slowListError.value && slowList.value.length > 0)
const errorListErrorBar = computed(() => errorListError.value && errorList.value.length > 0)
const traceListErrorBar = computed(() => traceListError.value && traceList.value.length > 0)

// ====== 刷新 ======
function loadAll(): Promise<boolean[]> {
  return Promise.all([getSlowList(), getSlowStats(), getErrorList(), getErrorStats(), getTraceList(), getRedisStats()])
}

function loadStats(): Promise<boolean[]> {
  return Promise.all([getSlowStats(), getErrorStats(), getRedisStats()])
}

async function handleRefresh(): Promise<void> {
  // 提示必须跟着请求结局：先弹"刷新成功"再发请求，失败时用户会以为数据已更新
  const results = await loadAll()
  if (results.every(Boolean)) {
    modal.msgSuccess(t('observability.refreshSuccess'))
  }
}

onMounted(() => {
  loadAll()
})
</script>

<style scoped lang="scss">
.stat-card {
  margin-bottom: 8px;

  .stat-label {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    margin-bottom: 8px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-value {
    font-size: 22px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    line-height: 1.2;

    &.danger {
      color: var(--el-color-danger);
    }
  }
}

.text-danger {
  color: var(--el-color-danger);
  font-weight: 600;
}

.progress-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;

  .progress-name {
    flex: 0 0 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }

  .progress-bar {
    flex: 1;
  }

  .progress-count {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.summary-card {
  margin-bottom: 8px;
}

.trace-id-text {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.trace-meta {
  line-height: 1.9;
  margin-bottom: 12px;
  word-break: break-all;

  span {
    color: var(--el-text-color-secondary);
  }
}

.trace-span-name {
  font-weight: 500;
}

.ml8 {
  margin-left: 8px;
}

.trace-span-track {
  position: relative;
  height: 14px;
  background: var(--el-fill-color-light);
  border-radius: 7px;
  overflow: hidden;
}

.trace-span-bar {
  position: relative;
  height: 100%;
  min-width: 2px;
  background: var(--el-color-primary);
  border-radius: 7px;
}

:deep(.el-progress-bar__outer) {
  display: flex;
  align-items: center;
}

.el-tooltip__popper {
  max-width: 400px;
}
</style>
