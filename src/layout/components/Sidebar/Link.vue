<template>
  <component :is="type" v-bind="linkProps()">
    <slot />
  </component>
</template>

<script setup lang="ts">
import { isExternal } from '@/utils/validate'

const props = defineProps({
  to: {
    type: [String, Object],
    required: true
  }
})

// `to` 允许对象（router-link 的 location），而"是否外链"只对字符串有意义：
// 旧实现把它直接交给 `isExternal(path: string)`，运行时会因 `Object.entries` 之类拿到非字符串；
// 这里先按 `typeof` 收窄（b176）
const externalHref = computed<string | null>(() => (typeof props.to === 'string' ? props.to : null))

const isExt = computed(() => {
  return externalHref.value !== null && isExternal(externalHref.value)
})

const type = computed(() => {
  if (isExt.value) {
    return 'a'
  }
  return 'router-link'
})

function linkProps() {
  if (isExt.value) {
    return {
      href: externalHref.value ?? undefined,
      target: '_blank',
      rel: 'noopener'
    }
  }
  return {
    to: props.to
  }
}
</script>
