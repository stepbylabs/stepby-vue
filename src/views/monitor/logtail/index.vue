<template>
  <div class="app-container log-tail" v-loading="loading">
    <!-- 顶部筛选 + 操作栏 -->
    <el-card shadow="never" class="mb-4">
      <div class="toolbar flex flex-wrap items-center gap-4">
        <div class="toolbar-item">
          <span class="label">{{ t('logTail.file') }}</span>
          <el-select
            :aria-label="t('logTail.file')"
            v-model="currentFile"
            :placeholder="t('logTail.selectFile')"
            class="w-[260px]"
            clearable
            filterable
            @change="applyFilter"
          >
            <el-option v-for="f in files" :key="f.fileName" :label="f.fileName" :value="f.fileName">
              <span class="flex justify-between items-center gap-2">
                <span>{{ f.fileName }}</span>
                <span class="text-text-secondary text-xs">{{ f.fileSizeStr }}</span>
              </span>
            </el-option>
          </el-select>
        </div>

        <div class="toolbar-item">
          <span class="label">{{ t('logTail.level') }}</span>
          <el-select :aria-label="t('logTail.level')" v-model="level" class="w-[130px]" @change="applyFilter">
            <el-option :label="t('logTail.levels.all')" value="" />
            <el-option :label="t('logTail.levels.error')" value="ERROR" />
            <el-option :label="t('logTail.levels.warn')" value="WARN" />
            <el-option :label="t('logTail.levels.info')" value="INFO" />
            <el-option :label="t('logTail.levels.debug')" value="DEBUG" />
          </el-select>
        </div>

        <div class="toolbar-item">
          <span class="label">{{ t('logTail.keyword') }}</span>
          <el-input
            v-model="keyword"
            :placeholder="t('logTail.keyword')"
            class="w-[180px]"
            clearable
            @keyup.enter="applyFilter"
            @clear="applyFilter"
            :aria-label="t('logTail.keyword')"
          />
        </div>

        <div class="toolbar-item">
          <span class="label">{{ t('logTail.lineCount') }}</span>
          <el-select :aria-label="t('logTail.lineCount')" v-model="lines" class="w-[90px]" @change="applyFilter">
            <el-option label="500" value="500" />
            <el-option label="1000" value="1000" />
            <el-option label="2000" value="2000" />
          </el-select>
        </div>

        <el-button type="primary" icon="Filter" @click="applyFilter">{{ t('logTail.filter') }}</el-button>
        <el-button icon="Refresh" @click="loadTail">{{ t('logTail.refresh') }}</el-button>

        <div class="flex-1" />

        <el-switch
          :model-value="autoRefresh"
          :aria-label="t('logTail.autoRefresh')"
          :active-text="t('logTail.autoRefresh')"
          @update:model-value="setAutoRefresh"
        />
        <span v-if="total" class="total text-text-secondary text-xs">{{ t('logTail.total', { total }) }}</span>
      </div>
    </el-card>

    <!-- 日志正文 -->
    <el-card shadow="never" body-class="log-body">
      <!-- 显式标注"这一屏数据来源失败"（照 tool/reportBoard 的 failedSources 形态）：
           文件列表/日志尾部两个数据源各自一条失败态，
           拉取失败时绝不显示"暂无异常日志"（排障页把失败谎报成"没有问题"是最坏形态） -->
      <div v-if="filesLoadError && !currentFile" class="h-full flex items-center justify-center">
        <list-empty :load-error="true" @retry="loadFiles" />
      </div>
      <div v-else-if="currentFile && tailLoadError && !rows.length" class="h-full flex items-center justify-center">
        <list-empty :load-error="true" @retry="loadTail" />
      </div>
      <div v-else-if="!currentFile" class="no-file flex flex-col items-center justify-center py-16 text-text-secondary">
        <el-icon :size="56"><Document /></el-icon>
        <p class="mt-3">{{ t('logTail.noFile') }}</p>
      </div>
      <div
        v-else-if="rows.length === 0"
        class="no-file flex flex-col items-center justify-center py-16 text-text-secondary"
      >
        <el-icon :size="56"><Document /></el-icon>
        <p class="mt-3">{{ t('logTail.empty') }}</p>
      </div>
      <div v-else class="h-full flex flex-col overflow-hidden">
        <!-- 有旧日志但本轮刷新失败：横幅声明"屏上是最近一次成功加载的快照"，不谎报一切正常 -->
        <el-alert
          v-if="tailLoadError"
          type="warning"
          show-icon
          :closable="false"
          class="mb-2"
          :title="t('common.staleDataHintAt', { time: formatClockTime(tailLastSuccessAt) })"
        />
        <div ref="logArea" class="log-area flex-1">
          <div v-for="row in rows" :key="row.no" class="log-line" :class="'level-' + row.level.toLowerCase()">
            <span class="line-no">{{ row.no }}</span>
            <span class="level-badge" :class="'level-' + row.level.toLowerCase()">{{ row.level }}</span>
            <span class="line-text">{{ row.text }}</span>
          </div>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts" name="MonitorLogTail">
