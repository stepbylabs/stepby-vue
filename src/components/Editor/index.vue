<template>
  <div>
    <el-upload
      :before-upload="handleBeforeUpload"
      :on-success="handleUploadSuccess"
      :on-error="handleUploadError"
      :http-request="handleHttpRequest"
      name="file"
      :show-file-list="false"
      class="editor-img-uploader hidden"
      v-if="type == 'url'"
    >
      <i ref="uploadRef" class="editor-img-uploader hidden"></i>
    </el-upload>
  </div>
  <div class="editor" :style="editorCssVars">
    <quill-editor
      ref="quillEditorRef"
      :content="modelValue"
      contentType="html"
      :options="options"
      :style="styles"
      @ready="handleQuillReady"
      @text-change="handleEditorTextChange"
    />
  </div>
</template>

<script setup lang="ts">
import { QuillEditor } from '@vueup/vue-quill'
import '@vueup/vue-quill/dist/vue-quill.snow.css'
import type { UploadRequestOptions } from 'element-plus'
import request from '@/utils/request'
import { isSessionExpiryError, uploadViaRequest } from '@/utils/uploadRequest'
import { isRequestAborted } from '@/utils/requestAbort'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { isFileTooLarge } from '@/utils/uploadPolicy'
import modal from '@/plugins/modal'
import { verifyImageMagicBytes } from '@/utils/validate'
import type { UploadFileResult } from '@/types/api/common'
import { getLanguage } from '@/i18n'

// 不从 'quill' 直接取类型：`resolutions.quill=2.0.2` 而直接依赖是 ^2.0.3，node_modules 里两版并存，
// 两者的 `default` 是名义不兼容的两个声明（实为同一份运行时）。实例类型从组件自身的 `getQuill` 派生，
// 与 `QuillEditor` 实际持有的那份 d.ts 同源。
type QuillInstance = ReturnType<InstanceType<typeof QuillEditor>['getQuill']>

const { t } = useI18n()
const quillEditorRef = useTemplateRef<InstanceType<typeof QuillEditor>>('quillEditorRef')
// 这个 ref 挂在 `<el-upload>` 内的 `<i>` 上（点击热区），运行时是 DOM 元素而不是 Upload 实例：
// 标成 UploadInstance 会让 `uploadRef.value?.click()` 在类型层"合法"地调一个不存在的方法。
const uploadRef = useTemplateRef<HTMLElement>('uploadRef')
// P3-4：将 quillInstance 类型从 any 收窄为组件实际持有的 Quill 实例类型，便于静态分析与重构
let quillInstance: QuillInstance | null = null

// FE-001：使用 defineModel 替代 props.modelValue + watch + $emit('update:modelValue')
const modelValue = defineModel<string>()

// b496：工具栏选择与粘贴两条图片上传通道共用同一个生命周期取消域。
// 宿主公告弹窗使用 destroy-on-close，关闭动画结束卸载组件时由 onBeforeUnmount 统一 abort；
// 不销毁 Editor 的宿主若将来需要提前收口，可复用同一 composable 的 abortAll。
const uploads = useUploadAbort()

// Vue 3.5 响应式解构默认值替代 withDefaults
const {
  /* 高度 */
  height = null,
  /* 最小高度 */
  minHeight = null,
  /* 只读 */
  readOnly = false,
  /* 上传文件大小限制(MB) */
  fileSize = 5,
  /* 类型（base64格式、url格式） */
  type = 'url'
} = defineProps<{
  height?: number | null
  minHeight?: number | null
  readOnly?: boolean
  fileSize?: number
  type?: string
}>()

