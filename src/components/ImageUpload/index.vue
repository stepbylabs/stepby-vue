<template>
  <div class="component-upload-image">
    <el-upload
      multiple
      :disabled="disabled"
      list-type="picture-card"
      :http-request="handleHttpRequest"
      :on-success="handleUploadSuccess"
      :before-upload="handleBeforeUpload"
      :data="data"
      :limit="limit"
      :on-error="handleUploadError"
      :on-exceed="handleExceed"
      ref="imageUpload"
      :before-remove="handleDelete"
      :show-file-list="true"
      :file-list="fileList"
      :on-preview="handlePictureCardPreview"
      :class="{ hide: fileList.length >= limit }"
    >
      <el-icon class="avatar-uploader-icon"><plus /></el-icon>
    </el-upload>
    <!-- 上传提示 -->
    <div class="el-upload__tip" v-if="showTip && !disabled">
      {{ t('fileUpload.uploadTip') }}
      <template v-if="fileSize">
        {{ t('fileUpload.maxSize') }}
        <b class="text-[var(--el-color-danger)]">{{ fileSize }}MB</b>
      </template>
      <template v-if="fileType">
        {{ t('fileUpload.format') }}
        <b class="text-[var(--el-color-danger)]">{{ fileType.join('/') }}</b>
      </template>
      {{ t('fileUpload.fileSuffix') }}
    </div>

    <el-dialog
      v-model="dialogVisible"
      :title="t('imageUpload.preview')"
      width="min(80%, 800px)"
      append-to-body
      destroy-on-close
    >
      <img :src="dialogImageUrl" :alt="t('imageUpload.imagePreview')" loading="lazy" class="block max-w-full mx-auto" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { isExternal, verifyImageMagicBytes } from '@/utils/validate'
import Sortable from 'sortablejs'
import modal from '@/plugins/modal'
import type { UploadFile as ElUploadFile } from 'element-plus'
import type { UploadRequestOptions } from 'element-plus'
import type { UploadFileResult } from '@/types/api/common'
import { uploadViaRequest } from '@/utils/uploadRequest'
import { isRequestAborted } from '@/utils/requestAbort'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { isFileTooLarge } from '@/utils/uploadPolicy'

const { t } = useI18n()

interface UploadImageItem {
  // EP `UploadFile.uid` 是 number（`file-list` 的契约）
  uid?: number
  name: string
  url: string
}

const props = defineProps({
  modelValue: [String, Object, Array],
  // 上传接口地址
  action: {
    type: String,
    default: '/common/upload'
  },
  // 上传携带的参数
  data: {
    type: Object
  },
  // 图片数量限制
  limit: {
    type: Number,
    default: 5
  },
  // 大小限制(MB)
  fileSize: {
    type: Number,
    default: 5
  },
  // 文件类型, 例如['png', 'jpg', 'jpeg']
  fileType: {
    type: Array as () => string[],
    default: () => ['png', 'jpg', 'jpeg']
  },
  // 是否显示提示
  isShowTip: {
    type: Boolean,
    default: true
  },
  // 禁用组件（仅查看图片）
  disabled: {
    type: Boolean,
    default: false
  },
  // 拖动排序
  drag: {
    type: Boolean,
    default: true
  }
})

const imageUploadRef = useTemplateRef('imageUpload')
const emit = defineEmits(['update:modelValue'])
const number = ref(0)
// b496：EP 的 http-request 没有销毁钩子；上传中关弹窗/切路由必须 abort，
// 否则请求继续落盘成孤儿文件。单请求与 preview 无关，统一由本组件的取消域负责。
const uploads = useUploadAbort()
let sortableInstance: InstanceType<typeof Sortable> | null = null
// b555：nextTick 重建回调按代次作废，避免过期回调在 disabled/下一次重建之后补建实例
let sortableToken = 0
const uploadList = ref<UploadImageItem[]>([])
const dialogImageUrl = ref('')
const dialogVisible = ref(false)
const baseUrl = import.meta.env.VITE_APP_BASE_API
// C-1：使用 computed 保证 token 刷新后上传携带最新 token（ref 会在初始化时固化旧值）
const fileList = ref<UploadImageItem[]>([])
const showTip = computed(() => props.isShowTip && (props.fileType || props.fileSize))

