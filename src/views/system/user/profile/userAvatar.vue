<template>
  <div
    class="user-info-head relative inline-block h-[120px]"
    role="button"
    tabindex="0"
    :aria-label="t('profile.avatar.uploadTip')"
    @click="editCropper()"
    @keydown.enter.prevent="editCropper()"
    @keydown.space.prevent="editCropper()"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
    :class="{ 'drag-over': isDragOver }"
  >
    <img
      :src="options.img"
      :title="t('profile.avatar.uploadTip')"
      :alt="t('profile.avatar.currentAvatar')"
      class="img-circle img-lg"
      loading="lazy"
      @error="onAvatarError"
    />
    <el-dialog
      :close-on-click-modal="false"
      :title="t('profile.avatar.modifyTitle')"
      v-model="open"
      :before-close="beforeClose"
      width="min(80%, 800px)"
      append-to-body
      @opened="modalOpened"
      @close="closeDialog"
      destroy-on-close
    >
      <el-row>
        <el-col :xs="24" :md="12" :style="{ height: '350px' }">
          <Transition name="fade">
            <vue-cropper
              ref="cropper"
              :img="options.img"
              :info="true"
              :autoCrop="options.autoCrop"
              :autoCropWidth="options.autoCropWidth"
              :autoCropHeight="options.autoCropHeight"
              :fixedBox="options.fixedBox"
              :outputType="options.outputType"
              @realTime="realTime"
              v-if="visible"
            />
          </Transition>
        </el-col>
        <el-col :xs="24" :md="12" :style="{ height: '350px' }">
          <div class="avatar-upload-preview">
            <!-- 批六十四循环修复：previews.url 在 realTime 回调前为 undefined——空 src 会被
                 浏览器解析为当前页 URL 发失败请求（sys_frontend_error 双条实证）；防空渲染 -->
            <img
              v-if="options.previews && options.previews.url"
              :src="options.previews.url"
              :style="options.previews.img"
              :alt="t('profile.avatar.previewAlt')"
              loading="lazy"
            />
          </div>
        </el-col>
      </el-row>
      <div class="h-4"></div>
      <el-row>
        <el-col :lg="2" :md="2">
          <el-upload
            action="#"
            :http-request="requestUpload"
            :show-file-list="false"
            :before-upload="beforeUpload"
            accept="image/jpeg,image/png,image/gif"
          >
            <el-button>
              {{ t('common.upload') }}
              <el-icon class="el-icon--right"><Upload /></el-icon>
            </el-button>
          </el-upload>
        </el-col>
        <el-col :lg="{ span: 1, offset: 2 }" :md="2">
          <el-button icon="Plus" :aria-label="t('profile.avatar.zoomIn')" @click="changeScale(1)"></el-button>
        </el-col>
        <el-col :lg="{ span: 1, offset: 1 }" :md="2">
          <el-button icon="Minus" :aria-label="t('profile.avatar.zoomOut')" @click="changeScale(-1)"></el-button>
        </el-col>
        <el-col :lg="{ span: 1, offset: 1 }" :md="2">
          <el-button icon="RefreshLeft" :aria-label="t('profile.avatar.rotateLeft')" @click="rotateLeft()"></el-button>
        </el-col>
        <el-col :lg="{ span: 1, offset: 1 }" :md="2">
          <el-button
            icon="RefreshRight"
            :aria-label="t('profile.avatar.rotateRight')"
            @click="rotateRight()"
          ></el-button>
        </el-col>
        <el-col :lg="{ span: 2, offset: 6 }" :md="2">
          <el-button type="primary" :loading="submitLoading" @click="uploadImg()">{{ t('common.submit') }}</el-button>
        </el-col>
      </el-row>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
// VueCropper 依赖较重且仅在头像编辑弹窗打开时使用，懒加载 JS+CSS 以减小主包体积
const VueCropper = defineAsyncComponent(async () => {
  await import('vue-cropper/dist/index.css')
  const m = await import('vue-cropper')
  return m.VueCropper
})
import { uploadAvatar } from '@/api/system/user'
import useUserStore from '@/store/modules/user'
import modal from '@/plugins/modal'
import { verifyImageMagicBytes } from '@/utils/validate'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { isRequestAborted } from '@/utils/requestAbort'
import defAva from '@/assets/images/profile.webp'
import { createAvatarErrorHandler } from '@/utils/avatarFallback'

const { t } = useI18n()
const userStore = useUserStore()
const cropperRef = useTemplateRef('cropper')
// b496：头像上传是 request 直连的第五条生产上传链；弹窗关闭/组件卸载时中止，
// 避免用户已经离开、服务端还在处理一张没人要的头像。
const uploads = useUploadAbort()

