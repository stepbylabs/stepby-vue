<template>
  <el-dialog
    :title="displayTitle"
    v-model="visible"
    :before-close="beforeClose"
    :width="width"
    append-to-body
    @close="handleClose"
    destroy-on-close
  >
    <el-upload
      ref="uploadRef"
      :limit="1"
      accept=".xlsx"
      :disabled="isUploading"
      :http-request="handleHttpRequest"
      :on-change="handleFileChange"
      :on-remove="handleFileRemove"
      :on-success="handleSuccess"
      :on-error="handleError"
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
              :disabled="!allowUpdate"
              @update:model-value="handleUpdateSupportChange"
            >
              {{ displayUpdateSupportLabel }}
            </el-checkbox>
            <div v-if="!allowUpdate" class="text-xs text-[var(--el-text-color-secondary)]">
              {{ t('excelImport.updateSupportDenied') }}
            </div>
          </div>
          <span>{{ t('excelImport.tip') }}</span>
          <el-button
            link
            v-if="templateUrl"
            type="primary"
            class="text-xs align-baseline"
            :loading="templateDownloading"
            @click="handleDownloadTemplate"
          >
            {{ t('excelImport.downloadTemplate') }}
          </el-button>
        </div>
      </template>
    </el-upload>
    <template v-if="result">
      <el-alert
        class="mt-3"
        :type="errorList.length ? 'warning' : 'success'"
        :title="resultMessage"
        :closable="false"
        show-icon
      />
      <!-- b201：部分成功时成功行已入库，修正失败行后重传同一文件会撞「用户名已存在」；
           提示用户勾选覆盖更新，否则默认关闭态下无法完成「修正重传」闭环。 -->
      <el-alert
        v-if="allowUpdate && successCount > 0 && errorList.length > 0"
        class="mt-2"
        type="info"
        :title="t('excelImport.retryWithUpdateHint')"
        :closable="false"
        show-icon
      />
      <el-table
        v-if="errorList.length"
        :data="errorList"
        size="small"
        max-height="260"
        border
        class="mt-3"
        :header-cell-style="{ background: 'var(--el-fill-color-light)', color: 'var(--el-table-header-text-color)' }"
      >
        <el-table-column :label="t('excelImport.column.rowNum')" prop="rowNum" align="center" width="100" />
        <el-table-column :label="t('excelImport.column.error')" prop="error" min-width="240" show-overflow-tooltip />
      </el-table>
    </template>
    <template #footer>
      <div class="dialog-footer">
        <el-button type="primary" :loading="isUploading" @click="handleSubmit">
          {{ t('excelImport.confirm') }}
        </el-button>
        <el-button @click="cancel">{{ t('excelImport.cancel') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import type { UploadInstance, UploadFile, UploadRequestOptions } from 'element-plus'
import type { AjaxResult } from '@/types/api/common'
import modal from '@/plugins/modal'
import { download } from '@/utils/request'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { uploadViaRequest } from '@/utils/uploadRequest'

// 后端导入结果（AjaxResult.data）：成功数 + 校验失败明细
interface ImportResultData {
  success: number
  errorList: { rowNum: number; error: string }[]
}

const { t } = useI18n()

const props = defineProps({
  // 对话框标题
  title: {
    type: String,
    default: undefined
  },
  // 对话框宽度
  width: {
    type: String,
    default: '480px'
  },
  // 上传接口地址（必传）
  action: {
    type: String,
    required: true
  },
  // 模板下载接口地址，不传则不显示下载模板链接
  templateAction: {
    type: String,
    default: ''
  },
  // 模板文件名前缀
  templateFileName: {
    type: String,
    default: 'template'
  },
  // 覆盖更新勾选框的说明文字
  updateSupportLabel: {
    type: String,
    default: undefined
  },
  // b655：是否允许勾选覆盖更新（同步导入 `updateSupport=1` 需要模块编辑权限）。
  // false 时禁用勾选并显示原因，且不上送 updateSupport=1，避免无编辑权限账号被 403。
  allowUpdate: {
    type: Boolean,
    default: true
  }
})

// props 默认值通过 computed 实现 i18n 响应式
const displayTitle = computed(() => props.title || t('excelImport.title'))
const displayUpdateSupportLabel = computed(() => props.updateSupportLabel || t('excelImport.updateSupportLabel'))

const emit = defineEmits(['success'])

const uploadRef = useTemplateRef<UploadInstance>('uploadRef')
const visible = ref<boolean>(false)
// b496：导入是单次 POST，但用户关弹窗后请求仍会跑完并写入数据；关闭即取消传输。
// destroy-on-close 由 useUploadAbort 的 onBeforeUnmount 兜底，handleClose 再显式收口。
const uploads = useUploadAbort()
const selectedFile = ref<UploadFile | null>(null)
const isUploading = ref<boolean>(false)
const templateDownloading = ref<boolean>(false)
const updateSupport = ref<boolean>(false)
// 有效覆盖开关：无编辑权限时恒为 false（模板禁用 + 请求参数 + 脏守卫共用同一判据）
const effectiveUpdateSupport = computed(() => props.allowUpdate && updateSupport.value)
watch(
  () => props.allowUpdate,
  (allowed) => {
    if (!allowed) updateSupport.value = false
  }
)
function handleUpdateSupportChange(value: unknown): void {
  updateSupport.value = props.allowUpdate && value === true
}
const errorList = ref<{ rowNum: number; error: string }[]>([])
const successCount = ref<number>(0)
const result = computed(() => successCount.value > 0 || errorList.value.length > 0)
const resultMessage = computed(() =>
  errorList.value.length
    ? t('excelImport.successCount', { success: successCount.value, error: errorList.value.length })
    : t('excelImport.allSuccess')
)
const templateUrl = computed(() => !!props.templateAction)

// 关闭语义（b135）：选好文件 / 勾过覆盖更新后按 Esc、点遮罩或点 × 原先会静默丢弃选择
const { beforeClose, cancel } = useDialogDirtyGuard(visible, () => ({
  file: selectedFile.value?.name ?? null,
  updateSupport: effectiveUpdateSupport.value
}))

// 打开对话框（供父组件通过 ref 调用）
function open(): void {
  // 上一次关闭若因脏守卫被取消，可能还有在途导入；重新打开前先清掉旧请求
  uploads.abortAll()
  updateSupport.value = false
  isUploading.value = false
  successCount.value = 0
  errorList.value = []
  visible.value = true
  nextTick(() => {
    selectedFile.value = null
    uploadRef.value?.clearFiles()
  })
}

// 关闭时清理
function handleClose(): void {
  // b496：关闭对话框即用户放弃本次导入传输；不能把请求留在后台跑完再写库。
  // 已到达服务端的请求无法回滚，但浏览器侧必须停止继续上传/等待。
  uploads.abortAll()
  isUploading.value = false
  selectedFile.value = null
  successCount.value = 0
  errorList.value = []
  uploadRef.value?.clearFiles()
}

// 下载模板：同步占闸，避免同拍双击并发两次模板请求/落盘
function handleDownloadTemplate(): void {
  if (templateDownloading.value) return
  templateDownloading.value = true
  try {
    void download(props.templateAction, {}, `${props.templateFileName}_${new Date().getTime()}.xlsx`).finally(() => {
      templateDownloading.value = false
    })
  } catch (err) {
    templateDownloading.value = false
    if (import.meta.env.DEV) console.error('[ExcelImportDialog] template download failed:', err)
  }
}

/** 文件选择处理 */
const handleFileChange = (file: UploadFile): void => {
  selectedFile.value = file
  // b267：EP 的 onChange 不只是"用户选了新文件"——上传成功后 use-handlers 会
  // 先 file.status='success' + props.onSuccess（我们的 handleSuccess 写入结果），
  // 再 nextTick(props.onChange) 把同一个 success 文件再回调一次。旧实现无条件清空，
  // 把刚写入的部分成功结果（错误明细 + 「勾选覆盖更新」引导）在下一拍抹掉：
  // 数据已入库、列表已刷新，用户却只看到空白弹窗，无法修正失败行。
  // 只有"新选择"（status=ready，即用户刚挑了文件、尚未上传）才清上一次结果；
  // success/fail/uploading 都是同一次上传的生命周期回调，结果归 handleSuccess 管。
  if (file.status === 'ready') {
    successCount.value = 0
    errorList.value = []
  }
}

/** 文件删除处理 */
const handleFileRemove = (_file: UploadFile) => {
  selectedFile.value = null
  successCount.value = 0
  errorList.value = []
}

/**
 * 上传成功：解析后端 AjaxResult，提取成功数 + 校验失败明细。
 * - 存在失败行时保留对话框并回显错误表，供用户修正后重试
 * - 全部成功时给出提示并关闭对话框
 *
 * b201：「有成功行 = 后端数据已变 = 必须刷新订阅者」——success 事件不再被
 * `errorList.length === 0` 卡住。此前部分成功（后端已把成功行写入事务）时列表不刷新，
 * 用户眼前看不到刚导入的数据，界面与库不一致（写侧结局与刷新语义接线缺失）。
 * 弹成功框 + 关闭仍只在全成功分支；部分成功时对话框保持打开供修正失败行。
 */
function handleSuccess(response: AjaxResult & { data?: ImportResultData }) {
  isUploading.value = false
  const data = response?.data
  successCount.value = data?.success ?? 0
  errorList.value = data?.errorList ?? []
  // b351：取消（对话框已关闭）后的迟到成功响应——导入是单次 POST，取消只脱钩 UI
  // 不回滚服务端；数据可能已入库，b201 的"有成功行必须刷新订阅者"义务照常履行
  // （emit 不判可见性）；"结果弹窗 + 关闭对话框"只属于对话框还开着的场景。
  const dialogOpen = visible.value
  if (errorList.value.length === 0) {
    if (dialogOpen) {
      const msg = response?.msg || t('excelImport.allSuccess') + '（' + successCount.value + '）'
      visible.value = false
      ElMessageBox.alert(msg, t('excelImport.importResult'))
    }
  }
  // b201：只要后端确认写入了成功行，就通知父组件刷新——与是否关闭对话框解耦。
  if (successCount.value > 0) emit('success')
}

/**
 * 自定义传输（b138）：EP 内置 XHR 不经请求层 ⇒ 令牌过期不会触发会话失效、失败没有追踪号。
 * 覆盖开关走 query（后端 `updateSupport=1` 语义不变）；401 由拦截器统一弹重新登录框，这里不补提示。
 */
async function handleHttpRequest(options: UploadRequestOptions): Promise<AjaxResult> {
  isUploading.value = true
  const controller = uploads.begin()
  try {
    const outcome = await uploadViaRequest(options, {
      url: props.action,
      params: { updateSupport: effectiveUpdateSupport.value ? 1 : 0 },
      signal: controller.signal
    })
    if (outcome.failed) {
      // b335：outcome 唯一失败源是 request，而 request 的失败分支已由 errorHub 弹 ElMessage
      // （401 由会话失效框负责）——此处再 msgError('common.failed') 就是同一失败两条 toast。
      // 把真实失败交给 EP 唯一一次 `.then(_, onError)`；handleError 只做收尾。
      throw outcome.error
    }
    // b281：EP 会对本 Promise 再 `.then(onSuccess)` 一次——必须返回真实响应，
    // 否则 handleSuccess(undefined) 会把部分成功的 errorList 抹空并弹"全部成功（0）"。
    return outcome.response as AjaxResult
  } finally {
    // 取消（AbortError）也会走到这里：不能把提交按钮永远留在 loading
    isUploading.value = false
    uploads.finish(controller)
  }
}

// 上传失败（EP 的 onError 必然触发；提示已由 handleHttpRequest 给出，这里只做收尾）
function handleError(_err: Error, _file: UploadFile) {
  isUploading.value = false
}

// 提交上传
function handleSubmit() {
  // b272：入口重入闸。EP 的 `:loading="isUploading"` 只改样式不拦点击（与 b261 useExport
  // 注释同一威胁模型），上传在途时连点"确定"会重复 submit() ⇒ 并发两次导入请求、
  // 重复导入数据。写闸在 handleHttpRequest 同步首行，而 EP 的 submit() 同步派发
  // http-request ⇒ 第一次点击返回前 isUploading 已置位，第二次点击在此被拦下。
  if (isUploading.value) return
  const file = selectedFile.value
  if (!file || (!file.name.toLowerCase().endsWith('.xls') && !file.name.toLowerCase().endsWith('.xlsx'))) {
    modal.msgError(t('excelImport.fileTypeError'))
    return
  }
  // `uploadRef` 指向本对话框模板里的 el-upload；`handleSubmit` 只可能由该模板里的
  // "确定"按钮触发，而按钮与可见性都挂在同一个 `visible` 上 ⇒ 走到这里实例必然已挂载。
  // 用可选链会让"实例真缺席"退化成点了没反应（假成功族），故按契约断言。
  uploadRef.value!.submit()
}

defineExpose({ open })
</script>