const options = computed(() => ({
  theme: 'snow',
  bounds: document.body,
  // `as const`：EP/vue-quill 的 `debug` 是 `DebugLevel | boolean`，不加则字面量被推宽成 string
  debug: 'warn' as const,
  modules: {
    // 工具栏配置
    toolbar: [
      ['bold', 'italic', 'underline', 'strike'], // 加粗 斜体 下划线 删除线
      ['blockquote', 'code-block'], // 引用  代码块
      [{ list: 'ordered' }, { list: 'bullet' }], // 有序、无序列表
      [{ indent: '-1' }, { indent: '+1' }], // 缩进
      [{ size: ['small', false, 'large', 'huge'] }], // 字体大小
      [{ header: [1, 2, 3, 4, 5, 6, false] }], // 标题
      [{ color: [] }, { background: [] }], // 字体颜色、字体背景颜色
      [{ align: [] }], // 对齐方式
      ['clean'], // 清除文本格式
      ['link', 'image', 'video'] // 链接、图片、视频
    ]
  },
  placeholder: t('editor.placeholder'),
  readOnly: readOnly
}))

const styles = computed(() => {
  const style: Record<string, string> = {}
  if (minHeight) {
    style.minHeight = `${minHeight}px`
  }
  if (height) {
    style.height = `${height}px`
  }
  return style
})

// CSS 伪元素 content 无法直接使用 t()，通过 CSS 变量注入实现 i18n 响应式更新
const editorCssVars = computed<Record<string, string>>(() => ({
  '--editor-link-placeholder': `'${t('editor.linkPlaceholder')}'`,
  '--editor-save': `'${t('editor.save')}'`,
  '--editor-video-placeholder': `'${t('editor.videoPlaceholder')}'`,
  '--editor-text-normal': `'${t('editor.textNormal')}'`,
  '--editor-heading1': `'${t('editor.heading1')}'`,
  '--editor-heading2': `'${t('editor.heading2')}'`,
  '--editor-heading3': `'${t('editor.heading3')}'`,
  '--editor-heading4': `'${t('editor.heading4')}'`,
  '--editor-heading5': `'${t('editor.heading5')}'`,
  '--editor-heading6': `'${t('editor.heading6')}'`,
  '--editor-font-standard': `'${t('editor.fontStandard')}'`,
  '--editor-font-serif': `'${t('editor.fontSerif')}'`,
  '--editor-font-monospace': `'${t('editor.fontMonospace')}'`
}))

// FE-001：defineModel 自动双向绑定，无需 watch + $emit

// ==================== U4：键盘可达性 / 可访问名称 ====================
//
// 实测取证（Chromium，2026-09-28，公告管理「新增」弹窗内的真实 DOM）：
//   ① `.ql-editor`（contenteditable 编辑区）**无 role / aria-label / aria-multiline**，
//      且 `tabIndex` 为 `-1` ⇒ 读屏只能读到一个"无名可编辑区域"，键盘也无法 Tab 进入；
//   ② `.ql-picker-label`（字号/标题/字体/颜色/背景/对齐 6 个下拉）有 `role="button"` + `tabindex="0"`
//      却**没有任何可访问名称** ⇒ 读屏只念"按钮"；
//   ③ 工具栏 `button` 有 `aria-label` 但**是 Quill 硬编码的英文**（`list: ordered` / `indent: -1`），
//      `.ql-toolbar` 虽已 `role="toolbar"` 也无名称。
// 处理：统一补齐语义 + 把名称本地化，并同步写入 `title`（鼠标悬停提示）——
// 读屏与鼠标用户因此拿到**同一套**措辞；本地化随 locale 变化重新应用。

/** Quill 自带 `aria-label` 文本 → i18n 键（取值形如 `bold` / `list: ordered` / `indent: -1`） */
const QUILL_TOOLBAR_LABEL_KEYS: Record<string, string> = {
  bold: 'editor.a11y.bold',
  italic: 'editor.a11y.italic',
  underline: 'editor.a11y.underline',
  strike: 'editor.a11y.strike',
  blockquote: 'editor.a11y.blockquote',
  'code-block': 'editor.a11y.codeBlock',
  'list: ordered': 'editor.a11y.orderedList',
  'list: bullet': 'editor.a11y.bulletList',
  'indent: -1': 'editor.a11y.indentDecrease',
  'indent: +1': 'editor.a11y.indentIncrease',
  clean: 'editor.a11y.clean',
  link: 'editor.a11y.link',
  image: 'editor.a11y.image',
  video: 'editor.a11y.video'
}

