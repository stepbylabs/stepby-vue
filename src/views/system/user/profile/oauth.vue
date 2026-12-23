<template>
  <el-card shadow="never">
    <template #header>
      <div class="flex items-center gap-3">
        <span>
          <el-icon><Connection /></el-icon>
          {{ t('oauth.bindManagement') }}
        </span>
        <el-tooltip :content="t('oauth.tip.myBindings')">
          <el-icon class="cursor-pointer text-text-secondary"><QuestionFilled /></el-icon>
        </el-tooltip>
      </div>
    </template>

    <el-alert :title="t('oauth.tip.myBindings')" type="info" :closable="false" show-icon class="mb15" />

    <div v-loading="loading" class="binding-list">
      <template v-if="bindingList.length > 0">
        <div v-for="b in bindingList" :key="b.provider" class="binding-item flex items-center justify-between">
          <div class="flex items-center gap-[12px]">
            <svg-icon :icon-class="oauthIcon(b.provider)" class="provider-icon" />
            <div>
              <div class="provider-name">{{ b.providerName }}</div>
              <div class="provider-meta text-text-secondary">
                <span v-if="b.nickname">{{ b.nickname }}</span>
                <span v-if="b.email">· {{ b.email }}</span>
                <span v-if="b.lastLoginTime">
                  · {{ t('oauth.column.lastLoginTime') }}: {{ parseTime(b.lastLoginTime) }}
                </span>
              </div>
            </div>
          </div>
          <el-button
            type="danger"
            plain
            size="small"
            :loading="unbindingIds.includes(b.provider)"
            @click="handleUnbind(b)"
          >
            {{ t('oauth.action.unbind') }}
          </el-button>
        </div>
      </template>

      <!-- 可绑定的启用提供商（尚未绑定当前账号） -->
      <template v-if="availableProviders.length > 0">
        <el-divider content-position="left">
          <span class="divider-text">{{ t('oauth.providerList') }}</span>
        </el-divider>
        <div class="flex flex-wrap gap-[12px]">
          <el-button
            v-for="p in availableProviders"
            :key="p.providerCode"
            :loading="binding === p.providerCode"
            @click="handleBind(p)"
          >
            <svg-icon :icon-class="oauthIcon(p.providerCode)" class="provider-icon sm" />
            {{ p.providerName }}
          </el-button>
        </div>
      </template>

      <ListEmpty
        v-if="loading === false && bindingList.length === 0 && availableProviders.length === 0"
        :load-error="loadError"
        @retry="load"
      >
        <el-empty :description="t('oauth.tip.empty')" />
      </ListEmpty>
    </div>
  </el-card>
</template>

<script setup lang="ts" name="OauthBinding">
import { ElMessage, ElMessageBox } from 'element-plus'
import { listMyBindings, listEnabledProviders, getAuthorizeUrl, unbindOauth } from '@/api/oauth'
import type { MyOauthBinding, EnabledOauthProvider } from '@/types/api/oauth'
import { errorHub } from '@/utils/errorHub'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'

const { t } = useI18n()
const loading = ref(false)
// b611：重试按钮连点必须同步单飞；在途旧轮的成功/失败都不得覆盖新轮已落地的绑定面
const loadGuard = createLatestGuard()
// b102：失败态与"没有可绑定的第三方"必须可分
const loadError = ref(false)
const bindingList = ref<MyOauthBinding[]>([])
const allProviders = ref<EnabledOauthProvider[]>([])
const binding = ref('')
/**
 * 解绑的**同步**互斥闸（b152 F5）：占位必须早于 `confirm()`。
 *
 * 原先 `unbinding` 在确认通过之后才置位 ⇒ 连点两次会弹两个确认框，各自确认就是两次
 * `DELETE /oauth2/unbind`（第二次回 4xx，用户在一次成功的解绑后面看到错误）。
 * 在途标记取守卫的 `runningIds`：它在 `guarded` 自己的 try/finally 里维护，页面再叠一份
 * 私有 ref + `try/finally` 既是第二份实现（必漂），那份 try 没有 catch 还会让请求失败时
 * 拒绝从 thunk 里逸出（`asyncApiRejection` 守卫判的正是这一族）。
 */
const { guarded: guardUnbind, runningIds: unbindingIds } = useRowActionGuard<string>((provider, e) => {
  // 提示由请求拦截器统一给出；这里只留可归因的 DEV 日志，页面必须继续可用
  if (import.meta.env.DEV) console.error('[oauth] unbind failed:', provider, e)
})

const availableProviders = computed(() => {
  const bound = new Set(bindingList.value.map((b: MyOauthBinding) => b.provider))
  return allProviders.value.filter((p: EnabledOauthProvider) => !bound.has(p.providerCode))
})

// 提供商编码 → 图标名
function oauthIcon(providerCode: string): string {
  switch (providerCode) {
    case 'github':
      return 'github'
    case 'gitee':
      return 'gitee'
    case 'wecom':
      return 'wecom'
    default:
      return 'user'
  }
}

async function load(): Promise<void> {
  if (loading.value) return
  const ticket = loadGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const [bindingsRes, providersRes] = await Promise.all([listMyBindings(), listEnabledProviders()])
    if (!loadGuard.isCurrent(ticket)) return
    bindingList.value = bindingsRes.data || []
    allProviders.value = providersRes.data || []
  } catch {
    if (!loadGuard.isCurrent(ticket)) return
    // 两路里任一失败 ⇒ 整个"绑定面"不可信（不能只显示一半），渲染失败态 + 重试。
    // b326：清空两路行集让 #empty 槽渲染 ListEmpty 失败态（无分页页，无需归零 total）。
    loadError.value = true
    bindingList.value = []
    allProviders.value = []
  } finally {
    if (loadGuard.isCurrent(ticket)) loading.value = false
  }
}

// 发起绑定：生成授权 URL 后跳转第三方，回调落地 /oauth-login 用当前登录态直接绑定
function handleBind(p: EnabledOauthProvider): void {
  if (binding.value) return
  binding.value = p.providerCode
  getAuthorizeUrl(p.providerCode)
    .then((res) => {
      const authorizeUrl = res.data?.authorizeUrl
      if (authorizeUrl) {
        // 携带 redirect 返回到个人中心绑定页
        window.location.href = authorizeUrl
      } else {
        errorHub.report('error', 'other', t('oauth.error.authorizeFailed'))
      }
    })
    .catch(() => errorHub.report('error', 'other', t('oauth.error.authorizeFailed')))
    .finally(() => {
      binding.value = ''
    })
}

// 解绑：若为唯一第三方绑定则给出更强警告
function handleUnbind(b: MyOauthBinding): void {
  const isLast = bindingList.value.length === 1
  const message = isLast ? t('oauth.tip.unbindSelfLast') : t('oauth.tip.unbindConfirm')
  void guardUnbind(
    b.provider,
    () =>
      ElMessageBox.confirm(message, t('common.warning'), {
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
        type: isLast ? 'warning' : 'info'
      }),
    async () => {
      await unbindOauth(b.provider)
      ElMessage.success(t('oauth.tip.unbindSuccess'))
      load()
    }
  )
}

onMounted(load)
</script>

<style lang="scss" scoped>
.binding-item {
  padding: 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.binding-item:last-child {
  border-bottom: none;
}
.provider-icon {
  font-size: 26px;
  color: var(--el-text-color-primary);
  &.sm {
    font-size: 16px;
    margin-right: 4px;
  }
}
.provider-name {
  font-weight: 600;
}
.provider-meta {
  font-size: 12px;
  margin-top: 2px;
}
.divider-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
