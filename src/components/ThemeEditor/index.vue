<template>
  <div class="theme-editor">
    <el-form label-width="100px)" size="small">
      <el-form-item :label="t('themeEditor.themeColor')">
        <div class="theme-colors flex gap-2 flex-wrap" role="group" :aria-label="t('themeEditor.themeColor')">
          <!-- 预置色是一个单选集合：色点本身没有文字内容，可访问名必须显式给（否则读屏只念"按钮"），
               选中态用 aria-pressed 表达；键盘侧补回车/空格（b89 项 9，原先只有 @click）。 -->
          <div
            v-for="color in presetColors"
            :key="color"
            class="color-dot w-6 h-6 rounded-full cursor-pointer border-2 border-transparent"
            :class="{ active: theme === color }"
            :style="{ background: color }"
            role="button"
            tabindex="0"
            :aria-pressed="theme === color"
            :aria-label="t('themeEditor.pickColor', { color })"
            @click="handleThemeChange(color)"
            @keydown.enter.prevent="handleThemeChange(color)"
            @keydown.space.prevent="handleThemeChange(color)"
          />
        </div>
      </el-form-item>
      <el-form-item :label="t('themeEditor.custom')">
        <el-color-picker v-model="customColor" @change="handleCustomColor" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('themeEditor.customTip') }}</span>
      </el-form-item>
      <el-form-item :label="t('themeEditor.sideTheme')">
        <el-radio-group :model-value="sideTheme" @update:model-value="setSideTheme" @change="handleSideTheme">
          <el-radio value="theme-auto">{{ t('themeEditor.sideAuto') }}</el-radio>
          <el-radio value="theme-dark">{{ t('themeEditor.sideDark') }}</el-radio>
          <el-radio value="theme-light">{{ t('themeEditor.sideLight') }}</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item :label="t('themeEditor.darkMode')">
        <el-switch :model-value="isDark" @change="toggleDark" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('themeEditor.darkModeTip') }}</span>
      </el-form-item>
      <el-form-item :label="t('themeEditor.followSystem')">
        <el-switch :model-value="followSystem" @update:model-value="setFollowSystem" @change="handleFollowSystem" />
        <span class="form-tip ml-2 text-text-secondary text-xs">{{ t('themeEditor.followSystemTip') }}</span>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleReset">{{ t('themeEditor.reset') }}</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import useSettingsStore from '@/store/modules/settings'
import { DEFAULT_PRIMARY_COLOR, handleThemeStyle, normalizeThemeColor } from '@/utils/theme'
import modal from '@/plugins/modal'
import { DEFAULT_SIDE_THEME } from '@/utils/sideTheme'
import { isString, writeBoolean, writeIf } from '@/utils/epModel'

const { t } = useI18n()
const settingsStore = useSettingsStore()

const theme = computed(() => settingsStore.theme)
const isDark = computed(() => settingsStore.isDark)
const sideTheme = ref(settingsStore.sideTheme)
const followSystem = ref(settingsStore.userPrefs.followSystemDark)
// EP 的 `update:modelValue` 是宽域回写（radio-group = string|number|boolean|undefined，switch = string|number|boolean），
// 直接 `v-model` 会把宽域值写进窄类型 ref 而不报错。收窄统一走 utils/epModel 的守卫（越界值丢弃 + DEV 留痕）。
const setSideTheme = writeIf(sideTheme, isString)
const setFollowSystem = writeBoolean(followSystem)
// 色板可被「清空」（emit null）⇒ 本地 ref 也必须承认这个取值，
// 否则清空后 ref 被 EP 写成 null 而声明是 string（类型撒谎），显示与 store 还可能分叉
const customColor = ref<string | null>(theme.value)

const presetColors = [
  '#409EFF', // 极客蓝
  '#13ce66', // 极光绿
  '#f56c6c', // 玫瑰红
  '#ffba00', // 阳光橙
  '#909399', // 钢琴灰
  '#5ac8fa', // 天空蓝
  '#ff5722', // 火焰红
  '#9c27b0', // 紫罗兰
  '#3f51b5', // 靛青蓝
  '#009688' // 湖水绿
]

function handleThemeChange(color: string) {
  settingsStore.changeSetting({ key: 'theme', value: color })
  customColor.value = color
  nextTick(() => {
    handleThemeStyle(color)
  })
  saveLayoutSetting()
}

function handleCustomColor(color: string | null) {
  // null = 用户点了色板「清空」：按出厂主色复位（与设置面板同一语义，单一实现见 normalizeThemeColor）
  handleThemeChange(normalizeThemeColor(color))
}

function handleSideTheme(val: unknown) {
  if (typeof val !== 'string') return
  settingsStore.changeSetting({ key: 'sideTheme', value: val })
  // 本地 ref 取 store 的**回读值**而不是入参：值域外的入参会被 store 拒掉，
  // 若这里照抄入参，单选框会显示成"选中了一个没生效的值"（假反馈）
  sideTheme.value = settingsStore.sideTheme
  saveLayoutSetting()
}

function toggleDark() {
  settingsStore.toggleTheme()
}

function handleFollowSystem(val: unknown) {
  if (typeof val !== 'boolean') return
  settingsStore.updateUserPrefs({ followSystemDark: val })
  if (val) {
    modal.msgSuccess(t('themeEditor.followSystemEnabled'))
  }
}

function handleReset() {
  handleThemeChange(DEFAULT_PRIMARY_COLOR)
  // 复位目标取前端唯一事实源的出厂缺省，不再另写一份 'theme-auto' 字面量
  handleSideTheme(DEFAULT_SIDE_THEME)
  settingsStore.updateUserPrefs({ followSystemDark: false })
  followSystem.value = false
  if (settingsStore.isDark) settingsStore.toggleTheme()
  modal.msgSuccess(t('themeEditor.resetSuccess'))
}

function saveLayoutSetting() {
  // b150：改造前这里是第三份手写快照，且**少了 `footerVisible`** ——
  // 在主题编辑器里改一次主色就会把页脚设置静默重置。写出统一走 store 的唯一通道。
  settingsStore.persistLayoutSetting()
}
</script>

<style lang="scss" scoped>
.color-dot {
  transition: all 0.2s;

  &:hover {
    transform: scale(1.1);
  }

  &.active {
    border-color: var(--el-text-color-primary, #303133);
    box-shadow:
      0 0 0 2px var(--el-bg-color, #fff),
      0 0 0 4px currentColor;
  }
}
</style>
