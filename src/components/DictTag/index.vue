<template>
  <div>
    <template v-for="item in options" :key="item.value">
      <template v-if="isValueMatch(item.value)">
        <span
          v-if="
            (item.elTagType === 'default' || item.elTagType === '') &&
            (item.elTagClass === '' || item.elTagClass == null)
          "
          :class="item.elTagClass"
        >
          {{ item.label + ' ' }}
        </span>
        <el-tag v-else :type="tagTypeOf(item.elTagType)" :class="item.elTagClass">{{ item.label + ' ' }}</el-tag>
      </template>
    </template>
    <template v-if="unmatch && showValue">
      {{ handleArray(unmatchArray) }}
    </template>
  </div>
</template>

<script setup lang="ts">
import { EL_TAG_TYPES, type ElTagType } from '@/utils/stepby'

interface DictOption {
  label: string
  value: string | number
  elTagType?: string
  elTagClass?: string
}

// 字典项的 `elTagType` 来自后端 `sys_dict_data` 的自由字符串（`utils/dict.ts` 原样透传），
// 而 `el-tag` 的 `type` 只接受五个具名档位。收窄在渲染点做：档位外的值交给 EP 的缺省样式，
// 与改造前"渲染出一个没有对应样式的 `el-tag--<未知>` 类"在视觉上等价（本仓模板只写这五档）。
//
// b445：档位表与 `selectDictTagType` 共用同一份（`utils/stepby.ts`），不再各自维护。
// 两处各写一份时，"某页新增一个档位、组件没跟"会让同一字典在同一屏出现两种颜色。
function tagTypeOf(value: string | undefined): ElTagType | undefined {
  return EL_TAG_TYPES.find((t) => t === value)
}

interface Props {
  options?: DictOption[] | null
  value?: number | string | (number | string)[]
  showValue?: boolean
  separator?: string
}

// Vue 3.5 响应式解构默认值：编译器自动保持解构变量的响应性
const { options = null, value, showValue = true, separator = ',' } = defineProps<Props>()

// 记录未匹配的项（派生 computed，避免在 computed 中产生副作用）
const values = computed<(string | number)[]>(() => {
  if (value === null || typeof value === 'undefined' || value === '') return []
  if (typeof value === 'number' || typeof value === 'boolean') return [value]
  return Array.isArray(value) ? value.map((item: string | number) => '' + item) : String(value).split(separator)
})

const unmatchArray = computed<(string | number)[]>(() => {
  // 「选项为空」与「行里没有值」是两件事（b151）：原先这里对 `options` 非数组/空数组提前
  // 返回 `[]`，于是字典**没加载出来**（`useDict` 的失败读数正是 `[]`）与"该类型合法零条目"
  // 都渲染成空白单元格——和"这行本来没值"逐像素同形。空选项时值仍然是事实，必须走下面的
  // 未匹配回落（由 `showValue` 决定说不说出口），这样"失败/空字典"在单元格里也看得见。
  if (value === null || typeof value === 'undefined' || value === '') return []
  const opts = Array.isArray(options) ? options : []
  return values.value.filter((item: string | number) => !opts.some((v: DictOption) => String(v.value) === String(item)))
})

const unmatch = computed(() => unmatchArray.value.length > 0)

function handleArray(array: (string | number)[]): string {
  if (array.length === 0) return ''
  return array.reduce<string>((pre, cur) => {
    return pre + ' ' + cur
  }, '')
}

function isValueMatch(itemValue: string | number): boolean {
  return values.value.some((val: string | number) => String(val) === String(itemValue))
}
</script>

<style scoped>
.el-tag + .el-tag {
  margin-left: 10px;
}
</style>
