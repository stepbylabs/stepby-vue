<template>
  <el-card shadow="never">
    <template #header>
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-3">
          <span>
            <el-icon><Message /></el-icon>
            {{ t('profile.messages.title') }}
          </span>
          <el-tag v-if="unreadCount > 0" type="danger" size="small" data-test="my-messages-unread-count">
            {{ t('profile.messages.unreadCount', { count: unreadCount }) }}
          </el-tag>
        </div>
        <el-button
          type="primary"
          link
          :loading="markingAll"
          :disabled="!hasUnread || loading"
          data-test="my-messages-mark-all"
          @click="handleMarkAll"
        >
          {{ t('profile.messages.markAll') }}
        </el-button>
      </div>
    </template>

    <el-alert :title="t('profile.messages.tip')" type="info" :closable="false" show-icon class="mb15" />

    <!-- 读失败必须与空态区分并给重试入口（b133 同口径） -->
    <el-alert
      v-if="loadFailed"
      type="error"
      :closable="false"
      show-icon
      class="mb15"
      data-test="my-messages-load-error"
    >
      <div class="flex items-center gap-3">
        <span>{{ t('profile.messages.loadFailed') }}</span>
        <el-button link type="primary" :disabled="loading" @click="refreshAll">{{ t('common.retry') }}</el-button>
      </div>
    </el-alert>

    <div v-loading="loading" class="my-messages-body">
      <el-empty
        v-if="!loading && !loadFailed && list.length === 0"
        :description="t('profile.messages.empty')"
        data-test="my-messages-empty"
      />
      <ul v-else-if="list.length > 0" class="message-list">
        <li
          v-for="item in list"
          :key="item.logId"
          class="message-item"
          :class="{ 'is-unread': !item.isRead }"
          role="button"
          tabindex="0"
          :aria-label="item.subject || t('profile.messages.noSubject')"
          :data-test="`my-message-${item.logId}`"
          @click="openMessage(item)"
          @keydown.enter.prevent="openMessage(item)"
          @keydown.space.prevent="openMessage(item)"
        >
          <span v-if="!item.isRead" class="unread-dot" :aria-label="t('profile.messages.unread')" />
          <div class="message-main">
            <div class="message-subject">{{ item.subject || t('profile.messages.noSubject') }}</div>
            <div class="message-preview">{{ item.content || '' }}</div>
          </div>
          <div class="message-meta">
            <span class="message-time">{{ parseTime(item.sendTime || item.createTime) }}</span>
            <el-tag size="small" :type="item.isRead ? 'info' : 'danger'">
              {{ item.isRead ? t('profile.messages.read') : t('profile.messages.unread') }}
            </el-tag>
          </div>
        </li>
      </ul>
    </div>

    <div v-if="total > 0" class="flex justify-end mt15">
      <el-pagination
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        :current-page="pageNum"
        :page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </div>

    <el-dialog v-model="detailVisible" :title="t('profile.messages.detailTitle')" width="560px" append-to-body>
      <template v-if="activeMessage">
        <h3 class="detail-subject">{{ activeMessage.subject || t('profile.messages.noSubject') }}</h3>
        <div class="detail-meta">
          <span>
            {{ t('profile.messages.sendTime') }}：{{ parseTime(activeMessage.sendTime || activeMessage.createTime) }}
          </span>
          <span>
            {{ t('profile.messages.status') }}：{{
              activeMessage.isRead ? t('profile.messages.read') : t('profile.messages.unread')
            }}
          </span>
        </div>
        <div class="detail-content">{{ activeMessage.content || '' }}</div>
      </template>
      <template #footer>
        <el-button @click="detailVisible = false">{{ t('profile.messages.close') }}</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts" name="ProfileMessages">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { parseTime } from '@/utils/stepby'
import { createLatestGuard } from '@/composables/latestRequest'
import { useActivatedEvents } from '@/composables/useActivatedEvents'
import { wsService } from '@/utils/websocket'
import { getMyMessageUnreadCount, listMyMessages, markAllMyMessagesRead, markMyMessagesRead } from '@/api/system/msg'
import type { MyMessageItem } from '@/types'

const { t } = useI18n()

const loading = ref(false)
const loadFailed = ref(false)
const list = ref<MyMessageItem[]>([])
const total = ref(0)
const pageNum = ref(1)
const pageSize = ref(10)
const unreadCount = ref(0)
const markingAll = ref(false)
const detailVisible = ref(false)
const activeMessage = ref<MyMessageItem | null>(null)
// 列表/未读数各自用最新请求原语（b119）：快速翻页或连点刷新时，
// 迟到的旧响应不得覆盖新页码/新计数，也不得提前熄灭 loading。
const listGuard = createLatestGuard()
const unreadGuard = createLatestGuard()