import { Document } from '@element-plus/icons-vue'
import { formatClockTime } from '@/utils'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { createLatestGuard } from '@/composables/latestRequest'
import { listLogFiles, tailLogFile } from '@/api/monitor/logtail'
import type { LogFileInfo, LogLine } from '@/api/monitor/logtail'
import type { AjaxResult } from '@/types'
import { writeBoolean } from '@/utils/epModel'

const { t } = useI18n()

const loading = ref(false)
const files = ref<LogFileInfo[]>([])
const currentFile = ref('')
const level = ref('')
const keyword = ref('')
const lines = ref('500')
const rows = ref<LogLine[]>([])
const total = ref(0)
// 两个数据源各自的失败态（failedSources 形态，与 useCrudTable.loadError 同语义）：
// 失败必须在屏幕上与"没有日志"区分开，排障页不得把失败谎报成"无异常"
const filesLoadError = ref(false)
const tailLoadError = ref(false)
// 陈旧横幅的截止时刻（b108）：失败时不清空，否则"是几点的数据"无从说起
const tailLastSuccessAt = ref<number | null>(null)
const autoRefresh = ref(false)
// EP switch 写回宽域 → boolean（越界丢弃；switch 实测会回弹）
const setAutoRefresh = writeBoolean(autoRefresh)
const logArea = ref<HTMLElement | null>(null)
/** 自动刷新的节律（原来是散在 `scheduleRefresh` 里的字面量 10000） */
const AUTO_REFRESH_INTERVAL_MS = 10_000
// b178 / N-177-B：日志尾部读取此前无"最新请求"保护——快速切换文件/级别/关键字时多个
// loadTail 并发，慢响应后到会覆盖新筛选的 rows 并把错误态/截止时刻一并错误刷新。
// 本页函数叫 loadTail、正文不是 el-table，被 latestRequest 守卫的采集面漏掉，故手工接入。
const tailGuard = createLatestGuard()
/** b611：文件列表的重试/首屏加载单飞与票据——旧轮失败不得把新轮文件列表改写成"加载失败" */
const filesGuard = createLatestGuard()
const filesLoading = ref(false)

/** 加载日志文件列表 */
async function loadFiles(): Promise<void> {
  if (filesLoading.value) return
  const ticket = filesGuard.begin()
  filesLoading.value = true
  try {
    const res = (await listLogFiles()) as unknown as AjaxResult<{ rows: LogFileInfo[] }>
    if (!filesGuard.isCurrent(ticket)) return
    filesLoadError.value = false
    files.value = res.data?.rows ?? []
    // 若当前选择文件已被新列表覆盖，下拉自动选中第一个（最新日志）
    if (files.value.length && !files.value.some((f: LogFileInfo) => f.fileName === currentFile.value)) {
      currentFile.value = files.value[0].fileName
      await loadTail()
    } else if (!currentFile.value && files.value.length) {
      // 首次加载：自动选中最新日志文件
      currentFile.value = files.value[0].fileName
      await loadTail()
    }
  } catch (err) {
    if (!filesGuard.isCurrent(ticket)) return
    // 失败置位：文件列表为空不再谎报"未选择日志文件"，而是显式"加载失败 + 重试"
    filesLoadError.value = true
    if (import.meta.env.DEV) console.error('[LogTail] loadFiles failed:', err)
  } finally {
    if (filesGuard.isCurrent(ticket)) filesLoading.value = false
  }
}

/** 加载当前文件的日志尾部 */
async function loadTail(): Promise<void> {
  if (!currentFile.value) return
  const ticket = tailGuard.begin()
  loading.value = true
  try {
    const res = (await tailLogFile({
      file_name: currentFile.value,
      level: level.value || undefined,
      keyword: keyword.value.trim() || undefined,
      lines: Number(lines.value) || 500
    })) as unknown as AjaxResult<{ total: number; rows: LogLine[] }>
    // 只有最新一次请求有权落地：旧响应后到不得覆盖新筛选的正文/时刻/错误态（b178）
    if (!tailGuard.isCurrent(ticket)) return
    // b350：行级字段归一——`level: string` 只是编译期契约，运行时（后端变更/代理层
    // 注入）不可信；模板两处 `row.level.toLowerCase()` 裸调会让 null/undefined 行崩掉
    // 整个日志视图渲染。入口单点归一，渲染层不再做类型假设。
    rows.value = (res.data?.rows ?? []).map((r: LogLine) => ({
      ...r,
      level: typeof r.level === 'string' ? r.level : String(r.level ?? '')
    }))
    total.value = res.data?.total ?? rows.value.length
    tailLoadError.value = false
    tailLastSuccessAt.value = Date.now()
  } catch (err) {
    if (!tailGuard.isCurrent(ticket)) return
    // 失败置位：正文不再落回"暂无异常日志"，而是显式"加载失败 + 重试"或快照横幅
    tailLoadError.value = true
    if (import.meta.env.DEV) console.error('[LogTail] loadTail failed:', err)
  } finally {
    // 旧请求的后到不得关掉新请求的 loading，也不得滚动到新内容的底部
    if (tailGuard.isCurrent(ticket)) {
      loading.value = false
      nextTick(scrollToBottom)
    }
  }
}

