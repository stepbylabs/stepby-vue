<template>
  <!--
    「边操作边录制」全局徽标（b171）。
    采集开关打开时出现在每个页面：① 用户始终看得到自己处于录制态
    （sessionStorage 恢复后徽标跟着回来，静默续录与静默停录都被堵死）；
    ② 容器 pointer-events:none、只有停止按钮可点——徽标存在本身绝不拦任何操作，
    包括弹窗里的表单（采集恰恰经常发生在弹窗提交上）。
  -->
  <div
    v-if="armed"
    class="recording-indicator"
    data-test="recording-indicator"
    :class="{ 'is-mobile': isMobile }"
    :style="{ zIndex: floatZ }"
  >
    <span class="rec-dot" aria-hidden="true"></span>
    <span class="rec-text" data-test="recording-indicator-name">
      {{ t('recording.captureBadge', { name: name }) }}
    </span>
    <span class="rec-elapsed" data-test="recording-indicator-elapsed">{{ elapsedText }}</span>
    <button
      type="button"
      class="rec-stop"
      data-test="recording-indicator-stop"
      :aria-label="t('recording.captureStop')"
      @click="stop"
    >
      {{ t('recording.captureStop') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, useZIndex } from 'element-plus'
import { captureState, disarmCapture, isCaptureArmed } from '@/utils/opRecordingCapture'
import { useWindowSize } from '@vueuse/core'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { MOBILE_BREAKPOINT } from '@/composables/useMobileFilter'

const { t } = useI18n()
const { width } = useWindowSize()
const isMobile = computed(() => width.value <= MOBILE_BREAKPOINT)

const armed = computed(() => isCaptureArmed())
const name = computed(() => captureState().recordingName)

// b347：全局悬浮件 z-index 走 EP 弹层池（useZIndex），**显示时**取号（b321 同哲学）。
// 原硬编码 z-index:2500 高于 EP 基线但仍是任意值；弹窗先开、录制后开启（采集常在
// 弹窗提交场景触发）时徽标必须仍可见——显示时取号保证"后显示者在上"。
const { nextZIndex } = useZIndex()
const floatZ = ref<number>(2500)
watch(
  armed,
  (on) => {
    if (on) floatZ.value = nextZIndex()
  },
  { immediate: true }
)

/** 计时长 mm:ss——给"录了多久"一个可感知的读数，而不是只有一颗静默的红点 */
const elapsedText = ref('00:00')

function renderElapsed(): void {
  const startedAt = captureState().armedAt
  if (!startedAt) {
    elapsedText.value = '00:00'
    return
  }
  const total = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  elapsedText.value = `${mm}:${ss}`
}

// 计时走全站唯一周期通道（useVisiblePolling）：标签页隐藏/组件失活时由实现自己停，
// 回到前台立刻补一拍；读数按墙钟差现算，节流不影响正确性。
// start() 不可省——只拿句柄不启动排期一次都不会发生（useUptimeClock 同款先例，b156）。
const poll = useVisiblePolling(renderElapsed, () => 1000)

watch(
  armed,
  (on) => {
    if (on) {
      renderElapsed()
      poll.start()
    } else {
      elapsedText.value = '00:00'
      poll.stop()
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  poll.stop()
})

function stop(): void {
  disarmCapture('manual')
  ElMessage.success(t('recording.captureStopped'))
}
</script>

<style scoped>
.recording-indicator {
  position: fixed;
  right: 20px;
  bottom: 76px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 14px;
  border-radius: 999px;
  background: var(--el-color-danger);
  color: #fff;
  box-shadow: var(--el-box-shadow-dark);
  font-size: 13px;
  line-height: 20px;
  /* 徽标本体不接事件：它悬浮在业务之上，绝不能挡住任何一次点击 */
  pointer-events: none;
}

.recording-indicator.is-mobile {
  right: 12px;
  bottom: 90px;
  max-width: calc(100vw - 24px);
}

.rec-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff;
  animation: rec-pulse 1.2s ease-in-out infinite;
  flex: none;
}

@keyframes rec-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

.rec-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 260px;
}

.recording-indicator.is-mobile .rec-text {
  max-width: 130px;
}

.rec-elapsed {
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
  flex: none;
}

.rec-stop {
  pointer-events: auto;
  border: 1px solid rgba(255, 255, 255, 0.7);
  background: transparent;
  color: #fff;
  border-radius: 999px;
  padding: 1px 10px;
  font-size: 12px;
  cursor: pointer;
  flex: none;
}

.rec-stop:hover {
  background: rgba(255, 255, 255, 0.18);
}

.rec-stop:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 1px;
}
</style>
