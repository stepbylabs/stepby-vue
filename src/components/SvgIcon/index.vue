<template>
  <svg :class="svgClass" class="w-[1em] h-[1em] relative fill-current align-[-2px]" aria-hidden="true">
    <use :xlink:href="iconName" :fill="color" />
  </svg>
</template>

<script setup lang="ts">
import { reportMissingSpriteIcon, resolveSpriteIcon, spriteHasIcon } from './spriteIcon'

const props = defineProps({
  iconClass: {
    type: String,
    required: true
  },
  className: {
    type: String,
    default: ''
  },
  color: {
    type: String,
    default: ''
  }
})

// 解析走单一实现（spriteIcon.ts）：未知名回退到中性图标，不再留一块空白。
const resolvedName = computed(() => resolveSpriteIcon(props.iconClass))
const iconName = computed(() => (resolvedName.value ? `#icon-${resolvedName.value}` : ''))
const svgClass = computed(() => (props.className ? `svg-icon ${props.className}` : 'svg-icon'))

// 上报放在 watch 而不是 computed 里：computed 在渲染期求值，期间写响应式监控会打乱渲染时序。
watch(
  () => props.iconClass,
  (name) => {
    if (name && !spriteHasIcon(name)) reportMissingSpriteIcon(name)
  },
  { immediate: true }
)
</script>

<style scoped lang="scss">
.sub-el-icon,
.nav-icon {
  display: inline-block;
  font-size: 15px;
  margin-right: 12px;
  position: relative;
}
</style>
