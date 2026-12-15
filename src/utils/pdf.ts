/**
 * PDF 打印工具
 *
 * 基于 html2pdf.js，支持：
 * - 单元素导出 PDF
 * - 批量元素合并导出
 * - 自定义文件名、纸张方向、页边距
 *
 * 使用示例：
 *   import { exportElementToPdf, exportTableToPdf } from '@/utils/pdf'
 *   await exportElementToPdf(document.querySelector('.my-card'), '用户列表')
 *   await exportTableToPdf('.el-table', '系统用户列表', { orientation: 'landscape' })
 */
import html2pdf from 'html2pdf.js'
import i18n from '@/i18n'

export interface PdfOptions {
  /** 文件名（不含 .pdf 后缀） */
  filename?: string
  /** 纸张方向：portrait(纵向) / landscape(横向) */
  orientation?: 'portrait' | 'landscape'
  /** 纸张大小：a4 / a3 / letter 等 */
  format?: string
  /** 页边距（mm） */
  margin?: number | [number, number, number, number]
  /** HTML 元素导出前的回调（可修改克隆 DOM） */
  onBeforeExport?: (clone: HTMLElement) => void
}

const DEFAULT_OPTIONS: Required<PdfOptions> = {
  filename: i18n.global.t('pdf.defaultFilename'),
  orientation: 'portrait',
  format: 'a4',
  margin: 10,
  onBeforeExport: () => {}
}

/** 将单个 DOM 元素导出为 PDF；目标不存在时返回 false（调用方不得报成功） */
export async function exportElementToPdf(
  element: HTMLElement | null,
  filename: string,
  options: Omit<PdfOptions, 'filename'> = {}
): Promise<boolean> {
  if (!element) {
    if (import.meta.env.DEV) console.warn('[PDF] Target element not found')
    return false
  }

  const opts = { ...DEFAULT_OPTIONS, ...options, filename }
  // 克隆元素以避免污染原 DOM
  const clone = element.cloneNode(true) as HTMLElement
  opts.onBeforeExport(clone)

  // 临时容器：在视口外渲染克隆元素
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;left:-9999px;top:0;width:100%;'
  container.appendChild(clone)
  document.body.appendChild(container)

  try {
    const html2pdfOptions = {
      // html2pdf.js 的 margin 接受数字（mm）或数字数组 [top, left, bottom, right]
      // 传字符串 "10mm" 会触发 jsPDF "Invalid margin array" 错误
      margin: opts.margin,
      filename: `${opts.filename}.pdf`,
      // `as const`：字面量在对象里会被放宽成 `string`，而 html2pdf 自带 .d.ts 把 `type` 收成
      // `'jpeg' | 'png' | 'webp'`——改造前这一行上方的 `@ts-expect-error` 压住的正是这个放宽
      // （不是"库不支持"，是我们自己没写 `as const`）。
      image: { type: 'jpeg' as const, quality: 0.95 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
      },
      jsPDF: {
        unit: 'mm',
        format: opts.format,
        orientation: opts.orientation
      },
      // `pagebreak` 是 html2pdf 的真实选项，但它随包的 `Html2PdfOptions` 没有声明。
      // 这里传的是**变量**（不是新建的字面量），TS 的多余属性检查不会命中，因此不需要整行豁免——
      // `@ts-expect-error` 压在 `.set(...).from(...).save()` 那一行上，会连同链路上任何**真**类型错误
      // 一起盖掉（本条即 `image.type` 被放宽成 string）。
      pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
    }
    await html2pdf().set(html2pdfOptions).from(clone).save()
    return true
  } finally {
    document.body.removeChild(container)
  }
}

/**
 * 隐藏表头中判定为无意义的列（选择列/空表头/操作列），并按同一列下标同时隐藏
 * body 的单元格与 colgroup 的 col。
 *
 * 旧实现只藏 `<th>`、body 侧留了一个空循环（注释写"简化：隐藏最后一列"但没有任何
 * 实际动作）⇒ 表头少两列而表体仍是全部列，PDF 里数据整体错列。el-table 的表头和
 * 表体是两张独立 `<table>`，必须按**列下标**分别落到 `th` / `td` / `col`；colspan 的
 * 展开行（跨全部列）不按下标隐藏。
 */
function hideNonDataColumns(clone: HTMLElement, operationText: string): void {
  const hiddenColumns = new Set<number>()
  clone.querySelectorAll('thead tr').forEach((row) => {
    let colIndex = 0
    Array.from(row.children).forEach((cell) => {
      if (cell.tagName !== 'TH') return
      const th = cell as HTMLTableCellElement
      const span = Math.max(1, th.colSpan || 1)
      const text = th.textContent?.trim() || ''
      if (text === operationText || text === '' || !!th.querySelector('.el-checkbox')) {
        th.style.display = 'none'
        for (let i = 0; i < span; i += 1) hiddenColumns.add(colIndex + i)
      }
      colIndex += span
    })
  })
  if (hiddenColumns.size === 0) return

  clone.querySelectorAll('colgroup').forEach((group) => {
    Array.from(group.children).forEach((col, index) => {
      if (hiddenColumns.has(index)) (col as HTMLElement).style.display = 'none'
    })
  })
  clone.querySelectorAll('tbody tr').forEach((row) => {
    let colIndex = 0
    Array.from(row.children).forEach((cell) => {
      if (cell.tagName !== 'TD') return
      const td = cell as HTMLTableCellElement
      const span = Math.max(1, td.colSpan || 1)
      if (span === 1 && hiddenColumns.has(colIndex)) td.style.display = 'none'
      colIndex += span
    })
  })
}

/** 将 el-table 表格导出为 PDF（自动横向、去除操作列与选择列）；未找到表格返回 false */
export async function exportTableToPdf(
  tableSelector: string,
  filename: string,
  options: Omit<PdfOptions, 'filename' | 'orientation'> = {}
): Promise<boolean> {
  const table = document.querySelector<HTMLElement>(tableSelector)
  if (!table) {
    if (import.meta.env.DEV) console.warn(`[PDF] Table selector ${tableSelector} matched no element`)
    return false
  }

  return exportElementToPdf(table, filename, {
    orientation: 'landscape',
    ...options,
    onBeforeExport: (clone) => {
      // 先摘除固定列副本：fixed 区域是 header/body 的克隆，留着会重复渲染
      clone.querySelectorAll('.el-table__fixed, .el-table__fixed-right').forEach((el) => el.remove())
      // 隐藏包含"操作"文本的列（i18n：按当前语言匹配，避免英文环境下漏判）
      const operationText = i18n.global.t('common.column.operation')
      hideNonDataColumns(clone, operationText)
      // 移除表头的排序图标等非数据装饰
      clone.querySelectorAll('.caret-wrapper').forEach((el) => el.remove())
      // 保留调用方传入的 onBeforeExport 钩子（旧实现把它覆盖丢弃）
      options.onBeforeExport?.(clone)
    }
  })
}
