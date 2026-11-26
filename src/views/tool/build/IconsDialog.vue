<template>
  <div class="icon-dialog">
    <el-dialog
      v-model="value"
      width="min(95%, 980px)"
      :title="t('build.iconsDialog.title')"
      :close-on-click-modal="false"
      append-to-body
      destroy-on-close
      @open="onOpen"
    >
      <template #header>
        {{ t('build.iconsDialog.title') }}
        <el-input
          v-model="key"
          size="small"
          :style="{ width: '260px' }"
          :placeholder="t('build.iconsDialog.phIconName')"
          :maxlength="100"
          prefix-icon="Search"
          clearable
          :aria-label="t('build.iconsDialog.phIconName')"
        />
      </template>
      <TransitionGroup name="icon-grid" tag="ul" class="icon-ul">
        <!-- 图标候选项：li + @click 不可键盘到达，补 role/tabindex/键盘激活三件（可访问名取图标名字文本） -->
        <li
          v-for="icon in iconList"
          :key="icon"
          :class="active === icon ? 'active-item' : ''"
          role="button"
          tabindex="0"
          @click="onSelect(icon)"
          @keydown.enter.prevent="onSelect(icon)"
          @keydown.space.prevent="onSelect(icon)"
        >
          <div>
            <el-icon :size="30">
              <component :is="iconComponents[icon]" />
            </el-icon>
            <div>{{ icon }}</div>
          </div>
        </li>
      </TransitionGroup>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import type { Component } from 'vue'
import * as ElementPlusIconsVue from '@element-plus/icons-vue?catalog'

// b121：图标选择器是**唯一需要全集**的消费者。它随设计器 chunk 懒加载，因此这
// 一份 `import *` 只在打开表单设计器时下载；这里按**组件对象**渲染（而非全局名），
// 全局注册表只保留生产码按字符串消费的显式子集（见 components/SvgIcon/svgicon.ts）。
const iconComponents = ElementPlusIconsVue as unknown as Record<string, Component>

const { t } = useI18n()
const originList = Object.keys(iconComponents)
const iconList = ref<string[]>([...originList])
const key = ref<string>('')
const active = ref<string>('')
// b151：调用方写的是 `<icons-dialog :current="activeData[currentIconModel]" @select="setIcon" />`，
// 但组件**从未声明 `current` 这个 prop**——它落进 `$attrs`、被当成一个无效 DOM 属性贴到根 div 上，
// 于是"当前选中的图标"在类型层是 TS2353、在界面上是**从不高亮**（看着像"这个控件没有当前值"）。
// 现在声明它并让高亮跟着它走：`select` 也用类型形 emits，父组件的 `@select` 因此进入同一份契约。
const props = defineProps<{
  /** 打开时已经选中的图标名；未选时为空 */
  current?: string
}>()
const emit = defineEmits<{ select: [icon: string] }>()
// 同 `current`：未给类型的 `defineModel()` 是 `ModelRef<unknown>`，落到 `<el-dialog v-model>`
// 上就是「unknown 不能赋给 boolean | undefined」。开关只有两种状态，类型如实写出来；
// `required: true` 是因为**每一个**调用点都绑了真实的布尔 ref——若取掉 required，回写载荷
// 会变成 `boolean | undefined`，父侧那个 `Ref<boolean>` 反而接不住（本轮实测）。
const value = defineModel<boolean>({ required: true })

watch(
  () => props.current,
  (val: string | undefined) => {
    active.value = val ?? ''
  },
  { immediate: true }
)

function onSelect(icon: string): void {
  active.value = icon
  emit('select', icon)
  // 选完即关窗（`value` 是必填的双向模型，直接写 false 就是父组件那个 ref）
  value.value = false
}

watch(key, (val: string) => {
  if (val) {
    iconList.value = originList.filter((name) => name.indexOf(val) > -1)
  } else {
    iconList.value = originList
  }
})

// 搜索词是「本次开窗」的视图状态：`destroy-on-close` 只清 DOM、不清 ref，
// 不清零会让第二次打开另一字段时仍带着上次的关键词与筛窄后的列表（看着像全集只有那几个）。
// 与同族 CodeTypeDialog / TreeNodeDialog 一致，复位挂在开窗事件上。
function onOpen(): void {
  key.value = ''
  iconList.value = [...originList]
}
</script>
<style lang="scss" scoped>
.icon-ul {
  margin: 0;
  padding: 0;
  font-size: 0;

  li {
    list-style-type: none;
    text-align: center;
    font-size: 14px;
    display: inline-flex;
    width: 16.66%;
    box-sizing: border-box;
    height: 108px;
    padding: 6px 6px 6px 6px;
    cursor: pointer;
    overflow: hidden;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;

    &:hover {
      background: var(--el-fill-color-light);
      transform: scale(1.05);
    }

    &.active-item {
      background: var(--el-color-primary-light-9);
      color: var(--el-color-primary);
    }

    i {
      font-size: 30px;
      line-height: 50px;
      margin-bottom: 10px;
    }
  }
}

.icon-dialog {
  :deep() {
    .el-dialog {
      border-radius: 8px;
      margin-bottom: 0;
      margin-top: 4vh !important;
      display: flex;
      flex-direction: column;
      max-height: 92vh;
      overflow: hidden;
      box-sizing: border-box;

      .el-dialog__header {
        padding-top: 14px;
      }

      .el-dialog__body {
        margin: 0 20px 20px 20px;
        padding: 0;
        overflow: auto;
      }
    }
  }
}

.icon-grid-enter-active,
.icon-grid-leave-active {
  transition: all 0.3s ease;
}

.icon-grid-enter-from,
.icon-grid-leave-to {
  opacity: 0;
  transform: scale(0.8);
}

.icon-grid-move {
  transition: transform 0.3s ease;
}
</style>