/** `.ql-picker` 的类型类名 → i18n 键 */
const QUILL_PICKER_LABEL_KEYS: Record<string, string> = {
  'ql-size': 'editor.a11y.size',
  'ql-header': 'editor.a11y.header',
  'ql-font': 'editor.a11y.font',
  'ql-color': 'editor.a11y.color',
  'ql-background': 'editor.a11y.background',
  'ql-align': 'editor.a11y.align'
}

/** 下拉项 `data-value` → 复用既有 i18n 键（标题/字体项的可见文案由 CSS content 提供，文本抓不到） */
const QUILL_PICKER_ITEM_KEYS: Record<string, Record<string, string>> = {
  'ql-header': {
    '': 'editor.textNormal',
    false: 'editor.textNormal',
    '1': 'editor.heading1',
    '2': 'editor.heading2',
    '3': 'editor.heading3',
    '4': 'editor.heading4',
    '5': 'editor.heading5',
    '6': 'editor.heading6'
  },
  'ql-font': {
    '': 'editor.fontStandard',
    false: 'editor.fontStandard',
    serif: 'editor.fontSerif',
    monospace: 'editor.fontMonospace'
  }
}

/** 取 picker 的类型类名（如 `ql-color`）；取不到返回空串 */
function pickerTypeOf(picker: Element): string {
  // 用已知类型表 + classList.contains 判定（避免展开 DOMTokenList —— 本项目 tsconfig 未引 DOM.Iterable）
  for (const known of Object.keys(QUILL_PICKER_LABEL_KEYS)) {
    if (picker.classList.contains(known)) return known
  }
  return ''
}

/** 给一个下拉项生成可访问名称（文本优先，其次按类型的值映射，最后回落到"类型名 + 值"） */
function pickerItemLabel(type: string, pickerLabel: string, item: HTMLElement): string {
  const value = item.dataset.value ?? ''
  const text = (item.textContent || '').trim()
  if (text) return text
  const mapped = QUILL_PICKER_ITEM_KEYS[type]?.[value]
  if (mapped) return t(mapped)
  if (type === 'ql-color' || type === 'ql-background') {
    return t('editor.a11y.colorValue', { value: value || '-' })
  }
  if (type === 'ql-align') {
    return value ? t('editor.a11y.alignValue', { value }) : t('editor.a11y.align')
  }
  return value ? `${pickerLabel}：${value}` : pickerLabel
}

/** 把可访问名称同时写进 `aria-label` 与 `title`（读屏 + 鼠标提示一套措辞） */
function setName(el: Element, name: string): void {
  if (!name) return
  el.setAttribute('aria-label', name)
  el.setAttribute('title', name)
}

/**
 * 补齐 / 本地化编辑器各区域的可访问名称。幂等：可重复调用（locale 切换时重放）。
 * 刻意**只补不覆盖**：Quill 未提供名称的项才补，已提供且不在映射表内的保留原值。
 */
