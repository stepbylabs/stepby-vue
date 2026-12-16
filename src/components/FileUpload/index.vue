<template>
  <div class="upload-file">
    <el-upload
      multiple
      :before-upload="handleBeforeUpload"
      :http-request="handleHttpRequest"
      :file-list="fileList"
      :data="data"
      :limit="limit"
      :on-error="handleUploadError"
      :on-exceed="handleExceed"
      :on-success="handleUploadSuccess"
      :show-file-list="false"
      class="upload-file-uploader mb-[5px]"
      ref="fileUpload"
      v-if="!disabled"
    >
      <!-- 上传按钮 -->
      <el-button type="primary">{{ t('fileUpload.selectFile') }}</el-button>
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
    <!-- 文件列表 -->
    <transition-group
      ref="uploadFileList"
      class="upload-file-list el-upload-list el-upload-list--text"
      name="el-fade-in-linear"
      tag="u"
    >
      <li :key="file.uid" class="el-upload-list__item ele-upload-list__item-content" v-for="(file, index) in fileList">
        <el-link
          :href="`${baseUrl}${file.url}`"
          underline="never"
          target="_blank"
          rel="noopener noreferrer"
          class="upload-file-name-link"
          :title="getFileName(file.name)"
        >
          <span class="el-icon-document upload-file-name">{{ getFileName(file.name) }}</span>
        </el-link>
        <div class="ele-upload-list__item-content-action">
          <el-button link @click="handleDelete(index)" type="danger" v-if="!disabled">
            &nbsp;{{ t('fileUpload.delete') }}
          </el-button>
        </div>
      </li>
    </transition-group>
  </div>
</template>

<script setup lang="ts">
import Sortable from 'sortablejs'
import modal from '@/plugins/modal'
import type { UploadFile as ElUploadFile } from 'element-plus'
import type { UploadRequestOptions } from 'element-plus'
import { uploadViaRequest } from '@/utils/uploadRequest'
// G-10 批次十八：分片上传 / 断点续传（>8MB 自动分流；后端总上限 1GB）
import { shouldChunk, uploadFileChunked } from '@/api/upload'
import { isUploadAborted } from '@/utils/uploadAbort'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { isAllowedFileExtension, isFileTooLarge } from '@/utils/uploadPolicy'
import type { UploadFileResult } from '@/types/api/common'

const { t } = useI18n()

interface UploadFileItem {
  // EP `UploadFile.uid` 是 number（`file-list` 的契约），本组件内部生成的也是递增数字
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
  // 数量限制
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
    default: () => ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'pdf']
  },
  // 是否显示提示
  isShowTip: {
    type: Boolean,
    default: true
  },
  // 禁用组件（仅查看文件）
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

const fileUploadRef = useTemplateRef('fileUpload')
const uploadFileListRef = useTemplateRef('uploadFileList')
const emit = defineEmits(['update:modelValue'])
const number = ref(0)
// b494：分片上传必须真的可取消。组件销毁/缓存页失活时由 composable 统一 abort，
// 否则 b310 的 signal 分支永远无人传入（上传会在弹窗关闭后继续跑完并留下孤儿文件）。
// b496：单请求（<=8MB）也进同一个取消域——EP 的 http-request 没有销毁钩子。
const uploads = useUploadAbort()
let sortableInstance: InstanceType<typeof Sortable> | null = null
// b555：setupSortable 的 nextTick 回调可能晚于下一次 drag/disabled 变更或卸载才执行；
// 每次销毁/重建递增代次，过期回调直接丢弃，避免留下覆盖不到的第二实例。
let sortableToken = 0
const uploadList = ref<UploadFileItem[]>([])
const baseUrl = import.meta.env.VITE_APP_BASE_API
const fileList = ref<UploadFileItem[]>([])
const showTip = computed(() => props.isShowTip && (props.fileType || props.fileSize))

watch(
  () => props.modelValue,
  // modelValue 的运行时声明是 [String, Object, Array]：读侧按 unknown 收再归一
  (val: unknown) => {
    if (val) {
      let temp = 1
      // 首先将值转为数组
      const list: (string | UploadFileItem)[] = Array.isArray(val)
        ? (val as (string | UploadFileItem)[])
        : String(val).split(',')
      // 然后将数组转为对象数组
      fileList.value = list.map((item: string | UploadFileItem) => {
        const normalized: UploadFileItem = typeof item === 'string' ? { name: item, url: item } : { ...item }
        normalized.uid = normalized.uid || new Date().getTime() + temp++
        return normalized
      })
    } else {
      fileList.value = []
    }
  },
  { deep: true, immediate: true }
)

