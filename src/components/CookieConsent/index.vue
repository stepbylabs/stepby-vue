<template>
  <!--
    Cookie / 隐私偏好面板（b448 重做）

    设计要点（相对旧实现的三处改变）：
    1. **默认不打扰**：`needsConsentPrompt()` 为 false 时完全不渲染。当前系统只使用
       必要存储（登录态 + 偏好），按 GDPR/ePrivacy 与《个人信息保护法》口径，
       必要 Cookie 不需要同意 ⇒ 登录前不再弹窗。
    2. **静默也落盘**：若将来登记了非必要分类且用户未点按钮（超时/直接关闭），
       按"仅必要"写入决策，而不是"下次再问一遍"——沉默 = 保持最低权限。
    3. **入口常驻**：面板可由任何地方通过 `openPrivacySettings()` 打开
       （页脚 / 头像菜单），用户随时能看当前状态并提升权限。

    为什么必要项不给开关：关掉登录态或偏好存储，系统直接不可用。给一个"关掉就坏"
    的开关是假开关，比不给更糟——所以必要项只展示、不可关闭。
  -->
  <transition name="cookie-slide">
    <div
      v-if="visible"
      class="cookie-consent"
      :style="{ zIndex: floatZ }"
      role="dialog"
      :aria-modal="mode === 'settings'"
      :aria-label="t('cookieConsent.ariaLabel')"
      aria-live="polite"
    >
      <div class="cookie-consent__progress" :style="{ animationDuration: autoDismissMs + 'ms' }" />
      <div class="cookie-consent__body">
        <div class="cookie-consent__content">
          <el-icon class="cookie-consent__icon"><InfoFilled /></el-icon>
          <div class="cookie-consent__text">
            <span class="cookie-consent__title">{{ t('cookieConsent.title') }}</span>
            <span class="cookie-consent__desc">
              {{ t('cookieConsent.text') }}
              <router-link class="cookie-consent__link" to="/privacy" target="_blank" rel="noopener noreferrer">
                {{ t('cookieConsent.learnMore') }}
              </router-link>
            </span>
            <!-- 分类清单：必要项只读展示，非必要项可勾选（默认关闭） -->
            <ul v-if="mode === 'settings'" class="cookie-consent__cats">
              <li class="cookie-consent__cat">
                <el-icon class="cookie-consent__cat-icon"><Lock /></el-icon>
                <div class="cookie-consent__cat-body">
                  <span class="cookie-consent__cat-name">{{ t('cookieConsent.necessary') }}</span>
                  <span class="cookie-consent__cat-desc">{{ t('cookieConsent.necessaryDesc') }}</span>
                </div>
                <el-tag size="small" type="info" effect="plain">{{ t('cookieConsent.alwaysOn') }}</el-tag>
              </li>
              <li v-for="cat in decidableCategories" :key="cat.key" class="cookie-consent__cat">
                <el-icon class="cookie-consent__cat-icon"><DataAnalysis /></el-icon>
                <div class="cookie-consent__cat-body">
                  <span class="cookie-consent__cat-name">{{ t(cat.descKey + '.name') }}</span>
                  <span class="cookie-consent__cat-desc">{{ t(cat.descKey + '.desc') }}</span>
                </div>
                <!-- 用 :model-value + @update:model-value 显式收窄为 boolean：
                     `v-model` 在 Record<string, boolean> 索引上的模板推导会退化成
                     `string | number | boolean`（UnwrapNestedRefs + 索引签名），
                     与 el-switch 的严格 boolean 契约冲突。 -->
                <el-switch
                  :model-value="draft[cat.key] === true"
                  :aria-label="t(cat.descKey + '.name')"
                  @update:model-value="(v: string | number | boolean) => (draft[cat.key] = v === true)"
                />
              </li>
            </ul>
            <span v-else-if="decidedAtText" class="cookie-consent__meta">
              {{ t('cookieConsent.lastUpdated', { time: decidedAtText }) }}
            </span>
          </div>
        </div>
        <div class="cookie-consent__actions">
          <template v-if="mode === 'settings'">
            <el-button text size="small" @click="handleReject">
              {{ t('cookieConsent.reject') }}
            </el-button>
            <el-button type="primary" size="small" @click="handleSave">
              {{ t('common.save') }}
            </el-button>
          </template>
          <template v-else>
            <el-button text size="small" @click="handleReject">
              {{ t('cookieConsent.reject') }}
            </el-button>
            <el-button type="primary" size="small" @click="handleAccept">
              {{ t('cookieConsent.accept') }}
            </el-button>
          </template>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { useZIndex } from 'element-plus'
import { getItem } from '@/utils/webStorage'
import {
  DECIDABLE_CATEGORIES,
  acceptAll,
  isCategoryEnabled,
  needsConsentPrompt,
  readConsentState,
  rejectAllOptional,
  saveCategories
} from '@/utils/cookieConsent'

const { t } = useI18n()

/** 面板形态：'prompt' 首次征询（有超时）/ 'settings' 用户主动打开的偏好设置 */
const mode = ref<'prompt' | 'settings'>('prompt')
const visible = ref(false)
/** 逐项草稿（settings 模式下编辑，保存才落盘）。
 *  显式标注 `Record<string, boolean>` 不够——`reactive` 的索引签名推导会退化成
 *  `string | number | boolean`，而 `el-switch` 的 `v-model` 要求严格 `boolean`。
 *  故用 `ref<Record<string, boolean>>`（模板里 `draft[cat.key]` 保持可读写）。 */