function applyEditorA11y(): void {
  const root = quillInstance?.root
  const container = root?.closest('.ql-container')?.parentElement ?? root?.parentElement
  if (!root || !container) return

  // ① 编辑区：补 role=textbox / aria-multiline / 可访问名称 + tabindex（保证 Tab 可达）
  root.setAttribute('role', 'textbox')
  root.setAttribute('aria-multiline', 'true')
  root.setAttribute('tabindex', '0')
  setName(root, t('editor.a11y.richText'))
  root.setAttribute('aria-placeholder', t('editor.placeholder'))

  // ② 工具栏区域名称
  const toolbar = container.querySelector('.ql-toolbar')
  if (toolbar) setName(toolbar, t('editor.a11y.toolbar'))

  // ③ 工具栏按钮：把 Quill 的英文 aria-label 换成本地化文案（不在映射表内则保留原值）
  container.querySelectorAll<HTMLElement>('.ql-toolbar button').forEach((btn) => {
    const raw = (btn.getAttribute('aria-label') || '').trim()
    const key = QUILL_TOOLBAR_LABEL_KEYS[raw]
    const name = key ? t(key) : raw
    if (name) setName(btn, name)
  })

  // ④ 下拉控件（picker）：label 补名称；展开后的 item 也补齐（色板项无文本，只有色块）
  container.querySelectorAll<HTMLElement>('.ql-picker').forEach((picker) => {
    const type = pickerTypeOf(picker)
    const key = QUILL_PICKER_LABEL_KEYS[type]
    const pickerLabel = key ? t(key) : type
    const label = picker.querySelector('.ql-picker-label')
    if (label) setName(label, pickerLabel)
    picker.querySelectorAll<HTMLElement>('.ql-picker-item').forEach((item) => {
      setName(item, pickerItemLabel(type, pickerLabel, item))
    })
  })
}

// locale 切换后重放（属性是命令式写入的，不会随 i18n 响应式自动更新）
watch(
  () => getLanguage(),
  () => {
    applyEditorA11y()
    // b349：可见 placeholder 同步——quill 只在初始化消费 placeholder 配置，
    // aria-placeholder 更新了但 `.ql-editor` 的 data-placeholder 仍是旧语言
    //（同一组件内新旧语言同屏）
    quillInstance?.root.setAttribute('data-placeholder', t('editor.placeholder'))
  }
)

// 如果设置了上传地址则自定义图片上传事件；同时（无条件）注入可访问名称
// 使用 @ready 事件确保 Quill 编辑器完全初始化后再注册图片上传处理器
// 修复 "The quill editor hasn't been instantiated yet" 错误

/**
 * 内容只在**用户真正操作过之后**回写 v-model。
 *
 * Quill 初始化时会把已有内容重新解析并规范化（纯文本 `新版本内容` → `<p>新版本内容</p>`），
 * 并据此触发一次 text-change。照原样用 `v-model:content` 时这一笔规范化会把 HTML 写进表单，
 * 于是「打开编辑、一个字没改、点关闭」被未保存守卫（UX-5）判成脏表单而无故弹确认框。
 *
 * 为什么不能用 `source === 'user'` 区分：Quill 的编辑区是 contenteditable，程序写 innerHTML
 * 会被它自己的 MutationObserver 当成用户改动——**实测**（dev 模式打印 source，
 * 打开「修改公告」零输入那一笔 text-change 的 source 就是 `user`），所以 source 在这个场景里没有信息量。
 * 可靠的事实是"用户操作过没有"：初始化阶段编辑区不会收到任何键盘/鼠标/粘贴事件，
 * 用户要改内容或格式必先落到编辑区或工具栏 ⇒ 用一次性 `armed` 标记把这些事件作为开关。
 *
 * 图片走 Quill API（`insertEmbed` / `format('image')`）既不产生这些事件也不该被吞，
 * 由各自调用点显式同步（见 `handleUploadSuccess` 与 toolbar 的 image handler）。
 */
let userArmed = false
/** 用户在编辑区/工具栏上落下过操作 ⇒ 之后的内容变更必须回写（一次性，不回退） */
const armUserEdits = () => {
  userArmed = true
}
/** 判定"用户参与过"的事件集：程序灌内容时一个都不会触发 */
const USER_ARM_EVENTS: readonly string[] = ['keydown', 'mousedown', 'touchstart', 'paste', 'input', 'compositionstart']

function syncContentFromEditor(): void {
  const html = quillEditorRef.value?.getHTML()
  if (typeof html === 'string') modelValue.value = html
}

function handleEditorTextChange(): void {
  if (userArmed) syncContentFromEditor()
}