// 上传前校检格式和大小
// G-10 批次十八：>8MB 文件自动分流到分片链（before-upload 返回 false 阻止 el-upload
// 默认单请求上传，改走 handleChunkedUpload 编排器）。
//
// b146：`fileSize` 是**策略**、分片阈值是**传输方式**，两者不得互相顶班。改造前分流排在
// 大小校验之前 ⇒ 屏上提示写着「大小不超过 5MB」，而 9MB 的文件绕过校验直接传成功——界面在
// 撒谎（同 b139 的「字段存在但没人消费」：声明与判据分家）。现在两条路径都以声明上限为准，
// 上限之内的 8MB+ 文件仍走分片链（能力没被砍，只是兑现了承诺）；总上限由后端
// common_chunk_max_total_size（1GB）在 init 阶段裁决。
function handleBeforeUpload(file: File): boolean {
  // 校检文件类型（b555：统一走 uploadPolicy：大小写不敏感、配置可带点、裸文件名不当扩展名）
  if (!isAllowedFileExtension(file.name, props.fileType)) {
    modal.msgError(t('fileUpload.fileFormatError', { types: props.fileType.join('/') }))
    return false
  }
  // 校检文件名是否包含特殊字符
  if (file.name.includes(',')) {
    modal.msgError(t('fileUpload.fileNameError'))
    return false
  }
  // 校检文件大小（两条路径共用这一道闸；b555：提示「不超过」⇒ 闭区间，恰好等于上限放行）
  if (isFileTooLarge(file.size, props.fileSize)) {
    modal.msgError(t('fileUpload.fileSizeExceeded', { size: props.fileSize }))
    return false
  }
  // 分流：在声明上限之内、但超过单请求阈值 ⇒ 走分片链
  if (shouldChunk(file.size)) {
    beginUploadMask()
    void handleChunkedUpload(file)
    return false
  }
  beginUploadMask()
  return true
}

/**
 * 多文件共用单个 loading 遮罩（b237；与 system/file/index.vue 的 beginChunkedMask 同范式）。
 *
 * 旧实现每个文件 `modal.loading()` 各压一层、`uploadedSuccessfully` 收敛时只 close 一次：
 * 默认 `limit=5 / multiple=true`，一次选 3 个文件会残留 2 层 `lock:true` 遮罩 ⇒ 页面卡死。
 * `number` 本身就是"在飞文件数"，让它兼作引用计数：首个文件（0→1）开一层，归零时关一层；
 * 中途失败（number-- 但仍 >0）不得关别人的遮罩。progress 文案仍由 updateLoading 刷栈顶。
 */
function beginUploadMask(): void {
  if (number.value++ === 0) modal.loading(t('fileUpload.uploadingFile'))
}
/** number 递减后调用：归零才关遮罩；返回是否归零供调用方决定是否继续收敛。 */
function endUploadMask(): boolean {
  if (number.value > 0) number.value--
  if (number.value > 0) return false
  modal.closeLoading()
  return true
}

// G-10 批次十八：分片上传编排（断点续传 / 并发 / 进度见 api/upload.ts 编排器）
// 成功/失败计数与列表收敛复用单请求路径的 uploadList + uploadedSuccessfully 逻辑
async function handleChunkedUpload(file: File): Promise<void> {
  const controller = uploads.begin()
  try {
    // b117：把编排器的进度接到遮罩文案上（此前 onProgress 无消费点，>8MB 文件只有静态"请稍候"）
    // b494：signal 真正接上生命周期；弹窗关闭/切路由后不会继续在后台落盘。
    const result = await uploadFileChunked(file, {
      signal: controller.signal,
      onProgress: (percent) => modal.updateLoading(t('fileUpload.uploadingProgress', { percent }))
    })
    if (result.code === 200) {
      // b349（b274 W-5 同族漏网）：分片 complete 的 fileName 同样是 200 分支的
      // 必要字段——`api/upload.ts` completeChunk 有 `body.data ?? body` 回退路径，
      // 契约漂移时可返回 undefined ⇒ push url:undefined 被 listToString 过滤 ⇒
      // 屏上"上传成功"但提交后附件静默丢失。与单请求分支（handleUploadSuccess）
      // 同一判据：断言失败走失败分支，绝不静默。
      if (typeof result.fileName !== 'string' || !result.fileName) {
        throw new Error('chunk complete response missing fileName')
      }
      uploadList.value.push({ name: result.fileName, url: result.fileName })
      uploadedSuccessfully()
    } else {
      throw new Error(result.msg || 'chunk upload failed')
    }
  } catch (err) {
    endUploadMask()
    // 取消是用户意图，不是失败：组件销毁/切路由触发的 abort 不得再弹红条。
    // 同时看 signal：错误可能先于 abort 发生、catch 后到，此时错误形状不是 AbortError，
    // 但用户已经关掉弹窗/切走，同样不该在别的页面弹一条“上传失败”。
    if (!isUploadAborted(err) && !controller.signal.aborted) modal.msgError(t('fileUpload.uploadFailed'))
    // b194：与单请求失败收尾 handleUploadError 对齐——失败项扣掉在飞计数后**必须**收敛一次，
    // 否则混合场景（一枚分片大文件失败 + 另一枚成功）里，成功项的 uploadList 永远等不到
    // `uploadList.length === number` 的判据成立 ⇒ 不合并进 fileList、不 emit modelValue，
    // 用户看到"上传成功"却在提交后丢附件。失败项不在 uploadList 内，无需 handleRemove。
    uploadedSuccessfully()
  } finally {
    uploads.finish(controller)
  }
}

