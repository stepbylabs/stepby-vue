<template>
  <el-popover placement="bottom-end" :width="380" trigger="click">
    <template #reference>
      <div
        class="error-monitor-trigger"
        role="button"
        tabindex="0"
        :aria-label="total > 0 ? t('error.monitor.ariaWithCount', { count: total }) : t('error.monitor.ariaNoIssue')"
        @keydown.enter.prevent="activateDecorativeByKeyboard"
        @keydown.space.prevent="activateDecorativeByKeyboard"
      >
        <el-icon><WarningFilled /></el-icon>
        <Transition name="fade">
          <span v-if="total > 0" class="error-monitor-badge" :class="{ 'is-error': hasError }" aria-hidden="true">
            {{ total }}
          </span>
        </Transition>
      </div>
    </template>

    <div class="error-monitor-header">
      <span class="error-monitor-title">{{ t('error.monitor.title') }}</span>
      <span
        v-if="items.length > 0"
        class="error-monitor-clear"
        role="button"
        tabindex="0"
        @click="clear"
        @keydown.enter.prevent="clear"
        @keydown.space.prevent="clear"
      >
        {{ t('error.monitor.clear') }}
      </span>
    </div>

    <Transition mode="out-in" name="fade">
      <el-empty v-if="items.length === 0" key="empty" :description="t('error.monitor.empty')" :image-size="46" />
      <div v-else key="list" class="error-monitor-list">
        <div v-for="item in items" :key="item.id" class="error-monitor-item">
          <el-tag size="small" :type="tagType(item.level)" class="error-monitor-tag">
            {{ t(`error.monitor.levels.${item.level}`) }}
          </el-tag>
          <div class="error-monitor-body">
            <span class="error-monitor-msg">
              {{ item.message }}
              <span v-if="item.count > 1" class="error-monitor-multi">(×{{ item.count }})</span>
            </span>
            <span class="error-monitor-time">
              {{ t('error.monitor.source', { source: t(`error.monitor.sources.${item.source}`) }) }} ·
              {{ formatTime(item.time) }}
            </span>
            <!-- b124：后端 trace_id / X-Request-Id —— 报障时用户可直接复制给运维定位请求 -->
            <span v-if="item.traceId" class="error-monitor-trace" :data-trace-id="item.traceId">
              {{ t('error.monitor.traceLabel') }}:
              <code class="error-monitor-trace-id">{{ item.traceId }}</code>
              <el-button
                link
                type="primary"
                size="small"
                class="error-monitor-copy"
                :aria-label="t('error.monitor.copyTraceAria', { id: item.traceId })"
                v-copyText="item.traceId"
                v-copyText:callback="onTraceCopied"
              >
                {{ t('common.copy') }}
              </el-button>
            </span>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 直达明细页（UX-3）：聚合窗只显示缓冲区，完整列表/筛选在前端异常页 -->
    <div class="error-monitor-footer">
      <el-button link type="primary" size="small" @click="goDetail">
        {{ t('error.monitor.viewAll') }}
      </el-button>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import router from '@/router'
import { errorHub, type ErrorLevel, type MonitorIssue } from '@/utils/errorHub'
import { activateDecorativeByKeyboard } from '@/utils/keyboard'

const { t } = useI18n()

const items = ref<MonitorIssue[]>([])
const total = computed(() => items.value.length)
// 角标展示“待处理问题总数”，红色只表示“其中至少有一条错误”。
// 旧实现有错误时只显示错误条数：2 条警告显示 2，再来 1 条错误反而变成 1，
// 总数倒退且漏掉警告；读屏 aria 却仍说“错误或警告”，与可见角标不一致。
const hasError = computed(() => items.value.some((i: MonitorIssue) => i.level === 'error'))

let unsubscribe: (() => void) | null = null
onMounted(() => {
  unsubscribe = errorHub.subscribe((list: MonitorIssue[]) => {
    items.value = list
  })
})
onUnmounted(() => {
  unsubscribe?.()
  unsubscribe = null
})

function clear(): void {
  errorHub.clear()
}

/** b124：复制结局必须按真实结果提示（copyText 返回 false 时不得报"复制成功"） */
function onTraceCopied(ok: boolean): void {
  if (ok) ElMessage.success(t('common.copySuccess'))
  else ElMessage.error(t('common.copyFail'))
}

/** UX-3：直达前端异常明细页（列表/筛选/设备分桶在该页） */
function goDetail(): void {
  // b123：router 已由 main/permission 静态导入（始终在初始依赖图里），
  // `import('@/router')` 不可能成为独立 chunk——构建器实测报 INEFFECTIVE_DYNAMIC_IMPORT
  // （b72 那句"router chunk 动态加载失败"的前提不成立，catch 永远走不到）。
  // 真正会失败的是导航本身（守卫中止 / 目标组件解析失败），所以判据锚在 push 上：
  // 失败仍给可见反馈并整页兜底跳转（同源路由，无外跳面）。
  router.push('/monitor/frontendError').catch(() => {
    ElMessage.error(t('common.requestFailed'))
    window.location.assign('/monitor/frontendError')
  })
}

function tagType(level: ErrorLevel): 'danger' | 'warning' | 'info' {
  if (level === 'error') return 'danger'
  if (level === 'warning') return 'warning'
  return 'info'
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
</script>

<style scoped>
.error-monitor-footer {
  border-top: 1px solid var(--el-border-color-light, #e4e7ed);
  margin-top: 8px;
  padding: 6px 4px 0;
  text-align: center;
}

.error-monitor-trigger {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.error-monitor-trigger :deep(.el-icon) {
  font-size: 19px;
}

.error-monitor-badge {
  position: absolute;
  top: 0;
  right: -2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--el-color-warning);
  color: #fff;
  /* b180 / a11y 全量：角标数字 10px 被"正文文本字号≥12px"规则判违规（/system/menu 实测）。
     提到 12px 后仍落在 16px 高、min-width 16px 的圆形角标内（12px 字 + 左右各 4px padding
     ≈ 15px），布局不变、可读性提升——不放宽判据、不豁免，直接修样式。 */
  font-size: 12px;
  line-height: 16px;
  text-align: center;
  box-sizing: border-box;
}

.error-monitor-badge.is-error {
  background: var(--el-color-danger);
}

.error-monitor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.error-monitor-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--el-text-color-primary);
}

.error-monitor-clear {
  font-size: 12px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.error-monitor-clear:hover {
  opacity: 0.8;
}

.error-monitor-list {
  max-height: 320px;
  overflow-y: auto;
}

.error-monitor-item {
  display: flex;
  gap: 8px;
  padding: 8px 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.error-monitor-item:last-child {
  border-bottom: none;
}

.error-monitor-tag {
  flex-shrink: 0;
  margin-top: 1px;
}

.error-monitor-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.error-monitor-msg {
  font-size: 13px;
  color: var(--el-text-color-primary);
  word-break: break-all;
  overflow-wrap: anywhere;
}

.error-monitor-multi {
  color: var(--el-text-color-secondary);
}

.error-monitor-time {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.error-monitor-trace {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.error-monitor-trace-id {
  font-family: var(--el-font-family-mono, monospace);
  overflow-wrap: anywhere;
}

.error-monitor-copy {
  font-size: 11px;
}
</style>
