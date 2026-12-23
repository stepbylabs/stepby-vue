<template>
  <el-dialog
    v-model="visible"
    :title="t('task.share.title')"
    width="min(96%, 860px)"
    append-to-body
    :close-on-click-modal="false"
    :before-close="handleBeforeClose"
    destroy-on-close
    data-testid="task-share-dialog"
  >
    <div v-if="task" class="space-y-3">
      <el-alert type="info" :closable="false" show-icon :title="t('task.share.tip')" />
      <div class="text-sm text-[var(--el-text-color-secondary)]">
        {{ t('task.share.taskLabel', { name: task.taskName || String(task.taskId), id: task.taskId }) }}
      </div>

      <el-form :inline="true" size="small" class="share-create-form" @submit.prevent>
        <el-form-item :label="t('task.share.expireLabel')">
          <el-select
            v-model="expireMinutes"
            :aria-label="t('task.share.expireLabel')"
            class="w-[150px]"
            data-testid="share-expire-select"
          >
            <el-option
              v-for="opt in SHARE_EXPIRE_OPTIONS"
              :key="opt.value"
              :label="t(opt.labelKey)"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('task.share.maxLabel')">
          <el-select
            v-model="maxDownloads"
            :aria-label="t('task.share.maxLabel')"
            class="w-[140px]"
            data-testid="share-max-select"
          >
            <el-option
              v-for="opt in SHARE_MAX_DOWNLOAD_OPTIONS"
              :key="opt.value"
              :label="t(opt.labelKey)"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button
            type="primary"
            icon="Link"
            :loading="creating"
            :disabled="loading"
            data-testid="create-share-btn"
            @click="handleCreate"
          >
            {{ t('task.share.create') }}
          </el-button>
        </el-form-item>
      </el-form>

      <div
        v-if="createdUrl"
        class="rounded border border-[var(--el-color-primary-light-7)] bg-[var(--el-color-primary-light-9)] p-3"
        data-testid="created-share-panel"
      >
        <div class="mb-2 text-sm font-medium">{{ t('task.share.linkReady') }}</div>
        <div class="flex flex-wrap items-center gap-2">
          <el-input
            :model-value="createdUrl"
            readonly
            size="small"
            class="min-w-[220px] flex-1"
            data-testid="created-share-url"
          />
          <el-button
            type="primary"
            size="small"
            icon="DocumentCopy"
            data-testid="copy-share-btn"
            @click="handleCopyLink"
          >
            {{ t('task.share.copyLink') }}
          </el-button>
        </div>
        <div class="mt-2 text-xs text-[var(--el-text-color-secondary)]">
          {{ t('task.share.linkOnceHint') }}
        </div>
      </div>

      <el-table v-loading="loading" :data="shares" size="small" border max-height="300" data-testid="share-list">
        <el-table-column :label="t('task.share.col.createdAt')" width="165">
          <template #default="{ row }">
            {{ formatShareTime((row as DownloadShareVo).createdAt) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('task.share.col.expiresAt')" width="165">
          <template #default="{ row }">
            {{ formatShareTime((row as DownloadShareVo).expiresAt) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('task.share.col.status')" width="110" align="center">
          <template #default="{ row }">
            <el-tag :type="statusTagType((row as DownloadShareVo).status)" size="small">
              {{ statusLabel((row as DownloadShareVo).status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('task.share.col.usage')" width="120" align="center">
          <template #default="{ row }">
            {{ usageText(row as DownloadShareVo) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('task.share.col.lastDownloadAt')" width="165">
          <template #default="{ row }">
            {{ formatShareTime((row as DownloadShareVo).lastDownloadAt) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('task.share.col.actions')" width="110" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="(row as DownloadShareVo).status !== 'revoked'"
              link
              type="danger"
              :loading="revokingId === (row as DownloadShareVo).id"
              :data-testid="`revoke-share-${(row as DownloadShareVo).id}`"
              @click="handleRevoke(row as DownloadShareVo)"
            >
              {{ t('task.share.revoke') }}
            </el-button>
            <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
              {{ t('task.share.revokedTag') }}
            </span>
          </template>
        </el-table-column>
        <template #empty>
          <div class="py-4 text-center text-sm text-[var(--el-text-color-secondary)]">
            {{ t('task.share.empty') }}
          </div>
        </template>
      </el-table>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import modal from '@/plugins/modal'
import { copyText as writeClipboard } from '@/utils/clipboard'
import { parseTime } from '@/utils/stepby'
import { createLatestGuard } from '@/composables/latestRequest'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createDownloadShare, listDownloadShares, revokeDownloadShare } from '@/api/system/task'
import type { DownloadShareStatus, DownloadShareVo, SysTask } from '@/api/system/task'
import { SHARE_EXPIRE_OPTIONS, SHARE_MAX_DOWNLOAD_OPTIONS, buildPublicShareUrl } from './shareUrl'

interface Props {
  modelValue: boolean
  /** 目标异步导出/导入任务（已完成；归属与状态由后端复核） */
  task: SysTask | null
}

const props = withDefaults(defineProps<Props>(), { task: null })
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()

const { t } = useI18n()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v)
})

const loading = ref(false)
const creating = ref(false)
const revokingId = ref<string | null>(null)
const expireMinutes = ref<number>(1440)
const maxDownloads = ref<number>(0)
const shares = ref<DownloadShareVo[]>([])
const createdUrl = ref('')

// 最新请求票据：切换任务/关闭重开时旧响应不得覆盖当前列表
const listGuard = createLatestGuard()

const { beforeClose } = useDialogDirtyGuard(visible, () => ({
  expireMinutes: expireMinutes.value,
  maxDownloads: maxDownloads.value
}))

function handleBeforeClose(done: () => void): void {
  void beforeClose(done)
}

const { guarded: guardRevoke } = useRowActionGuard<string>()

function formatShareTime(ms: number | null | undefined): string {
  if (!ms) return '-'
  return parseTime(ms) || '-'
}

function statusTagType(status: DownloadShareStatus): 'success' | 'info' | 'warning' | 'danger' {
  switch (status) {
    case 'active':
      return 'success'
    case 'exhausted':
      return 'warning'
    case 'expired':
      return 'info'
    case 'revoked':
      return 'info'
    default:
      return 'info'
  }
}

function statusLabel(status: DownloadShareStatus): string {
  switch (status) {
    case 'active':
      return t('task.share.statusActive')
    case 'expired':
      return t('task.share.statusExpired')
    case 'exhausted':
      return t('task.share.statusExhausted')
    case 'revoked':
      return t('task.share.statusRevoked')
    case 'taskUnavailable':
      return t('task.share.statusTaskUnavailable')
    default:
      return status
  }
}

function usageText(row: DownloadShareVo): string {
  if (row.maxDownloads <= 0) return t('task.share.usageUnlimited', { count: row.downloadCount })
  return t('task.share.usageLimited', { count: row.downloadCount, max: row.maxDownloads })
}

async function loadShares(): Promise<void> {
  const task = props.task
  if (!task) {
    shares.value = []
    return
  }
  const ticket = listGuard.begin()
  loading.value = true
  try {
    const res = await listDownloadShares(task.taskId)
    if (!listGuard.isCurrent(ticket)) return
    shares.value = (res?.data ?? []).filter((s) => s.taskId === task.taskId)
  } catch {
    if (!listGuard.isCurrent(ticket)) return
    shares.value = []
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

function resetDialogState(): void {
  createdUrl.value = ''
  expireMinutes.value = 1440
  maxDownloads.value = 0
  shares.value = []
}

watch(
  () => [props.modelValue, props.task?.taskId] as const,
  ([open]) => {
    if (!open) {
      listGuard.invalidate()
      resetDialogState()
      return
    }
    resetDialogState()
    void loadShares()
  },
  { immediate: true }
)

async function handleCreate(): Promise<void> {
  const task = props.task
  if (!task || creating.value) return
  creating.value = true
  try {
    const res = await createDownloadShare({
      taskId: task.taskId,
      expireMinutes: expireMinutes.value,
      maxDownloads: maxDownloads.value
    })
    const vo = res?.data
    if (!vo?.sharePath) return
    createdUrl.value = buildPublicShareUrl(
      vo.sharePath,
      window.location.origin,
      String(import.meta.env.VITE_APP_BASE_API || '')
    )
    modal.msgSuccess(t('task.share.createSuccess'))
    await loadShares()
  } catch {
    // 错误提示由请求拦截器统一处理（400/403/404/429 等）；仅复位按钮闸
  } finally {
    creating.value = false
  }
}

async function handleCopyLink(): Promise<void> {
  const ok = await writeClipboard(createdUrl.value)
  if (ok) modal.msgSuccess(t('task.share.copySuccess'))
  else modal.msgError(t('task.share.copyFail'))
}

async function handleRevoke(row: DownloadShareVo): Promise<void> {
  const task = props.task
  if (!task) return
  if (revokingId.value !== null) return
  await guardRevoke(
    row.id,
    () => modal.confirm(t('task.share.confirmRevoke', { name: task.taskName || String(task.taskId) })),
    async () => {
      revokingId.value = row.id
      try {
        const res = await revokeDownloadShare(row.id)
        shares.value = (res?.data ?? []).filter((s) => s.taskId === task.taskId)
        modal.msgSuccess(t('task.share.revokeSuccess'))
      } catch {
        // 错误提示由请求拦截器统一处理；仅复位闸
      } finally {
        if (revokingId.value === row.id) revokingId.value = null
      }
    }
  )
}
</script>
