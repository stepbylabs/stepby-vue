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

    <el-collapse v-model="activeTemplatePanels" class="mt-3">
      <el-collapse-item name="fields">
        <template #title>
          <span class="text-sm font-medium">{{ t('asyncImport.templateFields.title') }}</span>
          <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
            {{
              t('asyncImport.templateFields.summary', {
                selected: selectedTemplateFields.length,
                total: templateFields.length
              })
            }}
          </span>
        </template>
        <div v-if="templateFieldsLoading" class="text-xs text-[var(--el-text-color-secondary)]">
          {{ t('asyncImport.templateFields.loading') }}
        </div>
        <div v-else-if="templateFields.length">
          <div class="flex flex-wrap gap-x-4 gap-y-1" data-testid="template-field-options">
            <el-checkbox
              v-for="field in templateFields"
              :key="field.key"
              :model-value="selectedTemplateFields.includes(field.key)"
              :disabled="busy || templatePrefSaving || field.required"
              @update:model-value="handleToggleTemplateField(field.key, $event === true)"
            >
              <span>{{ templateFieldLabel(field) }}</span>
              <el-tag v-if="field.required" size="small" type="danger" class="ml-1">
                {{ t('asyncImport.templateFields.required') }}
              </el-tag>
              <el-tag v-if="field.sensitive" size="small" type="warning" class="ml-1">
                {{ t('asyncImport.templateFields.sensitive') }}
              </el-tag>
            </el-checkbox>
          </div>
          <div class="mt-2 text-xs text-[var(--el-text-color-secondary)]">
            {{ t('asyncImport.templateFields.orderHint') }}
          </div>
          <div
            class="mt-1 max-h-40 overflow-y-auto rounded border border-[var(--el-border-color-lighter)] px-2 py-1"
            data-testid="selected-template-fields"
          >
            <div
              v-for="(key, index) in selectedTemplateFields"
              :key="key"
              class="flex items-center gap-2 py-0.5 text-xs"
              data-testid="selected-template-field"
            >
              <span class="min-w-0 flex-1 truncate">{{ templateFieldLabelByKey(key) }}</span>
              <el-button
                link
                size="small"
                :disabled="busy || templatePrefSaving || index === 0"
                :aria-label="t('asyncImport.templateFields.moveUp')"
                @click="handleMoveTemplateField(index, -1)"
              >
                ↑
              </el-button>
              <el-button
                link
                size="small"
                :disabled="busy || templatePrefSaving || index === selectedTemplateFields.length - 1"
                :aria-label="t('asyncImport.templateFields.moveDown')"
                @click="handleMoveTemplateField(index, 1)"
              >
                ↓
              </el-button>
              <el-button
                link
                type="danger"
                size="small"
                :disabled="busy || templatePrefSaving || isRequiredTemplateField(key)"
                :aria-label="t('asyncImport.templateFields.remove')"
                @click="handleRemoveTemplateField(key)"
              >
                ×
              </el-button>
            </div>
          </div>
          <div class="mt-2 flex items-center gap-2">
            <el-button
              size="small"
              type="primary"
              :loading="templatePrefSaving"
              :disabled="busy || !templateFieldsLoaded || selectedTemplateFields.length === 0"
              @click="handleSaveTemplatePref"
            >
              {{ t('asyncImport.templateFields.save') }}
            </el-button>
            <el-button
              size="small"
              :disabled="busy || templatePrefSaving || !templateFieldsLoaded"
              @click="handleResetTemplatePref"
            >
              {{ t('asyncImport.templateFields.reset') }}
            </el-button>
            <span v-if="templateFieldsError" class="text-xs text-[var(--el-color-danger)]">
              {{ templateFieldsError }}
            </span>
          </div>
        </div>
        <div v-else class="text-xs text-[var(--el-color-danger)]">
          {{ templateFieldsError || t('asyncImport.templateFields.loadFailed') }}
        </div>
      </el-collapse-item>
    </el-collapse>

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
import type { CollapseModelValue, UploadInstance, UploadFile, UploadUserFile } from 'element-plus'
import modal from '@/plugins/modal'
import { download } from '@/utils/request'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import {
  getImportTemplateFields,
  getImportTemplatePrefs,
  precheckAsyncImport,
  saveImportTemplatePref,
  submitAsyncImport,
  type AsyncImportModule,
  type AsyncImportPrecheckResult,
  type AsyncImportTemplateField
} from '@/api/system/asyncImport'
import {
  moveTemplateField,
  resolveTemplateSelection,
  templateFieldLabel as localizedTemplateFieldLabel
} from './templateFields'