const draft = ref<Record<string, boolean>>({})
const decidedAtText = ref('')

const decidableCategories = DECIDABLE_CATEGORIES

/**
 * 超时自动落盘为"仅必要"（30 秒）。
 *
 * 旧实现超时只关窗、不写状态 ⇒ 下次进站重新弹（用户报的"每次都弹"就是这个）。
 * 现在沉默等价于"保持最低权限"，用户之后可在隐私设置里提升——既不替用户同意
 * 非必要追踪，也不再反复打扰。
 */
const autoDismissMs = 30000
let dismissTimer: ReturnType<typeof setTimeout> | null = null

const { nextZIndex } = useZIndex()
const floatZ = ref<number>(2000)
watch(visible, (on) => {
  if (on) floatZ.value = nextZIndex()
})

function syncDraft(): void {
  const st = readConsentState()
  for (const c of DECIDABLE_CATEGORIES) draft.value[c.key] = isCategoryEnabled(c.key, st)
  decidedAtText.value = st.decidedAt ? new Date(st.decidedAt).toLocaleString() : ''
}

/** 打开隐私设置面板（任何入口都可调用） */
function openSettings(): void {
  mode.value = 'settings'
  syncDraft()
  visible.value = true
  if (dismissTimer) {
    clearTimeout(dismissTimer)
    dismissTimer = null
  }
}

/** 首次征询（仅在存在未决策的非必要分类时由 onMounted 调用） */
function openPrompt(): void {
  mode.value = 'prompt'
  syncDraft()
  visible.value = true
  dismissTimer = setTimeout(() => handleAutoDismiss(), autoDismissMs)
}

function close(): void {
  if (dismissTimer) {
    clearTimeout(dismissTimer)
    dismissTimer = null
  }
  visible.value = false
}

/**
 * 超时静默关闭：**落盘为"仅必要"**（关键修复）。
 *
 * 只在 prompt 模式生效——settings 模式是用户主动打开的，绝不能因为超时改他的配置。
 */
function handleAutoDismiss(): void {
  if (mode.value === 'prompt') rejectAllOptional()
  close()
}

function handleAccept(): void {
  acceptAll()
  close()
}

function handleReject(): void {
  rejectAllOptional()
  close()
}

function handleSave(): void {
  saveCategories({ ...draft.value })
  close()
}

defineExpose({ open: openSettings })

onMounted(() => {
  // 测试模式（Playwright / ?test=1）：直接落"仅必要"，不遮挡页面
  const isTestMode =
    window.navigator.webdriver ||
    new URLSearchParams(window.location.search).has('test') ||
    getItem('stepby_test_mode') === '1'
  if (isTestMode) {
    if (needsConsentPrompt()) rejectAllOptional()
    return
  }

  // 只有"存在未决策的非必要分类"才打扰用户。当前系统无此类分类 ⇒ 恒不弹窗。
  if (needsConsentPrompt()) openPrompt()
})

onBeforeUnmount(() => {
  if (dismissTimer) clearTimeout(dismissTimer)
})
</script>

<style lang="scss" scoped>
.cookie-consent {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  width: 90%;
  max-width: 640px;
  background-color: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);
  overflow: hidden;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1.6;

  &__progress {
    position: absolute;
    top: 0;
    left: 0;
    height: 3px;
    background: var(--el-color-primary);
    animation: cookie-progress linear forwards;
  }

  &__body {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    padding: 16px 20px;
  }

  &__content {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    flex: 1;
    min-width: 0;
  }

  &__icon {
    font-size: 24px;
    color: var(--el-color-primary);
    flex-shrink: 0;
    margin-top: 2px;
  }

  &__text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  &__title {
    font-weight: 600;
    color: var(--el-text-color-primary);
    font-size: 15px;
  }

  &__desc {
    word-break: break-word;
  }

  &__link {
    color: var(--el-color-primary);
    margin-left: 4px;
    text-decoration: underline;

    &:hover {
      opacity: 0.8;
    }
  }

  &__meta {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__cats {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  &__cat {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  &__cat-icon {
    color: var(--el-text-color-secondary);
    margin-top: 3px;
    flex-shrink: 0;
  }

  &__cat-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }

  &__cat-name {
    font-weight: 500;
    color: var(--el-text-color-primary);
    font-size: 13px;
  }

  &__cat-desc {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    word-break: break-word;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
}

@keyframes cookie-progress {
  from {
    width: 100%;
  }
  to {
    width: 0%;
  }
}

@media (max-width: 600px) {
  .cookie-consent {
    bottom: 12px;
    width: calc(100% - 24px);
    border-radius: 10px;

    &__body {
      flex-direction: column;
      align-items: stretch;
      padding: 14px 16px;
    }

    &__actions {
      justify-content: flex-end;
    }
  }
}

.cookie-slide-enter-active {
  transition:
    transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1),
    opacity 0.3s ease;
}
.cookie-slide-leave-active {
  transition:
    transform 0.3s ease,
    opacity 0.25s ease;
  pointer-events: none;
}
.cookie-slide-enter-from {
  transform: translate(-50%, 120%);
  opacity: 0;
}
.cookie-slide-leave-to {
  transform: translate(-50%, 120%);
  opacity: 0;
}
</style>
