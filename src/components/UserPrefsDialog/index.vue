<template>
  <el-dialog
    v-model="visible"
    :title="t('userPrefs.title')"
    :before-close="beforeClose"
    width="min(90%, 540px)"
    append-to-body
    destroy-on-close
    class="user-prefs-dialog"
  >
    <el-form :model="form" label-width="140px" label-position="right">
      <el-divider content-position="left">{{ t('userPrefs.listDisplay') }}</el-divider>
      <el-form-item :label="t('userPrefs.defaultPageSize')">
        <el-select :aria-label="t('userPrefs.defaultPageSize')" v-model="form.defaultPageSize" class="w-[160px]">
          <el-option :value="10" :label="`10 ${t('userPrefs.pageSizeUnit')}`" />
          <el-option :value="20" :label="`20 ${t('userPrefs.pageSizeUnit')}`" />
          <el-option :value="50" :label="`50 ${t('userPrefs.pageSizeUnit')}`" />
          <el-option :value="100" :label="`100 ${t('userPrefs.pageSizeUnit')}`" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('userPrefs.defaultSort')">
        <el-radio-group :model-value="form.defaultSortOrder" @change="handleSortOrderChange">
          <el-radio value="asc">{{ t('userPrefs.sortAsc') }}</el-radio>
          <el-radio value="desc">{{ t('userPrefs.sortDesc') }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item :label="t('userPrefs.tableDensity')">
        <el-radio-group :model-value="form.tableDensity" @change="handleDensityChange">
          <el-radio value="comfortable">{{ t('userPrefs.densityComfortable') }}</el-radio>
          <el-radio value="default">{{ t('userPrefs.densityDefault') }}</el-radio>
          <el-radio value="compact">{{ t('userPrefs.densityCompact') }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item :label="t('userPrefs.autoRefreshInterval')">
        <!-- b173：store 根修解决读方向；这里归一写方向（EP 清空发 undefined ⇒ 回字段默认） -->
        <el-input-number
          :model-value="form.autoRefreshInterval"
          :min="0"
          :max="600"
          :step="10"
          class="w-[160px]"
          @update:model-value="form.autoRefreshInterval = $event ?? 0"
        />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('userPrefs.autoRefreshTip') }}</span>
      </el-form-item>
      <el-form-item :label="t('userPrefs.mobileTableCards')">
        <el-switch :model-value="form.mobileTableCards" @change="handleBooleanPref('mobileTableCards', $event)" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('userPrefs.mobileTableCardsTip') }}</span>
      </el-form-item>

      <el-divider content-position="left">{{ t('userPrefs.appearance') }}</el-divider>
      <el-form-item :label="t('userPrefs.followSystemDark')">
        <el-switch :model-value="form.followSystemDark" @change="handleBooleanPref('followSystemDark', $event)" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('userPrefs.followSystemDarkTip') }}</span>
      </el-form-item>

      <el-divider content-position="left">{{ t('userPrefs.security') }}</el-divider>
      <el-form-item :label="t('userPrefs.watermark')">
        <el-switch :model-value="form.watermarkEnabled" @change="handleBooleanPref('watermarkEnabled', $event)" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('userPrefs.watermarkTip') }}</span>
      </el-form-item>
      <el-form-item :label="t('userPrefs.sessionTimeout')">
        <el-input-number
          :model-value="form.sessionTimeout"
          :min="0"
          :max="240"
          :step="5"
          class="w-[160px]"
          @update:model-value="form.sessionTimeout = $event ?? 30"
        />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('userPrefs.sessionTimeoutTip') }}</span>
      </el-form-item>

      <el-divider content-position="left">{{ t('userPrefs.shortcuts') }}</el-divider>
      <el-form-item v-for="item in shortcutItems" :key="item.action" :label="t(`shortcuts.actions.${item.action}`)">
        <div class="flex items-center gap-2">
          <el-input
            :model-value="formatHotkey(effectiveHotkey(item.action))"
            readonly
            class="w-[190px]"
            :placeholder="t('userPrefs.shortcutPlaceholder')"
            :aria-label="t('userPrefs.shortcutAria', { action: t(`shortcuts.actions.${item.action}`) })"
            @keydown="handleShortcutKeydown(item.action, $event)"
          />
          <el-button text @click="resetShortcut(item.action)">{{ t('userPrefs.resetShortcut') }}</el-button>
        </div>
      </el-form-item>
      <p class="form-tip shortcut-tip">{{ t('userPrefs.shortcutTip') }}</p>
    </el-form>
    <template #footer>
      <el-button @click="cancel">{{ t('userPrefs.cancel') }}</el-button>
      <el-button type="primary" :loading="submitLoading" @click="handleSave">{{ t('userPrefs.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import useSettingsStore, { DEFAULT_HOTKEYS } from '@/store/modules/settings'
import modal from '@/plugins/modal'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { formatHotkey, hotkeyFromKeyboardEvent, hotkeysOverlap, isReservedHotkey } from '@/utils/hotkeys'

const { t } = useI18n()

const settingsStore = useSettingsStore()
const visible = ref(false)
// customHotkeys 是对象：浅拷贝会让表单编辑直接改到 store（未点保存就已生效）。
// 这里只深拷贝这一层；其余偏好均为标量。
const clonePrefs = (prefs: typeof settingsStore.userPrefs) => ({
  ...prefs,
  customHotkeys: { ...(prefs.customHotkeys || {}) }
})
const form = ref(clonePrefs(settingsStore.userPrefs))
const submitLoading = ref(false)

const SHORTCUT_ACTIONS = [
  'search',
  'help',
  'fullscreen',
  'lockScreen',
  'toggleDark',
  'settings',
  'toggleSidebar',
  'cycleTheme'
] as const
const shortcutItems = SHORTCUT_ACTIONS.map((action) => ({ action }))

watch(visible, (v: boolean) => {
  if (v) {
    form.value = clonePrefs(settingsStore.userPrefs)
  }
})

// 关闭语义（b135）：偏好改了一半按 Esc / 点遮罩 / 点 × 原先会静默丢弃（保存成功走程序内关闭，不经此处）
const { beforeClose, cancel } = useDialogDirtyGuard(visible, form)

/**
 * EP 的回调值域比字段本身宽（radio-group 回 `string|number|boolean|undefined`、
 * switch 回 `string|number|boolean`），而偏好字段都是精确类型。
 * 窄化放在回调里：字段类型保持精确，未识别的值不写回（那不是本控件的选择）。
 */
function handleSortOrderChange(value: string | number | boolean | undefined): void {
  if (value === 'asc' || value === 'desc') form.value.defaultSortOrder = value
}

function handleDensityChange(value: string | number | boolean | undefined): void {
  if (value === 'comfortable' || value === 'default' || value === 'compact') form.value.tableDensity = value
}

function handleBooleanPref(
  key: 'mobileTableCards' | 'followSystemDark' | 'watermarkEnabled',
  value: string | number | boolean
): void {
  form.value[key] = value === true
}

/** 当前动作生效的组合键：自定义优先，否则默认值 */
function effectiveHotkey(action: string): string {
  return form.value.customHotkeys[action] ?? DEFAULT_HOTKEYS[action] ?? ''
}

/**
 * 在只读输入框里抓取新组合键。
 * - 纯修饰键按下不提示（用户还在组合中），Esc 取消本次录入；
 * - 必须包含 Ctrl/Alt/Meta，避免把普通字符绑定成全局快捷键；
 * - 冲突 / 浏览器保留组合直接拒绝，不写进表单，保存前仍可按取消放弃。
 */
function handleShortcutKeydown(action: string, event: KeyboardEvent): void {
  // Tab 不拦截：否则键盘用户无法离开这个输入框
  if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat || event.key === 'Escape') return
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return

  const hotkey = hotkeyFromKeyboardEvent(event)
  if (!hotkey) {
    modal.msgWarning(t('userPrefs.shortcutRequireModifier'))
    return
  }
  if (isReservedHotkey(hotkey)) {
    modal.msgWarning(t('userPrefs.shortcutReserved'))
    return
  }
  const conflict = shortcutItems.find(
    (item) => item.action !== action && hotkeysOverlap(effectiveHotkey(item.action), hotkey)
  )
  if (conflict) {
    modal.msgWarning(t('userPrefs.shortcutConflict', { action: t(`shortcuts.actions.${conflict.action}`) }))
    return
  }
  form.value.customHotkeys = { ...form.value.customHotkeys, [action]: hotkey }
}

/** 恢复单项默认：从自定义表删除，而不是写入默认值（后续平台改默认仍能生效） */
function resetShortcut(action: string): void {
  const defaultKey = DEFAULT_HOTKEYS[action] ?? ''
  const conflict = shortcutItems.find(
    (item) => item.action !== action && hotkeysOverlap(effectiveHotkey(item.action), defaultKey)
  )
  if (defaultKey && conflict) {
    modal.msgWarning(t('userPrefs.shortcutConflict', { action: t(`shortcuts.actions.${conflict.action}`) }))
    return
  }
  const next = { ...form.value.customHotkeys }
  delete next[action]
  form.value.customHotkeys = next
}

// b354 轮批次（b355）：timezone 死旋钮移除——偏好对话框曾提供 9 个时区选择并持久化，
// 但全仓无任何运行时消费点（时间渲染固定走浏览器本地时区，templateGlobals.parseTime），
// "界面以为有、实际没有"的假旋钮（b151 同族）。存量已存值随 prefs 合并自然忽略；
// 真正的用户级时区展示需要服务端下发 UTC 时间戳全链路换算，属新功能非缺陷修复。

async function handleSave() {
  submitLoading.value = true
  try {
    const persisted = settingsStore.updateUserPrefs(form.value)
    // 本次会话已生效；落不了盘时下次启动会退回旧值 ⇒ 不得报"已保存"（b141，b89/b121 口径）。
    // 失败那一句由 `store/modules/settings` 经 `utils/persistResult` 唯一出口说（b150：
    // 这条链有 9 个消费点，逐个记得判返回值正是立过案的失效形状），这里再补一句就是
    // 同一次失败两种措辞、两套去重（b125 ⑤）。
    if (persisted) modal.msgSuccess(t('userPrefs.saveSuccess'))
    visible.value = false
  } finally {
    submitLoading.value = false
  }
}

defineExpose({
  open: () => {
    visible.value = true
  }
})
</script>

<style scoped>
.form-tip {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.shortcut-tip {
  margin: 0 0 4px 140px;
  line-height: 1.5;
}

:global(.user-prefs-dialog .el-dialog__body) {
  max-height: min(70vh, 640px);
  overflow-y: auto;
  padding-right: 12px;
}
</style>
