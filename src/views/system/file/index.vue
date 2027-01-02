<template>
  <div class="app-container">
    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-upload
          :show-file-list="false"
          :http-request="handleUpload"
          :before-upload="beforeUpload"
          :accept="acceptTypes"
          multiple
        >
          <el-button v-hasPermi="['system:file:upload']" type="primary" icon="Upload">
            {{ t('file.btn.upload') }}
          </el-button>
        </el-upload>
      </el-col>
      <el-col :span="1.5">
        <el-button icon="Refresh" @click="getList">{{ t('common.refresh') }}</el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          v-hasPermi="['system:file:download']"
          type="primary"
          plain
          icon="Download"
          :disabled="multiple"
          :loading="batchDownloading"
          @click="handleBatchDownload"
        >
          {{ t('file.btn.batchDownload') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          v-hasPermi="['system:file:remove']"
          type="danger"
          icon="Delete"
          :disabled="multiple"
          @click="handleBatchDelete"
        >
          {{ t('common.batchDelete') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" class="mb8">
        <el-form-item :label="t('file.search.fileName')" prop="fileName">
          <el-input
            v-model="queryParams.fileName"
            :aria-label="t('file.search.fileName')"
            :placeholder="t('file.search.phFileName')"
            :maxlength="100"
            clearable
            @keyup.enter="handleQuery"
            class="w-[180px]"
          />
        </el-form-item>
        <el-form-item :label="t('file.search.type')" prop="ext">
          <el-select
            :aria-label="t('file.search.type')"
            v-model="queryParams.ext"
            :placeholder="t('file.search.phType')"
            clearable
            class="w-[120px]"
            @change="handleQuery"
          >
            <el-option v-for="ext in extOptions" :key="ext" :label="ext" :value="ext" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('file.search.updateTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD HH:mm:ss"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
          />
        </el-form-item>
        <el-form-item>
          <el-button v-hasPermi="['system:file:list']" type="primary" icon="Search" @click="handleQuery">
            {{ t('common.search') }}
          </el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <!-- b373：存储枚举触达硬顶时，列表与搜索都不是全量——必须让用户看到这句话，
         否则"搜不到某文件"会被理解成"文件不存在"（筛选发生在截断之后） -->
    <el-alert
      v-if="listTruncated"
      class="mb-3"
      type="warning"
      :closable="false"
      show-icon
      :title="t('file.tip.listTruncated')"
    />

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: { fileName: string }) => row.fileName"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
      @selection-change="handleSelectionChange"
    >
      <!-- b474：el-table-column 作用域插槽的 row 是 EP 的 DefaultRow（库泛型 T 只能从 props
           推断，插槽形参位置推不出），模板内单跳窄化是该局限下的唯一形态。 -->
      <el-table-column type="selection" align="center" width="55" />
      <el-table-column
        :label="t('file.column.fileName')"
        prop="fileName"
        min-width="240"
        sortable="custom"
        show-overflow-tooltip
      />
      <el-table-column :label="t('file.column.preview')" width="80" align="center">
        <template #default="{ row }">
          <el-image
            v-if="isImage(row.ext)"
            :src="row.url"
            :preview-src-list="[row.url]"
            fit="cover"
            class="w-10 h-10 rounded transition-all duration-200 hover:scale-110 hover:shadow-md"
            :alt="row.fileName"
            :aria-label="t('file.ariaLabel.preview')"
          />
          <el-tooltip v-else-if="isPdf(row.ext)" :content="t('file.btn.previewPdf')" placement="top">
            <!-- 已有 role="button" + 可访问名，但 el-icon 渲染成 <i> 仍不可聚焦：补 tabindex 与键盘激活 -->
            <el-icon
              size="32"
              class="cursor-pointer text-text-secondary transition-all duration-200 hover:scale-110 hover:text-primary"
              role="button"
              tabindex="0"
              :aria-label="t('file.btn.previewPdf')"
              @click="handlePdfPreview(row as FileInfo)"
              @keydown.enter.prevent="handlePdfPreview(row as FileInfo)"
              @keydown.space.prevent="handlePdfPreview(row as FileInfo)"
            >
              <Document />
            </el-icon>
          </el-tooltip>
          <el-tooltip v-else-if="isText(row.ext)" :content="t('file.btn.previewText')" placement="top">
            <el-icon
              size="32"
              class="cursor-pointer text-text-secondary transition-all duration-200 hover:scale-110 hover:text-primary"
              role="button"
              tabindex="0"
              :aria-label="t('file.ariaLabel.previewText')"
              @click="handleTextPreview(row as FileInfo)"
              @keydown.enter.prevent="handleTextPreview(row as FileInfo)"
              @keydown.space.prevent="handleTextPreview(row as FileInfo)"
            >
              <Document />
            </el-icon>
          </el-tooltip>
          <el-tooltip v-else-if="isOffice(row.ext)" :content="t('file.btn.previewOffice')" placement="top">
            <el-icon
              size="32"
              class="cursor-pointer text-text-secondary transition-all duration-200 hover:scale-110 hover:text-primary"
              role="button"
              tabindex="0"
              :aria-label="t('file.ariaLabel.previewOffice')"
              @click="handleOfficePreview(row as FileInfo)"
              @keydown.enter.prevent="handleOfficePreview(row as FileInfo)"
              @keydown.space.prevent="handleOfficePreview(row as FileInfo)"
            >
              <Document />
            </el-icon>
          </el-tooltip>
          <el-icon v-else size="32" class="transition-all duration-200 hover:scale-110" :aria-label="row.fileName">
            <Document />
          </el-icon>
        </template>
      </el-table-column>
      <el-table-column :label="t('file.column.type')" prop="ext" width="80" align="center">
        <template #default="{ row }">
          <el-tag :type="extTagType(row.ext)">{{ row.ext || t('file.unknownType') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('file.column.size')" prop="fileSize" width="120" align="right" sortable="custom">
        <template #default="{ row }">
          {{ row.fileSizeStr }}
        </template>
      </el-table-column>
      <el-table-column
        :label="t('file.column.updateTime')"
        prop="lastModified"
        width="180"
        align="center"
        sortable="custom"
      />
      <el-table-column :label="t('common.column.operation')" width="220" align="center" fixed="right">
        <template #default="{ row }">
          <el-tooltip :content="t('file.btn.download')" placement="top">
            <el-button
              v-hasPermi="['system:file:download']"
              link
              type="primary"
              icon="Download"
              :aria-label="t('file.ariaLabel.download')"
              :loading="downloadingNames.includes(row.fileName)"
              @click="handleDownload(row as FileInfo)"
            />
          </el-tooltip>
          <el-tooltip :content="t('file.btn.copyLink')" placement="top">
            <el-button
              v-hasPermi="['system:file:copy']"
              link
              type="primary"
              icon="DocumentCopy"
              :aria-label="t('file.ariaLabel.copyLink')"
              @click="handleCopyUrl(row as FileInfo)"
            />
          </el-tooltip>
          <el-tooltip :content="t('common.delete')" placement="top">
            <el-button
              v-hasPermi="['system:file:remove']"
              link
              type="danger"
              icon="Delete"
              :aria-label="t('common.delete')"
              @click="handleDelete(row as FileInfo)"
            />
          </el-tooltip>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />
    <!-- PDF 在线预览（G-06 缺口②）：同源代理 blob → objectURL → iframe，
         鉴权与下载同链（带 Authorization），关闭时 revoke 释放 -->
    <el-dialog
      v-model="pdfPreview.open"
      :title="pdfPreview.name"
      width="min(92%, 1100px)"
      top="4vh"
      append-to-body
      destroy-on-close
      @close="cancelPreviewIfCurrent('pdf')"
      @closed="revokePdfUrl"
    >
      <div v-loading="pdfPreview.loading" class="min-h-[60vh]">
        <iframe
          v-if="pdfPreview.url && !pdfPreview.loading"
          :src="pdfPreview.url"
          class="w-full h-[76vh] border-0 rounded"
          :title="pdfPreview.name"
        />
      </div>
    </el-dialog>
    <!-- 纯文本在线预览（txt）：鉴权同下载链，前端按字符边界截断长文本 -->
    <el-dialog
      v-model="textPreview.open"
      :title="textPreview.name"
      width="min(92%, 900px)"
      top="6vh"
      append-to-body
      destroy-on-close
      @close="cancelPreviewIfCurrent('text')"
      @closed="textPreview.content = ''"
    >
      <div v-loading="textPreview.loading" class="min-h-[200px]">
        <el-alert
          v-if="textPreview.truncated && !textPreview.loading"
          class="mb-3"
          type="info"
          :closable="false"
          show-icon
          :title="t('file.tip.textPreviewTruncated')"
        />
        <pre v-if="!textPreview.loading" class="text-preview-body">{{ textPreview.content }}</pre>
      </div>
    </el-dialog>
    <!-- Office 在线预览（b629）：后端解析 docx/xlsx/pptx 为结构化 JSON，前端只读渲染；
         与 PDF/文本预览共用 latest-ticket / AbortController 生命周期 -->
    <el-dialog
      v-model="officePreview.open"
      :title="officePreview.name"
      width="min(94%, 1100px)"
      top="5vh"
      append-to-body
      destroy-on-close
      @close="cancelPreviewIfCurrent('office')"
      @closed="clearOfficePreview"
    >
      <div v-loading="officePreview.loading" class="office-preview-body">
        <el-alert
          v-if="officePreview.data?.truncated && !officePreview.loading"
          class="mb-3"
          type="info"
          :closable="false"
          show-icon
          :title="t('file.tip.officePreviewTruncated')"
        />
        <template v-if="!officePreview.loading && officePreview.data">
          <template v-if="officePreview.data.format === 'docx'">
            <p v-if="!officePreview.data.blocks.length" class="office-empty">
              {{ t('file.office.noContent') }}
            </p>
            <template v-for="(block, bi) in officePreview.data.blocks" :key="bi">
              <p v-if="block.kind === 'heading'" class="office-heading" :data-level="block.level">
                {{ block.text }}
              </p>
              <p v-else-if="block.kind === 'list'" class="office-list-item">• {{ block.text }}</p>
              <div v-else-if="block.kind === 'table'" class="office-table-wrap">
                <table class="office-table">
                  <tbody>
                    <tr v-for="(tr, ri) in block.rows" :key="ri">
                      <td v-for="(cell, ci) in tr" :key="ci">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="office-paragraph">{{ block.text }}</p>
            </template>
          </template>
          <template v-else-if="officePreview.data.format === 'xlsx'">
            <el-tabs v-if="officePreview.data.sheets.length > 1" v-model="officeSheetTab">
              <el-tab-pane
                v-for="(sheet, si) in officePreview.data.sheets"
                :key="si"
                :label="sheet.name"
                :name="String(si)"
              />
            </el-tabs>
            <template v-if="activeOfficeSheet">
              <el-alert
                v-if="activeOfficeSheet.truncated"
                class="mb-3"
                type="info"
                :closable="false"
                show-icon
                :title="t('file.tip.officePreviewTruncated')"
              />
              <p v-if="!activeOfficeSheet.rows.length" class="office-empty">
                {{ t('file.office.noContent') }}
              </p>
              <div v-else class="office-table-wrap">
                <table class="office-table">
                  <tbody>
                    <tr v-for="(tr, ri) in activeOfficeSheet.rows" :key="ri" :class="{ 'office-table-head': ri === 0 }">
                      <td v-for="(cell, ci) in tr" :key="ci">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
            <p v-else class="office-empty">{{ t('file.office.noContent') }}</p>
          </template>
          <template v-else-if="officePreview.data.format === 'pptx'">
            <p v-if="!officePreview.data.slides.length" class="office-empty">
              {{ t('file.office.noContent') }}
            </p>
            <div v-for="slide in officePreview.data.slides" :key="slide.index" class="office-slide-card">
              <div class="office-slide-title">
                {{ t('file.office.slide', { index: slide.index }) }}
              </div>
              <p v-if="!slide.paragraphs.length" class="office-empty">
                {{ t('file.office.noContent') }}
              </p>
              <p v-for="(para, pi) in slide.paragraphs" :key="pi" class="office-paragraph">
                {{ para }}
              </p>
            </div>
          </template>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="SystemFile">
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import type { SortEffect } from '@/utils/sortDirection'
import { addDateRange } from '@/utils/stepby'
import { createLatestGuard } from '@/composables/latestRequest'
import { Document } from '@element-plus/icons-vue'
import type { UploadRequestOptions } from 'element-plus'
import type { FormInstance } from 'element-plus'
import download from '@/plugins/download'
import modal from '@/plugins/modal'
import {
  listFiles,
  uploadFile,
  deleteFile,
  downloadFileBlob,
  previewOfficeFile,
  batchDownloadFiles
} from '@/api/system/file'
import type { FileInfo, FileQueryParams, OfficePreviewResult } from '@/api/system/file'
import { saveHttpBlob } from '@/utils/saveHttpBlob'
import { buildTextPreview } from '@/utils/textPreview'
import { uploadFileChunked, shouldChunk } from '@/api/upload'
import { isUploadAborted } from '@/utils/uploadAbort'
import { isRequestAborted } from '@/utils/requestAbort'
import { useUploadAbort } from '@/composables/useUploadAbort'
import { copyText as writeClipboard } from '@/utils/clipboard'
import { isAllowedFileExtension, isMimeTypeCompatible } from '@/utils/uploadPolicy'

const { t } = useI18n()

const showSearch = ref(true)

type FilePageQuery = FileQueryParams & {
  pageNum: number
  pageSize: number
  fileName: string
  ext: string
}

const dateRange = ref<string[]>([])
const defaultSort: SortEffect = { prop: 'lastModified', order: 'descending' }
const queryParams = ref<FilePageQuery>({
  pageNum: 1,
  pageSize: 20,
  fileName: '',
  ext: '',
  orderByColumn: undefined,
  isAsc: undefined
})

/** 存储层枚举是否触达硬顶（b373）：true ⇒ 列表与搜索都只是"已扫描部分" */
const listTruncated = ref(false)
// 本页无新增/编辑表单（上传/删除为独立流程）：getApi/addApi/updateApi 按惯例传空实现；
// 删除按 fileName 逐个调用且批量删除需 allSettled 部分成功统计，故删除保留页面级实现
const form = ref({}) as Ref<FileInfo>
const formRef = ref<unknown>(null)
const queryRef = useTemplateRef<FormInstance>('queryRef')

const {
  dataList,
  loading,
  showSearch: _unusedShowSearch,
  total,
  loadError,
  retryLoad,
  ids,
  multiple,
  getList,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange
} = useCrudTable<FileInfo, FilePageQuery>({
  // 后端 /system/file/list 响应可能包一层 data：兼容 { data: { rows, total } } 与 { rows, total }
  listApi: (params) =>
    listFiles(
      addDateRange(params as unknown as Record<string, unknown>, dateRange.value) as unknown as FileQueryParams
    ).then((res: unknown) => {
      const r = res as {
        data?: { rows?: FileInfo[]; total?: number; truncated?: boolean }
        rows?: FileInfo[]
        total?: number
        truncated?: boolean
      }
      // b373：截断标记不参与分页，但必须落到页面状态（否则"仅扫描了一部分"
      // 这件事在界面上完全不可见）。响应有两种包装形态，逐层取首个非 undefined。
      listTruncated.value = r.data?.truncated ?? r.truncated ?? false
      return { rows: r.data?.rows || r.rows || [], total: r.data?.total || r.total || 0 }
    }),
  idField: 'fileName',
  defaultForm: () => ({}) as FileInfo,
  titleKey: 'file.column.fileName',
  queryParams,
  form,
  formRef: formRef as never,
  queryRef,
  onReset: () => {
    dateRange.value = []
  },
  supportsSort: true
})

const sortArrow = useSortArrow(queryParams, () => defaultSort)

void _unusedShowSearch
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
useMobileFilter(showSearch)

const extOptions = ['jpg', 'jpeg', 'png', 'gif', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'pptx', 'zip', 'txt']
// accept 属性：el-upload 需要逗号分隔字符串（扩展名或 MIME 类型）
const acceptTypes = extOptions.join(',')
// 扩展名 → MIME 类型映射，用于 beforeUpload 对 file.type 精确匹配（避免子串误判）
const extToMime: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  txt: 'text/plain'
}
function isImage(ext: string): boolean {
  return ['jpg', 'jpeg', 'png', 'gif'].includes(ext.toLowerCase())
}

function extTagType(ext: string): 'success' | 'warning' | 'info' | 'danger' | 'primary' {
  if (isImage(ext)) return 'success'
  if (['pdf'].includes(ext)) return 'danger'
  if (['doc', 'docx', 'xls', 'xlsx', 'pptx'].includes(ext)) return 'warning'
  if (['zip'].includes(ext)) return 'info'
  return 'primary'
}

function beforeUpload(file: File): boolean {
  // 体积不在这里一刀切（b118）：>8MB 走分片链，上限由后端 common_chunk_max_total_size
  // 裁决并在 init 阶段快速失败——前端写死 10MB 会让文件管理页永久失去上传大文件的能力，
  // 而分片链（断点续传 + 服务端权威进度）早已可用（口径与 components/FileUpload 一致）。
  // 扩展名白名单校验（b556：与通用上传同一判据，拒绝无点裸名/隐藏文件/尾点）
  if (!isAllowedFileExtension(file.name, extOptions)) {
    modal.msgError(t('file.tip.unsupportedType'))
    return false
  }
  // MIME 类型校验（浏览器能识别时校验）：必须与该扩展名声明的 MIME 精确匹配，
  // 不能只判断「属于允许集合中的任意一个」——否则 evil.pdf 报 image/png 也会被放行。
  if (file.type) {
    if (!isMimeTypeCompatible(file.name, file.type, extToMime)) {
      modal.msgError(t('file.tip.unsupportedType'))
      return false
    }
  }
  return true
}

/**
 * 分片上传遮罩的并发计数（b118）。
 *
 * 文件页支持一次选多个文件；每个 >8MB 文件各自走分片编排器。若每个都 `modal.loading()`，
 * 遮罩会按开栈/关栈各自 LIFO，先完成的上传会关掉别人的遮罩（`closeLoading` 只认栈顶）。
 * 这里共用一个遮罩：第一个分片上传打开、最后一个结束关闭，进度文案由最近一次回调刷新。
 */
let chunkedInFlight = 0
function beginChunkedMask(): void {
  if (chunkedInFlight++ === 0) modal.loading(t('fileUpload.uploadingFile'))
}
function endChunkedMask(): void {
  if (chunkedInFlight > 0 && --chunkedInFlight === 0) modal.closeLoading()
}

// b494：分片上传带生命周期信号。b495：单请求上传（≤8MB）也接入同一个取消域——
// 页面失活/销毁时统一 abort，避免用户以为切走就取消了，实际后端仍在收分片或整包，
// 最后留下无人引用的文件。
const uploads = useUploadAbort()

async function handleUpload(options: UploadRequestOptions): Promise<void> {
  const file = options.file as File
  const chunked = shouldChunk(file.size)
  let uploadController: AbortController | null = null
  try {
    // controller 必须在分支前创建：两条上传链都要在页面销毁时被 abort。
    uploadController = uploads.begin()
    if (chunked) {
      // 分片链：单片请求体 ≤ 全局 body limit，>8MB 的整包单请求会被限长拒绝。
      // 进度只由服务端确认收下的片驱动（api/upload.ts 编排器），失败不谎报。
      beginChunkedMask()
      const result = await uploadFileChunked(file, {
        signal: uploadController.signal,
        onProgress: (percent) => modal.updateLoading(t('fileUpload.uploadingProgress', { percent }))
      })
      if (result.code !== 200) throw new Error(result.msg || 'chunk upload failed')
    } else {
      const formData = new FormData()
      formData.append('file', file)
      // 走类型化 api（不手动设 Content-Type：浏览器自动带 boundary，手动设会丢 boundary 致后端解析失败）
      await uploadFile(formData, uploadController.signal)
    }
    // b495：取消可能恰好落在响应回来之后、写屏之前。此时服务端可能已经落盘，
    // 但用户已经离开，不能再把"上传成功"弹到下一页；静默结束即可。
    if (uploadController.signal.aborted) return
    modal.msgSuccess(t('common.uploadSuccess'))
    getList()
  } catch (err) {
    if (import.meta.env.DEV) console.error('[FileMgr] Upload failed:', err)
    // 单请求路径的错误提示由全局拦截器承担（service 实例）；分片链走裸 axios，
    // 不弹这一句的话用户只看到遮罩消失、什么都不知道（b118）。
    // b494：页面失活/销毁触发的 abort 是取消，不是失败——不再补一条红条。
    // signal 也要看：错误可能先于 abort 发生、catch 后到，此时错误形状不是 AbortError。
    if (chunked && !isUploadAborted(err) && !uploadController?.signal.aborted) {
      modal.msgError(t('fileUpload.uploadFailed'))
    }
  } finally {
    if (uploadController) uploads.finish(uploadController)
    if (chunked) endChunkedMask()
  }
}

/** PDF 在线预览状态（G-06 缺口②） */
const pdfPreview = reactive<{ open: boolean; loading: boolean; url: string; name: string }>({
  open: false,
  loading: false,
  url: '',
  name: ''
})

/** 纯文本在线预览状态（b590）：与 PDF 共享同一 latest-ticket 与 abort 生命周期 */
const textPreview = reactive<{ open: boolean; loading: boolean; name: string; content: string; truncated: boolean }>({
  open: false,
  loading: false,
  name: '',
  content: '',
  truncated: false
})

/** Office 在线预览状态（b629）：与 PDF/文本共享同一 latest-ticket 与 abort 生命周期 */
const officePreview = reactive<{
  open: boolean
  loading: boolean
  name: string
  data: OfficePreviewResult | null
}>({
  open: false,
  loading: false,
  name: '',
  data: null
})
const officeSheetTab = ref<string | number>('0')
const activeOfficeSheet = computed(() => {
  const data = officePreview.data
  if (!data || data.format !== 'xlsx') return null
  const index = Number.parseInt(String(officeSheetTab.value), 10)
  return data.sheets[Number.isFinite(index) ? index : 0] || data.sheets[0] || null
})

function clearOfficePreview(): void {
  officePreview.data = null
  officePreview.loading = false
  officeSheetTab.value = '0'
}

/**
 * 预览取数的票据（b119 三条义务）。
 *
 * 连点两个文件 ⇒ 先发的响应后到，会把**后点那个**的 url 覆盖成前一个文件的 PDF，
 * 而标题写着后点的名字；同一张 objectURL 还会被后一次赋值抹掉句柄（泄漏整份 blob 字节）。
 * 声明在 setup 内而不是模块级：模块级计数器会被两个实例共用（页签新开同一张表时互相顶票）。
 */
const previewGuard = createLatestGuard()

/**
 * b495：PDF 预览的在途请求控制器（同一时刻最多一个）。
 *
 * 改造前只靠 `previewGuard` 丢弃旧响应，请求本身不会被中止：用户关页签/切路由后，
 * 整份 PDF 仍在后台下载；响应回来时 `previewGuard.isCurrent()` 仍为 true、`pdfPreview.open`
 * 也还开着 ⇒ 会在已经卸载的组件里造出一枚 objectURL，`@closed` 与 `onBeforeUnmount`
 * 都已经跑过，这枚 URL 永远没有人 revoke。
 *
 * 起手换文件时也 abort 上一枚：票已经作废，继续下载只是白占带宽。
 */
let previewController: AbortController | null = null
type PreviewKind = 'pdf' | 'text' | 'office'
/** 当前预览槽占用的类型；关闭事件只允许收掉"自己那一槽"的请求 */
let activePreviewKind: PreviewKind | null = null

/**
 * 用户关闭预览框（b707）：关闭即取消在途下载，而不是让整份文件继续在后台跑完。
 *
 * 改造前 `@closed` 只清 url/正文，不 abort 也不作废票据：用户点“预览”后立刻关框，
 * 几百 MB 的 PDF/文本/Office 仍会下载到完（只是响应被 `!open` 丢掉），白占带宽且
 * 在慢网络下持续占用并发连接。这里按“当前槽位”判定：切换预览时旧框的 `close`
 * 事件可能晚于新请求启动才送达，若不判槽会误伤新请求的 controller。
 */
function cancelPreviewIfCurrent(kind: PreviewKind): void {
  if (activePreviewKind !== kind) return
  activePreviewKind = null
  previewGuard.invalidate()
  previewController?.abort()
  previewController = null
  if (kind === 'pdf') pdfPreview.loading = false
  else if (kind === 'text') textPreview.loading = false
  else officePreview.loading = false
}

function isPdf(ext?: string): boolean {
  return (ext || '').toLowerCase() === 'pdf'
}

function isText(ext?: string): boolean {
  return (ext || '').toLowerCase() === 'txt'
}

function isOffice(ext?: string): boolean {
  return ['docx', 'xlsx', 'pptx'].includes((ext || '').toLowerCase())
}

async function handlePdfPreview(row: FileInfo): Promise<void> {
  // 同一时刻只保留一个预览框：切到 PDF 时收起文本/Office 预览并清掉正文
  textPreview.open = false
  textPreview.loading = false
  textPreview.content = ''
  officePreview.open = false
  officePreview.loading = false
  officePreview.data = null
  // 起手先**回收上一枚** objectURL：改造前这里是 `pdfPreview.url = ''`——只丢句柄，Blob 由浏览器
  // 一直攥到文档卸载。最典型的孤儿来自"在途时用户已经关掉框"（见下面 open=false 那一支）：
  // `@closed` 那时 url 还是空串，一次 revoke 都没发生，而下一次预览又把句柄抹掉。
  revokePdfUrl()
  // 上一枚预览的票已经作废：先中止它的网络请求，避免后台继续下载整份 PDF。
  previewController?.abort()
  const controller = new AbortController()
  previewController = controller
  const ticket = previewGuard.begin()
  activePreviewKind = 'pdf'
  pdfPreview.open = true
  pdfPreview.loading = true
  pdfPreview.name = row.fileName
  try {
    // 与 download.name 同鉴权链（带 Authorization 的同源代理请求），
    // blob → objectURL 交给 iframe 内嵌渲染，不引入 token 查询参数
    const res = await downloadFileBlob(row.fileName, controller.signal)
    if (!previewGuard.isCurrent(ticket)) return
    // 落地时框已被用户关掉 ⇒ 这一份 blob 没有观众，也没有人再为它调 revoke（`@closed` 已经过去了，
    // 而下一次预览只会把句柄抹成空串）。正确动作是**根本不要造 objectURL**——造出来再回收
    // 只是把同一个 Blob 多挂一次，res 随本次作用域一起被浏览器回收。
    if (!pdfPreview.open) return
    pdfPreview.url = URL.createObjectURL(res)
  } catch (err) {
    if (!previewGuard.isCurrent(ticket)) return
    // 取消不是失败：页面销毁时 `onBeforeUnmount` 会先作废票并 abort，这里通常已被
    // `!isCurrent` 拦下；保留信号判据是为了覆盖"错误先到、abort 后到"的竞态。
    if (isRequestAborted(err) || controller.signal.aborted) return
    // b343：downloadFileBlob 走 request 层，HTTP 错误已由 errorHub 统一弹窗；
    // 此处再弹 previewFail = 同一次失败两条提示（双 toast 纪律同族）。关闭预览的收尾保留。
    if (import.meta.env.DEV) console.error('[FileMgr] PDF preview failed:', err)
    pdfPreview.open = false
  } finally {
    // 关 loading 也必须判票：旧请求把新请求的骨架屏关掉是同一族缺陷的另一半（b119 义务 2）
    if (previewGuard.isCurrent(ticket)) pdfPreview.loading = false
    // 只清自己这一枚：换文件时 previewController 已经指向新请求，不能被旧请求抹掉。
    if (previewController === controller) previewController = null
  }
}

function revokePdfUrl(): void {
  if (pdfPreview.url) {
    URL.revokeObjectURL(pdfPreview.url)
    pdfPreview.url = ''
  }
}

async function handleTextPreview(row: FileInfo): Promise<void> {
  // 文本预览与 PDF/Office 预览共用同一预览槽与 latest-ticket：先收起其它框并回收 objectURL，
  // 再中止旧的下载请求，避免两份大文件同时在途或旧响应覆盖新选择的正文。
  pdfPreview.open = false
  pdfPreview.loading = false
  revokePdfUrl()
  officePreview.open = false
  officePreview.loading = false
  officePreview.data = null
  previewController?.abort()
  const controller = new AbortController()
  previewController = controller
  const ticket = previewGuard.begin()
  activePreviewKind = 'text'
  textPreview.open = true
  textPreview.loading = true
  textPreview.name = row.fileName
  textPreview.content = ''
  textPreview.truncated = false
  try {
    const res = await downloadFileBlob(row.fileName, controller.signal)
    if (!previewGuard.isCurrent(ticket)) return
    if (!textPreview.open) return
    const rawText = await res.text()
    if (!previewGuard.isCurrent(ticket) || !textPreview.open) return
    const preview = buildTextPreview(rawText)
    textPreview.content = preview.text
    textPreview.truncated = preview.truncated
  } catch (err) {
    if (!previewGuard.isCurrent(ticket)) return
    if (isRequestAborted(err) || controller.signal.aborted) return
    // HTTP 错误已由全局拦截器提示，避免重复 toast；关闭预览框并仅保留 DEV 日志
    if (import.meta.env.DEV) console.error('[FileMgr] text preview failed:', err)
    textPreview.open = false
  } finally {
    if (previewGuard.isCurrent(ticket)) textPreview.loading = false
    if (previewController === controller) previewController = null
  }
}

async function handleOfficePreview(row: FileInfo): Promise<void> {
  // 与 PDF/文本预览共用同一预览槽与 latest-ticket：先收起其它框并回收 objectURL，
  // 再中止上一请求，避免旧响应覆盖新选择的 Office 文档。
  pdfPreview.open = false
  pdfPreview.loading = false
  revokePdfUrl()
  textPreview.open = false
  textPreview.loading = false
  textPreview.content = ''
  previewController?.abort()
  const controller = new AbortController()
  previewController = controller
  const ticket = previewGuard.begin()
  activePreviewKind = 'office'
  officePreview.open = true
  officePreview.loading = true
  officePreview.name = row.fileName
  officePreview.data = null
  officeSheetTab.value = '0'
  try {
    const res = await previewOfficeFile(row.fileName, controller.signal)
    if (!previewGuard.isCurrent(ticket)) return
    if (!officePreview.open) return
    const data = res?.data
    if (!data) {
      modal.msgError(t('file.tip.officePreviewFailed'))
      officePreview.open = false
      return
    }
    officePreview.data = data
  } catch (err) {
    if (!previewGuard.isCurrent(ticket)) return
    if (isRequestAborted(err) || controller.signal.aborted) return
    // HTTP/解析错误已由全局拦截器提示，避免重复 toast；关闭预览框并仅保留 DEV 日志
    if (import.meta.env.DEV) console.error('[FileMgr] office preview failed:', err)
    officePreview.open = false
  } finally {
    if (previewGuard.isCurrent(ticket)) officePreview.loading = false
    if (previewController === controller) previewController = null
  }
}

// 页面被销毁（关页签 / 缓存被回收）时框可能还开着：`@closed` 那条通道一次都不会触发，
// 整份 PDF 的 blob 就永久挂在 objectURL 表上。失活（deactivated）**不**回收——
// 用户回来时框还在、url 还得能用（与 b154 项2 同一口径：缓存页的"离开"不是"结束"）。
//
// b495：只 revoke 已经生成的 URL 不够——在途请求回来时 `previewGuard.isCurrent()` 仍为 true、
// `pdfPreview.open` 也还开着，会在已卸载的组件里再造一枚没人回收的 objectURL。
// 所以先作废票（让任何后到的响应失去写权），再 abort（停止后台下载），最后回收在屏句柄。
onBeforeUnmount(() => {
  activePreviewKind = null
  previewGuard.invalidate()
  previewController?.abort()
  previewController = null
  revokePdfUrl()
  officePreview.data = null
})

/** 获取完整 URL（相对路径自动拼接 origin，s3 后端返回的已是绝对 URL） */
function getFullUrl(url: string): string {
  return new URL(url, window.location.origin).href
}

/** 行级下载在途闸：按文件名分键，双击同一文件只走一次下载代理请求 */
const { runningIds: downloadingNames, guarded: guardDownload } = useRowActionGuard<string>((key, e) => {
  if (import.meta.env.DEV) console.error('[FileMgr] download failed:', key, e)
})

function handleDownload(row: FileInfo): void {
  // 统一走 /common/download 存储后端代理（local 读盘 / s3 下载对象），
  // 服务端按 fileName 做路径穿越校验并从受控目录读取，两种后端行为一致；
  // 不再直接跳转子资源 URL（既规避 s3 跨域直链被拦截导致下载失效，也杜绝信任外部 url）。
  void guardDownload(
    row.fileName,
    async () => true,
    async () => {
      await download.name(row.fileName, false)
    }
  )
}

async function handleCopyUrl(row: FileInfo): Promise<void> {
  const fullUrl = getFullUrl(row.url)
  // 走 utils/clipboard：自托管 http 内网地址下 navigator.clipboard 不存在（非安全上下文），
  // 原先直调会抛 TypeError 且 Promise 无人接住，按钮表现为"点了什么都不发生"
  if (await writeClipboard(fullUrl)) modal.msgSuccess(t('file.tip.linkCopied'))
  else modal.msgError(t('common.copyFail'))
}

/**
 * 删除类动作的**同步**互斥闸（b152 F5）。
 *
 * 两条删除原先都是"`await modal.confirm(...)` 之后才发请求"，确认框打开期间页面没有任何
 * 在途标志 ⇒ 连点两次弹两个框，各自确认就是两次删除。单条按文件名分键、批量按**本次选中集**
 * 分键（排序后拼接，同一批的两次点击键相同 ⇒ 被挡；不同批互不阻塞）。
 */
const { guarded: guardDelete } = useRowActionGuard<string>((key, e) => {
  // 取消不走到这里；请求失败由拦截器统一提示，这里只留可归因的 DEV 日志
  if (import.meta.env.DEV) console.error('[FileMgr] delete failed:', key, e)
})

/** 批量打包下载在途互斥（loading 由按钮展示；同步置位防止连点并发打包） */
const batchDownloading = ref(false)

async function handleBatchDownload(): Promise<void> {
  if (batchDownloading.value || !ids.value.length) return
  // 同一批选中项去重后按列表顺序提交，避免重复条目既占配额又让 ZIP 出现重名
  const fileNames = [...new Set(ids.value.map((name) => String(name)))]
  batchDownloading.value = true
  try {
    const blob = await batchDownloadFiles(fileNames)
    // HTTP 200 但内容为 JSON/HTML 错误体时 saveHttpBlob 会拒绝落盘并上报，不出现假成功
    const ok = await saveHttpBlob(blob, `files_${Date.now()}.zip`)
    if (ok) modal.msgSuccess(t('file.tip.batchDownloadStarted'))
  } catch (err) {
    // 请求层错误已由全局拦截器提示；这里仅保留 DEV 日志，避免二次 toast
    if (import.meta.env.DEV) console.error('[FileMgr] batch download failed:', err)
  } finally {
    batchDownloading.value = false
  }
}

function handleDelete(row: FileInfo): void {
  void guardDelete(
    row.fileName,
    () => modal.confirm(t('file.tip.confirmDelete', { name: row.fileName })),
    async () => {
      await deleteFile(row.fileName)
      modal.msgSuccess(t('common.deleteSuccess'))
      getList()
      // 清除选中状态：避免删除后按钮 disabled 状态与已删除数据不一致
      ids.value = []
      multiple.value = true
    }
  )
}

function handleBatchDelete(): void {
  if (!ids.value.length) return
  const key = [...ids.value].sort().join(',')
  void guardDelete(
    key,
    () => modal.confirm(t('file.tip.confirmBatchDelete', { count: ids.value.length })),
    async () => {
      // 使用 allSettled：部分失败时仍能正确统计成功/失败数，避免整体 reject 掩盖部分成功
      const results = await Promise.allSettled(ids.value.map((fileName) => deleteFile(String(fileName))))
      const successCount = results.filter((r: PromiseSettledResult<unknown>) => r.status === 'fulfilled').length
      const failCount = results.length - successCount
      if (failCount === 0) {
        modal.msgSuccess(t('common.batchDeleteSuccess'))
      } else {
        modal.msgWarning(
          t('file.tip.batchDeletePartial', { success: successCount, total: results.length, fail: failCount })
        )
      }
      getList()
    }
  )
}

onMounted(getList)
</script>

<style lang="scss" scoped>
/* 文件列表表格行 hover 过渡 */
:deep(.el-table__row) {
  transition:
    background-color 0.2s ease,
    transform 0.2s ease;
}

/* 类型标签切换过渡 */
:deep(.el-tag) {
  transition: all 0.2s ease;
}

.text-preview-body {
  max-height: 70vh;
  overflow: auto;
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
}

.office-preview-body {
  max-height: 76vh;
  overflow: auto;
  padding-right: 4px;
  min-height: 200px;
}

.office-heading {
  margin: 14px 0 8px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);

  &[data-level='1'] {
    font-size: 22px;
  }

  &[data-level='2'] {
    font-size: 19px;
  }

  &[data-level='3'] {
    font-size: 17px;
  }

  &[data-level='4'],
  &[data-level='5'],
  &[data-level='6'] {
    font-size: 15px;
  }
}

.office-paragraph {
  margin: 6px 0;
  line-height: 1.7;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  word-break: break-word;
}

.office-list-item {
  margin: 4px 0 4px 18px;
  line-height: 1.7;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  word-break: break-word;
}

.office-table-wrap {
  margin: 10px 0;
  overflow: auto;
}

.office-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;

  td {
    border: 1px solid var(--el-border-color);
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    white-space: pre-wrap;
    word-break: break-word;
  }
}

.office-table-head td {
  background: var(--el-fill-color-light);
  font-weight: 600;
}

.office-slide-card {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.office-slide-title {
  margin-bottom: 8px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.office-empty {
  margin: 0;
  padding: 24px 0;
  text-align: center;
  color: var(--el-text-color-secondary);
}
</style>