function handleQuillReady() {
  // U4：先拿实例 + 注入可访问名称 —— 这两步与"是否自定义图片上传"无关，
  // 必须在任何 early-return 之前完成（否则 type!=='url' 时编辑器会缺少可访问名称）。
  const quillComp = quillEditorRef.value
  if (!quillComp) {
    if (import.meta.env.DEV)
      console.warn('[Editor] Quill component ref is null, skip image upload handler registration')
    return
  }
  quillInstance = quillComp.getQuill()
  if (!quillInstance) {
    if (import.meta.env.DEV) console.warn('[Editor] Quill instance is null, skip image upload handler registration')
    return
  }
  applyEditorA11y()

  // P3-4：捕获局部变量避免闭包内 quillInstance 被 onBeforeUnmount 置 null 后触发空指针
  const inst = quillInstance
  // 用户操作开关（判据与理由见 handleEditorTextChange 上方注释）：
  // 编辑区自身 + 工具栏（只改格式不改文本的操作也必须算"用户参与过"，否则会静默丢格式）
  USER_ARM_EVENTS.forEach((ev) => inst.root.addEventListener(ev, armUserEdits, true))
  // Quill 的 getModule 返回 unknown，这里只取工具栏容器（随组件 DOM 一起销毁，无需显式摘除）
  const toolbarEl = (inst.getModule('toolbar') as { container?: HTMLElement } | null)?.container
  toolbarEl?.addEventListener('mousedown', armUserEdits, true)

  // 仅 url 上传模式才注册自定义图片上传处理器
  if (type !== 'url') return
  const toolbar = inst.getModule('toolbar') as {
    addHandler: (name: string, handler: (value: boolean) => void) => void
  }
  toolbar.addHandler('image', (value: boolean) => {
    if (value) {
      uploadRef.value?.click()
    } else {
      inst.format('image', false)
      // 删除图片走的是 Quill API（source='api'），text-change 过滤不到 ⇒ 必须显式回写，
      // 否则"删掉了图却不算脏"，关闭时守卫不弹、修改被静默丢弃。
      syncContentFromEditor()
    }
  })
  inst.root.addEventListener('paste', handlePasteCapture, true)
}

onBeforeUnmount(() => {
  const inst = quillInstance
  if (inst) {
    inst.root.removeEventListener('paste', handlePasteCapture, true)
    USER_ARM_EVENTS.forEach((ev) => inst.root.removeEventListener(ev, armUserEdits, true))
    inst.enable(false)
    quillInstance = null
  }
})

// 同步 readOnly prop 变化到 Quill 实例（Quill 仅在初始化时读取 options.readOnly）
watch(
  () => readOnly,
  (val: boolean) => {
    quillInstance?.enable(!val)
  }
)

// 上传前校检格式和大小（FE-002：magic bytes 校验替代 file.type 扩展名推断）
async function handleBeforeUpload(file: File) {
  // 检验文件格式：通过 magic bytes 判断真实类型，扩展名可伪造
  const isValid = await verifyImageMagicBytes(file, ['jpeg', 'png', 'gif'])
  if (!isValid) {
    modal.msgError(t('editor.imageFormatError'))
    return false
  }
  // 校检文件大小（b555：与粘贴入口共用 uploadPolicy，闭区间 + fileSize=0 不限制）
  if (isFileTooLarge(file.size, fileSize)) {
    modal.msgError(t('editor.fileSizeExceeded', { size: fileSize }))
    return false
  }
  return true
}

/** 图片上传统一入口：工具栏选择与粘贴两条通道共用（令牌/超时/追踪号/401 会话失效由请求层统一） */
async function uploadImage(file: File, signal?: AbortSignal): Promise<UploadFileResult> {
  const formData = new FormData()
  formData.append('file', file)
  return (await request({ url: '/common/upload', method: 'post', data: formData, signal })) as UploadFileResult
}

/** 失败必须可见：401 已由拦截器弹出重新登录框（再补一句只是噪声），其余一律提示一次 */
function reportUploadFailure(err: unknown) {
  if (!isSessionExpiryError(err)) modal.msgError(t('editor.imageInsertFailed'))
}

