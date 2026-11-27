/**
 * 列显隐偏好 ⇄ settingsStore.userPrefs.tableColumns 的读写绑定（UX-7 归一）
 *
 * 背景：`useTableColumns` 只负责「可见列集合」的纯逻辑，不碰持久化；
 * 页面需自行「读 userPrefs.tableColumns[pageKey]」+「deep watch 回写」。
 * 该 glue 在 user / role / operlog / logininfor 等页被反复手写，
 * 且手写版容易漏掉 `{ deep: true }` 或忘记合并其它页面的 key（覆盖写丢偏好）。
 *
 * 本 composable 把该 glue 收敛为单点。
 *
 * 使用方式（b355 更新）：**不要**使用历史上的 `applyTo`/`watchColumns` 手写双段式
 * ——存档 key 与页面列集不对齐时会整表隐藏（`resolveTableColumns` 的
 * 「至少保留一列」守卫不在这条路径上）。生产统一走
 * `useTableColumns({ getSaved: prefs.saved, save: prefs.save })`：
 * 可见列集合的解析、脏 key 交集、保底全显都在 useTableColumns 内单点完成。
 */
import useSettingsStore from '@/store/modules/settings'

export function useColumnPreferences(pageKey: string) {
  const settingsStore = useSettingsStore()

  /** 已保存的可见列（未保存过返回 undefined） */
  function saved(): string[] | undefined {
    return settingsStore.userPrefs.tableColumns?.[pageKey]
  }

  /**
   * 写入本页可见列偏好（合并写，保留其它页面 key）。
   * 供 `useTableColumns({ save })` 等注入式调用方使用。
   */
  function save(visible: string[]): void {
    settingsStore.updateUserPrefs({
      tableColumns: { ...settingsStore.userPrefs.tableColumns, [pageKey]: visible }
    })
  }

  return { saved, save }
}