const { t, locale } = useI18n()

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
const activeTemplatePanels = ref<CollapseModelValue>([])
const templateFields = ref<AsyncImportTemplateField[]>([])
const templateFieldsLoaded = ref(false)
const templateFieldsLoading = ref(false)
const templateFieldsError = ref('')
const selectedTemplateFields = ref<string[]>([])
const initialTemplateFields = ref<string[]>([])
const templatePrefSaving = ref(false)
let templateLoadTicket = 0
let templateLoadPromise: Promise<void> | null = null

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
const templateFieldsDirty = computed(() => {
  if (!templateFieldsLoaded.value) return false
  return selectedTemplateFields.value.join(',') !== initialTemplateFields.value.join(',')
})

function templateFieldLabel(field: AsyncImportTemplateField): string {
  return localizedTemplateFieldLabel(field, locale.value)
}

function templateFieldLabelByKey(key: string): string {
  const field = templateFields.value.find((item) => item.key === key)
  return field ? templateFieldLabel(field) : key
}

function isRequiredTemplateField(key: string): boolean {
  return templateFields.value.some((field) => field.key === key && field.required)
}

// 关闭语义与同步导入一致：选过文件/勾过覆盖更新/改过未保存模板字段后按 Esc 或点 × 先确认
const { beforeClose, cancel } = useDialogDirtyGuard(visible, () => ({
  file: selectedFile.value?.name ?? null,
  updateSupport: updateSupport.value,
  templateFields: templateFieldsDirty.value ? selectedTemplateFields.value.join(',') : null
}))

function handleBeforeClose(done: () => void): void {
  if (submitLoading.value) return
  beforeClose(done)
}

function resetState(): void {
  templateLoadTicket += 1
  selectedFile.value = null
  fileList.value = []
  updateSupport.value = false
  precheckResult.value = null
  precheckLoading.value = false
  submitLoading.value = false
  activeTemplatePanels.value = []
  templateFields.value = []
  templateFieldsLoaded.value = false
  templateFieldsLoading.value = false
  templateFieldsError.value = ''
  selectedTemplateFields.value = []
  initialTemplateFields.value = []
  templatePrefSaving.value = false
  templateLoadPromise = null
  uploadRef.value?.clearFiles()
}

function open(): void {
  resetState()
  visible.value = true
  nextTick(() => {
    uploadRef.value?.clearFiles()
  })
  void startTemplateFieldsLoad()
}

function startTemplateFieldsLoad(): Promise<void> {
  const promise = loadTemplateFields().finally(() => {
    if (templateLoadPromise === promise) templateLoadPromise = null
  })
  templateLoadPromise = promise
  return promise
}

