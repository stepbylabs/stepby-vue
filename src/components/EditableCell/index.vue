<template>
  <!-- 可编辑单元格：原先只有 @dblclick（键盘完全进不去编辑态）。
       补 role=button + tabindex + 回车/空格进入编辑（b89 项 9）；双击照旧可用。
       刻意不写 aria-label：`role="button"` 的可访问名由内容计算，单元格里的值本身就是名字，
       再叠一个 label 反而会把读屏念到的内容换成固定文案。 -->
  <div
    ref="rootRef"
    class="editable-cell inline-flex items-center gap-1 cursor-pointer min-h-[24px] py-0.5 px-1 rounded-[3px] w-full"
    role="button"
    tabindex="0"
    @dblclick="startEdit"
    @keydown.enter.prevent="startEdit"
    @keydown.space.prevent="startEdit"
    @keydown.esc="onRootEsc"
  >
    <Transition name="fade" mode="out-in">
      <!-- 编辑状态 -->
      <div v-if="editing" key="edit" class="flex-1 min-w-0">
        <el-input
          v-if="type === 'text'"
          :model-value="textValue"
          :maxlength="maxlength"
          size="small"
          ref="inputRef"
          @update:model-value="setText"
          @blur="commit"
          @keyup.enter="commit"
          @keyup.esc="cancel"
        />
        <el-input-number
          v-else-if="type === 'number'"
          :model-value="numberValue"
          size="small"
          :min="min"
          :max="max"
          :step="step"
          ref="inputRef"
          @update:model-value="setNumber"
          @blur="commit"
          @keyup.enter="commit"
          @keyup.esc="cancel"
        />
        <el-select
          v-else-if="type === 'select'"
          :model-value="selectValue"
          size="small"
          ref="inputRef"
          :filterable="filterable"
          :aria-label="cellAriaLabel"
          @update:model-value="setSelect"
          @change="commit"
          @blur="commit"
        >
          <el-option v-for="opt in options" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <el-date-picker
          v-else-if="type === 'date'"
          :model-value="dateValue"
          size="small"
          type="date"
          value-format="YYYY-MM-DD"
          ref="inputRef"
          @update:model-value="onDateChange"
          @blur="commit"
        />
        <el-switch
          v-else-if="type === 'switch'"
          :model-value="switchValue"
          :active-value="activeValue"
          :inactive-value="inactiveValue"
          @update:model-value="setSwitch"
          @change="commit"
          @keydown.esc.stop="cancel"
        />
      </div>
      <!-- 显示状态 -->
      <div v-else key="view" class="flex items-center gap-1 flex-1 min-w-0">
        <span class="cell-display flex-1 min-w-0 truncate" :class="{ 'cell-empty': isEmpty }">
          {{ displayText }}
        </span>
        <el-icon v-if="!readonly" class="cell-edit-icon text-xs text-text-secondary opacity-0 shrink-0">
          <Edit />
        </el-icon>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
// EditableCell 是可复用行内编辑组件。
//
// 值域刻意写成**显式联合**而不是泛型：泛型 `TValue` 在五个 EP 控件上只能得到
// `DistributeRef<TValue>`，与每个控件各自的写回类型（el-input 只回 string、el-input-number 回
// `number|undefined`、el-switch 回 `string|number|boolean`…）逐一不兼容，最终只能靠 cast 收场。
// 这里按"单元格能装什么"建模，再为每个控件各给一个**窄化 computed**：读侧把不适用于该控件的
// 类型折成该控件的合法空值，写侧原样落回 union —— 类型由运行时语义给出，不是标注出来的。
import modal from '@/plugins/modal'

type CellValue = string | number | boolean | null | undefined
/** switch 的活跃/非活跃值：与 el-switch 自己的 modelValue 值域一致 */
type SwitchValue = boolean | string | number

