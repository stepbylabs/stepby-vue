<template>
  <el-dialog
    :title="t('asyncImport.title')"
    v-model="visible"
    :before-close="handleBeforeClose"
    :show-close="!submitLoading"
    :close-on-click-modal="false"
    width="560px"
    append-to-body
    @close="handleClose"
    destroy-on-close
  >
    <el-upload
      ref="uploadRef"
      v-model:file-list="fileList"
      :limit="1"
      accept=".xlsx"
      :disabled="busy"
      :on-change="handleFileChange"
      :on-remove="handleFileRemove"
      :on-exceed="handleExceed"
      :auto-upload="false"
      drag
    >
      <el-icon class="el-icon--upload"><upload-filled /></el-icon>
      <div class="el-upload__text">
        {{ t('excelImport.dragText') }}
        <em>{{ t('excelImport.clickUpload') }}</em>
      </div>
      <template #tip>
        <div class="el-upload__tip text-center">
          <div class="el-upload__tip">
            <el-checkbox
              :model-value="effectiveUpdateSupport"
              :disabled="busy || !allowUpdate"
              @update:model-value="handleUpdateSupportChange"
            >
              {{ t('asyncImport.updateSupportLabel') }}
            </el-checkbox>
            <div v-if="!allowUpdate" class="text-xs text-[var(--el-text-color-secondary)]">
              {{ t('asyncImport.updateSupportDenied') }}
            </div>
          </div>
          <span>{{ t('asyncImport.tip') }}</span>
          <el-button
            link
            type="primary"
            class="text-xs align-baseline"
            :loading="templateDownloading"
            :disabled="busy"
            @click="handleDownloadTemplate"
          >
            {{ t('asyncImport.downloadTemplate') }}
          </el-button>
        </div>
      </template>
    </el-upload>

    <template v-if="precheckResult">
      <el-alert class="mt-3" :type="precheckAlertType" :title="precheckSummary" :closable="false" show-icon />
      <el-alert class="mt-2" type="info" :title="precheckHint" :closable="false" show-icon />
      <el-table
        v-if="precheckResult.errorList.length"
        :data="precheckResult.errorList"
        size="small"
        max-height="260"
        border
        class="mt-3"
        :header-cell-style="{ background: 'var(--el-fill-color-light)', color: 'var(--el-table-header-text-color)' }"
      >
        <el-table-column :label="t('asyncImport.column.rowNum')" prop="rowNum" align="center" width="100" />
        <el-table-column :label="t('asyncImport.column.error')" prop="error" min-width="240" show-overflow-tooltip />
      </el-table>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :loading="precheckLoading" :disabled="!selectedFile || busy" @click="handlePrecheck">
          {{ t('asyncImport.precheck') }}
        </el-button>
        <el-button
          type="primary"
          :loading="submitLoading"
          :disabled="!selectedFile || precheckLoading"
          @click="handleSubmit"
        >
          {{ t('asyncImport.submit') }}
        </el-button>
        <el-button :disabled="submitLoading" @click="cancel">{{ t('asyncImport.close') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { UploadInstance, UploadFile, UploadUserFile } from 'element-plus'
import modal from '@/plugins/modal'
import { download } from '@/utils/request'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import {
  precheckAsyncImport,
  submitAsyncImport,
  type AsyncImportModule,
  type AsyncImportPrecheckResult
} from '@/api/system/asyncImport'

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    /** 模块编码（与后端 AsyncImportModule 一致） */
    module: AsyncImportModule
    /** 模板文件名前缀（下载文件名 `<prefix>_<timestamp>.xlsx`） */
    templateFileName?: string
    /** 是否允许覆盖更新（缺少模块编辑权限时由页面传 false，复选框禁用且提交强制 false） */
    allowUpdate?: boolean
  }>(),
  { templateFileName: 'import_template', allowUpdate: true }
)

const emit = defineEmits<{ (e: 'submitted', taskId: number): void }>()

const uploadRef = useTemplateRef<UploadInstance>('uploadRef')
const visible = ref(false)
const fileList = ref<UploadUserFile[]>([])
const selectedFile = ref<File | null>(null)
const updateSupport = ref(false)
const precheckLoading = ref(false)
const submitLoading = ref(false)
const templateDownloading = ref(false)
const precheckResult = ref<AsyncImportPrecheckResult | null>(null)