async function loadTemplateFields(): Promise<void> {
  const ticket = ++templateLoadTicket
  const module = props.module
  templateFieldsLoading.value = true
  templateFieldsError.value = ''
  try {
    const [fieldsRes, prefsRes] = await Promise.allSettled([getImportTemplateFields(module), getImportTemplatePrefs()])
    if (ticket !== templateLoadTicket || module !== props.module) return
    if (fieldsRes.status !== 'fulfilled') {
      templateFields.value = []
      selectedTemplateFields.value = []
      initialTemplateFields.value = []
      templateFieldsLoaded.value = false
      templateFieldsError.value = t('asyncImport.templateFields.loadFailed')
      return
    }
    const fields = fieldsRes.value.data?.fields ?? []
    const saved = prefsRes.status === 'fulfilled' ? prefsRes.value.data?.prefs?.[module] : undefined
    const selected = resolveTemplateSelection(fields, saved)
    templateFields.value = fields
    selectedTemplateFields.value = selected
    initialTemplateFields.value = selected.slice()
    templateFieldsLoaded.value = fields.length > 0
    if (!fields.length) {
      templateFieldsError.value = t('asyncImport.templateFields.loadFailed')
    }
  } catch {
    if (ticket !== templateLoadTicket || module !== props.module) return
    templateFields.value = []
    selectedTemplateFields.value = []
    initialTemplateFields.value = []
    templateFieldsLoaded.value = false
    templateFieldsError.value = t('asyncImport.templateFields.loadFailed')
  } finally {
    if (ticket === templateLoadTicket && module === props.module) {
      templateFieldsLoading.value = false
    }
  }
}

function handleToggleTemplateField(key: string, checked: boolean): void {
  if (isRequiredTemplateField(key)) return
  if (checked) {
    if (!selectedTemplateFields.value.includes(key)) {
      selectedTemplateFields.value = [...selectedTemplateFields.value, key]
    }
  } else {
    selectedTemplateFields.value = selectedTemplateFields.value.filter((item) => item !== key)
  }
}

function handleMoveTemplateField(index: number, delta: number): void {
  selectedTemplateFields.value = moveTemplateField(selectedTemplateFields.value, index, delta)
}

function handleRemoveTemplateField(key: string): void {
  if (isRequiredTemplateField(key)) return
  selectedTemplateFields.value = selectedTemplateFields.value.filter((item) => item !== key)
}

async function handleSaveTemplatePref(): Promise<void> {
  if (templatePrefSaving.value || !templateFieldsLoaded.value) return
  templatePrefSaving.value = true
  templateFieldsError.value = ''
  try {
    const res = await saveImportTemplatePref(props.module, selectedTemplateFields.value)
    const saved = res.data?.prefs?.[props.module]
    if (saved?.length) {
      const selected = resolveTemplateSelection(templateFields.value, saved)
      selectedTemplateFields.value = selected
      initialTemplateFields.value = selected.slice()
    } else {
      initialTemplateFields.value = selectedTemplateFields.value.slice()
    }
    modal.msgSuccess(t('asyncImport.templateFields.saved'))
  } catch {
    // 请求层已统一提示错误；保留当前未保存选择供用户重试
  } finally {
    templatePrefSaving.value = false
  }
}

async function handleResetTemplatePref(): Promise<void> {
  if (templatePrefSaving.value || !templateFieldsLoaded.value) return
  templatePrefSaving.value = true
  templateFieldsError.value = ''
  try {
    await saveImportTemplatePref(props.module, [])
    const allKeys = templateFields.value.map((field) => field.key)
    selectedTemplateFields.value = allKeys
    initialTemplateFields.value = allKeys.slice()
    modal.msgSuccess(t('asyncImport.templateFields.resetDone'))
  } catch {
    // 请求层已统一提示错误；保留当前选择供用户重试
  } finally {
    templatePrefSaving.value = false
  }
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
  void (async () => {
    try {
      if (templateLoadPromise) {
        await templateLoadPromise
      } else if (!templateFieldsLoaded.value) {
        await startTemplateFieldsLoad()
      }
      const fields = selectedTemplateFields.value
      const params = templateFieldsLoaded.value && fields.length ? { fields: fields.join(',') } : {}
      await download(
        `/system/async-import/${props.module}/template`,
        params,
        `${props.templateFileName}_${new Date().getTime()}.xlsx`
      )
    } catch {
      // 失败提示由请求拦截器统一处理；仅复位下载按钮闸
    } finally {
      templateDownloading.value = false
    }
  })()
}

async function handlePrecheck(): Promise<void> {
  const file = selectedFile.value
  if (precheckLoading.value || !file || busy.value) return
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
  if (submitLoading.value || !file || busy.value) return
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