// 文件个数超出
function handleExceed(): void {
  modal.msgError(t('fileUpload.fileCountExceed', { limit: props.limit }))
}

/**
 * 自定义传输（b138）：EP 内置 XHR 不经请求层 ⇒ 令牌过期不会触发会话失效、失败没有追踪号。
 * 大文件（>8MB）在 before-upload 就分流到分片链（返回 false，不走这里）。
 * 401 由拦截器统一弹重新登录框，这里不再补提示；其它失败必须可见。
 */
async function handleHttpRequest(options: UploadRequestOptions): Promise<UploadFileResult> {
  const controller = uploads.begin()
  try {
    const outcome = await uploadViaRequest(options, { url: props.action, signal: controller.signal })
    if (outcome.failed) {
      // 取消由 uploadViaRequest 以原始 AbortError 抛出，走不到这里；此分支只剩真实失败。
      if (!outcome.sessionExpired) modal.msgError(t('fileUpload.uploadFailed'))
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
  // b496：取消是关弹窗/切路由的意图，不是失败；DEV 也不留伪错误日志，
  // 但收尾动作必须照做——在飞计数与列表仍要收敛。
  if (!isUploadAborted(err) && import.meta.env.DEV) console.error('[FileUpload] upload failed:', err)
  // 失败必须从在飞计数里扣掉：否则一次失败会让后续成功的文件永远等不到 number === uploadList.length
  endUploadMask()
  uploadedSuccessfully()
}

// 上传成功回调
function handleUploadSuccess(res: UploadFileResult, file: ElUploadFile): void {
  if (res.code === 200) {
    // b274（W-5）：fileName 是 200 分支的必要字段——缺省时 push 的 url=undefined
    // 会被 listToString 过滤掉 ⇒ "上传成功但提交后静默丢附件"。按契约断言失败时
    // 走失败分支（可见报错 + 移除该文件），绝不静默。
    if (typeof res.fileName !== 'string' || !res.fileName) {
      endUploadMask()
      modal.msgError(t('fileUpload.uploadFailed'))
      fileUploadRef.value?.handleRemove(file)
      uploadedSuccessfully()
      return
    }
    uploadList.value.push({ name: res.fileName, url: res.fileName })
    uploadedSuccessfully()
  } else {
    endUploadMask()
    modal.msgError(res.msg || t('fileUpload.uploadFailed'))
    fileUploadRef.value?.handleRemove(file)
    uploadedSuccessfully()
  }
}

// 删除文件
function handleDelete(index: number): void {
  fileList.value.splice(index, 1)
  emit('update:modelValue', listToString(fileList.value))
}

// 上传结束处理
function uploadedSuccessfully(): void {
  if (number.value > 0 && uploadList.value.length === number.value) {
    fileList.value = fileList.value.filter((f: UploadFileItem) => f.url !== undefined).concat(uploadList.value)
    uploadList.value = []
    number.value = 0
    emit('update:modelValue', listToString(fileList.value))
    modal.closeLoading()
  }
}

// 获取文件名称
function getFileName(name: string): string {
  // 如果是url那么取最后的名字 如果不是直接返回
  if (name.lastIndexOf('/') > -1) {
    return name.slice(name.lastIndexOf('/') + 1)
  } else {
    return name
  }
}

// 对象转成指定字符串分隔
function listToString(list: UploadFileItem[], separator?: string): string {
  let strs = ''
  separator = separator || ','
  for (const i in list) {
    if (list[i].url) {
      strs += list[i].url + separator
    }
  }
  return strs != '' ? strs.slice(0, strs.length - 1) : ''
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
    // 回调执行前 drag/disabled 可能已变化、组件可能已卸载或再次重建 ⇒ 只认最新代次
    if (token !== sortableToken || !props.drag || props.disabled) return
    // TransitionGroup 的模板 ref 是组件实例：Sortable 要的是它挂载后的根 DOM 节点
    const el = uploadFileListRef.value?.$el
    const element = el instanceof HTMLElement && el.isConnected ? el : null
    if (element) {
      sortableInstance = Sortable.create(element, {
        animation: 200,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        ghostClass: 'file-upload-darg',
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
.file-upload-darg {
  opacity: 0.5;
  background: var(--el-color-primary-light-9);
}
.upload-file-list .el-upload-list__item {
  border: 1px solid var(--el-border-color);
  line-height: 2;
  margin-bottom: 10px;
  position: relative;
  // 保留 el-upload-list__item 自带过渡（移除 transition: none !important）
}
.upload-file-list .ele-upload-list__item-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: inherit;
}
/* b355：长无空格文件名（哈希名等）此前撑破宿主容器且无全文提示——
   min-width:0 允许 flex 子项收缩、省略号截断展示、title 悬停看全文 */
.upload-file-list .upload-file-name-link {
  min-width: 0;
  overflow: hidden;
}
.upload-file-list .upload-file-name {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.ele-upload-list__item-content-action .el-link {
  margin-right: 10px;
}
</style>
