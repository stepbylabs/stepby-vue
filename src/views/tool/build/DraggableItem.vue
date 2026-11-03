<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <!--
    画布项"点选即激活"（activeItem）原本只有鼠标通道，键盘用户完全无法选中组件。
    这里补 role/tabindex/键盘激活三件。已知取舍：colFormItem 的画布项内部确实渲染了一个
    真实表单控件（预览用），构成"控件套控件"——彻底解法要把画布改成 listbox/option 编排
    （方向键在组件间移动），属表单设计器的独立立项；本批先把激活动作做成键盘可达。
  -->
  <el-col
    :span="element.span"
    :class="className"
    role="button"
    tabindex="0"
    :aria-label="element.label || element.componentName"
    @click.stop="activeItem(element)"
    @keydown.enter.stop.prevent="activeItem(element)"
    @keydown.space.stop.prevent="activeItem(element)"
  >
    <Transition mode="out-in" name="fade">
      <el-form-item
        :label="element.label"
        :label-width="asNumber(element.labelWidth)"
        :required="element.required"
        v-if="element.layout === 'colFormItem'"
        key="col"
      >
        <!-- `null` 不进控件值域：render 组件的 modelValue 只接受值/未设置两档，
             配置表里的「未设置默认值」是 null，因此这里折算成 undefined 而不是让它穿进去。 -->
        <render :key="element.tag" :conf="element" :model-value="element.defaultValue ?? undefined" />
      </el-form-item>
      <!-- 行容器同样是"点选即激活"的画布项，与上面的 el-col 同批补齐三件 -->
      <el-row
        :gutter="element.gutter"
        :class="element.class"
        role="button"
        tabindex="0"
        :aria-label="element.componentName"
        @click.stop="activeItem(element)"
        @keydown.enter.stop.prevent="activeItem(element)"
        @keydown.space.stop.prevent="activeItem(element)"
        v-else
        key="row"
      >
        <span class="component-name">{{ element.componentName }}</span>
        <draggable
          v-bind="innerSortable"
          :list="element.children"
          class="drag-wrapper"
          item-key="label"
          ref="draggableItemRef"
          :component-data="getComponentData()"
        >
          <template #item="scoped">
            <draggable-item
              :key="scoped.element.renderKey"
              :drawing-list="element.children ?? []"
              :element="scoped.element"
              :index="scoped.index"
              :active-id="activeId"
              :form-conf="formConf"
              @activeItem="activeItem(scoped.element)"
              @copyItem="copyItem(scoped.element, element.children)"
              @deleteItem="deleteItem(scoped.index, element.children)"
            />
          </template>
        </draggable>
      </el-row>
    </Transition>
    <span
      class="drawing-item-copy"
      role="button"
      tabindex="0"
      :aria-label="t('common.copy')"
      :title="t('common.copy')"
      @click.stop="copyItem(element)"
      @keydown.enter.stop.prevent="copyItem(element)"
      @keydown.space.stop.prevent="copyItem(element)"
    >
      <el-icon><CopyDocument /></el-icon>
    </span>
    <span
      class="drawing-item-delete"
      role="button"
      tabindex="0"
      :aria-label="t('common.delete')"
      :title="t('common.delete')"
      @click.stop="deleteItem(index)"
      @keydown.enter.stop.prevent="deleteItem(index)"
      @keydown.space.stop.prevent="deleteItem(index)"
    >
      <el-icon><Delete /></el-icon>
    </span>
  </el-col>
</template>
<script setup lang="ts" name="DraggableItem">
// 表单构建器拖拽项：element/children 用 BuildNodeData 最小约束（动态字段经索引签名放行）
const { t } = useI18n()
import draggable from 'vuedraggable'
// 行容器内层的拖拽转发项（`group` / `animation` 不在库的 props 里，经 `$attrs` 交给 Sortable.create()）。
// 值域只取 `sortablejs` 的 `SortableOptions` 这一份；形状与改造前的 `group="componentsGroup"` +
// `:animation="340"` 逐字等价。为什么不在类型层重复声明见 `tool/build/index.vue::panelSortable` 的注释。
import type { SortableOptions } from 'sortablejs'
import render from '@/utils/generator/render'
// 标签宽度走 `asNumber`：el-form-item 的 `label-width` 本来就接受数字（内部 addUnit 补 px），
// 原先这里写的是 `element.labelWidth ? element.labelWidth + 'px' : undefined` —— 与 index.vue
// 同一句规则的第二份实现（㉘：写两遍就有两个严格度），且拼出来的字符串还要再被解析回长度。
import { asNumber } from './activeValue'
import type { BuildFormConf, BuildNodeData } from './types'

const props = defineProps<{
  element: BuildNodeData
  index: number
  drawingList: BuildNodeData[]
  activeId: string | number
  formConf: BuildFormConf
}>()
const className = ref('')
const draggableItemRef = useTemplateRef('draggableItemRef')
const emits = defineEmits(['activeItem', 'copyItem', 'deleteItem'])

/** 行容器内层与外层共享同一个拖拽组，换位动画 340ms（与画布同一档，见 index.vue::canvasSortable） */
const innerSortable: SortableOptions = {
  group: 'componentsGroup',
  animation: 340
}

function activeItem(item: BuildNodeData): void {
  emits('activeItem', item)
}
function copyItem(item: BuildNodeData, parent?: BuildNodeData[]): void {
  emits('copyItem', item, parent ?? props.drawingList)
}
function deleteItem(item: number, parent?: BuildNodeData[]): void {
  emits('deleteItem', item, parent ?? props.drawingList)
}

function getComponentData(): Record<string, unknown> {
  return {
    gutter: props.element.gutter,
    justify: props.element.justify,
    align: props.element.align
  }
}

watch(
  () => props.activeId,
  (val: string | number) => {
    className.value =
      (props.element.layout === 'rowFormItem' ? 'drawing-row-item' : 'drawing-item') +
      (val === props.element.formId ? ' active-from-item' : '')
    if (props.formConf.unFocusedComponentBorder) {
      className.value += ' unfocus-bordered'
    }
  },
  { immediate: true }
)
</script>