const busy = computed(() => precheckLoading.value || submitLoading.value)
const effectiveUpdateSupport = computed(() => props.allowUpdate && updateSupport.value)
const precheckSummary = computed(() => {
  const r = precheckResult.value
  if (!r) return ''
  return t('asyncImport.precheckSummary', {
    total: r.totalRows,
    valid: r.validRows,
    invalid: r.invalidRows
  })
})
const precheckAlertType = computed<'success' | 'warning'>(() => {
  const r = precheckResult.value
  if (!r || r.totalRows === 0 || r.invalidRows > 0) return 'warning'
  return 'success'
})
const precheckHint = computed(() => {
  const r = precheckResult.value
  if (!r) return ''
  if (r.totalRows === 0) return t('asyncImport.precheckNoRows')
  if (r.invalidRows > 0) return t('asyncImport.precheckHasInvalid')
  return t('asyncImport.precheckAllValid')
})

// 关闭语义与同步导入一致：选过文件/勾过覆盖更新后按 Esc 或点 × 先确认，避免静默丢弃
const { beforeClose, cancel } = useDialogDirtyGuard(visible, () => ({
  file: selectedFile.value?.name ?? null,
  updateSupport: updateSupport.value
}))

function handleBeforeClose(done: () => void): void {
  if (submitLoading.value) return
  beforeClose(done)
}

function resetState(): void {
  selectedFile.value = null
  fileList.value = []
  updateSupport.value = false
  precheckResult.value = null
  precheckLoading.value = false
  submitLoading.value = false
  uploadRef.value?.clearFiles()
}

function open(): void {
  resetState()
  visible.value = true
  nextTick(() => {
    uploadRef.value?.clearFiles()
  })
}

function handleClose(): void {
  resetState()
}

function resetPrecheck(): void {
  precheckResult.value = null
}

function handleFileChange(file: UploadFile): void {
  resetPrecheck()
  const raw = file.raw ?? null
  if (!raw || !raw.name.toLowerCase().endsWith('.xlsx')) {
    selectedFile.value = null
    fileList.value = []
    uploadRef.value?.clearFiles()
    if (raw) modal.msgError(t('asyncImport.fileTypeError'))
    return
  }
  selectedFile.value = raw
}

function handleFileRemove(): void {
  resetPrecheck()
  selectedFile.value = null
  fileList.value = []
}

function handleExceed(): void {
  modal.msgWarning(t('excelImport.tip'))
}

function handleUpdateSupportChange(value: unknown): void {
  if (!props.allowUpdate) {
    updateSupport.value = false
    return
  }
  updateSupport.value = value === true
  resetPrecheck()
}

function handleDownloadTemplate(): void {
  if (templateDownloading.value) return
  templateDownloading.value = true
  void download(
    `/system/async-import/${props.module}/template`,
    {},
    `${props.templateFileName}_${new Date().getTime()}.xlsx`
  ).finally(() => {
    templateDownloading.value = false
  })
}

async function handlePrecheck(): Promise<void> {
  const file = selectedFile.value
  if (!file || busy.value) return
  precheckLoading.value = true
  try {
    const res = await precheckAsyncImport(props.module, file, effectiveUpdateSupport.value)
    precheckResult.value = res.data ?? null
  } catch {
    // 请求层已统一提示错误；保留用户选择与上一次预检结果
  } finally {
    precheckLoading.value = false
  }
}

async function handleSubmit(): Promise<void> {
  const file = selectedFile.value
  if (!file || busy.value) return
  submitLoading.value = true
  try {
    const res = await submitAsyncImport(props.module, file, effectiveUpdateSupport.value)
    const taskId = Number(res.data?.taskId ?? 0)
    if (!taskId) return
    visible.value = false
    modal.msgSuccess(t('asyncImport.submitted', { taskId }))
    emit('submitted', taskId)
  } catch {
    // 请求层已统一提示错误；保留弹窗让用户修正后重试
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ open })
</script>