interface Option {
  label: string
  /** option 要同时用作 v-for 的 key 与 select 的取值，故只收可作 key 的标量 */
  value: string | number
}

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    modelValue: CellValue
    type?: 'text' | 'number' | 'select' | 'date' | 'switch'
    readonly?: boolean
    options?: Option[]
    filterable?: boolean
    min?: number
    max?: number
    step?: number
    /** 文本输入最大长度（默认 100；后端无上限的字段应由调用方显式放宽，避免静默截断致数据损坏） */
    maxlength?: number
    activeValue?: SwitchValue
    inactiveValue?: SwitchValue
    /** 显示值格式化函数 */
    formatter?: (val: CellValue) => string
    /** 无障碍标签：select 类型编辑时的 aria-label（建议调用方传入列头语义） */
    ariaLabel?: string
    /** 提交前校验函数，返回 string(错误信息) 或 true(通过) */
    validate?: (val: CellValue) => string | true
  }>(),
  {
    type: 'text',
    readonly: false,
    options: () => [],
    filterable: false,
    maxlength: 100,
    activeValue: true,
    inactiveValue: false
  }
)

const emit = defineEmits<{
  (e: 'update:modelValue', v: CellValue): void
  (e: 'commit', newVal: CellValue, oldVal: CellValue): void
}>()

const editing = ref(false)
const localValue = ref<CellValue>(props.modelValue)
const inputRef = ref<{ focus?: () => void } | null>(null)
/** b232：根单元格（tabindex=0）——退出编辑态后把焦点还给它，键盘用户才能接着 Tab 到下一格 */
const rootRef = ref<HTMLElement | null>(null)

watch(
  () => props.modelValue,
  (v: CellValue) => {
    if (!editing.value) localValue.value = v
  }
)

const isEmpty = computed(() => {
  return localValue.value === null || localValue.value === undefined || localValue.value === ''
})

// select 类型编辑框的无障碍标签：优先用调用方传入的列语义，兜底用通用文案
const cellAriaLabel = computed(() => props.ariaLabel ?? t('common.form.selectPlaceholder'))

// —— 各控件各自的窄化视图（读侧只交出该控件认识的类型，写侧落回 union） ——

/** el-input 只认 string|number；布尔按文本语义显示，空值显示为空串 */
const textValue = computed<string | number>(() => {
  const v = localValue.value
  if (v === null || v === undefined) return ''
  return typeof v === 'boolean' ? String(v) : v
})

/** el-input-number 只认 number|null|undefined；数字串按数值解析，解析不出视为清空 */
const numberValue = computed<number | null | undefined>(() => {
  const v = localValue.value
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
})

/** el-select 的 prop 类型不含 undefined（默认值即"未选"），空值统一折成 null */
const selectValue = computed<string | number | boolean | null>(() => localValue.value ?? null)

/** el-date-picker + value-format="YYYY-MM-DD" ⇒ 运行时值恒为日期串或空 */
const dateValue = computed<string | null | undefined>(() => {
  const v = localValue.value
  return typeof v === 'string' ? v : undefined
})

/** el-switch 的值域是 string|number|boolean，别的类型视为未设置 */
const switchValue = computed<SwitchValue | undefined>(() => {
  const v = localValue.value
  return typeof v === 'boolean' || typeof v === 'string' || typeof v === 'number' ? v : undefined
})

function setText(v: string): void {
  localValue.value = v
}

function setNumber(v: number | undefined): void {
  localValue.value = v
}

function setSelect(v: string | number | boolean): void {
  localValue.value = v
}

// EP `ElDatePicker` 的 d.ts 只声明 `update:modelValue` 一个 emit（date-picker.mjs:16 `emits:[UPDATE_MODEL_EVENT]`），
// `change`/`blur` 是 attrs 透传到内层 common picker 后才发的（picker.mjs 的 emits 含 CHANGE_EVENT/"blur"），
// 故 `@change` 在 vue-tsc 里报 TS2353。这里改用唯一被声明的 `update:modelValue` 落值并提交：
// 单选日期时 onPick 先把 pickerVisible 置 false 再 emitInput（use-common-picker.mjs:52-58），值落地时面板已在关闭，
// 与改造前挂 `change`（pickerVisible watcher 的 nextTick 里发，仅晚一拍）的卸载时机几乎一致，不会多闪断。
// `@blur` 保留：点开面板后不选日期直接点别处时靠它退出编辑态（与 text/number 分支一致）。
function onDateChange(v: string | null | undefined): void {
  localValue.value = v
  void commit()
}

