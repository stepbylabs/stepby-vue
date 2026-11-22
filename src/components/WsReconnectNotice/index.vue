<template>
  <!-- b255 P1：WS 自动重连耗尽后的手动恢复入口。非模态、不自动重试，
       只由用户点击触发；位置取左下，避开右下角 ElNotification 堆栈与顶部头部，
       与 SwUpdateNotice 同区时靠 stack 偏移错开（见下方 :style）。 -->
  <transition name="el-fade-in">
    <div
      v-if="visible"
      class="fixed left-4 z-[2500] w-[min(360px,calc(100vw-32px))] rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color-overlay)] p-3 shadow-lg bottom-[calc(56px_+_var(--safe-bottom,0px)_+_12px)] sm:bottom-6"
      :style="offsetStyle"
      role="alert"
      aria-live="assertive"
    >
      <p class="ws-reconnect-title text-sm font-medium text-[var(--el-text-color-primary)]">
        {{ t('notification.systemTitle') }}
      </p>
      <p class="mt-1 text-xs leading-5 text-[var(--el-text-color-secondary)]">
        {{ t('notification.wsReconnectFailed') }}
      </p>
      <div class="mt-2 flex justify-end">
        <el-button size="small" type="primary" @click="retry">{{ t('notification.wsReconnectRetry') }}</el-button>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import useNotificationStore from '@/store/modules/notification'
import { swUpdateReady } from '@/utils/swUpdate'

const { t } = useI18n()
const store = useNotificationStore()

const visible = computed(() => store.reconnectFailed)
// 与 SwUpdateNotice 同处左下：两者同时出现时把本条上移一个身位，避免叠盖。
const offsetStyle = computed(() =>
  swUpdateReady.value ? { bottom: 'calc(56px + var(--safe-bottom, 0px) + 132px)' } : undefined
)

function retry(): void {
  store.reconnect()
}
</script>