const open = ref<boolean>(false)
const visible = ref<boolean>(false)
const submitLoading = ref<boolean>(false)
// TierB-4: 拖拽上传支持
const isDragOver = ref<boolean>(false)

//图片裁剪数据
interface CropperPreview {
  url?: string
  img?: Record<string, string> | string
}

interface CropperOptions {
  img: string
  autoCrop: boolean
  autoCropWidth: number
  autoCropHeight: number
  fixedBox: boolean
  outputType: string
  filename: string
  previews: CropperPreview
}

const options = reactive<CropperOptions>({
  // 批六十四循环修复：getInfo 完成前 userStore.avatar 为空串——空 src 会被浏览器解析成
  // 当前页 URL（/user/profile）触发注定失败的 IMG 请求（sys_frontend_error x84 实证，
  // onAvatarError 虽兜底显示但错误噪音照发）——初始化即回退默认头像，不发空请求
  img: userStore.avatar || defAva, // 裁剪图片的地址
  autoCrop: true, // 是否默认生成截图框
  autoCropWidth: 200, // 默认生成截图框宽度
  autoCropHeight: 200, // 默认生成截图框高度
  fixedBox: true, // 固定截图框大小 不允许改变
  outputType: 'png', // 默认生成截图为PNG格式
  filename: 'avatar', // 文件名称
  previews: {} //预览数据
})

// 监听 userStore.avatar 变化，同步到 options.img
// 解决 reactive 初始化快照不更新的问题（getInfo 完成后 avatar 才有值）
watch(
  () => userStore.avatar,
  (newAvatar: string) => {
    // 仅在弹窗关闭状态同步，避免覆盖用户正在裁剪的新图；
    // 空值回退默认头像（同上，防空 src 发失败请求）
    if (!open.value) {
      options.img = newAvatar || defAva
    }
  }
)

// 关闭语义（b135）：换过图片（含已调整裁剪框）后按 Esc / 点 × 原先会静默丢弃。
// 基准取"打开那一刻的 options.img"＝已保存头像；裁剪框的缩放/旋转不单独计入
// （那是预览动作，为它弹确认会成为噪声）。
const { beforeClose } = useDialogDirtyGuard(open, () => options.img)

// 头像加载失败时回退到默认头像
// b448：原守卫 `img.src !== defAva` 永真（绝对 URL vs 站内路径）⇒ 自激循环，
// 改走站内单一实现（显式标记 + 归一比较 + 二次失败摘除 src）。
const onAvatarError = createAvatarErrorHandler(defAva)

/** 编辑头像 */
function editCropper() {
  open.value = true
}

/** 打开弹出层结束时的回调 */
function modalOpened() {
  visible.value = true
}

/** 覆盖默认上传行为 */
/**
 * `el-upload` 在本页只承担"选文件"的入口：文件不出网——预览交给 FileReader，
 * 落库由裁剪完成后的头像上传 API 承担（`action="#"` 因此是刻意的）。
 * EP 的 `http-request` 契约要求返回 `XMLHttpRequest | Promise`，所以这里给一个立即完成的
 * Promise，而不是留一个类型不合规的空函数（b151 活化 vue 类型面后实测该形状报 TS2322）。
 */
function requestUpload(): Promise<unknown> {
  return Promise.resolve()
}

/** 向左旋转 */
function rotateLeft() {
  cropperRef.value?.rotateLeft()
}

/** 向右旋转 */
function rotateRight() {
  cropperRef.value?.rotateRight()
}

/** 图片缩放 */
function changeScale(num: number) {
  num = num || 1
  cropperRef.value?.changeScale(num)
}

/** 上传预处理（FE-002：magic bytes 校验替代 file.type 扩展名推断） */
async function beforeUpload(file: File) {
  const isValid = await verifyImageMagicBytes(file, ['jpeg', 'png', 'gif'])
  if (!isValid) {
    modal.msgError(t('profile.avatar.formatError'))
    return false
  }
  const reader = new FileReader()
  const reportReadFailure = () => {
    // 读失败既没有预览也没有提示 ⇒ 用户只会看到"点了上传没反应"（b90① / b133③ 的同族）
    modal.msgError(t('profile.avatar.readError'))
  }
  // 处理器必须排在 `readAsDataURL` 之前：读完后浏览器直接派发 load/error，
  // 排在后面就存在"事件先于赋值"的窗口（b113 那条"占闸必须早于任何 await"的同一形状）。
  reader.onerror = reportReadFailure
  reader.onload = () => {
    const result = reader.result
    if (typeof result !== 'string') {
      // `FileReaderResult` 是 `string | ArrayBuffer | null`；本页只用 DataURL 通道，
      // 拿到其它形态时不能把它当字符串塞给裁剪器（裁剪器会拿着 null 去设 `<img src>`）
      reportReadFailure()
      return
    }
    options.img = result
    options.filename = file.name
  }
  reader.readAsDataURL(file)
  return true
}