const hasUnread = computed(() => unreadCount.value > 0 || list.value.some((item) => !item.isRead))

async function loadUnread(): Promise<void> {
  const ticket = unreadGuard.begin()
  try {
    const res = await getMyMessageUnreadCount()
    if (!unreadGuard.isCurrent(ticket)) return
    unreadCount.value = Number(res.data?.unreadCount ?? 0)
  } catch {
    // 未读数读取失败不阻断列表；下一次打开页面/刷新会重取
  }
}

async function loadList(): Promise<void> {
  const ticket = listGuard.begin()
  loading.value = true
  loadFailed.value = false
  try {
    const res = await listMyMessages({ pageNum: pageNum.value, pageSize: pageSize.value })
    if (!listGuard.isCurrent(ticket)) return
    list.value = Array.isArray(res.rows) ? res.rows : []
    total.value = Number(res.total ?? 0)
  } catch {
    if (!listGuard.isCurrent(ticket)) return
    // 拦截器已提示；失败态与空态必须可区分，且保留重试入口
    loadFailed.value = true
    list.value = []
    total.value = 0
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

async function refreshAll(): Promise<void> {
  await Promise.allSettled([loadList(), loadUnread()])
}

function handlePageChange(page: number): void {
  pageNum.value = page
  void loadList()
}

function handleSizeChange(size: number): void {
  pageSize.value = size
  pageNum.value = 1
  void loadList()
}

async function markRead(item: MyMessageItem): Promise<void> {
  if (item.isRead) return
  try {
    const res = await markMyMessagesRead(item.logId)
    const affected = Number(res.data ?? 0)
    item.isRead = true
    item.readTime = item.readTime ?? new Date().toISOString()
    if (affected > 0) {
      unreadCount.value = Math.max(0, unreadCount.value - affected)
    } else {
      // 并发会话已先标已读：本行仍应对齐服务端事实，未读数回读权威值
      void loadUnread()
    }
  } catch {
    // 拦截器已提示；保持未读态，允许用户再次点击重试
  }
}

function openMessage(item: MyMessageItem): void {
  activeMessage.value = item
  detailVisible.value = true
  if (!item.isRead) {
    void markRead(item)
  }
}

async function handleMarkAll(): Promise<void> {
  if (markingAll.value || !hasUnread.value) return
  markingAll.value = true
  try {
    const res = await markAllMyMessagesRead()
    const affected = Number(res.data ?? 0)
    // read-all 成功后服务端该用户已无未读：affected=0 表示其它会话已先标完，
    // 本地列表同样是陈旧视图，须一并转已读而不是留着红点
    const nowIso = new Date().toISOString()
    list.value.forEach((item) => {
      if (!item.isRead) {
        item.isRead = true
        item.readTime = item.readTime ?? nowIso
      }
    })
    unreadCount.value = 0
    if (affected > 0) {
      ElMessage.success(t('profile.messages.markAllSuccess', { count: affected }))
    } else {
      void loadList()
    }
  } catch {
    // 拦截器已提示；不改本地状态，避免把失败的标记显示成已读
  } finally {
    markingAll.value = false
  }
}

// b679：站内信真实送达后仅推送「有变化」提示帧，这里回源拉取未读数与列表（权威值由登录态接口给）
const { guard } = useActivatedEvents()
const handleSiteMessage = guard('siteMessage', () => {
  void loadUnread()
  void loadList()
})

onMounted(() => {
  wsService.on('siteMessage', handleSiteMessage)
  void refreshAll()
})

onUnmounted(() => {
  wsService.off('siteMessage', handleSiteMessage)
})
</script>

<style scoped>
.mb15 {
  margin-bottom: 15px;
}

.mt15 {
  margin-top: 15px;
}

.my-messages-body {
  min-height: 80px;
}

.message-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.message-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter, #ebeef5);
  cursor: pointer;
  transition: background-color 0.2s;
}

.message-item:hover,
.message-item:focus-visible {
  background-color: var(--el-fill-color-light, #f5f7fa);
  outline: none;
}

.message-item.is-unread .message-subject {
  font-weight: 600;
  color: var(--el-text-color-primary, #303133);
}

.unread-dot {
  width: 8px;
  height: 8px;
  margin-top: 7px;
  border-radius: 50%;
  background-color: var(--el-color-danger, #f56c6c);
  flex-shrink: 0;
}

.message-main {
  flex: 1;
  min-width: 0;
}

.message-subject {
  color: var(--el-text-color-regular, #606266);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.message-preview {
  margin-top: 4px;
  color: var(--el-text-color-secondary, #909399);
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.message-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.detail-subject {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 600;
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.detail-content {
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.7;
  color: var(--el-text-color-primary, #303133);
}
</style>
