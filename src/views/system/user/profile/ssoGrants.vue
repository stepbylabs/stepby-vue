<template>
  <el-card shadow="never">
    <template #header>
      <div class="flex items-center gap-3">
        <span>
          <el-icon><Key /></el-icon>
          {{ t('sso.grants.title') }}
        </span>
        <el-tooltip :content="t('sso.grants.tip')">
          <el-icon class="cursor-pointer text-text-secondary"><QuestionFilled /></el-icon>
        </el-tooltip>
      </div>
    </template>

    <el-alert :title="t('sso.grants.tip')" type="info" :closable="false" show-icon class="mb15" />

    <div v-loading="loading" class="grant-list">
      <template v-if="grants.length > 0">
        <div v-for="g in grants" :key="g.clientId" class="grant-item flex items-center justify-between">
          <div class="flex items-center gap-[12px]">
            <el-avatar :size="36">{{ g.clientName.charAt(0).toUpperCase() }}</el-avatar>
            <div>
              <div class="grant-name">{{ g.clientName }}</div>
              <div class="grant-meta text-text-secondary">
                <span class="grant-client-id">{{ g.clientId }}</span>
                <span>· {{ scopeText(g.scopes) }}</span>
                <span v-if="g.consentedAt">
                  · {{ t('sso.grants.column.consentedAt') }}: {{ parseTime(g.consentedAt) }}
                </span>
              </div>
            </div>
          </div>
          <el-button
            type="danger"
            plain
            size="small"
            :loading="revokingIds.includes(g.clientId)"
            @click="handleRevoke(g)"
          >
            {{ t('sso.grants.revoke') }}
          </el-button>
        </div>
      </template>

      <ListEmpty v-if="loading === false && grants.length === 0" :load-error="loadError" @retry="load">
        <el-empty :description="t('sso.grants.empty')" />
      </ListEmpty>
    </div>
  </el-card>
</template>

<script setup lang="ts" name="SsoGrants">
import { ElMessage, ElMessageBox } from 'element-plus'
import { listSsoGrants, revokeSsoGrant } from '@/api/sso'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import type { SsoGrant } from '@/types'

// SSO「已授权应用」（v4-R8 自助撤销授权）：
// client_name 为同意时快照；撤销 = 软删同意记录 + 服务端级联吊销该应用名下全部访问令牌。
const { t } = useI18n()
const loading = ref(false)
// b611：重试按钮连点同步单飞；在途旧轮的失败不得清空新轮刚刷出的授权列表
const loadGuard = createLatestGuard()
// b102：失败态与"暂无授权"必须可分（原实现 catch 静默，失败渲染成"暂无"）
const loadError = ref(false)
const grants = ref<SsoGrant[]>([])
/**
 * 撤销授权的**同步**互斥闸（b152 F5）：占位必须早于 `confirm()`。
 *
 * 原先 `revoking` 在确认通过之后才置位 ⇒ 连点两次时两个确认框都已弹出、都还没占闸，
 * 各自确认就是两次撤销（第二次服务端回 4xx，用户在一次已经成功的操作后面看到错误）。
 * 类型按声明取（`SsoGrant.clientId`），不靠调用点猜——猜错会在 `guarded` 的形参上编译失败。
 * 在途标记取守卫的 `runningIds`（它在 `guarded` 自己的 try/finally 里维护；页面再叠一份
 * 私有 ref 就是第二份实现，且那份没有 catch 的 try 会让失败拒绝从 thunk 逸出）。
 */
const { guarded: guardRevoke, runningIds: revokingIds } = useRowActionGuard<SsoGrant['clientId']>((clientId, e) => {
  // 提示由请求拦截器统一给出；这里只留可归因的 DEV 日志，列表必须继续可操作
  if (import.meta.env.DEV) console.error('[ssoGrants] revoke failed:', clientId, e)
})

function scopeText(scopes: string[]): string {
  if (!scopes || scopes.length === 0) return t('sso.grants.scopeAll')
  return scopes.join(' · ')
}

async function load(): Promise<void> {
  if (loading.value) return
  const ticket = loadGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const res = await listSsoGrants()
    if (!loadGuard.isCurrent(ticket)) return
    grants.value = res.data || []
  } catch {
    if (!loadGuard.isCurrent(ticket)) return
    // 错误提示由响应拦截器统一弹出；页面侧负责把失败渲染成失败态（含重试）。
    // b326：清空行集让 #empty 槽渲染 ListEmpty 失败态（无分页页，无需归零 total）。
    loadError.value = true
    grants.value = []
  } finally {
    if (loadGuard.isCurrent(ticket)) loading.value = false
  }
}

function handleRevoke(g: SsoGrant): void {
  void guardRevoke(
    g.clientId,
    () =>
      ElMessageBox.confirm(t('sso.grants.revokeConfirm', { name: g.clientName }), t('common.warning'), {
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
        type: 'warning'
      }),
    async () => {
      await revokeSsoGrant(g.clientId)
      ElMessage.success(t('sso.grants.revoked'))
      load()
    }
  )
}

onMounted(load)
</script>

<style lang="scss" scoped>
.grant-item {
  padding: 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.grant-item:last-child {
  border-bottom: none;
}
.grant-name {
  font-weight: 600;
}
.grant-meta {
  font-size: 12px;
  margin-top: 2px;
}
.grant-client-id {
  font-family: monospace;
}
</style>
