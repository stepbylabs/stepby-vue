<template>
  <div class="app-container" v-loading="loading">
    <el-alert
      v-if="loadError"
      type="error"
      :title="t('health.loadFailed')"
      :closable="false"
      class="mb-5"
      data-test="health-load-error"
    >
      <template #default>
        <el-button link type="primary" @click="loadHealth">{{ t('common.retry') }}</el-button>
      </template>
    </el-alert>
    <!-- 整体状态卡片 -->
    <el-row :gutter="20" class="mb-5">
      <el-col v-motion="fadeInUp" :span="24">
        <el-card shadow="hover">
          <template #header>
            <div class="header-flex flex justify-between items-center">
              <span>
                <el-icon><Monitor /></el-icon>
                {{ t('health.title') }}
              </span>
              <el-button type="primary" link icon="Refresh" @click="loadHealth">
                {{ t('health.btn.refresh') }}
              </el-button>
            </div>
          </template>
          <div class="overall-status flex items-center gap-4 p-6 rounded-lg" :class="statusClass">
            <el-icon class="status-icon text-5xl"><component :is="statusIcon" /></el-icon>
            <span class="status-label text-xl font-semibold flex-1">{{ statusText }}</span>
            <el-tag :type="statusTagType" size="large">{{ healthData.status || t('health.loading') }}</el-tag>
            <span class="version text-text-regular">{{ t('health.version') }}{{ healthData.version || '-' }}</span>
            <span class="uptime text-text-regular">{{ t('health.uptime') }}{{ formattedUptime }}</span>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 各依赖状态卡片 -->
    <el-row :gutter="20" class="mb-5">
      <el-col v-motion="staggerChildren(0)" :xs="24" :sm="12" :lg="6">
        <el-card shadow="hover" class="check-card transition-all duration-200 hover:-translate-y-1">
          <div class="check-item flex items-center gap-4">
            <el-icon class="check-icon" :class="healthData.db === 'UP' ? 'up' : 'down'">
              <Coin />
            </el-icon>
            <div class="check-info flex-1">
              <div class="check-name text-sm text-text-secondary">{{ t('health.database') }}</div>
              <div class="check-status font-bold my-1" :class="healthData.db === 'UP' ? 'up' : 'down'">
                {{ healthData.db || t('health.unknown') }}
              </div>
              <div class="check-desc text-xs text-text-secondary">{{ dbDesc }}</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col v-motion="staggerChildren(1)" :xs="24" :sm="12" :lg="6">
        <el-card shadow="hover" class="check-card transition-all duration-200 hover:-translate-y-1">
          <div class="check-item flex items-center gap-4">
            <el-icon class="check-icon" :class="healthData.redis === 'UP' ? 'up' : 'down'">
              <Lightning />
            </el-icon>
            <div class="check-info flex-1">
              <div class="check-name text-sm text-text-secondary">{{ t('health.redis') }}</div>
              <div class="check-status font-bold my-1" :class="healthData.redis === 'UP' ? 'up' : 'down'">
                {{ healthData.redis || t('health.unknown') }}
              </div>
              <div class="check-desc text-xs text-text-secondary">{{ redisDesc }}</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col v-motion="staggerChildren(2)" :xs="24" :sm="12" :lg="6">
        <el-card shadow="hover" class="check-card transition-all duration-200 hover:-translate-y-1">
          <div class="check-item flex items-center gap-4">
            <el-icon class="check-icon up"><Cpu /></el-icon>
            <div class="check-info flex-1">
              <div class="check-name text-sm text-text-secondary">{{ t('health.cpuUsage') }}</div>
              <div class="check-status up font-bold my-1">{{ serverData.cpuUsage || '-' }}%</div>
              <div class="check-desc text-xs text-text-secondary">
                {{ t('health.cpuNum') }}{{ serverData.cpuNum || '-' }}
              </div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col v-motion="staggerChildren(3)" :xs="24" :sm="12" :lg="6">
        <el-card shadow="hover" class="check-card transition-all duration-200 hover:-translate-y-1">
          <div class="check-item flex items-center gap-4">
            <el-icon class="check-icon" :class="memStatusClass"><Histogram /></el-icon>
            <div class="check-info flex-1">
              <div class="check-name text-sm text-text-secondary">{{ t('health.memUsage') }}</div>
              <div class="check-status font-bold my-1" :class="memStatusClass">{{ serverData.memUsage || '-' }}%</div>
              <div class="check-desc text-xs text-text-secondary">
                {{ serverData.usedMem || '-' }} / {{ serverData.totalMem || '-' }}
              </div>
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- CPU 详情 / 内存详情 -->
    <el-row :gutter="20" class="mb-5">
      <el-col :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><Cpu /></el-icon>
              {{ t('health.column.cpu') }}
            </span>
          </template>
          <el-descriptions :column="1" border>
            <el-descriptions-item :label="t('health.column.cpuNum')">
              {{ serverData.cpuNum || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.cpuUsage')">
              {{ serverData.cpuUsage || '-' }}%
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.sysUsage')">
              {{ serverData.cpuSys || '-' }}%
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.freeUsage')">
              {{ serverData.cpuFree || '-' }}%
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
      <el-col :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><DataLine /></el-icon>
              {{ t('health.memDetail') }}
            </span>
          </template>
          <el-descriptions :column="1" border>
            <el-descriptions-item :label="t('health.column.totalMemory')">
              {{ serverData.totalMem || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.usedMemory')">
              {{ serverData.usedMem || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.freeMemory')">
              {{ serverData.freeMem || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.memoryUsage')">
              <el-progress :percentage="clampPercent(serverData.memUsage)" :color="progressColor" />
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
    </el-row>

    <!-- 运行环境 + 磁盘信息 -->
    <el-row :gutter="20">
      <el-col :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><Monitor /></el-icon>
              {{ t('health.serverInfo') }}
            </span>
          </template>
          <el-descriptions :column="2" border>
            <el-descriptions-item :label="t('health.column.serverName')">
              {{ sysData.computerName || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.os')">{{ sysData.osName || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="t('health.column.serverIp')">
              {{ sysData.computerIp || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.osArch')">{{ sysData.osArch || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="t('health.column.startTime')">
              {{ runtimeData.startTime || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.runTime')">
              {{ runtimeData.runTime || '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.column.projectPath')" :span="2">
              {{ sysData.userDir || '-' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
      <el-col :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><Coin /></el-icon>
              {{ t('health.diskInfo') }}
            </span>
          </template>
          <el-table :data="diskList" stripe size="small">
            <el-table-column prop="dirName" :label="t('health.column.drivePath')" min-width="120" />
            <el-table-column prop="sysTypeName" :label="t('health.column.fileSystem')" min-width="100" />
            <el-table-column prop="typeName" :label="t('health.column.type')" width="80" />
            <el-table-column prop="total" :label="t('health.column.total')" width="100" />
            <el-table-column prop="used" :label="t('health.column.used')" width="100" />
            <el-table-column prop="free" :label="t('health.column.free')" width="100" />
            <el-table-column :label="t('health.column.usage')" width="180">
              <template #default="{ row }">
                <el-progress :percentage="clampPercent(row.usage)" :color="progressColor" :stroke-width="14" />
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>

    <!-- 后端运行时指标（/metrics：db_backend / db_connected / 进程内存） -->
    <el-row :gutter="20" class="mb-5">
      <el-col v-motion="fadeInUp" :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><Coin /></el-icon>
              {{ t('health.metricsTitle') }}
            </span>
          </template>
          <el-alert
            v-if="!metricsData.available"
            :title="t('health.metricsUnavailable')"
            type="warning"
            :closable="false"
            class="mb-3"
            show-icon
          />
          <el-descriptions v-if="metricsData.available" :column="1" border>
            <el-descriptions-item :label="t('health.dbBackend')">
              <el-tag v-if="metricsData.dbBackend" size="small">{{ metricsData.dbBackend }}</el-tag>
              <!-- 取不到必须显形：旧形状这里什么都不渲染，"后端没说"与"这一格本来没有内容"同形 -->
              <span v-else>{{ UNKNOWN_METRIC }}</span>
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.dbConnected')">
              <el-tag v-if="metricsData.dbConnected === true" type="success" size="small">
                {{ t('health.dbConnectedOk') }}
              </el-tag>
              <el-tag v-else-if="metricsData.dbConnected === false" type="danger" size="small">
                {{ t('health.dbConnectedFail') }}
              </el-tag>
              <span v-else>{{ UNKNOWN_METRIC }}</span>
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.processRss')">
              {{ metricsData.rssBytes != null ? formatFileSize(metricsData.rssBytes) : UNKNOWN_METRIC }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.processVms')">
              {{ metricsData.vmsBytes != null ? formatFileSize(metricsData.vmsBytes) : UNKNOWN_METRIC }}
            </el-descriptions-item>
          </el-descriptions>
          <el-empty v-else :description="t('health.metricsUnavailable')" :image-size="72" />
        </el-card>
      </el-col>
      <el-col v-motion="fadeInUp" :xs="24" :lg="12">
        <el-card shadow="hover">
          <template #header>
            <span class="text-text-secondary">{{ t('health.metricsDesc') }}</span>
          </template>
          <el-descriptions :column="1" border>
            <el-descriptions-item :label="t('health.column.runTime')">
              {{ formattedUptime }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('health.version')">
              {{ healthData.version || '-' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
    </el-row>

    <!-- 数据库连接池监控卡片（GET /monitor/db-pool：忙/闲占比展示） -->
    <el-row :gutter="20" class="mb-5">
      <el-col v-motion="fadeInUp" :span="24">
        <el-card shadow="hover">
          <template #header>
            <span>
              <el-icon><Coin /></el-icon>
              {{ t('health.dbPool.title') }}
            </span>
          </template>
          <el-alert
            v-if="!dbPool"
            :title="t('health.dbPoolUnavailable')"
            type="warning"
            :closable="false"
            class="mb-3"
            show-icon
          />
          <template v-if="dbPool">
            <el-descriptions :column="2" border class="mb-4">
              <el-descriptions-item :label="t('health.dbPool.dbKind')">
                <el-tag size="small">{{ dbPool.dbKind }}</el-tag>
              </el-descriptions-item>
              <el-descriptions-item :label="t('health.dbPool.poolSize')">
                {{ dbPool.poolSize }}
              </el-descriptions-item>
              <el-descriptions-item :label="t('health.dbPool.maxConn')">
                {{ dbPool.maxConn }}
              </el-descriptions-item>
              <el-descriptions-item :label="t('health.dbPool.connections')">
                {{ t('health.dbPool.busyIdle', { busy: dbPool.busy, idle: dbPool.numIdle }) }}
              </el-descriptions-item>
            </el-descriptions>
            <!-- 忙/闲占比：以连接池总大小为分母 -->
            <div class="pool-bar-row">
              <span class="pool-bar-label">{{ t('health.dbPool.busy') }}</span>
              <el-progress :percentage="busyPercent" :stroke-width="14" :color="poolProgressColor" class="flex-1" />
            </div>
            <div class="pool-bar-row">
              <span class="pool-bar-label">{{ t('health.dbPool.idle') }}</span>
              <el-progress
                :percentage="idlePercent"
                :stroke-width="14"
                color="var(--el-color-success)"
                class="flex-1"
              />
            </div>
          </template>
          <el-empty v-else :description="t('health.dbPool.unavailable')" :image-size="72" />
        </el-card>
      </el-col>
    </el-row>

    <!-- 自动刷新 -->
    <div class="auto-refresh mt-5 flex items-center gap-5 justify-end">
      <el-switch
        :model-value="autoRefresh"
        :aria-label="t('health.form.autoRefresh')"
        :active-text="t('health.form.autoRefresh')"
        @update:model-value="setAutoRefresh"
      />
      <span v-if="lastUpdate" class="last-update text-text-secondary text-xs">
        {{ t('health.form.lastUpdate') }}{{ lastUpdate }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts" name="MonitorHealth">
import { formatFileSize } from '@/utils'
import {
  Monitor,
  Coin,
  Cpu,
  Histogram,
  DataLine,
  CircleCheckFilled,
  CircleCloseFilled,
  WarningFilled
} from '@element-plus/icons-vue'
import request from '@/utils/request'
import { UNKNOWN_METRIC } from '@/utils/apiField'
import { getDbPool, getMetricsSummary, type DbPoolInfo } from '@/api/monitor/server'
import { useMotionPresets } from '@/composables/useMotion'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useUptimeClock } from '@/composables/useUptimeClock'
import { createLatestGuard } from '@/composables/latestRequest'
import type { AjaxResult } from '@/types/api/common'
import { writeBoolean } from '@/utils/epModel'

const { t } = useI18n()
const { fadeInUp, staggerChildren } = useMotionPresets()

interface HealthStatus {
  status: string
  version: string
  db: string
  redis: string
}

interface ServerInfo {
  cpuUsage?: string
  cpuNum?: number
  cpuSys?: string
  cpuFree?: string
  memUsage?: string
  totalMem?: string
  usedMem?: string
  freeMem?: string
}

interface SysInfo {
  computerName?: string
  osName?: string
  computerIp?: string
  osArch?: string
  userDir?: string
}

interface RuntimeInfo {
  startTime?: string
  runTime?: string
}

interface DiskItem {
  dirName: string
  sysTypeName: string
  typeName: string
  total: string
  used: string
  free: string
  usage: string
}

/** `GET /monitor/metrics-summary` 的取值（b138：不再在前端解析 Prometheus 文本） */
interface MetricsSnapshot {
  available: boolean
  /** `null` = 这一次没读到后端说的方言名；`''` 不是合法值——空串与"没取到"必须只有一种写法 */
  dbBackend: string | null
  dbConnected: boolean | null
  uptimeSeconds: number | null
  rssBytes: number | null
  vmsBytes: number | null
}

interface ServerRawData {
  cpu?: { cpuUsage?: string; used?: string; cpuNum?: number; sys?: string; free?: string }
  mem?: { usage?: string; total?: string; used?: string; free?: string }
  sys?: { computerName?: string; osName?: string; computerIp?: string; osArch?: string; userDir?: string }
  jvm?: { startTime?: string; runTime?: string }
  sysFiles?: DiskItem[]
}

const loading = ref(false)
/** 主链路或 best-effort 支路失败：页面必须说出来，不能让旧值/空值冒充当前状态。 */
const loadError = ref(false)
// b324：手动刷新与 autoRefresh 轮询并发——两个 loadHealth 都写同一批状态（healthData/
// serverData/loadError/lastUpdate/uptime 基准），慢的一方后到会把新结果盖回旧快照
// （轮询的陈旧响应覆盖刚点出来的手动刷新）。b119 单一实现判票裁决。
const healthGuard = createLatestGuard()
const healthData = ref<HealthStatus>({} as HealthStatus)
const serverData = ref<ServerInfo>({})
const sysData = ref<SysInfo>({})
const runtimeData = ref<RuntimeInfo>({})
const diskList = ref<DiskItem[]>([])
const metricsData = ref<MetricsSnapshot>({
  available: false,
  dbBackend: null,
  dbConnected: null,
  uptimeSeconds: null,
  rssBytes: null,
  vmsBytes: null
})
const autoRefresh = ref(false)
// EP switch 写回宽域 → boolean（越界丢弃；switch 实测会回弹）
const setAutoRefresh = writeBoolean(autoRefresh)
const lastUpdate = ref('')
/**
 * 运行时长读数（b156）：由「/metrics 采样值 + 墙钟差」算出，不再本地数 tick。
 * 原先每秒 +1 的页内定时器在两个方向上都偏——隐藏标签页被浏览器节流 ⇒ 偏小；
 * keep-alive 切走不卸载 ⇒ 全速自增而没人看（偏大的读数）。见 `useUptimeClock` 文件头。
 */
const { uptimeSeconds, calibrated, calibrate: calibrateUptime } = useUptimeClock()
// 数据库连接池状态（GET /monitor/db-pool；拉取失败置 null 展示空态）
const dbPool = ref<DbPoolInfo | null>(null)
const busyPercent = computed(() => {
  const size = dbPool.value?.poolSize
  const busy = dbPool.value?.busy ?? 0
  if (!size || size <= 0) return 0
  return Math.min(100, Math.round((busy / size) * 100))
})
const idlePercent = computed(() => {
  const size = dbPool.value?.poolSize
  const idle = dbPool.value?.numIdle ?? 0
  if (!size || size <= 0) return 0
  return Math.min(100, Math.round((idle / size) * 100))
})
// 忙碌占比进度条颜色（与内存/磁盘占用一致的阈值梯度）
const poolProgressColor = computed(() => {
  if (busyPercent.value > 80) return 'var(--el-color-danger)'
  if (busyPercent.value > 60) return 'var(--el-color-warning)'
  return 'var(--el-color-primary)'
})
// 运行时长不再由页内定时器数 tick：读数通道见上方 `useUptimeClock`（b156）。

const statusClass = computed(() => ({
  'status-up': healthData.value.status === 'UP',
  'status-degraded': healthData.value.status === 'DEGRADED',
  'status-down': healthData.value.status === 'DOWN'
}))

const statusIcon = computed(() => {
  const s = healthData.value.status
  if (s === 'UP') return CircleCheckFilled
  if (s === 'DEGRADED') return WarningFilled
  if (s === 'DOWN') return CircleCloseFilled
  return Monitor
})

const statusText = computed(() => {
  const s = healthData.value.status
  if (s === 'UP') return t('health.systemNormal')
  if (s === 'DEGRADED') return t('health.systemDegraded')
  if (s === 'DOWN') return t('health.systemDown')
  return t('common.loading')
})

const statusTagType = computed<'success' | 'warning' | 'danger' | 'info'>(() => {
  const s = healthData.value.status
  if (s === 'UP') return 'success'
  if (s === 'DEGRADED') return 'warning'
  if (s === 'DOWN') return 'danger'
  return 'info'
})

const dbDesc = computed(() => (healthData.value.db === 'UP' ? t('health.dbOk') : t('health.dbFail')))
const redisDesc = computed(() => (healthData.value.redis === 'UP' ? t('health.redisOk') : t('health.redisFail')))
const memStatusClass = computed(() => {
  const usage = Number(serverData.value.memUsage || 0)
  if (usage > 90) return 'down'
  if (usage > 70) return 'warn'
  return 'up'
})

const progressColor = computed(() => {
  return [
    { color: 'var(--el-color-success)', percentage: 60 },
    { color: 'var(--el-color-warning)', percentage: 80 },
    { color: 'var(--el-color-danger)', percentage: 100 }
  ]
})

/**
 * b475：把外部数值来源（后端 `memUsage` / 磁盘 `usage`）钳到 Element Plus 进度条的
 * 合法区间 `[0, 100]`。EP 的 `el-progress` 对 `percentage > 100` 会画出越界条、
 * 对负数/NaN 会渲染异常宽度——而这两个值都直接来自后端（浮点四舍五入、跨平台
 * 磁盘统计都可能给出 100.4 或 -1）。钳制是"展示层不得把越界值直接喂给组件"的最后一道。
 */
function clampPercent(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, Math.round(n)))
}

const formattedUptime = computed(() => {
  // 占位只能由「有没有取到过采样」决定，不能由 `uptimeSeconds <= 0` 决定：
  // 服务端刚起来不到一秒时那个数**真的是 0**，把它显示成 `-` 等于把一次成功采样说成没取到
  // （㊷① 的反方向——那里防的是"失败"被显示成"没有"，这里防的是"有"被显示成"没有"）。
  if (!calibrated.value) return '-'
  const s = uptimeSeconds.value
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const secs = Math.floor(s % 60)
  return t('health.uptimeFormat', { days, hours, minutes, secs })
})

/**
 * 拉取平台运维指标摘要（`GET /monitor/metrics-summary`，b138）。
 *
 * 原实现用裸 `fetch('/metrics')` 在前端解析 Prometheus 文本，理由是"怕 401 触发重登录"。
 * 但 `/metrics` 的 401 与用户会话无关：配置 `[monitor].metrics_token` 后它只认**运维令牌**
 * （`handler/health.rs` 直接与配置值比对），浏览器拿不到该令牌 ⇒ 这些部署上指标区永久空白，
 * 而注释把这种失效写成了"best-effort"。
 *
 * 现在后端提供同源摘要端点，走正常 auth + `monitor:health:list` + 平台专属守卫：
 * 鉴权/会话/追踪号都由请求层统一处理，页面只负责取值与失败态。
 */
async function loadMetrics(ticket: number): Promise<boolean> {
  try {
    const res = (await getMetricsSummary()) as unknown as { data?: Partial<MetricsSnapshot> }
    // b611：支路自己写 metricsData，必须与主链路共用同一张健康票——否则慢的旧轮
    // 在手动刷新/新一轮轮询之后落地，会把新采样的可用快照改回旧值或 available=false。
    if (!healthGuard.isCurrent(ticket)) return false
    const d = res.data
    if (!d) throw new Error('empty metrics summary')
    metricsData.value = {
      available: true,
      dbBackend: typeof d.dbBackend === 'string' && d.dbBackend ? d.dbBackend : null,
      dbConnected: typeof d.dbConnected === 'boolean' ? d.dbConnected : null,
      uptimeSeconds: typeof d.uptimeSeconds === 'number' ? d.uptimeSeconds : null,
      rssBytes: typeof d.rssBytes === 'number' ? d.rssBytes : null,
      vmsBytes: typeof d.vmsBytes === 'number' ? d.vmsBytes : null
    }
    return true
  } catch (e) {
    // 陈旧轮的失败不得点亮/清空新轮已经采到的指标
    if (!healthGuard.isCurrent(ticket)) return false
    // 失败必须可见（b92 口径）：置 available=false，并把原因留痕便于排障
    if (import.meta.env.DEV) console.error('[health] metrics summary failed:', e)
    metricsData.value.available = false
    return false
  }
}

/** 拉取数据库连接池状态（失败/无载荷都算没读到，不得让"200 但没有 data"记成成功） */
async function loadDbPool(ticket: number): Promise<boolean> {
  try {
    const res = await getDbPool()
    // b611：旧轮的连接池快照不得覆盖新轮已落地的结果
    if (!healthGuard.isCurrent(ticket)) return false
    dbPool.value = res.data ?? null
    return !!res.data
  } catch {
    if (!healthGuard.isCurrent(ticket)) return false
    dbPool.value = null
    return false
  }
}

async function loadHealth(): Promise<void> {
  loading.value = true
  loadError.value = false
  const ticket = healthGuard.begin()
  // /metrics 与连接池状态并发拉取（best-effort；失败不再静默——
  // 首次加载失败时页面曾一直停在"加载中"，刷新后失败则保留旧值而不说明，
  // 两种形态都让运维把"没读到"读成"当前状态"）
  const metricsPromise = loadMetrics(ticket)
  const dbPoolPromise = loadDbPool(ticket)
  try {
    const [healthRes, serverRes] = (await Promise.all([
      request({ url: '/health', method: 'get' }),
      request({ url: '/monitor/server', method: 'get' })
    ])) as unknown as [AjaxResult<HealthStatus>, AjaxResult<ServerRawData>]
    // 陈旧轮询响应不得覆盖新的手动刷新（第一个 await 之后的同步落地段之前判一次）
    if (!healthGuard.isCurrent(ticket)) return
    // b476：载荷缺失（后端契约漂移 / 网关吞包）不得把**整个响应体**当成 HealthStatus——
    // 原 `healthRes.data ?? (healthRes as unknown as HealthStatus)` 会让 status/db/redis
    // 全为 undefined 却**不置 loadError**，页面呈现"服务状态全空但不报错"，运维读成未知/正常。
    // 缺失按失败处理（置 loadError 并保留上一次的成功快照，不覆盖）。
    if (!healthRes.data) {
      loadError.value = true
      throw new Error('health payload missing')
    }
    healthData.value = healthRes.data as HealthStatus
    if (serverRes.data) {
      const cpu = serverRes.data.cpu || {}
      const mem = serverRes.data.mem || {}
      const sys = serverRes.data.sys || {}
      const jvm = serverRes.data.jvm || {}
      const sysFiles = serverRes.data.sysFiles || []
      // CPU 详情（合并自 server 页面）
      serverData.value = {
        cpuUsage: cpu.cpuUsage ?? cpu.used,
        cpuNum: cpu.cpuNum,
        cpuSys: cpu.sys,
        cpuFree: cpu.free,
        memUsage: mem.usage,
        totalMem: mem.total,
        usedMem: mem.used,
        freeMem: mem.free
      }
      // 运行环境（仅保留本项目需要的字段：服务器名/IP/OS/架构/项目路径/启动时间/运行时长）
      sysData.value = {
        computerName: sys.computerName,
        osName: sys.osName,
        computerIp: sys.computerIp,
        osArch: sys.osArch,
        userDir: sys.userDir
      }
      runtimeData.value = {
        startTime: jvm.startTime,
        runTime: jvm.runTime
      }
      diskList.value = sysFiles.map((f: DiskItem) => ({
        dirName: f.dirName,
        sysTypeName: f.sysTypeName,
        typeName: f.typeName,
        total: f.total,
        used: f.used,
        free: f.free,
        usage: f.usage
      }))
    }
    lastUpdate.value = new Date().toLocaleTimeString()
    // 等待 /metrics 与连接池解析完成；任一路失败都要在页面上说明，
    // 不能让"指标区空白/连接池 0"冒充真实采集结果
    const [metricsOk, dbPoolOk] = await Promise.all([metricsPromise, dbPoolPromise])
    // 第二个 await 断点之后同样判票：在飞期间又发起的新一轮已把票据作废
    if (!healthGuard.isCurrent(ticket)) return
    if (!metricsOk || !dbPoolOk) loadError.value = true
    // 用 /metrics 的 `stepby_uptime_seconds` 重新校准：存下「秒数 + 采样时刻」，之后按墙钟推进。
    // 旧写法这里刻意"不重置 uptimeSeconds"，因为本地是按 tick 计数的、重置就会把运行时长
    // 永远压在刷新间隔以内；换成墙钟差之后，**每一次成功的采样都必须覆盖基准**，否则读数
    // 会停在第一次采样那一刻。
    //
    // `metricsOk` 这一维不可省：`loadMetrics` 失败时只把 `available` 置假，
    // `uptimeSeconds` 留着**上一次成功**的数（㊷①"失败且已有旧值"要保留旧值）。此时若照旧
    // 校准，等于把那条旧样本配上**新的采样时刻**重新钉一次——每失败一轮就往后钉一次，
    // 屏上的数就停在故障前那一刻，而页面看起来"还在往前走"：这是把"没采到"显示成
    // "还在跑"，正是本项要消除的形状。不校准才是对的：读数继续按墙钟从**最后一次真采样**
    // 推进，它数的仍然是服务端的运行时长，只是少了新的锚点。
    if (metricsOk && metricsData.value.uptimeSeconds != null) {
      calibrateUptime(metricsData.value.uptimeSeconds)
    }
  } catch (err) {
    // 陈旧请求的失败不得点亮新请求的错误标记（b119 落地处判票）
    if (!healthGuard.isCurrent(ticket)) return
    loadError.value = true
    if (import.meta.env.DEV) console.error('[HealthDashboard] Failed to load:', err)
  } finally {
    // 旧请求不得关掉新请求的 loading（b119 三条义务之 finally 落地处）
    if (healthGuard.isCurrent(ticket)) loading.value = false
  }
}

// 自动刷新数据：间隔由用户偏好 userPrefs.autoRefreshInterval 驱动（0=禁用），
// 页内 autoRefresh 开关仅作为本次会话的启用门槛；immediate=false，
// 首次加载由 onMounted 的 loadHealth() 负责
useAutoRefresh(async () => {
  if (autoRefresh.value) await loadHealth()
})

onMounted(() => {
  loadHealth()
})
</script>

<style lang="scss" scoped>
.overall-status {
  background: linear-gradient(135deg, var(--el-bg-color-page) 0%, var(--el-border-color-light) 100%);
  transition: background 0.3s;

  &.status-up {
    background: linear-gradient(135deg, var(--el-color-success-light-9) 0%, var(--el-color-success-light-7) 100%);
  }
  &.status-degraded {
    background: linear-gradient(135deg, var(--el-color-warning-light-9) 0%, var(--el-color-warning-light-7) 100%);
  }
  &.status-down {
    background: linear-gradient(135deg, var(--el-color-danger-light-9) 0%, var(--el-color-danger-light-7) 100%);
  }

  .version,
  .uptime {
    font-size: 13px;
  }
}

.check-card {
  .check-icon {
    font-size: 42px;
    transition: color 0.3s ease;
    &.up {
      color: var(--el-color-success);
    }
    &.down {
      color: var(--el-color-danger);
    }
    &.warn {
      color: var(--el-color-warning);
    }
  }
  .check-status {
    font-size: 22px;
    transition: color 0.3s ease;
    &.up {
      color: var(--el-color-success);
    }
    &.down {
      color: var(--el-color-danger);
    }
    &.warn {
      color: var(--el-color-warning);
    }
  }
}

/* 进度条填充动画 */
:deep(.el-progress-bar__outer) {
  transition: width 0.6s ease;
}

/* 连接池忙/闲占比行：标签定宽 + 进度条弹性填充 */
.pool-bar-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;

  .pool-bar-label {
    width: 64px;
    flex-shrink: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

/* 状态标签过渡 */
:deep(.el-tag) {
  transition: all 0.2s ease;
}
</style>
