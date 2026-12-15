/**
 * PDF 导出回归锁（b512）。
 *
 * 立的案：
 * 1. `exportTableToPdf` 旧实现只隐藏操作列 `<th>`，body 的 `td` 循环是空实现
 *    （注释"简化：隐藏最后一列"但没有任何动作）⇒ 表头比表体少列，导出后数据错列；
 * 2. 调用方传入的 `onBeforeExport` 被内部回调整段覆盖，钩子从未执行；
 * 3. 目标元素/表格不存在时静默 resolve，调用方随即弹"导出成功"——假成功。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  fromEl: null as HTMLElement | null,
  saveCalls: 0
}))

vi.mock('html2pdf.js', () => ({
  default: () => ({
    set() {
      return this
    },
    from(el: HTMLElement) {
      hoisted.fromEl = el
      return this
    },
    save() {
      hoisted.saveCalls += 1
      return Promise.resolve()
    }
  })
}))

vi.mock('@/i18n', () => ({
  default: {
    global: {
      t: (key: string) => (key === 'common.column.operation' ? '操作' : key)
    }
  }
}))

import { exportElementToPdf, exportTableToPdf } from '@/utils/pdf'

function mountElTable(): HTMLElement {
  const host = document.createElement('div')
  host.className = 'test-export-table el-table'
  host.innerHTML = `
    <div class="el-table__header-wrapper"><table>
      <colgroup><col><col><col><col></colgroup>
      <thead><tr>
        <th class="el-table__cell"><div class="el-checkbox"></div></th>
        <th class="el-table__cell">用户名</th>
        <th class="el-table__cell">时间</th>
        <th class="el-table__cell">操作</th>
      </tr></thead>
    </table></div>
    <div class="el-table__body-wrapper"><table>
      <colgroup><col><col><col><col></colgroup>
      <tbody>
        <tr class="el-table__row">
          <td class="el-table__cell"><div class="el-checkbox"></div></td>
          <td class="el-table__cell">admin</td>
          <td class="el-table__cell">2026-12-16</td>
          <td class="el-table__cell"><button>详情</button></td>
        </tr>
        <tr class="el-table__row">
          <td class="el-table__cell"><div class="el-checkbox"></div></td>
          <td class="el-table__cell">bob</td>
          <td class="el-table__cell">2026-12-15</td>
          <td class="el-table__cell"><button>详情</button></td>
        </tr>
        <tr><td colspan="4" class="el-table__cell el-table__expanded-cell">展开内容</td></tr>
      </tbody>
    </table></div>`
  document.body.appendChild(host)
  return host
}

beforeEach(() => {
  hoisted.fromEl = null
  hoisted.saveCalls = 0
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('pdf 导出', () => {
  it('导出表格时按同一列下标隐藏选择列与操作列的 th/td/col，且不误藏 colspan 展开行', async () => {
    mountElTable()
    const ok = await exportTableToPdf('.test-export-table', '用户列表')
    expect(ok).toBe(true)
    expect(hoisted.saveCalls).toBe(1)

    const clone = hoisted.fromEl
    expect(clone).not.toBeNull()
    const ths = Array.from(clone!.querySelectorAll<HTMLElement>('thead th'))
    expect(ths[0].style.display).toBe('none')
    expect(ths[1].style.display).not.toBe('none')
    expect(ths[2].style.display).not.toBe('none')
    expect(ths[3].style.display).toBe('none')

    const rows = Array.from(clone!.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    for (const row of rows.slice(0, 2)) {
      const tds = Array.from(row.children) as HTMLElement[]
      expect(tds[0].style.display).toBe('none')
      expect(tds[1].style.display).not.toBe('none')
      expect(tds[2].style.display).not.toBe('none')
      expect(tds[3].style.display).toBe('none')
    }
    // 展开行跨全部列（colSpan=4），不得被当成第 0 列隐藏
    const expandedCell = rows[2].children[0] as HTMLElement
    expect(expandedCell.style.display).not.toBe('none')

    clone!.querySelectorAll('colgroup').forEach((group) => {
      const cols = Array.from(group.children) as HTMLElement[]
      expect(cols[0].style.display).toBe('none')
      expect(cols[1].style.display).not.toBe('none')
      expect(cols[3].style.display).toBe('none')
    })
  })

  it('表格导出保留调用方传入的 onBeforeExport 钩子', async () => {
    mountElTable()
    const hook = vi.fn((clone: HTMLElement) => {
      clone.setAttribute('data-customized', '1')
    })
    const ok = await exportTableToPdf('.test-export-table', '用户列表', { onBeforeExport: hook })
    expect(ok).toBe(true)
    expect(hook).toHaveBeenCalledTimes(1)
    expect(hoisted.fromEl?.getAttribute('data-customized')).toBe('1')
  })

  it('目标元素 / 表格不存在时返回 false，且不调用保存通道', async () => {
    const missingTable = await exportTableToPdf('.not-present', '用户列表')
    const missingElement = await exportElementToPdf(null, '报告')
    expect(missingTable).toBe(false)
    expect(missingElement).toBe(false)
    expect(hoisted.saveCalls).toBe(0)
  })

  it('单个元素导出成功返回 true', async () => {
    const el = document.createElement('div')
    el.textContent = '报告'
    document.body.appendChild(el)
    const ok = await exportElementToPdf(el, '报告')
    expect(ok).toBe(true)
    expect(hoisted.saveCalls).toBe(1)
    // 临时容器已清理，原元素仍在文档里
    expect(document.body.contains(el)).toBe(true)
    expect(document.body.children).toHaveLength(1)
  })
})
