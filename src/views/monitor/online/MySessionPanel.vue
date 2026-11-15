<template>
  <div class="my-session-panel">
    <!-- 顶部信息卡片 -->
    <el-row :gutter="16" class="summary-cards mb-4">
      <el-col :xs="24" :sm="12" :md="8">
        <el-card shadow="hover" class="summary-card summary-active flex items-center p-5 rounded-lg">
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4">
            <svg-icon icon-class="online" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-text-secondary mb-1.5">{{ t('mySession.activeCount') }}</div>
            <div class="summary-value font-semibold text-text-primary leading-tight">{{ sessionList.length }}</div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 break-all">{{ t('mySession.activeTip') }}</div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="8">
        <el-card shadow="hover" class="summary-card summary-current flex items-center p-5 rounded-lg">
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4">
            <svg-icon icon-class="user" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-text-secondary mb-1.5">{{ t('mySession.currentSession') }}</div>
            <div class="summary-value font-semibold text-text-primary leading-tight">{{ userStore.name }}</div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 break-all">{{ currentSessionInfo }}</div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="8">
        <el-card shadow="hover" class="summary-card summary-security flex items-center p-5 rounded-lg">
          <div class="summary-icon w-14 h-14 rounded-full flex items-center justify-center mr-4">
            <svg-icon icon-class="bug" />
          </div>
          <div class="summary-meta flex-1">
            <div class="summary-label text-text-secondary mb-1.5">{{ t('mySession.securityStatus') }}</div>
            <div class="summary-value font-semibold text-text-primary leading-tight">{{ securityStatus }}</div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 break-all">{{ securityTip }}</div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 安全提醒 -->
    <Transition mode="out-in" name="fade">
      <el-alert
        v-if="hasOtherSession"
        key="other-session"
        :title="t('mySession.otherSessionAlert')"
        :description="t('mySession.otherSessionAlertDesc')"
        type="warning"
        show-icon
        :closable="false"
        class="security-banner mb-4"
      />
      <el-alert
        v-else
        key="only-session"
        :title="t('mySession.onlySessionAlert')"
        type="success"
        show-icon
        :closable="false"
        class="security-banner mb-4"
      />
    </Transition>

    <!-- 操作工具栏 -->
    <el-card shadow="never" class="toolbar-card mb-4">
      <div class="toolbar flex justify-between items-center flex-wrap gap-3">
        <div class="toolbar-left flex items-center gap-2 flex-wrap">
          <el-input
            v-model="queryParams.ipaddr"
            :placeholder="t('mySession.searchIp')"
            :maxlength="50"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            @clear="handleQuery"
          />
          <el-button @click="handleQuery">
            <svg-icon icon-class="search" />
            {{ t('common.search') }}
          </el-button>
          <el-button @click="resetQuery">
            <svg-icon icon-class="refresh" />
            {{ t('common.reset') }}
          </el-button>
        </div>
        <div class="toolbar-right flex items-center gap-2 flex-wrap">
          <el-button type="primary" @click="getList">
            <svg-icon icon-class="refresh" />
            {{ t('common.refresh') }}
          </el-button>
        </div>
      </div>
    </el-card>

    <!-- 会话列表 -->
    <el-alert
      v-if="degradedIdentification"
      type="warning"
      :closable="true"
      show-icon
      class="mb10"
      :title="t('mySession.degradedHint')"
    />
    <el-card shadow="never" class="list-card" v-loading="loading">
      <el-table :data="filteredSessions">
        <el-table-column :label="t('mySession.colStatus')" width="120">
          <template #default="{ row }">
            <el-tag v-if="isCurrentSession(row as SessionRow)" type="success" size="small" effect="dark">
              {{ t('mySession.currentTag') }}
            </el-tag>
            <el-tag v-else type="info" size="small">
              {{ t('mySession.otherTag') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="ipaddr" :label="t('mySession.colIp')" width="140" />
        <el-table-column prop="loginLocation" :label="t('mySession.colLocation')" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.loginLocation || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="browser" :label="t('mySession.colBrowser')" min-width="140" show-overflow-tooltip />
        <el-table-column prop="os" :label="t('mySession.colOs')" min-width="160" show-overflow-tooltip />
        <el-table-column :label="t('mySession.colLoginTime')" width="170">
          <template #default="{ row }">
            {{ formatTime(row.loginTime) }}
          </template>
        </el-table-column>
        <template #empty>
          <list-empty :load-error="loadError" @retry="getList" />
        </template>
        <el-table-column :label="t('common.column.operation')" width="120" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="!isCurrentSession(row as SessionRow)"
              type="danger"
              link
              size="small"
              :loading="logoutRunning.includes(row.tokenId)"
              @click="handleForceLogout(row as SessionRow)"
            >
              {{ t('mySession.logout') }}
            </el-button>
            <span v-else class="current-text text-xs text-text-secondary">{{ t('mySession.currentTag') }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import useUserStore from '@/store/modules/user'
import { listMySessions as listOnline, logoutMySession as forceLogout } from '@/api/monitor/online'
import type { SysUserOnline } from '@/types'
import { getToken } from '@/utils/auth'
import { identifyToken } from '@/utils/sessionToken'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'

const { t } = useI18n()
const userStore = useUserStore()

interface SessionRow {
  tokenId: string
  deptName: string
  userName: string
  ipaddr: string
  loginLocation: string
  browser: string
  os: string
  loginTime: number
}

// 接口的 SysUserOnline 各字段皆可空，本组件按必填展示态消费：
// 缺字段一律归一为空串/0，不放宽 SessionRow 的业务字段类型。
function toSessionRow(row: SysUserOnline): SessionRow {
  return {
    tokenId: row.tokenId ?? '',
    deptName: row.deptName ?? '',
    userName: row.userName ?? '',
    ipaddr: row.ipaddr ?? '',
    loginLocation: row.loginLocation ?? '',
    browser: row.browser ?? '',
    os: row.os ?? '',
    loginTime: row.loginTime ?? 0
  }
}

const loading = ref(false)
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref(false)
const sessionList = shallowRef<SessionRow[]>([])
const currentTokenHash = ref<string>('')

const queryParams = reactive({
  ipaddr: undefined as string | undefined,
  userName: undefined as string | undefined
})

// 获取当前用户的 token 哈希（从 cookie 中的 token 计算 SHA-256）
// 降级：在不支持 crypto.subtle 的环境（如非 https）下取 token 末 8 位作为标识。
// v5-E7：降级标识为弱匹配（两个 token 末 8 位理论上可碰撞），置 degraded 标志，
// 模板展示提示条——建议在 https 环境使用以获得精确的当前会话识别。
const degradedIdentification = ref(false)

async function computeTokenHash(token: string): Promise<string> {
  // b124：能力缺失与"能力被拒绝"同一档——`subtle.digest` 是 Promise，
  // `if (!subtle)` 挡不住它的拒绝（见 utils/sessionToken 的模块说明）。
  const { hash, degraded } = await identifyToken(token, window.crypto?.subtle)
  if (degraded) degradedIdentification.value = true
  return hash
}

// 判断是否为当前会话
function isCurrentSession(row: SessionRow): boolean {
  return row.tokenId === currentTokenHash.value
}

// 当前会话信息
const currentSessionInfo = computed(() => {
  const current = sessionList.value.find((s: SessionRow) => isCurrentSession(s))
  if (!current) return '-'
  return `${current.browser} · ${current.ipaddr}`
})

// 是否有其他会话
const hasOtherSession = computed(() => {
  return sessionList.value.filter((s: SessionRow) => !isCurrentSession(s)).length > 0
})

// 安全状态
const securityStatus = computed(() => {
  const others = sessionList.value.filter((s: SessionRow) => !isCurrentSession(s))
  if (others.length === 0) return t('mySession.secureGood')
  if (others.length <= 1) return t('mySession.secureNormal')
  return t('mySession.secureWarn')
})

const securityTip = computed(() => {
  const others = sessionList.value.filter((s: SessionRow) => !isCurrentSession(s))
  if (others.length === 0) return t('mySession.secureGoodTip')
  if (others.length <= 1) return t('mySession.secureNormalTip')
  return t('mySession.secureWarnTip', { count: others.length })
})

// 过滤后的会话列表（接口已按 userName 过滤，前端只处理 IP 搜索）
const filteredSessions = computed(() => {
  let list = sessionList.value
  if (queryParams.ipaddr) {
    list = list.filter((s: SessionRow) => s.ipaddr.includes(queryParams.ipaddr!))
  }
  return list
})

// 格式化时间
function formatTime(timestamp: number): string {
  if (!timestamp) return '-'
  const date = new Date(timestamp)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

// 获取会话列表
// 请求守卫（b119 单一实现）：silentRefresh 与手动刷新并发时，旧请求结果不覆盖新请求结果
const requestGuard = createLatestGuard()
async function getList() {
  loading.value = true
  const ticket = requestGuard.begin()
  try {
    const token = getToken() as string
    if (token && !currentTokenHash.value) {
      currentTokenHash.value = await computeTokenHash(token)
    }
    const res = await listOnline({ ipaddr: undefined, userName: userStore.name })
    // 仅当本次请求是最新的才更新结果，避免旧请求覆盖新请求
    if (requestGuard.isCurrent(ticket)) {
      loadError.value = false
      sessionList.value = (res.rows || []).map(toSessionRow)
    }
  } catch {
    // 失败必须与"没有其它会话"可区分（b105）；仅最新请求可改状态，旧请求的失败不得污染
    if (requestGuard.isCurrent(ticket)) {
      loadError.value = true
      sessionList.value = []
    }
  } finally {
    if (requestGuard.isCurrent(ticket)) {
      loading.value = false
    }
  }
}

// P1-5：接入 useAutoRefresh（读取用户偏好 autoRefreshInterval，标签页隐藏时自动暂停）
// 静默刷新：不显示 loading，避免周期性闪烁
async function silentRefresh() {
  const ticket = requestGuard.begin()
  try {
    const res = await listOnline({ ipaddr: undefined, userName: userStore.name })
    if (requestGuard.isCurrent(ticket)) {
      loadError.value = false
      sessionList.value = (res.rows || []).map(toSessionRow)
    }
  } catch {
    // 静默刷新失败不打扰用户：保留上一次成功的数据与状态（不置 loadError）
  }
}

// 查询
function handleQuery() {
  getList()
}

// 重置
function resetQuery() {
  queryParams.ipaddr = undefined
  getList()
}

// 强退其他会话
/**
 * 同步互斥闸（b152 F5）：占位必须早于确认框。
 *
 * 原先 `logoutTokenId` 在 `await modal.confirm(...)` **之后**才置位，它只是按钮 loading，
 * 挡不住第二次点击——两次点击各弹一个框，各自确认就是两次强退（第二次回 4xx，
 * 而用户看到的是「撤销失败」，其实第一条已经真的撤掉了）。
 *
 * 在途标记一律取守卫的 `runningIds`：它在 `guarded` 自己的 try/finally 里维护，
 * 页面再叠一个私有 ref + `try/finally` 就是第二份实现（必漂），而且那份 try 没有 catch
 * ⇒ 请求失败时拒绝会从 thunk 里逸出（`asyncApiRejection` 守卫判的正是这一族）。
 */
const { guarded: guardLogout, runningIds: logoutRunning } = useRowActionGuard<string>((tokenId, e) => {
  // 拦截器已提示；这里只留可归因的 DEV 日志，面板必须继续可操作
  if (import.meta.env.DEV) console.error('[mySession] force logout failed:', tokenId, e)
})

function handleForceLogout(row: SessionRow): void {
  const tokenId = row.tokenId
  if (!tokenId) return
  void guardLogout(
    tokenId,
    () => modal.confirm(t('mySession.logoutConfirm', { ip: row.ipaddr, browser: row.browser })),
    async () => {
      await forceLogout(tokenId)
      modal.msgSuccess(t('mySession.logoutSuccess'))
      await getList()
    }
  )
}

onMounted(() => {
  getList()
})

// P1-5：自动刷新由 useAutoRefresh 统一管理（用户偏好 + 可见性暂停 + 自动清理）
useAutoRefresh(() => silentRefresh())
</script>

<style lang="scss" scoped>
.summary-card {
  transition: all 0.3s ease;

  &:hover {
    transform: translateY(-2px);
  }

  .summary-icon {
    font-size: 28px;
    color: var(--el-color-white);
  }

  .summary-label {
    font-size: 13px;
  }

  .summary-value {
    font-size: 22px;
  }

  &.summary-active .summary-icon {
    background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-light-3));
  }

  &.summary-current .summary-icon {
    background: linear-gradient(135deg, var(--el-color-success), var(--el-color-success-light-3));
  }

  &.summary-security .summary-icon {
    background: linear-gradient(135deg, var(--el-color-warning), var(--el-color-warning-light-3));
  }
}

@media screen and (max-width: 768px) {
  .toolbar {
    flex-direction: column;
    align-items: stretch !important;
  }
}

// 暗色模式适配
:deep(html.dark) .summary-value {
  color: var(--el-text-color-primary);
}

:deep(html.dark) .summary-label,
:deep(html.dark) .summary-sub {
  color: var(--el-text-color-secondary);
}

:deep(html.dark) .current-text {
  color: var(--el-text-color-secondary);
}
</style>
