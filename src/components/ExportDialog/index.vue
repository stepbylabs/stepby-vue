<template>
  <el-dialog
    v-model="visible"
    :title="title"
    :before-close="beforeClose"
    width="min(90%, 480px)"
    append-to-body
    :close-on-click-modal="false"
    @close="handleClose"
    destroy-on-close
  >
    <el-form label-width="80px" label-position="left">
      <el-form-item :label="t('exportDialog.range')">
        <el-radio-group :model-value="exportRange" @update:model-value="setExportRange" @change="handleRangeChange">
          <el-radio-button value="all">{{ t('exportDialog.allFields') }}</el-radio-button>
          <el-radio-button value="selected">{{ t('exportDialog.selectedFields') }}</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <Transition name="expand-fade">
        <div v-if="exportRange === 'selected'">
          <el-form-item :label="t('exportDialog.selectField')">
            <el-checkbox-group :model-value="selectedFields" @update:model-value="setSelectedFields">
              <el-checkbox v-for="col in columns" :key="col.field" :value="col.field" class="w-[140px] mb-2">
                {{ col.label }}
              </el-checkbox>
            </el-checkbox-group>
            <div class="mt-2">
              <el-button link type="primary" size="small" @click="selectAll">
                {{ t('exportDialog.selectAll') }}
              </el-button>
              <el-button link type="info" size="small" @click="selectNone">{{ t('exportDialog.clear') }}</el-button>
            </div>
          </el-form-item>
          <el-form-item>
            <el-alert
              :title="t('exportDialog.selectedCount', { selected: selectedFields.length, total: columns.length })"
              type="info"
              :closable="false"
              show-icon
            />
          </el-form-item>
        </div>
      </Transition>
    </el-form>
    <template #footer>
      <el-button @click="cancel">{{ t('exportDialog.cancel') }}</el-button>
      <el-button type="primary" :loading="exporting" @click="handleConfirm">
        {{ t('exportDialog.confirmExport') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { errorHub } from '@/utils/errorHub'
import { useI18n } from 'vue-i18n'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { writeIf } from '@/utils/epModel'

const { t } = useI18n()

/** 字段定义 */
export interface ExportField {
  /** 字段标识（传给后端的字段名，这里使用表头名称） */
  field: string
  /** 字段显示名称（表头） */
  label: string
}

interface Props {
  modelValue: boolean
  /** 字段列表 */
  columns: ExportField[]
  /** 对话框标题 */
  title?: string
  /**
   * 导出进行中（由调用方持有）：下载失败时调用方必须复位，
   * 否则按钮会永久停在 loading —— 用户既看不到结局也无法重试。
   */
  loading?: boolean
}

interface Emits {
  (e: 'update:modelValue', v: boolean): void
  (e: 'export', fields: string[] | null): void
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  loading: false
})
const emit = defineEmits<Emits>()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v)
})

const exportRange = ref<'all' | 'selected'>('all')
const selectedFields = ref<string[]>([])
const exporting = computed(() => props.loading)

watch(visible, (v: boolean) => {
  if (v) {
    exportRange.value = 'all'
    selectedFields.value = props.columns.map((c: ExportField) => c.field)
  }
})

// 关闭语义（b135）：改过导出范围 / 勾选后按 Esc、点遮罩或点 × 原先会静默丢弃选择
const { beforeClose, cancel } = useDialogDirtyGuard(visible, () => ({
  range: exportRange.value,
  fields: selectedFields.value
}))

// EP 的 radio-group updater / change 都是宽写回（string|number|boolean|undefined），
// 值域由本页的 'all' | 'selected' 决定：越界值丢弃并留 DEV 告警（与 b133 写入口守卫同源）
const setExportRange = writeIf(exportRange, (v): v is 'all' | 'selected' => v === 'all' || v === 'selected')
const setSelectedFields = writeIf(
  selectedFields,
  (v): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
)

function handleRangeChange(val: unknown) {
  if (val === 'all') {
    selectedFields.value = props.columns.map((c: ExportField) => c.field)
  }
}

function selectAll() {
  selectedFields.value = props.columns.map((c: ExportField) => c.field)
}

function selectNone() {
  selectedFields.value = []
}

function handleConfirm() {
  if (exporting.value) return
  if (exportRange.value === 'selected' && selectedFields.value.length === 0) {
    errorHub.report('warning', 'other', t('exportDialog.pleaseSelectField'))
    return
  }
  // 调用方负责实际下载（loading 由调用方持有），下载完成后通过 v-model 控制关闭对话框；
  // 失败时调用方复位 loading，按钮恢复可点、用户可改字段重试
  const fields = exportRange.value === 'all' ? null : [...selectedFields.value]
  emit('export', fields)
}

function handleClose() {
  selectedFields.value = []
  exportRange.value = 'all'
}
</script>