/** 日志正文滚动到底部 */
function scrollToBottom(): void {
  if (logArea.value) {
    logArea.value.scrollTop = logArea.value.scrollHeight
  }
}

/**
 * 查询身份变了（换文件 / 换级别 / 换关键字 / 换行数）就必须丢弃上一份快照：
 * 否则新查询失败时屏上留着的是**另一个文件或另一组筛选**的日志，还挂着"陈旧"横幅，
 * 读日志的人会把上一份结果当成这一份的结论（b108）。
 */
function applyFilter(): void {
  // 查询身份变了：先作废所有在飞请求，再清空快照。否则在途的旧响应在清空之后回来，
  // 又会被当成新结果落地（b178 / 与 createLatestGuard 的三条义务一致）。
  tailGuard.invalidate()
  rows.value = []
  total.value = 0
  tailLastSuccessAt.value = null
  if (!currentFile.value) return
  loadTail()
}

/**
 * 自动刷新走单一实现（b152 收口 b113 那一族）：原先是页内手写的递归 `setTimeout`，
 * 三个洞各不相同——① 隐藏标签页照样每 10 秒拉一次尾部日志；
 * ② `onBeforeUnmount` 只 `clearTimeout` 当前那一发，若此刻请求**正在途中**，
 *    它的 `await` 回来后仍会 `scheduleRefresh()` 再排一次 ⇒ 离开页面之后
 *    定时器复活，继续向已卸载的组件写状态；
 * ③ 慢请求（大文件尾部）不重叠的保障只是"排期在 await 之后"，人工点刷新时会并发。
 * `useVisiblePolling` 三条都自带：隐藏即停、可见立即补一次、在途不叠加、卸载即 stop（含在途那一路）。
 */
const tailPolling = useVisiblePolling(
  () => loadTail(),
  () => (autoRefresh.value ? AUTO_REFRESH_INTERVAL_MS : 0)
)

watch(autoRefresh, (val: boolean) => {
  if (val) tailPolling.start()
  else tailPolling.stop()
})

onMounted(() => {
  loadFiles()
})
</script>

<style lang="scss" scoped>
// tailwindcss-disable 全块：终端模拟为固定深色设计意图，不随明暗主题切换；
// 色值统一收敛到局部 CSS 变量便于维护。
.log-tail {
  --logtail-bg: #0d1117;
  --logtail-fg: #c9d1d9;
  --logtail-line-no: #484f58;
  --logtail-muted: #8b949e;
  --logtail-accent: #58a6ff;
  --logtail-warn: #d29922;
  --logtail-error: #f85149;
}

.toolbar {
  .toolbar-item {
    display: flex;
    align-items: center;
    gap: 8px;

    .label {
      font-size: 13px;
      color: var(--el-text-color-regular);
      white-space: nowrap;
    }
  }
}

.log-body {
  height: calc(100vh - 260px);
  min-height: 400px;
  overflow: hidden;
}

.log-area {
  height: 100%;
  overflow-y: auto;
  background: var(--logtail-bg);
  border-radius: 6px;
  padding: 12px 0;
  font-family: 'JetBrains Mono', 'Consolas', 'Courier New', monospace;
  font-size: 12.5px;
  line-height: 1.6;
}

.log-line {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 1px 14px;
  color: var(--logtail-fg);
  white-space: pre-wrap;
  word-break: break-all;

  &:hover {
    background: rgba(255, 255, 255, 0.04);
  }

  .line-no {
    min-width: 40px;
    text-align: right;
    color: var(--logtail-line-no);
    user-select: none;
    flex-shrink: 0;
  }

  .level-badge {
    min-width: 52px;
    text-align: center;
    font-weight: 600;
    flex-shrink: 0;
    border-radius: 3px;
    padding: 0 4px;
    /* a11y 基线规则「正文文本字号不小于 12px」：11px 徽章 × 每行日志=500 处违规（_a11y_r43 实证） */
    font-size: 12px;

    &.level-trace,
    &.level-debug {
      color: var(--logtail-muted);
    }
    &.level-info {
      color: var(--logtail-accent);
    }
    &.level-warn {
      color: var(--logtail-warn);
    }
    &.level-error {
      color: var(--logtail-error);
    }
  }

  .line-text {
    flex: 1;
  }
}

.no-file {
  height: 100%;
  color: var(--el-text-color-secondary);
}
</style>