function setSwitch(v: SwitchValue): void {
  localValue.value = v
}

const displayText = computed(() => {
  const val = props.modelValue
  if (props.formatter) return props.formatter(val)
  if (isEmpty.value) return t('editableCell.empty')
  if (props.type === 'select' && props.options.length > 0) {
    const opt = props.options.find((o: Option) => o.value === val)
    return opt ? opt.label : String(val)
  }
  if (props.type === 'switch') {
    return val === props.activeValue ? t('common.yes') : t('common.no')
  }
  return String(val)
})

/** b218：进入编辑时快照基线。编辑中父级可能因列表刷新更新 props.modelValue，
 *  watch 刻意不跟随（editing 时不同步 localValue），若 commit 再读实时 props.modelValue
 *  当 oldVal，回滚基线就会错位（用户看到刷新后的新值、失败回滚却变回旧值）。
 *  用进入编辑那一刻的快照当 oldVal，才是用户实际替换掉的值。 */
let editBaseline: string | number | boolean | null | undefined = undefined

async function startEdit() {
  if (props.readonly || editing.value) return
  editing.value = true
  editBaseline = props.modelValue
  localValue.value = props.modelValue
  await nextTick()
  // 让子组件获取焦点
  inputRef.value?.focus?.()
}

/**
 * b232：退出编辑态的**唯一出口**——所有分支（校验失败/值未变/成功/cancel）都走这里，
 * 避免"某条分支忘了归还焦点"再度发生（同类横向检索：一个出口覆盖五个 return 点）。
 * 焦点归还放在 nextTick 之后：`<Transition mode="out-in">` 要先卸载内层 input，
 * 立刻 focus 会被随后卸载的元素把焦点带回 body；延迟一拍等 DOM 稳定才落回根单元格。
 */
async function exitEdit(): Promise<void> {
  editing.value = false
  await nextTick()
  rootRef.value?.focus?.()
}

async function commit() {
  if (!editing.value) return
  const oldVal = editBaseline
  const newVal = localValue.value
  // 校验
  if (props.validate) {
    const result = props.validate(newVal)
    if (result !== true) {
      modal.msgError(result || t('editableCell.validateFailed'))
      // 校验失败时恢复 localValue 到编辑基线（b218：非实时 props，避免父级刷新后的值被写回）
      localValue.value = editBaseline
      await exitEdit()
      return
    }
  }
  // 值未变化
  if (newVal === oldVal) {
    await exitEdit()
    return
  }
  emit('update:modelValue', newVal)
  emit('commit', newVal, oldVal)
  await exitEdit()
}

async function cancel() {
  if (!editing.value) return
  localValue.value = editBaseline
  await exitEdit()
}

/** b232：编辑态下按 Esc 取消——根 div 的 keydown.enter/space 只在非编辑态进编辑（有 editing guard），
 *  但 Esc 此前根层没监听、内层除 text/number 外也没绑，键盘用户无法取消 switch/select/date 的编辑。 */
function onRootEsc(): void {
  if (editing.value) void cancel()
}

// 暴露方法
defineExpose({
  startEdit,
  cancel
})
</script>

<style lang="scss" scoped>
.editable-cell {
  transition: background 0.15s;

  &:hover {
    background: var(--el-fill-color-light, #f5f7fa);

    .cell-edit-icon {
      opacity: 1;
    }
  }
}

.cell-display {
  &.cell-empty {
    color: var(--el-text-color-placeholder, #c0c4cc);
    font-style: italic;
  }
}

.cell-edit-icon {
  transition: opacity 0.15s;
}

.editable-cell :deep(.el-input),
.editable-cell :deep(.el-input-number),
.editable-cell :deep(.el-select),
.editable-cell :deep(.el-date-editor) {
  width: 100%;
}
</style>