/** el-upload 自定义传输（b138）：EP 内置 XHR 不经请求层，故改走 utils/uploadRequest 单一实现 */
async function handleHttpRequest(options: UploadRequestOptions): Promise<UploadFileResult> {
  const controller = uploads.begin()
  try {
    const outcome = await uploadViaRequest(options, { url: '/common/upload', signal: controller.signal })
    if (outcome.failed) {
      // 取消以原始 AbortError 抛出，不会进入此分支；此分支只剩真实失败。
      if (!outcome.sessionExpired) modal.msgError(t('editor.imageInsertFailed'))
      // b281：EP 唯一一次 `.then(_, onError)` 负责触发 handleUploadError 收尾。
      throw outcome.error
    }
    // b281：返回真实响应，避免 EP 再驱动一次 onSuccess(undefined) 抛 TypeError。
    return outcome.response as UploadFileResult
  } finally {
    uploads.finish(controller)
  }
}

// 上传成功处理（`el-upload` 的 `on-success` 会传三参，这里只消费响应体）
function handleUploadSuccess(res: UploadFileResult, _file?: unknown) {
  // b315 F2（b274 W-5 同族漏网）：fileName 是 200 分支的必要字段。缺字段时拼出的
  // `base_api/undefined` 会插进正文成为坏图，用户保存后才看到。按 b274 单一契约断言，
  // 失败走可见报错且不插图（Editor 无 FileUpload 的 listToString 兜底，此处必须自己守）。
  if (!res || typeof res.fileName !== 'string' || !res.fileName) {
    modal.msgError(t('editor.imageInsertFailed'))
    return
  }
  // 复用已存储的 quillInstance，避免重复调用 getQuill()
  const quill = quillInstance
  if (!quill) return
  // 获取光标位置：编辑器未聚焦时 savedRange 可能为 null，需降级处理
  const range = quill.getSelection() ?? quill.selection?.savedRange ?? { index: quill.getLength() }
  const length = range.index
  // 插入图片，res.fileName 为服务器返回的图片路径
  quill.insertEmbed(length, 'image', import.meta.env.VITE_APP_BASE_API + res.fileName)
  // 调整光标到最后
  quill.setSelection(length + 1)
  // insertEmbed 默认 source='api'，用户看不见这笔变更 ⇒ 显式回写，保证插图后关闭有守卫
  syncContentFromEditor()
}

// 上传失败处理（用户可见提示已由请求层或 handleHttpRequest 给出，这里只留 DEV 留痕）
function handleUploadError(err?: unknown) {
  // b496：取消是用户关弹窗/切路由的意图，不是失败；DEV 也不留伪错误日志
  if (isRequestAborted(err)) return
  if (import.meta.env.DEV) console.error('[Editor] Upload failed:', err)
}

// 复制粘贴图片处理
function handlePasteCapture(e: ClipboardEvent) {
  const clipboard = e.clipboardData || (window as unknown as { clipboardData?: DataTransfer }).clipboardData
  if (clipboard && clipboard.items) {
    for (let i = 0; i < clipboard.items.length; i++) {
      const item = clipboard.items[i]
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault()
        const file = item.getAsFile()
        if (file) insertImage(file)
      }
    }
  }
}

async function insertImage(file: File) {
  // b315 F1：粘贴路径此前两处校验失败直接 return，用户 Ctrl+V 一张图编辑器毫无反应。
  // 工具栏 before-upload 的同款失败是 modal.msgError 可见提示——两入口必须同口径。
  const isValid = await verifyImageMagicBytes(file, ['jpeg', 'png', 'gif'])
  if (!isValid) {
    modal.msgError(t('editor.imageFormatError'))
    return
  }
  // b555：与工具栏入口同口径（闭区间、fileSize=0 不限制），此前 > 与缺省 0 判断导致两入口互相矛盾
  if (isFileTooLarge(file.size, fileSize)) {
    modal.msgError(t('editor.fileSizeExceeded', { size: fileSize }))
    return
  }
  // b349：删除死代码 FormData——`uploadImage(file)` 内部自建载荷，这份
  // 从未消费的 FormData 误导维护者以为粘贴通道的载荷组装有差异
  const controller = uploads.begin()
  try {
    const res = await uploadImage(file, controller.signal)
    // b496：请求返回与组件卸载可能同一拍发生——信号已 abort 时不再写 Quill/回写内容
    if (controller.signal.aborted) return
    handleUploadSuccess(res, file)
  } catch (err) {
    // 取消不弹"图片插入失败"；普通错误仍必须可见
    if (!isRequestAborted(err) && !controller.signal.aborted) reportUploadFailure(err)
  } finally {
    uploads.finish(controller)
  }
}
</script>

