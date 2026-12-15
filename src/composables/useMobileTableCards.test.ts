/**
 * 移动端表格卡片运行时增强的行为测试（b381）。
 *
 * 立案（b334 记档 → b381 实锤）：旧实现注入一次后给表挂 `has-mobile-cards`
 * 把它排除出后续注入，且 observer 只监听 childList——两类内容变化都拿不到
 * 新列名：
 * ① tbody 换页/排序/筛选重建出的新 td 没有 data-label（卡片列名消失）；
 * ② vue-i18n 切语言就地更新表头文本（不动 DOM 结构）⇒ data-label 冻结旧语言。
 *
 * 修复后的契约（本文件逐条钉住）：
 * - 注入幂等全量：每次触发都重新映射全部表格（换页/切语言后重注入有列名）；
 * - observer 监听 childList + characterData（切语言可触发）；**不监听 attributes**
 *   （自身写 data-label 不会自我循环）——jsdom 的 MutationObserver 派发时序
 *   在 vitest 下不可靠（同配置独立实例时通时断，b381 实测），故注入逻辑走
 *   **同步直调**（生产已导出 injectLabelsIntoTable/scheduleInject），observer
 *   的「变化 → scheduleInject」接线用形状锁钉住源码。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { reactive, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 受控宽度源（与 useMobileFilter.test.ts 同款 mock 模式）
const mockWidth = ref(1366)
vi.mock('@vueuse/core', () => ({
  useWindowSize: () => ({ width: mockWidth, height: ref(800) })
}))

// 受控偏好开关：**reactive 属性形态**（与真实 pinia store 的 userPrefs 一致——
// 生产 getter 是 `settingsStore.userPrefs.mobileTableCards` 的属性访问，
// mock 成 ComputedRef 会读出 undefined）
const prefsStore = reactive({ mobileTableCards: false })
vi.mock('@/store/modules/settings', () => ({
  default: () => ({ userPrefs: prefsStore })
}))

import { MOBILE_BREAKPOINT } from './useMobileFilter'
import { injectLabelsIntoTable, scheduleInject, useMobileTableCards } from './useMobileTableCards'

const SRC = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'useMobileTableCards.ts'), 'utf-8')

let rafSeq = 0
const rafCallbacks = new Map<number, FrameRequestCallback>()
function flushRaf(): void {
  const pending = [...rafCallbacks.values()]
  rafCallbacks.clear()
  for (const cb of pending) cb(performance.now())
}
beforeEach(() => {
  // 捕获 rAF 回调并显式 flush（异步语义与真实浏览器一致，也能避免同步回调把 rafId 留在非空态）。
  rafCallbacks.clear()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = ++rafSeq
    rafCallbacks.set(id, cb)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    rafCallbacks.delete(id)
  })
  document.body.innerHTML = ''
  mockWidth.value = MOBILE_BREAKPOINT - 1
  prefsStore.mobileTableCards = true
})

afterEach(() => {
  // 复位开关让本用例注册的 watch 走关闭臂（observer 断开、标记类清理）
  prefsStore.mobileTableCards = false
  mockWidth.value = 1366
  rafCallbacks.clear()
  vi.unstubAllGlobals()
})

/** 构造一个最小 .el-table（table 元素带 EP 真实类名 el-table__header/body） */
function makeTable(headers: string[], cellTexts: string[]): HTMLElement {
  const table = document.createElement('div')
  table.className = 'el-table'
  table.innerHTML = `
    <div class="el-table__header-wrapper">
      <table class="el-table__header"><thead><tr>
        ${headers.map((h) => `<th><div class="cell">${h}</div></th>`).join('')}
      </tr></thead></table>
    </div>
    <div class="el-table__body-wrapper">
      <table class="el-table__body"><tbody><tr class="el-table__row">
        ${cellTexts.map((c) => `<td class="el-table__cell"><div class="cell">${c}</div></td>`).join('')}
      </tr></tbody></table>
    </div>`
  return table
}

