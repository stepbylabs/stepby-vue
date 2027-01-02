// src/views/system/file/index.guard.test.ts
// Tier A #7 对象存储多后端：文件页下载必须走存储后端统一代理 /common/download，
// 而非直连 row.url（s3 后端下对象 URL 为跨域绝对地址，直连会被同源守卫拦截导致下载失效）。
// 静态源码守卫，风格对齐 i18n-keys.test.ts；一旦被改回 anchor 直链下载即回归失败。
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, 'index.vue'), 'utf8')

describe('文件管理页下载走 /common/download 存储代理', () => {
  it('导入 download 插件', () => {
    expect(SRC).toMatch(/import\s+download\s+from\s+'@\/plugins\/download'/)
  })

  it('handleDownload 调用 download.name（代理端点，delete=false）', () => {
    // 提取 handleDownload 函数体
    const body = SRC.slice(SRC.indexOf('function handleDownload'))
    const fnBody = body.slice(0, body.indexOf('\n}') + 2)
    expect(fnBody).toMatch(/download\.name\(\s*row\.fileName\s*,\s*false\s*\)/)
  })

  it('不再信任 row.url 直接创建 anchor 下载（防跨域失效 + 防外链）', () => {
    // 下载路径不得出现 document.createElement('a') 或引用 row.url 作为下载地址
    const body = SRC.slice(SRC.indexOf('function handleDownload'))
    const fnBody = body.slice(0, body.indexOf('\n}') + 2)
    expect(fnBody).not.toMatch(/createElement\(['"]a['"]\)/)
    expect(fnBody).not.toMatch(/row\.url/)
    // 旧的 externalLinkBlocked 提示不应再被引用
    expect(SRC).not.toMatch(/externalLinkBlocked/)
  })

  it('b608：行下载接入 useRowActionGuard 同步闸与按钮 loading', () => {
    expect(SRC).toMatch(/:loading="downloadingNames\.includes\(row\.fileName\)"/)
    expect(SRC).toMatch(/runningIds:\s*downloadingNames,\s*guarded:\s*guardDownload/)
    expect(SRC).toMatch(
      /void guardDownload\(\s*row\.fileName,\s*async \(\) => true,\s*async \(\) => \{\s*await download\.name\(row\.fileName, false\)/
    )
  })
})

describe('文件管理页上传生命周期接线（b494 分片 / b495 单请求）', () => {
  it('两条上传链都传入 AbortSignal，controller 来自 useUploadAbort', () => {
    expect(SRC).toMatch(/useUploadAbort/)
    const idx = SRC.indexOf('uploadFileChunked(file')
    expect(idx, 'handleUpload 必须仍调用分片编排器').toBeGreaterThan(-1)
    const body = SRC.slice(idx, idx + 400)
    expect(body).toMatch(/signal:\s*uploadController\.signal/)
    // 单请求链（≤8MB）也必须拿到同一个 controller 的 signal
    expect(SRC).toMatch(/await uploadFile\(formData, uploadController\.signal\)/)
  })

  it('取消不补“上传失败”红条（用户切页/关页是取消，不是失败）', () => {
    expect(SRC).toMatch(/isUploadAborted/)
    expect(SRC).toMatch(/chunked\s*&&\s*!isUploadAborted\(err\)/)
  })
})

describe('文件管理页文本预览（b590）', () => {
  it('txt 文件接入预览入口，与 PDF 共用 latest-ticket 且截断走单一工具', () => {
    expect(SRC).toMatch(/function isText\(/)
    expect(SRC).toMatch(/handleTextPreview\(row as FileInfo\)/)
    expect(SRC).toMatch(/buildTextPreview\(rawText\)/)
    expect(SRC).toMatch(/previewGuard\.isCurrent\(ticket\)/)
    expect(SRC).toMatch(/previewController\?\.abort\(\)/)
  })

  it('b707：三个预览对话框的 @close 都接 cancelPreviewIfCurrent（关框即 abort），且按槽位判定', () => {
    expect(SRC).toMatch(/@close="cancelPreviewIfCurrent\('pdf'\)"/)
    expect(SRC).toMatch(/@close="cancelPreviewIfCurrent\('text'\)"/)
    expect(SRC).toMatch(/@close="cancelPreviewIfCurrent\('office'\)"/)
    const idx = SRC.indexOf('function cancelPreviewIfCurrent')
    expect(idx).toBeGreaterThan(-1)
    const body = SRC.slice(idx, idx + 700)
    expect(body).toMatch(/activePreviewKind\s*!==\s*kind/)
    expect(body).toMatch(/previewGuard\.invalidate\(\)/)
    expect(body).toMatch(/previewController\?\.abort\(\)/)
  })

  it('批量下载按钮与在途互斥都已接线', () => {
    expect(SRC).toMatch(/v-hasPermi="\['system:file:download'\]"/)
    expect(SRC).toMatch(/handleBatchDownload/)
    expect(SRC).toMatch(/batchDownloadFiles\(fileNames\)/)
    expect(SRC).toMatch(/saveHttpBlob\(blob,/)
  })
})

describe('文件管理页列表排序与修改时间筛选（b591）', () => {
  it('表头三列启用自定义排序并接入 useCrudTable 排序与方向派生', () => {
    expect(SRC).toMatch(/sortable="custom"/)
    expect(SRC).toMatch(/@sort-change="handleSortChange"/)
    expect(SRC).toMatch(/:default-sort="sortArrow"/)
    expect(SRC).toMatch(/supportsSort:\s*true/)
    expect(SRC).toMatch(/useSortArrow\(queryParams,\s*\(\)\s*=>\s*defaultSort\)/)
    expect(SRC).toMatch(/handleSortChange,\s*\n\s*handleSelectionChange/)
  })

  it('排序字段 prop 与后端白名单一致（fileName / fileSize / lastModified）', () => {
    expect(SRC).toMatch(/prop="fileName"[\s\S]{0,120}?sortable="custom"/)
    expect(SRC).toMatch(/prop="fileSize"[\s\S]{0,80}?sortable="custom"/)
    expect(SRC).toMatch(/prop="lastModified"[\s\S]{0,80}?sortable="custom"/)
    expect(SRC).toMatch(/defaultSort[^\n]*\{ prop: 'lastModified', order: 'descending' \}/)
  })

  it('日期区间走 addDateRange 入参并在重置时清空', () => {
    expect(SRC).toMatch(/v-model="dateRange"/)
    expect(SRC).toMatch(/addDateRange\(params as unknown as Record<string, unknown>, dateRange\.value\)/)
    expect(SRC).toMatch(/onReset:\s*\(\)\s*=>\s*\{\s*dateRange\.value = \[\]\s*\}/)
  })
})

describe('文件管理页 Office 在线预览（b629）', () => {
  it('docx/xlsx/pptx 接入预览入口与上传白名单/MIME 校验', () => {
    expect(SRC).toMatch(/function isOffice\(/)
    expect(SRC).toMatch(/'docx',\s*'xlsx',\s*'pptx'/)
    expect(SRC).toMatch(/pptx:\s*'application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation'/)
    expect(SRC).toMatch(/extOptions\s*=\s*\[[^\]]*'pptx'/)
    expect(SRC).toMatch(/handleOfficePreview\(row as FileInfo\)/)
  })

  it('预览弹窗复用 latest-ticket / AbortController，并在关闭与卸载时清理数据', () => {
    expect(SRC).toMatch(/previewOfficeFile\(row\.fileName,\s*controller\.signal\)/)
    expect(SRC).toMatch(/officePreview\.data\s*=\s*data/)
    expect(SRC).toMatch(/@closed="clearOfficePreview"/)
    expect(SRC).toMatch(/function clearOfficePreview\(\)/)
    expect(SRC).toMatch(/previewController\?\.abort\(\)/)
    const unmount = SRC.slice(SRC.indexOf('onBeforeUnmount('))
    expect(unmount.slice(0, 260)).toMatch(/officePreview\.data = null/)
  })

  it('三种格式在弹窗内均有真实渲染分支（docx 标题/表格、xlsx 工作表切换、pptx 幻灯片）', () => {
    expect(SRC).toMatch(/officePreview\.data\.format === 'docx'/)
    expect(SRC).toMatch(/block\.kind === 'heading'/)
    expect(SRC).toMatch(/block\.kind === 'table'/)
    expect(SRC).toMatch(/officePreview\.data\.format === 'xlsx'/)
    expect(SRC).toMatch(/activeOfficeSheet\.rows/)
    expect(SRC).toMatch(/officePreview\.data\.format === 'pptx'/)
    expect(SRC).toMatch(/slide\.paragraphs/)
  })
})