watch(
  () => props.modelValue,
  // modelValue 的运行时声明是 [String, Object, Array] ⇒ 读侧按 unknown 收，
  // 再归一到「字符串 / 数组」两种真实形态（旧实现直接 String(val).split(',')，非字符串会拼出 [object Object]）
  (val: unknown) => {
    if (val) {
      // 首先将值转为数组
      const list: (string | UploadImageItem)[] = Array.isArray(val)
        ? (val as (string | UploadImageItem)[])
        : String(val).split(',')
      // 然后将数组转为对象数组
      fileList.value = list.map((item: string | UploadImageItem) => {
        let normalized: UploadImageItem
        if (typeof item === 'string') {
          // b555：只按前缀识别 baseUrl，不能用 indexOf 误判路径中间恰好含 baseUrl 的站内相对路径
          if (!isExternal(item) && (!baseUrl || !item.startsWith(baseUrl))) {
            normalized = { name: baseUrl + item, url: baseUrl + item }
          } else {
            normalized = { name: item, url: item }
          }
        } else {
          normalized = { ...item }
        }
        return normalized
      })
    } else {
      fileList.value = []
    }
  },
  { deep: true, immediate: true }
)

// 上传前loading加载
// C-4：使用 magic bytes 校验真实图片类型，扩展名与 file.type 均可被伪造
async function handleBeforeUpload(file: File): Promise<boolean> {
  // 校验文件类型（magic bytes）
  const isValid = await verifyImageMagicBytes(file, props.fileType)
  if (!isValid) {
    modal.msgError(t('imageUpload.fileFormatError', { types: props.fileType.join('/') }))
    return false
  }
  if (file.name.includes(',')) {
    modal.msgError(t('imageUpload.fileNameError'))
    return false
  }
  if (isFileTooLarge(file.size, props.fileSize)) {
    modal.msgError(t('imageUpload.fileSizeExceeded', { size: props.fileSize }))
    return false
  }
  beginUploadMask()
  return true
}

/**
 * 多图共用单个 loading 遮罩（b237；与 FileUpload / system/file/index.vue 同范式）。
 * `number` 兼作在飞引用计数：首个（0→1）开一层、归零关一层；默认 limit=5/multiple，
 * 旧实现每图压一层、收敛只关一次 ⇒ 多图上传残留 lock 遮罩卡死页面。
 * handleBeforeUpload 虽是 async（magic bytes 校验），`number.value++` 本身同步原子，
 * 并发 await 交错也不会让两个文件同时读到 0 而各开一层。
 */
function beginUploadMask(): void {
  if (number.value++ === 0) modal.loading(t('imageUpload.uploadingImage'))
}
/** number 递减后调用，归零才关遮罩。 */
function endUploadMask(): void {
  if (number.value > 0) number.value--
  if (number.value === 0) modal.closeLoading()
}

// 文件个数超出
function handleExceed(): void {
  modal.msgError(t('imageUpload.fileCountExceed', { limit: props.limit }))
}

// 上传成功回调
function handleUploadSuccess(res: UploadFileResult, file: ElUploadFile): void {
  if (res.code === 200) {
    // b274（W-5）：fileName 是 200 分支的必要字段——缺省时 push 的 url=undefined
    // 会被 listToString 过滤掉 ⇒ "上传成功但提交后静默丢图"。按契约断言失败时
    // 走失败分支（可见报错 + 移除该文件），绝不静默。
    if (typeof res.fileName !== 'string' || !res.fileName) {
      endUploadMask()
      modal.msgError(t('imageUpload.uploadFailed'))
      imageUploadRef.value?.handleRemove(file)
      uploadedSuccessfully()
      return
    }
    uploadList.value.push({ name: res.fileName, url: res.fileName })
    uploadedSuccessfully()
  } else {
    endUploadMask()
    modal.msgError(res.msg || t('imageUpload.uploadFailed'))
    imageUploadRef.value?.handleRemove(file)
    uploadedSuccessfully()
  }
}

// 删除图片
function handleDelete(file: ElUploadFile): boolean {
  const findex = fileList.value.map((f: UploadImageItem) => f.name).indexOf(file.name)
  if (findex > -1) {
    // b349：无条件改组件数组——原实现仅在 `uploadList.length === number.value`
    //（无在飞批）时才 splice，上传进行中删除只让 EP 删内部列表项，组件数组不动；
    // 收敛时 uploadedSuccessfully 把已删项从旧数组 filter 回来拼回 ⇒ 删除被
    // 静默回滚（对照 FileUpload 的 handleDelete 本就无条件 splice，同族不同实现）。
    fileList.value.splice(findex, 1)
    emit('update:modelValue', listToString(fileList.value))
    return false
  }
  return true
}

