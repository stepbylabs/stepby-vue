<template>
  <MdEditor
    ref="mdRef"
    v-model="content"
    :theme="isDark ? 'dark' : 'light'"
    :language="lang"
    :toolbars="toolbars"
    :preview="preview"
    :style="{ height: height }"
    @on-upload-img="onUploadImg"
  />
</template>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { MdEditor } from 'md-editor-v3'
import type { ToolbarNames } from 'md-editor-v3'
import 'md-editor-v3/lib/style.css'
import useSettingsStore from '@/store/modules/settings'
import { uploadFile } from '@/api/system/file'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { isRequestAborted } from '@/utils/requestAbort'
import { ElMessage } from 'element-plus'
import i18n, { getLanguage } from '@/i18n'
import { errorHub } from '@/utils/errorHub'

interface Props {
  modelValue?: string
  height?: string
  preview?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: '',
  height: '400px',
  preview: true
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const settingsStore = useSettingsStore()
// b496：批量插图上传也属于长任务；组件卸载/切路由时中止剩余文件的网络请求，
// 避免用户已经离开、后台还在逐张传图。
const uploads = useUploadAbort()
const isDark = computed(() => settingsStore.isDark)
// G16：编辑器语言跟随当前 i18n locale 切换（md-editor-v3 仅支持 'zh-CN' | 'en-US'）
const lang = computed<'zh-CN' | 'en-US'>(() => (getLanguage() === 'en-US' ? 'en-US' : 'zh-CN'))

// ==================== U4：键盘可达性 / 可访问名称 ====================
//
// 实测取证（jsdom 挂载真实组件，2026-09-28）：md-editor-v3 已为工具栏按钮写好**本地化**的
// `aria-label` + `title`（如「加粗」），但其
//   ① 输入区（CodeMirror 的 `.cm-content`：已有 `role="textbox"` / `aria-multiline="true"`）
//      **没有可访问名称** ⇒ 读屏只念"可编辑文本"；
//   ② 根容器 `.md-editor` 也没有区域名称。
// 这里只补这两处（不改上游行为），并在 locale 切换时重放（属性是命令式写入的）。
const mdRef = useTemplateRef<ComponentPublicInstance>('mdRef')

function applyA11y(): void {
  const el = mdRef.value?.$el as HTMLElement | undefined
  if (!el || typeof el.querySelector !== 'function') return
  el.setAttribute('role', 'group')
  el.setAttribute('aria-label', i18n.global.t('editor.a11y.markdown'))
  const area = el.querySelector('[role="textbox"]')
  if (area) {
    area.setAttribute('aria-label', i18n.global.t('editor.a11y.editorArea'))
    area.setAttribute('aria-multiline', 'true')
  }
}

onMounted(() => {
  nextTick(() => applyA11y())
})
watch(
  () => getLanguage(),
  () => nextTick(() => applyA11y())
)

const content = computed({
  get: () => props.modelValue,
  set: (val: string) => emit('update:modelValue', val)
})

const toolbars: ToolbarNames[] = [
  'bold',
  'underline',
  'italic',
  'strikeThrough',
  '-',
  'title',
  'quote',
  'unorderedList',
  'orderedList',
  'task',
  '-',
  'codeRow',
  'code',
  'link',
  'image',
  'table',
  'mermaid',
  '-',
  'revoke',
  'next',
  '=',
  'preview',
  'previewOnly'
]

/** 图片上传回调（对接后端通用上传接口） */
async function onUploadImg(files: File[], callback: (urls: string[]) => void): Promise<void> {
  const urls: string[] = []
  let failCount = 0
  const controller = uploads.begin()
  try {
    for (const file of files) {
      const formData = new FormData()
      formData.append('file', file)
      try {
        // 走类型化 api（同 api/system/file：手动设 multipart 头会丢 boundary；
        // 响应是 AjaxResult 包装，URL 在 data.url 而非顶层——曾误读 res.url 导致
        // 上传成功却判定失败、图片永不插入）
        const res = await uploadFile(formData, controller.signal)
        const url = res.data?.url
        if (url) {
          urls.push(url)
        } else {
          failCount++
        }
      } catch (err) {
        // 取消：停止剩余文件，不把用户关页面的意图算成上传失败
        if (isRequestAborted(err) || controller.signal.aborted) break
        failCount++
        if (import.meta.env.DEV) console.error('[MarkdownEditor] Image upload failed:', err)
      }
    }
    // 组件已卸载时不再回调（编辑器实例已不存在），也不弹成功/失败提示
    if (controller.signal.aborted) return
    // P1 修复: 上传失败时给用户明确反馈
    if (failCount > 0) {
      errorHub.report('error', 'other', i18n.global.t('editor.uploadFail', { n: failCount }))
    }
    if (urls.length > 0) {
      ElMessage.success(i18n.global.t('editor.uploadSuccess', { n: urls.length }))
    }
    callback(urls)
  } catch (err) {
    // 批次外层的意外异常同样不得逸出事件处理器（b508 守卫回归修复）：
    // 单文件失败已由内层 catch 计数，这里兜住回调整体失败并给出可见提示。
    if (!isRequestAborted(err) && !controller.signal.aborted) {
      errorHub.report('error', 'other', i18n.global.t('editor.uploadFail', { n: Math.max(failCount, 1) }))
      if (import.meta.env.DEV) console.error('[MarkdownEditor] Image upload batch failed:', err)
    }
  } finally {
    uploads.finish(controller)
  }
}
</script>

<style scoped>
/* U4：键盘焦点可见指示（仅 focus-visible，不干扰鼠标点击的视觉） */
:deep(.md-editor-toolbar-item:focus-visible),
:deep(.md-editor-dropdown-toolbar-item:focus-visible) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
  border-radius: 2px;
}
</style>