/** TierB-4: 拖拽上传 - dragover 处理 */
function onDragOver(): void {
  isDragOver.value = true
}

/** TierB-4: 拖拽上传 - dragleave 处理 */
function onDragLeave(): void {
  isDragOver.value = false
}

/** TierB-4: 拖拽上传 - drop 处理 */
async function onDrop(e: DragEvent): Promise<void> {
  try {
    isDragOver.value = false
    if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return
    const file = e.dataTransfer.files[0]
    if (!file) return
    // 复用 beforeUpload 的校验逻辑（magic 校验失败返回 false，禁止打开裁剪框）
    const ok = await beforeUpload(file)
    if (!ok) return
    // 自动打开裁剪对话框
    open.value = true
  } catch {
    // 忽略拖拽上传错误
  }
}

/** 上传图片 */
function uploadImg() {
  cropperRef.value?.getCropBlob((data: Blob) => {
    if (submitLoading.value) return
    const formData = new FormData()
    formData.append('avatarfile', data, options.filename)
    submitLoading.value = true
    const controller = uploads.begin()
    uploadAvatar(formData, controller.signal)
      .then(async () => {
        // b496：请求返回与关闭弹窗可能同一拍发生——已取消时不再改 UI/刷新用户信息
        if (controller.signal.aborted) return
        open.value = false
        // 上传成功后调用 getInfo 重新拉取用户信息，让 user store 统一处理 avatar 前缀拼接
        // 避免此处手动拼前缀与 getInfo 中的逻辑不一致（FE-AVATAR-001）
        // b140：原先 getInfo 是 fire-and-forget、其后无条件报"修改成功"——刷新失败时屏幕上
        // 还是旧头像而提示说成功了（AGENTS ㊶②：提示必须由结果驱动）。
        try {
          await userStore.getInfo()
          options.img = userStore.avatar || defAva
          visible.value = false
          modal.msgSuccess(t('common.editSuccess'))
        } catch (e) {
          // 服务端已经存下新头像，这里只能说"已上传、没能刷新"：报失败会诱导重复上传，
          // 报成功会和界面矛盾（请求层的失败提示由拦截器负责，本条只补"数据其实已落库"这一事实）
          modal.msgWarning(t('profile.avatar.refreshFailed'))
          if (import.meta.env.DEV) console.warn('[userAvatar] avatar saved but getInfo failed:', e)
        }
      })
      .catch((err: unknown) => {
        // 取消是用户关闭弹窗的意图，不补失败提示；真正失败由请求层拦截器统一提示
        if (!isRequestAborted(err) && import.meta.env.DEV) {
          console.warn('[userAvatar] avatar upload failed:', err)
        }
      })
      .finally(() => {
        uploads.finish(controller)
        submitLoading.value = false
      })
  })
}

/** 实时预览 */
function realTime(data: CropperPreview) {
  options.previews = data
}

/** 关闭窗口 */
function closeDialog() {
  // b496：关闭即放弃在途头像上传；浏览器侧必须停止继续发送/等待
  uploads.abortAll()
  // 批六十四循环修复：closeDialog 在 getInfo 完成前触发时 store.avatar 为中间态空串——
  // 空 src 发失败请求（F129 双条实证）；与初始化/watch/getInfo 回调统一回退默认头像
  options.img = userStore.avatar || defAva
  // P0 修复: visible 是顶层 ref，不是 options 的属性
  visible.value = false
}
</script>

<style lang="scss" scoped>
.user-info-head:hover:after {
  content: '+';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  color: var(--el-color-white);
  background: rgba(0, 0, 0, 0.5);
  font-size: 24px;
  font-style: normal;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  cursor: pointer;
  line-height: 110px;
  border-radius: 50%;
}

/* TierB-4: 拖拽上传视觉反馈 */
.user-info-head.drag-over {
  outline: 3px dashed var(--el-color-primary, #409eff);
  outline-offset: 4px;
  border-radius: 50%;
}

.user-info-head.drag-over:after {
  content: '↓';
  background: color-mix(in srgb, var(--el-color-primary) 70%, transparent);
  line-height: 110px;
}
</style>
