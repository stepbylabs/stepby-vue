<template>
  <!-- b255 P1：WS 自动重连耗尽后的手动恢复入口。非模态、不自动重试，
       只由用户点击触发；位置取左下，避开右下角 ElNotification 堆栈与顶部头部，
       与 SwUpdateNotice 同区时靠 stack 偏移错开（见下方 :style）。 -->
  <transition name="el-fade-in">
    <div
      v-if="visible"
      class="fixed left-4 w-[min(360px,calc(100vw-32px))] rounded-lg border border-[var(--el-border-color-light)] bg-[var(--el-bg-color-overlay)] p-3 shadow-lg bottom-[calc(56px_+_var(--safe-bottom,0px)_+_12px)] sm:bottom-6"
      :style="{ ...offsetStyle, zIndex: noticeZ }"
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
import { computed, ref, watch } from 'vue'
import { useZIndex } from 'element-plus'
import { useI18n } from 'vue-i18n'
import useNotificationStore from '@/store/modules/notification'
import { swUpdateReady } from '@/utils/swUpdate'

const { t } = useI18n()
const store = useNotificationStore()

const visible = computed(() => store.reconnectFailed)

// b321：z-index 走 EP 弹层池——固定 z-[2500] 曾压住重登录对话框（MessageBox 从同池取号），
// 会话过期弹窗被通知条挡住既看不见也点不到。动态取号让层叠顺序由打开顺序决定。
// b352：取号必须在**显示时**而非挂载时——本组件 setup 早于任何弹窗，启动即取的号
// 是池内旧值，长会话里先开弹窗后断 WS，通知条会被已打开的弹窗压住（b347 TaskProgress
// 同范式同案）。
const { nextZIndex } = useZIndex()
const noticeZ = ref<number>(2000)
watch(
  visible,
  (on) => {
    if (on) noticeZ.value = nextZIndex()
  },
  { immediate: true }
)

// 与 SwUpdateNotice 同处左下：两者同时出现时把本条上移一个身位，避免叠盖。
const offsetStyle = computed(() =>
  swUpdateReady.value ? { bottom: 'calc(56px + var(--safe-bottom, 0px) + 132px)' } : undefined
)

function retry(): void {
  store.reconnect()
}
</script>