<style scoped>
.editor,
:deep(.ql-toolbar) {
  white-space: pre-wrap !important;
  line-height: normal !important;
}
/* U4：键盘焦点可见指示（仅 focus-visible，不干扰鼠标点击的视觉） */
:deep(.ql-toolbar button:focus-visible),
:deep(.ql-toolbar .ql-picker-label:focus-visible),
:deep(.ql-toolbar .ql-picker-item:focus-visible),
:deep(.ql-editor:focus-visible) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
  border-radius: 2px;
}
:deep(.quill-img) {
  display: none;
}
:deep(.ql-snow .ql-tooltip[data-mode='link'])::before {
  content: var(--editor-link-placeholder);
}
:deep(.ql-snow .ql-tooltip.ql-editing a.ql-action)::after {
  border-right: 0px;
  content: var(--editor-save);
  padding-right: 0px;
}
:deep(.ql-snow .ql-tooltip[data-mode='video'])::before {
  content: var(--editor-video-placeholder);
}
:deep(.ql-snow .ql-picker.ql-size .ql-picker-label)::before,
:deep(.ql-snow .ql-picker.ql-size .ql-picker-item)::before {
  content: '14px';
}
:deep(.ql-snow .ql-picker.ql-size .ql-picker-label[data-value='small'])::before,
:deep(.ql-snow .ql-picker.ql-size .ql-picker-item[data-value='small'])::before {
  content: '10px';
}
:deep(.ql-snow .ql-picker.ql-size .ql-picker-label[data-value='large'])::before,
:deep(.ql-snow .ql-picker.ql-size .ql-picker-item[data-value='large'])::before {
  content: '18px';
}
:deep(.ql-snow .ql-picker.ql-size .ql-picker-label[data-value='huge'])::before,
:deep(.ql-snow .ql-picker.ql-size .ql-picker-item[data-value='huge'])::before {
  content: '32px';
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label)::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item)::before {
  content: var(--editor-text-normal);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='1'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='1'])::before {
  content: var(--editor-heading1);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='2'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='2'])::before {
  content: var(--editor-heading2);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='3'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='3'])::before {
  content: var(--editor-heading3);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='4'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='4'])::before {
  content: var(--editor-heading4);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='5'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='5'])::before {
  content: var(--editor-heading5);
}
:deep(.ql-snow .ql-picker.ql-header .ql-picker-label[data-value='6'])::before,
:deep(.ql-snow .ql-picker.ql-header .ql-picker-item[data-value='6'])::before {
  content: var(--editor-heading6);
}
:deep(.ql-snow .ql-picker.ql-font .ql-picker-label)::before,
:deep(.ql-snow .ql-picker.ql-font .ql-picker-item)::before {
  content: var(--editor-font-standard);
}
:deep(.ql-snow .ql-picker.ql-font .ql-picker-label[data-value='serif'])::before,
:deep(.ql-snow .ql-picker.ql-font .ql-picker-item[data-value='serif'])::before {
  content: var(--editor-font-serif);
}
:deep(.ql-snow .ql-picker.ql-font .ql-picker-label[data-value='monospace'])::before,
:deep(.ql-snow .ql-picker.ql-font .ql-picker-item[data-value='monospace'])::before {
  content: var(--editor-font-monospace);
}
</style>