// 上传结束处理
function uploadedSuccessfully(): void {
  if (number.value > 0 && uploadList.value.length === number.value) {
    fileList.value = fileList.value.filter((f: UploadImageItem) => f.url !== undefined).concat(uploadList.value)
    uploadList.value = []
    number.value = 0
    emit('update:modelValue', listToString(fileList.value))
    modal.closeLoading()
  }
}

/**
 * 自定义传输（b138）：EP 内置 XHR 不经请求层 ⇒ 令牌过期不会触发会话失效、失败没有追踪号。
 * 401 由拦截器统一弹重新登录框，这里不再补提示（同一次失败只一条结局）；其它失败必须可见。
 * 收尾（计数 / 遮罩 / 列表同步）统一交给 EP 随后触发的 `handleUploadError`，避免两处各减一次计数。
 */
async function handleHttpRequest(options: UploadRequestOptions): Promise<UploadFileResult> {
  const controller = uploads.begin()
  try {
    const outcome = await uploadViaRequest(options, { url: props.action, signal: controller.signal })
    if (outcome.failed) {
      // 取消以原始 AbortError 抛出，不会进入此分支；此分支只剩真实失败。
      if (!outcome.sessionExpired) modal.msgError(t('imageUpload.uploadFailed'))
      // b281：EP 唯一一次 `.then(_, onError)` 负责触发 handleUploadError 收尾。
      throw outcome.error
    }
    // b281：返回真实响应，避免 EP 再驱动一次 onSuccess(undefined) 抛 TypeError。
    return outcome.response as UploadFileResult
  } finally {
    uploads.finish(controller)
  }
}

// 上传失败（EP 的 onError 必然触发；提示已由 handleHttpRequest 给出，这里只做收尾与 DEV 留痕）
function handleUploadError(err: unknown): void {
  // b496：取消不留伪错误日志；收尾（计数/列表收敛）仍必须执行
  if (!isRequestAborted(err) && import.meta.env.DEV) console.error('[ImageUpload] upload failed:', err)
  // 递减上传计数并触发同步，避免上传失败后 number.value 与 uploadList 长度不匹配
  endUploadMask()
  uploadedSuccessfully()
}

// 预览
function handlePictureCardPreview(file: ElUploadFile): void {
  dialogImageUrl.value = file.url || ''
  dialogVisible.value = true
}

/** b555：只剥离开头的一段 baseUrl，绝不替换 URL 中间恰好相同的子串（外链/嵌套路径会被改坏） */
function stripBaseUrl(url: string): string {
  return baseUrl && url.startsWith(baseUrl) ? url.slice(baseUrl.length) : url
}

// 对象转成指定字符串分隔
function listToString(list: UploadImageItem[], separator?: string): string {
  let strs = ''
  separator = separator || ','
  for (const i in list) {
    if (undefined !== list[i].url && list[i].url.indexOf('blob:') !== 0) {
      strs += stripBaseUrl(list[i].url) + separator
    }
  }
  return strs !== '' ? strs.slice(0, -1) : ''
}

/** 销毁当前实例并使已排队的 nextTick 重建回调失效（b555） */
function destroySortable(): void {
  sortableToken++
  if (sortableInstance) {
    sortableInstance.destroy()
    sortableInstance = null
  }
}

// 初始化或重建拖拽排序实例
function setupSortable(): void {
  destroySortable()
  if (!props.drag || props.disabled) return
  const token = sortableToken
  nextTick(() => {
    if (token !== sortableToken || !props.drag || props.disabled) return
    const element = imageUploadRef.value?.$el?.querySelector('.el-upload-list') as HTMLElement | null
    if (element && element.isConnected) {
      sortableInstance = Sortable.create(element, {
        animation: 200,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        ghostClass: 'sortable-ghost',
        chosenClass: 'sortable-chosen',
        onEnd: (evt) => {
          if (evt.oldIndex === undefined || evt.newIndex === undefined || evt.oldIndex === evt.newIndex) {
            return
          }
          const [movedItem] = fileList.value.splice(evt.oldIndex, 1)
          if (!movedItem) return
          fileList.value.splice(evt.newIndex, 0, movedItem)
          emit('update:modelValue', listToString(fileList.value))
        }
      })
    }
  })
}

// P2 修复: 监听 drag/disabled 变化，重建 Sortable 实例
watch(
  () => [props.drag, props.disabled],
  () => {
    setupSortable()
  }
)

onMounted(() => {
  setupSortable()
})

onBeforeUnmount(destroySortable)
</script>

<style scoped lang="scss">
// .el-upload--picture-card 控制加号部分
:deep(.hide .el-upload--picture-card) {
  display: none;
}

:deep(.el-upload.el-upload--picture-card.is-disabled) {
  display: none !important;
}
</style>
