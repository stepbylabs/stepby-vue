/**
 * combobox 列表的键盘导航滚动跟随（b340）。
 *
 * 为什么需要它：`CommandPalette` / `HeaderSearch` 这类 combobox 的焦点**刻意留在 input**
 * （用 `aria-activedescendant` 播报高亮项），所以方向键改 `activeIndex` 时浏览器不会像
 * `RecordingCommandMenu` 那样靠 `element.focus()` 自动把目标滚进视口。结果是用户按方向键
 * 走到屏外项——`aria-activedescendant` 指向它、Enter 会执行它，但屏幕上什么都看不到，
 * 等于"盲按执行"。
 *
 * 判据：activeId 变化时，若对应 option 存在，用 `scrollIntoView({ block: 'nearest' })` 把它
 * 滚进**最近**可视位置——只在越界时滚动，不抖动（与 `IconSelect.revealCursorRow` 的
 * "越界才滚"同口径）。列表卸载 / id 找不到时静默跳过（combobox 关闭竞态，无受害者）。
 */
import { onMounted, watch, type WatchSource } from 'vue'

/**
 * @param listboxId 列表容器 DOM id（组件里已有的 `listboxId`，无需新增 ref）
 * @param activeId  当前高亮项 id（组件里已有 `activeOptionId` computed）
 */
export function useListboxActiveScroll(
  listboxId: WatchSource<string>,
  activeId: WatchSource<string | null | undefined>
): void {
  // 必须等 onMounted 再建 watch：watch 建链时会立即取一次 activeId 初值，若调用点早于
  // 组件内 computed 依赖链的声明（CommandPalette 的 activeId→filteredCommands→
  // isSearchMode/searchResults），setup 期间求值就撞 TDZ（b340 实测 12 例全红）。
  // onMounted 时所有 setup 变量已初始化，且列表 DOM 也已挂载——正是需要滚动跟随的时点。
  onMounted(() => {
    watch(
      [listboxId, activeId],
      ([boxId, id]) => {
        if (!boxId || !id) return
        const box = document.getElementById(boxId)
        if (!box) return
        const option = document.getElementById(id)
        if (!option || !box.contains(option)) return
        option.scrollIntoView({ block: 'nearest' })
      },
      { flush: 'post' } // DOM 更新后再量位置（v-for 重渲染可能改变 option 节点）
    )
  })
}
