/**
 * D8（UX-RESPONSIVE-PLAN 阶段三）：移动端表格卡片模式 —— 运行时增强
 *
 * 原理：卡片化 CSS 需要"列名 → 单元格"的对应关系。Element Plus 的 el-table
 * 不携带每列语义标签，故在手机档（<768px）+ 开关开启时：
 *  1. 给 <html> 挂 `mobile-table-cards-on` 类，激活卡片化 CSS（index.scss）；
 *  2. 用 MutationObserver 监听 DOM，对每个 `.el-table` 从表头（thead th）
 *     提取列名，写入同列 `td` 的 `data-label`（CSS ::before 显示）；
 *  3. 复杂表头（含 colspan/rowspan 的合并表头）无法可靠映射列名，标记
 *     `no-mobile-cards` 跳过卡片化、回落横向滚动策略。
 *
 * 零页面改动：全部表格自动生效；开关关闭或视口回到平板/桌面时完全恢复原横滚
 * 行为（默认安全）。
 *
 * b381 修复"一次性注入"缺陷：旧实现注入一次后给表挂 `has-mobile-cards` 把它
 * 排除出后续注入 ⇒ 换页/排序/筛选重建出的新 td 拿不到列名、切语言后列名冻结
 * 旧语言（b334 记档的猜想在此实锤）。现改为幂等全量重映射 + characterData 监听。
 */
import { watch } from 'vue'
import { useWindowSize } from '@vueuse/core'
import useSettingsStore from '@/store/modules/settings'
import { MOBILE_BREAKPOINT } from '@/composables/useMobileFilter'

// 断点取自单一事实源 `MOBILE_BREAKPOINT`：卡片化的真正开关是 CSS 里的
// `html.mobile-table-cards-on .app-wrapper.mobile`（**两把**各由一个 composable/布局维护）。
// 本模块与 `layout/index.vue` 若各写一份 768，一旦漂开就会长出"参数面板打开了、界面毫无变化"
// 的假开关（AGENTS ㉘：同一句纪律写两遍就有两个严格度）。

let observer: MutationObserver | null = null
let rafId: number | null = null

/** 表头是否含合并单元格（多级表头无法可靠映射列名 → 跳过卡片化） */
function hasMergedHeader(table: Element): boolean {
  return !!table.querySelector(
    '.el-table__header th[colspan]:not([colspan="1"]), .el-table__header th[rowspan]:not([rowspan="1"])'
  )
}

/**
 * 把表头列名注入同列 td 的 data-label（对单个 .el-table）。
 *
 * **幂等全量**（b381）：旧实现注入一次后给表挂 `has-mobile-cards` 并把该类
 * 排除出后续注入——tbody 换页/排序/筛选重建出的新 td 拿不到 data-label
 * （卡片列名消失）、切语言后表头文本变了 data-label 仍冻结旧语言，
 * 与"零页面改动、重渲染自动生效"的注释承诺相反。改为每次 observer 触发
 * 都重新映射全表：setAttribute 是 attribute 变化，不触发本 observer 的
 * childList/characterData 判据 ⇒ 幂等重跑不会自我循环；成本由 rAF 一帧
 * 一次节流兜住。
 *
 * 导出理由（b381）：jsdom 的 MutationObserver 派发时序不稳定（同配置独立
 * 实例在 vitest 下时通时断），行为测试无法可靠走 observer 异步链路——
 * 注入函数本身是映射逻辑的单元，导出供测试**同步**驱动；observer 的
 * 「变化 → scheduleInject」接线由测试内形状锁钉住源码。
 */
export function injectLabelsIntoTable(table: Element): void {
  if (hasMergedHeader(table)) {
    table.classList.add('no-mobile-cards')
    return
  }
  // 列显隐/展开行可能让合并表头消失 → 重评时摘掉跳过标记（幂等）
  table.classList.remove('no-mobile-cards')
  const ths = Array.from(table.querySelectorAll('.el-table__header-wrapper thead th'))
  const labels = ths.map((th) => (th.textContent || '').trim())
  table.querySelectorAll('.el-table__body-wrapper tbody tr').forEach((tr) => {
    let colIndex = 0
    tr.querySelectorAll('td').forEach((td) => {
      const cell = td as HTMLTableCellElement
      const span = Math.max(1, cell.colSpan || 1)
      // 展开行/合并单元格跨多列：没有单一列名可对应，不能拿第一列名冒充
      if (span > 1) {
        td.removeAttribute('data-label')
      } else {
        const label = labels[colIndex]
        if (label) {
          td.setAttribute('data-label', label)
        } else {
          td.removeAttribute('data-label')
        }
      }
      colIndex += span
    })
  })
}

/** 全量注入（observer 回调节流到一帧一次）；导出同 injectLabelsIntoTable 理由 */
export function scheduleInject(): void {
  if (rafId !== null) return
  rafId = requestAnimationFrame(() => {
    rafId = null
    // 必须包含已挂 no-mobile-cards 的表：合并表头可能因列显隐/展开行消失，
    // 若把它们排除在采集面外，跳过标记会永久粘住、普通表再也拿不到卡片映射。
    document.querySelectorAll('.el-table').forEach(injectLabelsIntoTable)
  })
}

function startObserver(): void {
  if (observer) return
  observer = new MutationObserver(() => scheduleInject())
  // b381：childList 覆盖行增删（换页/排序/筛选重建 tbody）；characterData 覆盖
  // 表头文本的就地更新（vue-i18n 切语言不改 DOM 结构）。attributes 不监听——
  // 本模块自身只写 data-label attribute，写了也不会触发回调（防自我循环）。
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  scheduleInject()
}

function stopObserver(): void {
  observer?.disconnect()
  observer = null
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  // 标记类只影响卡片化判定（CSS 用 no-mobile-cards 排除合并表头表）；关闭时
  // 全部摘掉，重开时由注入重新评估。has-mobile-cards 曾是"已注入"标记
  // （b381 起废除），顺带清残留。
  document
    .querySelectorAll('.el-table.no-mobile-cards, .el-table.has-mobile-cards')
    .forEach((t) => t.classList.remove('no-mobile-cards', 'has-mobile-cards'))
}

/** App.vue 调用一次即可；随开关/视口自动启停 */
export function useMobileTableCards(): void {
  const settingsStore = useSettingsStore()
  const { width } = useWindowSize()

  watch(
    [() => settingsStore.userPrefs.mobileTableCards, width],
    ([enabled, w]) => {
      const active = enabled && w < MOBILE_BREAKPOINT
      const html = document.documentElement
      if (active) {
        html.classList.add('mobile-table-cards-on')
        startObserver()
      } else {
        html.classList.remove('mobile-table-cards-on')
        stopObserver()
      }
    },
    { immediate: true }
  )
}