describe('composables/useMobileTableCards（b381 幂等重注入）', () => {
  it('注入把表头列名映射到同列 td 的 data-label', () => {
    const table = makeTable(['用户名称', '状态'], ['admin', '正常'])
    document.body.appendChild(table)
    injectLabelsIntoTable(table)

    const tds = table.querySelectorAll('td')
    expect(tds[0].getAttribute('data-label')).toBe('用户名称')
    expect(tds[1].getAttribute('data-label')).toBe('状态')
  })

  it('跨列单元格（展开行/合并行）不冒充第一列名，后续单元格按列跨度对齐', () => {
    const table = document.createElement('div')
    table.className = 'el-table'
    table.innerHTML = `
      <div class="el-table__header-wrapper"><table class="el-table__header"><thead><tr>
        <th><div class="cell">列一</div></th>
        <th><div class="cell">列二</div></th>
        <th><div class="cell">列三</div></th>
      </tr></thead></table></div>
      <div class="el-table__body-wrapper"><table class="el-table__body"><tbody>
        <tr class="expanded-row"><td colspan="3"><div class="cell">展开详情</div></td></tr>
        <tr class="partial-row"><td colspan="2"><div class="cell">跨两列</div></td><td><div class="cell">c</div></td></tr>
      </tbody></table></div>`
    document.body.appendChild(table)
    injectLabelsIntoTable(table)

    const expandRow = table.querySelector('.expanded-row')!
    expect(expandRow.querySelector('td')!.hasAttribute('data-label')).toBe(false)
    const partialTds = table.querySelectorAll('.partial-row td')
    expect(partialTds[0].hasAttribute('data-label')).toBe(false)
    expect(partialTds[1].getAttribute('data-label')).toBe('列三')
  })

  it('换页重建 tbody：对新行重新注入拿到列名（旧实现一次性注入红）', () => {
    const table = makeTable(['用户名称', '状态'], ['admin', '正常'])
    document.body.appendChild(table)
    injectLabelsIntoTable(table)

    // 模拟换页：tbody 整批换行（真实 el-table 分页的数据替换形态）
    const tbody = table.querySelector('tbody')!
    tbody.innerHTML =
      '<tr class="el-table__row"><td class="el-table__cell"><div class="cell">张三</div></td><td class="el-table__cell"><div class="cell">停用</div></td></tr>'
    // 幂等重跑：同一函数再次调用（observer 触发后 rAF 里做的事）
    injectLabelsIntoTable(table)

    const tds = table.querySelectorAll('td')
    expect(tds[0].getAttribute('data-label'), '换页后的新行必须有列名').toBe('用户名称')
    expect(tds[1].getAttribute('data-label')).toBe('状态')
  })

  it('切语言（表头文本就地更新）：重注入后 data-label 跟随新语言', () => {
    const table = makeTable(['用户名称', '状态'], ['admin', '正常'])
    document.body.appendChild(table)
    injectLabelsIntoTable(table)
    expect(table.querySelector('td')!.getAttribute('data-label')).toBe('用户名称')

    // vue-i18n 切语言的形态：同一文本节点就地改内容，不改 DOM 结构
    const ths = table.querySelectorAll('thead th .cell')
    ;(ths[0] as HTMLElement).textContent = 'User Name'
    ;(ths[1] as HTMLElement).textContent = 'Status'
    injectLabelsIntoTable(table)

    const tds = table.querySelectorAll('td')
    expect(tds[0].getAttribute('data-label'), '切语言后列名必须更新').toBe('User Name')
    expect(tds[1].getAttribute('data-label')).toBe('Status')
  })

  it('合并表头表挂 no-mobile-cards 跳过注入；列结构变化使合并消失时重评摘除', () => {
    // 合并表头：一个 colspan=2 的 th
    const table = document.createElement('div')
    table.className = 'el-table'
    table.innerHTML = `
      <div class="el-table__header-wrapper"><table class="el-table__header"><thead><tr>
        <th colspan="2"><div class="cell">合并</div></th>
      </tr></thead></table></div>
      <div class="el-table__body-wrapper"><table class="el-table__body"><tbody><tr>
        <td class="el-table__cell"><div class="cell">a</div></td>
        <td class="el-table__cell"><div class="cell">b</div></td>
      </tr></tbody></table></div>`
    document.body.appendChild(table)
    injectLabelsIntoTable(table)
    expect(table.classList.contains('no-mobile-cards'), '合并表头必须挂跳过标记').toBe(true)
    expect(table.querySelector('td')!.hasAttribute('data-label')).toBe(false)

    // 列结构重建为普通表头（真实场景：列显隐改变表头结构）→ 重评摘除并注入
    table.querySelector('.el-table__header-wrapper')!.innerHTML =
      '<table class="el-table__header"><thead><tr><th><div class="cell">列一</div></th><th><div class="cell">列二</div></th></tr></thead></table>'
    injectLabelsIntoTable(table)
    expect(table.classList.contains('no-mobile-cards'), '合并消失后必须重评摘除跳过标记').toBe(false)
    const tds = table.querySelectorAll('td')
    expect(tds[0].getAttribute('data-label')).toBe('列一')
    expect(tds[1].getAttribute('data-label')).toBe('列二')
  })

  it('scheduleInject 走全表注入（rAF flush 后立即可断言）', () => {
    const t1 = makeTable(['甲', '乙'], ['1', '2'])
    const t2 = makeTable(['丙'], ['3'])
    document.body.appendChild(t1)
    document.body.appendChild(t2)

    scheduleInject()
    flushRaf()

    expect(t1.querySelector('td')!.getAttribute('data-label')).toBe('甲')
    expect(t2.querySelector('td')!.getAttribute('data-label')).toBe('丙')
  })

  it('scheduleInject 重评已挂 no-mobile-cards 的表：合并表头消失后摘除标记并注入', () => {
    const table = makeTable(['列一', '列二'], ['a', 'b'])
    table.classList.add('no-mobile-cards')
    document.body.appendChild(table)

    scheduleInject()
    flushRaf()

    expect(table.classList.contains('no-mobile-cards')).toBe(false)
    const tds = table.querySelectorAll('td')
    expect(tds[0].getAttribute('data-label')).toBe('列一')
    expect(tds[1].getAttribute('data-label')).toBe('列二')
  })

  it('关闭开关：标记类全部摘除（回落横滚）', async () => {
    const table = makeTable(['A', 'B'], ['1', '2'])
    document.body.appendChild(table)
    injectLabelsIntoTable(table)
    expect(table.querySelector('td')!.hasAttribute('data-label')).toBe(true)

    // 注册 composable（watch 只有在调用后才存在，关闭臂才有人响应）
    useMobileTableCards()
    // 挂上跳过标记再关开关 → stopObserver 应清掉全部标记类
    table.classList.add('no-mobile-cards', 'has-mobile-cards')
    prefsStore.mobileTableCards = false
    // watch 是 pre-flush，await 一个宏任务让关闭臂跑完
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(table.classList.contains('no-mobile-cards')).toBe(false)
    expect(table.classList.contains('has-mobile-cards')).toBe(false)
    expect(document.documentElement.classList.contains('mobile-table-cards-on')).toBe(false)
  })

  it('形状锁：observer 接线（childList+characterData、无 attributes、回调接 scheduleInject）', () => {
    // jsdom 的 MutationObserver 派发时序不可靠，接线本身用源码判据钉住：
    const observeCall = SRC.match(/observer\.observe\([^;]*\)/)?.[0] ?? ''
    expect(observeCall, 'observe 必须存在').not.toBe('')
    expect(observeCall).toContain('childList: true')
    expect(observeCall).toContain('characterData: true')
    expect(observeCall, '不得监听 attributes（自身写 data-label 会自我循环）').not.toContain('attributes')

    // 回调接线：MutationObserver 回调必须走 scheduleInject（变化 → 一帧一次注入）
    expect(SRC).toMatch(/new MutationObserver\(\(\) => scheduleInject\(\)\)/)
    // 注入采集面必须覆盖全部 .el-table（含已挂 no-mobile-cards 的表，合并消失时可重评摘标记）
    expect(SRC).toContain("document.querySelectorAll('.el-table').forEach(injectLabelsIntoTable)")
    expect(SRC).not.toContain('.el-table:not(.no-mobile-cards)')
  })

  it('形状锁：开启臂挂 mobile-table-cards-on + 调 startObserver（watch 接线不脱落）', () => {
    // watch 回调的两个臂：active → 类+startObserver；else → 类摘除+stopObserver。
    // 用源码判据钉住臂的存在（行为侧的开关翻转由上面的关闭用例覆盖）。
    expect(SRC).toContain("html.classList.add('mobile-table-cards-on')")
    expect(SRC).toContain("html.classList.remove('mobile-table-cards-on')")
    expect(SRC).toMatch(/if \(active\) \{[^}]*startObserver\(\)/s)
    expect(SRC).toContain('stopObserver()')
    expect(SRC).toContain('immediate: true')
  })
})
